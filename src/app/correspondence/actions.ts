'use server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import { deleteSubstitution, saveLeavePeriods, saveKtParts } from '../substitutions/actions'

// Входяща кореспонденция ↔ отсъствие: молбата за отпуск създава отсъствие в „Отсъствия и замествания“.
//  • от 08.12.2026: ключ substitutions.correspondence_id (SQL файл 2026-12-08_substitutions_correspondence_link.sql);
//  • стари записи без ключ: служител + датата на молбата — САМО ако този документ е единственият входящ
//    на служителя за деня (иначе не знаем чие е отсъствието и не пипаме нищо).
const SEL = 'id, date_from, date_to, substitution_order_id, manual_order_number, substitute:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name), absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name)'

async function linkedAbsences(supabase: any, c: { id: string; staff_id: string; date: string }): Promise<any[]> {
  const byKey = await supabase.from('substitutions').select(SEL).eq('correspondence_id', c.id).order('date_from')
  if (!byKey.error && byKey.data?.length) return byKey.data
  const { count } = await supabase.from('correspondence').select('id', { count: 'exact', head: true })
    .eq('direction', 'incoming').eq('staff_id', c.staff_id).eq('date', c.date)
  if ((count || 0) !== 1) return []
  let q = supabase.from('substitutions').select(SEL).eq('absent_staff_id', c.staff_id).eq('leave_order_date', c.date)
  if (!byKey.error) q = q.is('correspondence_id', null)   // вързаните към друг документ — не са наши
  const { data } = await q.order('date_from')
  return data || []
}

export type LeaveLink = {
  id: string; from: string; to: string
  locked: boolean          // има издадена заповед или разпределение по дни → периодът се сменя в „Отсъствия и замествания“
  lockReason: string
  substituteName: string | null
}

async function whoAmI() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { supabase, role: '' }
  const { data: me } = await supabase.from('staff_profiles').select('role').eq('user_id', user.id).single()
  return { supabase, role: (me?.role as string) || '' }
}

/** Отсъствията (и заповедта за отпуск), свързани с входящ документ */
export async function getLeaveLinks(correspondenceId: string): Promise<{ absences: LeaveLink[]; leaveOrder: { id: string; number: string } | null; absentName: string }> {
  const { supabase } = await whoAmI()
  const empty = { absences: [], leaveOrder: null, absentName: '' }
  const { data: c } = await supabase.from('correspondence').select('id, number, date, staff_id, direction').eq('id', correspondenceId).maybeSingle()
  if (!c || !c.staff_id || c.direction !== 'incoming') return empty
  const subs = await linkedAbsences(supabase, c as any)
  const ids = (subs || []).map((s: any) => s.id)
  const { data: asg } = ids.length
    ? await supabase.from('substitution_assignments').select('substitution_id').in('substitution_id', ids)
    : { data: [] as any[] }
  const withAsg = new Set((asg || []).map((a: any) => a.substitution_id))
  const absences: LeaveLink[] = (subs || []).map((s: any) => {
    const order = !!s.substitution_order_id || !!s.manual_order_number
    const split = withAsg.has(s.id)
    return {
      id: s.id, from: s.date_from, to: s.date_to, locked: order || split,
      lockReason: order ? 'има издадена заповед за заместване — промяната става с нова заповед' : split ? 'заместването е разпределено по дни — периодът се сменя в „Отсъствия и замествания“' : '',
      substituteName: s.substitute ? `${s.substitute.first_name} ${s.substitute.last_name}` : null,
    }
  })
  const a0: any = (subs || [])[0]?.absent
  const { data: o } = await supabase.from('orders').select('id, number').ilike('description', `Издадена въз основа на Вх. ${c.number}%`).limit(1)
  return { absences, leaveOrder: (o || [])[0] || null, absentName: a0 ? `${a0.first_name} ${a0.last_name}` : '' }
}

/**
 * Редакция на молба: окончателният списък с периоди (със `id` — съществуващ, без — нов период).
 * Махнат период → отсъствието му се изтрива; нов → нов ред към същото заявление (leave_group), с данните на период 1.
 * Заключено отсъствие (издадена заповед / разпределение по дни) не се променя; тогава не се добавят и не се махат периоди.
 * Сменена дата на документа → и датата на молбата в отсъствията (по нея се намират).
 */
export async function saveLeaveEdits(correspondenceId: string, newDocDate: string, periods: { id?: string; from: string; to: string }[]) {
  const { supabase, role } = await whoAmI()
  if (!['admin', 'zdud', 'director', 'secretary'].includes(role)) return { error: 'Нямате права' }
  const { data: c } = await supabase.from('correspondence').select('id, date, staff_id').eq('id', correspondenceId).maybeSingle()
  if (!c || !c.staff_id) return { error: 'Документът не е намерен' }
  const links = await getLeaveLinks(correspondenceId)
  if (!links.absences.length) return { ok: true }
  const d = (x: string) => x.split('-').reverse().join('.')

  for (const p of periods) {
    if (!p.from || !p.to || p.from > p.to) return { error: 'Попълнете от – до на всеки период („до“ не може да е преди „от“)' }
    if (p.id && !links.absences.some(a => a.id === p.id)) return { error: 'Отсъствието не е намерено — обновете страницата' }
  }
  const sorted = [...periods].sort((a, b) => a.from.localeCompare(b.from))
  for (let i = 1; i < sorted.length; i++) if (sorted[i].from <= sorted[i - 1].to) return { error: 'Периодите се застъпват' }

  const keepIds = new Set(periods.filter(p => p.id).map(p => p.id!))
  const removed = links.absences.filter(a => !keepIds.has(a.id))
  const added = periods.filter(p => !p.id)
  const moved = periods.filter(p => { const a = links.absences.find(x => x.id === p.id); return a && (a.from !== p.from || a.to !== p.to) })
  const locked = links.absences.filter(a => a.locked)
  if (locked.length && (removed.length || added.length)) return { error: `Периоди не се добавят и не се махат оттук: ${locked[0].lockReason}` }
  for (const p of moved) {
    const a = links.absences.find(x => x.id === p.id)!
    if (a.locked) return { error: `Периодът ${d(a.from)} – ${d(a.to)} не може да се смени оттук: ${a.lockReason}` }
  }
  if (!periods.some(p => p.id)) return { error: 'Оставете поне един от досегашните периоди (новите се добавят към него)' }

  if (removed.length || added.length || moved.length) {
    // застъпване с други отсъствия на същия служител (извън тази молба)
    const mine = new Set(links.absences.map(a => a.id))
    const { data: others } = await supabase.from('substitutions').select('id, date_from, date_to').eq('absent_staff_id', c.staff_id)
    for (const p of periods) {
      const o = (others || []).find((x: any) => !mine.has(x.id) && x.date_from <= p.to && x.date_to >= p.from)
      if (o) return { error: `Вече има отсъствие ${d(o.date_from)} – ${d(o.date_to)}, което се застъпва с периода ${d(p.from)} – ${d(p.to)}` }
    }
    // 1) махнатите периоди
    for (const a of removed) {
      const res: any = await deleteSubstitution(a.id)
      if (res?.error) return { error: 'Периодът не се изтри: ' + res.error }
    }
    // 2) период 1 (най-ранният останал) — новите дати; 3) останалите + новите — към него
    const existing = sorted.filter(p => p.id)
    const main = existing[0]
    const { error: mErr } = await supabase.from('substitutions').update({ date_from: main.from, date_to: main.to }).eq('id', main.id!)
    if (mErr) return { error: 'Отсъствието не се промени: ' + mErr.message }
    // части „по друг член от КТ“ — да останат в новите граници на периода
    for (const p of moved) await clampKtParts(supabase, p.id!, p.from, p.to)
    const extra = sorted.filter(p => p !== main).map(p => ({ id: p.id, from: p.from, to: p.to }))
    if (extra.length || links.absences.length > 1) {
      const res: any = await saveLeavePeriods(main.id!, extra)
      if (res?.error) return { error: res.error }
    }
  }
  // всички отсъствия на молбата (вкл. новите периоди) → ключът към нея и (при сменена дата) датата на молбата
  const finalIds = new Set<string>(periods.filter(p => p.id).map(p => p.id!))
  const mainId = periods.find(p => p.id)?.id
  if (mainId) {
    const g: any = await supabase.from('substitutions').select('leave_group').eq('id', mainId).maybeSingle()
    if (g.data?.leave_group) {
      const { data: sib } = await supabase.from('substitutions').select('id').eq('leave_group', g.data.leave_group)
      ;(sib || []).forEach((x: any) => finalIds.add(x.id))
    }
  }
  const ids = Array.from(finalIds)
  if (ids.length) {
    await supabase.from('substitutions').update({ correspondence_id: correspondenceId }).in('id', ids)   // преди SQL — тихо нищо
    if (newDocDate && newDocDate !== c.date) await supabase.from('substitutions').update({ leave_order_date: newDocDate }).in('id', ids)
  }
  revalidatePath('/correspondence')
  revalidatePath('/substitutions')
  return { ok: true }
}

/** Частите „по друг член“ на отсъствието — изрязани до новия период (изцяло извън него — махат се) */
async function clampKtParts(supabase: any, substitutionId: string, from: string, to: string) {
  const { data, error } = await supabase.from('substitution_kt_parts').select('date_from, date_to, kt_article').eq('substitution_id', substitutionId)
  if (error || !data?.length) return
  const next = data
    .filter((p: any) => p.date_to >= from && p.date_from <= to)
    .map((p: any) => ({ from: p.date_from < from ? from : p.date_from, to: p.date_to > to ? to : p.date_to, kt: p.kt_article }))
  const same = next.length === data.length && next.every((p: any, i: number) => p.from === data[i].date_from && p.to === data[i].date_to)
  if (!same) await saveKtParts(substitutionId, next)
}

/**
 * Обратната посока: периодът на отсъствие от молба е сменен в „Отсъствия и замествания“ →
 * текстът в забележката на молбата следва (същият формат като при входирането).
 * Молбата се намира по ключа correspondence_id, а за стари записи — по служител + дата, само ако е единствена.
 * Връща note, ако старият период не е намерен в текста (пипан на ръка).
 */
export async function syncLeaveNote(substitutionId: string, oldList: { from: string; to: string }[], newList: { from: string; to: string }[]): Promise<{ note?: string }> {
  const { supabase, role } = await whoAmI()
  if (!['admin', 'zdud', 'director', 'secretary'].includes(role)) return {}
  const d = (x: string) => x.split('-').reverse().join('.')
  const lbl = (xs: { from: string; to: string }[]) => [...xs].sort((a, b) => a.from.localeCompare(b.from)).map(p => p.from === p.to ? d(p.from) : `${d(p.from)}–${d(p.to)}`).join(', ')
  const oldL = lbl(oldList), newL = lbl(newList)
  if (oldL === newL) return {}
  const { data: s, error } = await supabase.from('substitutions').select('absent_staff_id, leave_order_date, correspondence_id').eq('id', substitutionId).maybeSingle()
  let corrId: string | null = error ? null : (s as any)?.correspondence_id || null
  if (!corrId) {
    const { data: s2 } = await supabase.from('substitutions').select('absent_staff_id, leave_order_date').eq('id', substitutionId).maybeSingle()
    if (!s2?.leave_order_date) return {}
    const { data: docs } = await supabase.from('correspondence').select('id').eq('direction', 'incoming').eq('staff_id', s2.absent_staff_id).eq('date', s2.leave_order_date)
    if ((docs || []).length !== 1) return {}
    corrId = docs![0].id
  }
  const { data: c } = await supabase.from('correspondence').select('id, number, description').eq('id', corrId).maybeSingle()
  if (!c) return {}
  const desc: string = c.description || ''
  if (!desc.includes(oldL)) return { note: `Текстът в забележката на молба вх. № ${c.number} не се обнови сам (пипан е на ръка) — поправете го там.` }
  await supabase.from('correspondence').update({ description: desc.replace(oldL, newL) }).eq('id', c.id)
  revalidatePath('/correspondence')
  return {}
}

/** Изтриване на кореспонденция — админ и деловодство. Отсъствията към молбата (без издадена заповед) — също. */
export async function deleteCorrespondence(id: string): Promise<{ error?: string; note?: string }> {
  const { role } = await whoAmI()
  if (!['admin', 'secretary'].includes(role)) return { error: 'Нямате права да триете кореспонденция' }
  const links = await getLeaveLinks(id)
  const notes: string[] = []
  for (const a of links.absences) {
    if (a.locked && a.lockReason.startsWith('има издадена')) { notes.push(`Отсъствието ${a.from.split('-').reverse().join('.')} – ${a.to.split('-').reverse().join('.')} остава (има издадена заповед).`); continue }
    const res: any = await deleteSubstitution(a.id)
    if (res?.error) return { error: 'Отсъствието не се изтри: ' + res.error }
    if (res?.orderNote) notes.push(res.orderNote)
  }
  if (links.leaveOrder) notes.push(`Заповедта за отпуск № ${links.leaveOrder.number} остава в „Заповеди“ — изтрийте я там, ако трябва.`)
  const db = createAdminClient()
  const { error } = await db.from('correspondence').delete().eq('id', id)
  if (error) return { error: 'Грешка при изтриване: ' + error.message }
  revalidatePath('/correspondence')
  revalidatePath('/substitutions')
  return { note: notes.join(' ') }
}
