'use server'
import { createClient } from '@/lib/supabase/server'
import { computeIupMembers, iupKey, IupMember } from '@/lib/iup-members'
import { iupReader } from '@/lib/iup-reader'
import { IUP_ACK_KIND, iupAckRef } from '@/lib/iup-period'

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
      .eq('staff_id', me.id).eq('class_id', classId).eq('academic_year_id', yearData.id).maybeSingle()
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
