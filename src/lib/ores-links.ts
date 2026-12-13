// Единственият линк на родителя за дете (student_links) — за показване, копиране и Viber.
// Без сървърни импорти: клиентът на Supabase се подава отвън.
import type { SupabaseClient } from '@supabase/supabase-js'

export const PUBLIC_BASE = process.env.NEXT_PUBLIC_PUBLIC_URL || 'https://is.csop-varna.bg'
export const parentUrl = (token: string) => `${PUBLIC_BASE}/room/${token}`

export type StudentLink = { token: string; revoked: boolean }

// Линковете на децата (липсващите се създават). null = SQL файлът 2026-12-13_ores_v2.sql още не е пуснат.
export async function getStudentLinks(supabase: SupabaseClient, studentIds: string[]): Promise<Record<string, StudentLink> | null> {
  if (!studentIds.length) return {}
  const { data, error } = await supabase.rpc('ensure_student_links', { p_students: studentIds })
  if (error) return null
  const out: Record<string, StudentLink> = {}
  ;((data || []) as any[]).forEach(r => { out[r.student_id] = { token: r.token, revoked: !!r.revoked_at } })
  return out
}

export const viberText = (firstName: string, url: string, to?: string | null) =>
  `Здравейте! Това е личният линк за онлайн стаята на ${firstName} в ЦСОП Варна${to ? ` (до ${to.split('-').reverse().join('.')})` : ''}: ${url} — с него влизате всеки път; моля, не го споделяйте с други родители.`
