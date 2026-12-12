'use server'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { minutesOf } from '@/lib/parent-workshops'

// „Работилници за родители“ — водещият записва сам проведените работилници.
// Месец с проверена (ОК) или изплатена декларация е заключен — промени само през деловодството.

const SQL_HINT = 'Пуснете SQL файла 2026-12-07_parent_workshops.sql'

async function me() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { supabase, id: null as string | null, yearId: null as string | null, yearStart: '', yearEnd: '' }
  const { data: p } = await supabase.from('staff_profiles').select('id').eq('user_id', user.id).maybeSingle()
  const { data: cy } = await supabase.from('academic_years').select('id, start_date, end_date').eq('is_current', true).maybeSingle()
  return { supabase, id: (p?.id as string) || null, yearId: (cy?.id as string) || null, yearStart: (cy as any)?.start_date || '', yearEnd: (cy as any)?.end_date || '' }
}

const monthOf = (iso: string) => {
  const [y, m] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${iso.slice(0, 7)}-01`, to: `${iso.slice(0, 7)}-${String(last).padStart(2, '0')}` }
}

async function monthLocked(supabase: any, staffId: string, iso: string) {
  const p = monthOf(iso)
  const { data } = await supabase.from('lecturer_checks').select('status, paid_at')
    .eq('staff_id', staffId).eq('kind', 'workshop').eq('period_from', p.from).eq('period_to', p.to).maybeSingle()
  return !!data && (data.status === 'ok' || !!data.paid_at)
}

export type WorkshopInput = { id?: string; date: string; timeFrom: string; timeTo: string; topic: string; parents: number }

export async function saveWorkshop(w: WorkshopInput) {
  const { supabase, id, yearId, yearStart, yearEnd } = await me()
  if (!id) return { error: 'Не сте влезли' }
  const { data: lead, error: lErr } = await supabase.from('parent_workshop_leaders').select('staff_id').eq('academic_year_id', yearId).eq('staff_id', id).maybeSingle()
  if (lErr) return { error: SQL_HINT }
  if (!lead) return { error: 'Не сте определен за водещ по заповедта за „Работилници за родители“ — обърнете се към ЗДУД' }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(w.date || '')) return { error: 'Изберете дата' }
  if ((yearStart && w.date < yearStart) || (yearEnd && w.date > yearEnd)) return { error: 'Датата е извън учебната година' }
  const a = minutesOf(w.timeFrom), b = minutesOf(w.timeTo)
  if (a === null || b === null) return { error: 'Попълнете часа „от“ и „до“' }
  if (b <= a) return { error: 'Часът „до“ трябва да е след „от“' }
  if (!w.topic?.trim()) return { error: 'Попълнете темата' }
  const parents = Math.max(0, Math.round(Number(w.parents) || 0))

  if (await monthLocked(supabase, id, w.date)) return { error: 'Декларацията за този месец вече е проверена — промени само през деловодството' }
  const row = { staff_id: id, academic_year_id: yearId, date: w.date, time_from: w.timeFrom.trim(), time_to: w.timeTo.trim(), topic: w.topic.trim(), parents, updated_at: new Date().toISOString() }
  // същия ден в застъпващо се време вече има работилница → двойно записване (часът ще се плати два пъти)
  {
    const { data: same } = await supabase.from('parent_workshops').select('id, time_from, time_to').eq('staff_id', id).eq('date', w.date)
    const clash = (same || []).find((x: any) => x.id !== w.id && x.time_from < row.time_to && row.time_from < x.time_to)
    if (clash) return { error: `На тази дата вече има записана работилница (${clash.time_from}–${clash.time_to}). Редактирайте нея вместо нова.` }
  }

  if (w.id) {
    const { data: cur } = await supabase.from('parent_workshops').select('staff_id, date').eq('id', w.id).maybeSingle()
    if (!cur || cur.staff_id !== id) return { error: 'Записът не е ваш' }
    if (await monthLocked(supabase, id, cur.date)) return { error: 'Декларацията за месеца вече е проверена — промени само през деловодството' }
    const { error } = await supabase.from('parent_workshops').update(row).eq('id', w.id)
    if (error) return { error: error.message }
  } else {
    const { error } = await supabase.from('parent_workshops').insert(row)
    if (error) return { error: /parent_workshops/.test(error.message) ? SQL_HINT : error.message }
  }
  revalidatePath('/my-workshops')
  return { ok: true }
}

export async function deleteWorkshop(workshopId: string) {
  const { supabase, id } = await me()
  if (!id) return { error: 'Не сте влезли' }
  const { data: cur } = await supabase.from('parent_workshops').select('staff_id, date').eq('id', workshopId).maybeSingle()
  if (!cur || cur.staff_id !== id) return { error: 'Записът не е ваш' }
  if (await monthLocked(supabase, id, cur.date)) return { error: 'Декларацията за месеца вече е проверена — промени само през деловодството' }
  const { error } = await supabase.from('parent_workshops').delete().eq('id', workshopId)
  if (error) return { error: error.message }
  revalidatePath('/my-workshops')
  return { ok: true }
}
