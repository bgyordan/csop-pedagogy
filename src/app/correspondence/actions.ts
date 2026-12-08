'use server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import { deleteSubstitution } from '../substitutions/actions'

// Входяща кореспонденция ↔ отсъствие: молбата за отпуск създава отсъствие в „Отсъствия и замествания“,
// но двете не са вързани с ключ — отсъствието се намира по служителя и датата на молбата
// (substitutions.absent_staff_id = correspondence.staff_id и leave_order_date = correspondence.date).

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
  const { data: subs } = await supabase.from('substitutions')
    .select('id, date_from, date_to, substitution_order_id, manual_order_number, substitute:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name), absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name)')
    .eq('absent_staff_id', c.staff_id).eq('leave_order_date', c.date).order('date_from')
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

/** Редакция на молба: нови дати на отсъствията (само незаключените) и нова дата на документа → връзката се пази */
export async function saveLeaveEdits(correspondenceId: string, newDocDate: string, changes: { id: string; from: string; to: string }[]) {
  const { supabase, role } = await whoAmI()
  if (!['admin', 'zdud', 'director', 'secretary'].includes(role)) return { error: 'Нямате права' }
  const { data: c } = await supabase.from('correspondence').select('id, date, staff_id').eq('id', correspondenceId).maybeSingle()
  if (!c || !c.staff_id) return { error: 'Документът не е намерен' }
  const links = await getLeaveLinks(correspondenceId)
  for (const ch of changes) {
    const l = links.absences.find(a => a.id === ch.id)
    if (!l) return { error: 'Отсъствието не е намерено — обновете страницата' }
    if (l.from === ch.from && l.to === ch.to) continue
    if (l.locked) return { error: `Периодът ${l.from} – ${l.to} не може да се смени оттук: ${l.lockReason}` }
    if (!ch.from || !ch.to || ch.from > ch.to) return { error: 'Невалиден период (от – до)' }
    // да не се застъпва с друго отсъствие на същия служител
    const { data: other } = await supabase.from('substitutions').select('date_from, date_to')
      .eq('absent_staff_id', c.staff_id).neq('id', ch.id).lte('date_from', ch.to).gte('date_to', ch.from)
    if ((other || []).length) {
      const o: any = other![0]
      return { error: `За този служител вече има отсъствие ${o.date_from.split('-').reverse().join('.')} – ${o.date_to.split('-').reverse().join('.')}, което се застъпва с новия период` }
    }
    const { error } = await supabase.from('substitutions').update({ date_from: ch.from, date_to: ch.to }).eq('id', ch.id)
    if (error) return { error: 'Отсъствието не се промени: ' + error.message }
  }
  // сменена дата на документа → и датата на молбата в отсъствията (по нея се намират)
  if (newDocDate && newDocDate !== c.date && links.absences.length) {
    await supabase.from('substitutions').update({ leave_order_date: newDocDate }).in('id', links.absences.map(a => a.id))
  }
  revalidatePath('/correspondence')
  revalidatePath('/substitutions')
  return { ok: true }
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
