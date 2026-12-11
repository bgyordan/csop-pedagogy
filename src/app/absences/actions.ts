'use server'
import { createClient } from '@/lib/supabase/server'
import { computeIupMembers, iupKey, IupMember } from '@/lib/iup-members'
import { iupReader } from '@/lib/iup-reader'
import { IUP_ACK_KIND, iupAckRef } from '@/lib/iup-period'
import { actingFor } from '@/lib/acting'

/** Децата в отчета на паралелката за месеца (вкл. преместените и отписаните през него). */
export async function getIupMembers(classId: string, month: number): Promise<{ year: number; members: IupMember[] } | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  const { data: yearData } = await supabase.from('academic_years').select('id, start_date').eq('is_current', true).single()
  if (!me || !yearData) return { error: 'Няма текуща учебна година' }

  // само ръководството и класният на паралелката
  if (!['admin', 'zdud', 'director'].includes(me.role)) {
    const { data: cta } = await supabase.from('class_teacher_assignments').select('class_id')
      .in('staff_id', (await actingFor(me.id)).ids).eq('class_id', classId).eq('academic_year_id', yearData.id).limit(1).maybeSingle()
    if (!cta) return { error: 'Нямате достъп до тази паралелка' }
  }

  const startYear = yearData.start_date ? parseInt(String(yearData.start_date).slice(0, 4)) : new Date().getFullYear()
  const year = month >= 9 ? startYear : startYear + 1
  const map = await computeIupMembers(iupReader(supabase), {
    classIds: [classId], months: [{ month, year }], yearId: yearData.id, yearStart: yearData.start_date,
  })
  return { year, members: map.get(iupKey(classId, month)) || [] }
}

// ── „Приеми както е“ — ръководството приема отчета въпреки предупрежденията (частни случаи) ──

export type IupAccept = { note: string | null; at: string; by: string }

async function managerAndYear() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { supabase, error: 'Не сте влезли' as string }
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  const { data: yearData } = await supabase.from('academic_years').select('start_date').eq('is_current', true).single()
  const startYear = yearData?.start_date ? parseInt(String(yearData.start_date).slice(0, 4)) : new Date().getFullYear()
  return { supabase, me, startYear, manager: !!me && ['admin', 'zdud', 'director'].includes(me.role) }
}

/** Приет ли е отчетът на паралелката за месеца — и може ли текущият потребител да приема. */
export async function getIupAccept(classId: string, month: number): Promise<{ canAccept: boolean; accept: IupAccept | null }> {
  const r = await managerAndYear()
  if ('error' in r) return { canAccept: false, accept: null }
  const year = month >= 9 ? r.startYear : r.startYear + 1
  const { data } = await r.supabase.from('warning_acks')
    .select('note, acked_at, by:staff_profiles(first_name, last_name)')
    .eq('kind', IUP_ACK_KIND).eq('ref', iupAckRef(classId, year, month)).maybeSingle()
  const by: any = data?.by
  return {
    canAccept: r.manager,
    accept: data ? { note: data.note, at: data.acked_at, by: by ? `${by.first_name} ${by.last_name}` : '' } : null,
  }
}

export async function setIupAccept(classId: string, month: number, accept: boolean, note?: string): Promise<{ ok: true } | { error: string }> {
  const r = await managerAndYear()
  if ('error' in r) return { error: r.error as string }
  if (!r.manager) return { error: 'Само ръководството може да приема отчети' }
  const year = month >= 9 ? r.startYear : r.startYear + 1
  const ref = iupAckRef(classId, year, month)
  const { error } = accept
    ? await r.supabase.from('warning_acks').upsert({ kind: IUP_ACK_KIND, ref, note: note?.trim() || null, acked_by: r.me!.id, acked_at: new Date().toISOString() })
    : await r.supabase.from('warning_acks').delete().eq('kind', IUP_ACK_KIND).eq('ref', ref)
  if (error) return { error: /warning_acks/.test(error.message) ? 'Липсва таблицата — пусни SQL файла 2026-12-08_warning_acks.sql' : error.message }
  return { ok: true }
}

// ── Предложение за часовете в ИУП отчета (класният само проверява и поправя) ──
// Планирани = седмичните часове на детето × учебните дни в месеца, докато е в паралелката:
//   ИФО дете — неговите индивидуални часове (teacher_ifo_slots); останалите — разписанието на паралелката
//   (разделените групи се броят веднъж на час). Срокът (I/II) — по учебния календар на деня.
// Реализирани = планирани − часовете в дните, в които детето е отсъствало (семейни/медицинска бележка).
export type IupSuggestion = { planned: number; realized: number; reason: string; missedDays: number }

export async function suggestIupHours(classId: string, month: number): Promise<{ byStudent: Record<string, IupSuggestion>; schoolDays: number } | { error: string }> {
  const m = await getIupMembers(classId, month)   // вкл. проверката за достъп
  if ('error' in m) return m
  const supabase = await createClient()
  const { data: yearData } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
  if (!yearData) return { error: 'Няма текуща учебна година' }
  const mm = String(month).padStart(2, '0')
  const first = `${m.year}-${mm}-01`
  const last = new Date(Date.UTC(m.year, month, 0)).toISOString().slice(0, 10)
  const ids = m.members.map(x => x.id)
  const ifoIds = m.members.filter(x => x.ifo).map(x => x.id)
  const none = ['00000000-0000-0000-0000-000000000000']

  const [{ data: cal }, { data: scheds }, { data: ifoSlots }, { data: abs }] = await Promise.all([
    supabase.from('academic_calendar_days').select('date, is_school_day, term').gte('date', first).lte('date', last),
    supabase.from('class_schedules').select('id, term').eq('class_id', classId).eq('academic_year_id', yearData.id),
    supabase.from('teacher_ifo_slots').select('student_id, day, period, term').eq('academic_year_id', yearData.id).in('student_id', ifoIds.length ? ifoIds : none),
    supabase.from('student_absences').select('student_id, date_from, date_to, reason').in('student_id', ids.length ? ids : none).lte('date_from', last).gte('date_to', first),
  ])
  const schedIds = (scheds || []).map((s: any) => s.id)
  const { data: slots } = schedIds.length
    ? await supabase.from('schedule_slots').select('schedule_id, day, period').in('schedule_id', schedIds)
    : { data: [] as any[] }

  // седмичен брой часове: [срок][ден] → брой различни часове
  type Week = Record<number, Record<number, Set<number>>>
  const add = (w: Week, term: number, day: number, period: number) => { ((w[term] ||= {})[day] ||= new Set()).add(period) }
  const termOfSched = new Map((scheds || []).map((s: any) => [s.id, s.term || 1]))
  const classWeek: Week = {}
  ;(slots || []).forEach((s: any) => add(classWeek, termOfSched.get(s.schedule_id) || 1, s.day, s.period))
  const ifoWeek: Record<string, Week> = {}
  ;(ifoSlots || []).forEach((s: any) => add(ifoWeek[s.student_id] ||= {}, s.term || 1, s.day, s.period))

  const days = (cal || []).filter((d: any) => d.is_school_day).map((d: any) => ({
    date: String(d.date).slice(0, 10),
    dow: new Date(String(d.date).slice(0, 10) + 'T12:00:00Z').getUTCDay(),
    term: d.term || (month >= 2 && month <= 8 ? 2 : 1),
  }))
  const prev = (iso: string) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) }
  const label = (r: Set<string>) => r.has('family') && r.has('medical') ? 'Семейни и здравословни' : r.has('medical') ? 'Здравословни' : r.has('family') ? 'Семейни' : ''

  const byStudent: Record<string, IupSuggestion> = {}
  for (const st of m.members) {
    const from = st.inOn && st.inOn > first ? st.inOn : first
    const to = st.outOn ? prev(st.outOn) : st.leftOn ? prev(st.leftOn) : last
    const week = st.ifo ? (ifoWeek[st.id] || {}) : classWeek
    const myAbs = (abs || []).filter((a: any) => a.student_id === st.id)
    let planned = 0, missed = 0, missedDays = 0
    const reasons = new Set<string>()
    for (const d of days) {
      if (d.date < from || d.date > to) continue
      const h = week[d.term]?.[d.dow]?.size || 0
      planned += h
      const a = myAbs.find((x: any) => x.date_from <= d.date && x.date_to >= d.date)
      if (a && h > 0) { missed += h; missedDays++; reasons.add(a.reason) }
    }
    byStudent[st.id] = { planned, realized: Math.max(0, planned - missed), reason: label(reasons), missedDays }
  }
  return { byStudent, schoolDays: days.length }
}
