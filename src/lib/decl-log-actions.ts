'use server'
import { createClient } from '@/lib/supabase/server'

// Дневник на генерираните декларации за лекторски (lecturer_decl_log) — за обратната връзка в „Отчитане лекторски“:
// кой колега кога е генерирал и с колко часа. Записът е „тих“ — грешка (напр. преди SQL файла) не спира изтеглянето.

export type DeclHours = { np?: number; budget?: number; over?: number; ifo?: number; workshop?: number }
const MANAGERS = ['admin', 'zdud', 'director', 'secretary']
const round2 = (n: number) => Math.round(n * 100) / 100

/** Записва генерирана декларация. staffId — чия е (по подразбиране моя); за чужда — само управата/деловодството. */
export async function logDeclGenerated(p: { staffId?: string; from: string; to: string; hours: DeclHours }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!me) return { error: 'Няма профил' }
  const staffId = p.staffId || me.id
  if (staffId !== me.id && !MANAGERS.includes(me.role)) return { error: 'Нямате права' }
  const hours: DeclHours = {}
  ;(Object.entries(p.hours) as [keyof DeclHours, number | undefined][]).forEach(([k, v]) => { if (v && v > 0) hours[k] = round2(v) })
  const total = round2(Object.values(hours).reduce((a, v) => a + (v || 0), 0))
  if (total <= 0) return { success: true }
  const { error } = await supabase.from('lecturer_decl_log').insert({
    staff_id: staffId, period_from: p.from, period_to: p.to, hours, total_hours: total, generated_by: me.id,
  })
  if (error) return { error: /lecturer_decl_log/.test(error.message) ? 'Пуснете SQL файла 2026-12-10_lecturer_decl_log.sql' : error.message }
  return { success: true }
}
