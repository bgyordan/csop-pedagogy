import type { SupabaseClient } from '@supabase/supabase-js'

// Кой може да пише в заместванията (същите роли като страницата /substitutions и изтриването)
export const SUBS_ROLES = ['admin', 'zdud', 'director', 'secretary']
// Ръководство (лекторски, прехвърляне на година и т.н.)
export const MGMT_ROLES = ['admin', 'zdud', 'director']

/**
 * Проверка на ролята в сървърно действие — не разчитаме само на менюто и RLS.
 * Връща текст на грешка (за { error }) или null, ако е позволено.
 */
export async function denyUnlessRole(supabase: SupabaseClient, roles: string[]): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'Не сте влезли'
  const { data: me } = await supabase.from('staff_profiles').select('role').eq('user_id', user.id).maybeSingle()
  if (!me || !roles.includes(me.role)) return 'Нямате права за това действие'
  return null
}
