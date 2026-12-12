// Кой може да отвори досието на дете / страницата на паралелка по линк.
// Принцип: всеки вижда своите деца. Ръководството, деловодството и координаторите — всички.
// Работи с детето (ЕПЛР екип, терапия, класен, часове в паралелката, ИФО, ЦОУД, „по образец“) — да.
// Който днес замества колега — временно да (заместникът трябва да може да погледне децата).
import type { SupabaseClient } from '@supabase/supabase-js'
import { todaySofia } from '@/lib/ores'
import { actingFor } from '@/lib/acting'
import { myClassIds } from '@/lib/class-rooms'

type Me = { id: string; role?: string | null; is_coordinator?: boolean | null } | null | undefined
const ALL = ['admin', 'zdud', 'director', 'secretary']

async function substitutesToday(supabase: SupabaseClient, meId: string) {
  const t = todaySofia()
  const [{ data: a }, { data: b }] = await Promise.all([
    supabase.from('substitutions').select('id').eq('substitute_staff_id', meId).lte('date_from', t).gte('date_to', t).limit(1),
    supabase.from('substitution_assignments').select('id').eq('substitute_staff_id', meId).lte('date_from', t).gte('date_to', t).limit(1),
  ])
  return !!(a?.length || b?.length)
}

export async function canOpenChild(supabase: SupabaseClient, me: Me, studentId: string): Promise<boolean> {
  if (!me) return false
  if (ALL.includes(me.role || '') || me.is_coordinator) return true
  if (me.role === 'support') return false
  const { data, error } = await supabase.rpc('works_with_student', { p_student: studentId })
  if (error) return true            // без функцията в базата — както досега (не заключваме хората навън)
  if (data === true) return true
  return substitutesToday(supabase, me.id)
}

export async function canOpenClass(supabase: SupabaseClient, me: Me, classId: string, yearId: string | null | undefined): Promise<boolean> {
  if (!me) return false
  if (ALL.includes(me.role || '') || me.is_coordinator) return true
  if (me.role === 'support') return false
  if (yearId) {
    const mine = await myClassIds(supabase, me.id, yearId, (await actingFor(me.id)).ids)
    if (mine.has(classId)) return true
  }
  return substitutesToday(supabase, me.id)
}
