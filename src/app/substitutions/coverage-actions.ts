'use server'
// „Знам“ на ред от картата „Непокрито от дата“ — потвърждение, че случаят е известен и е съзнателно така.
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

const NEED_SQL = 'Пуснете SQL файла 2026-12-11_coverage_ack.sql'

async function manager() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' as const }
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!['admin', 'zdud', 'director'].includes(me?.role || '')) return { error: 'Нямате права' as const }
  return { supabase, meId: me!.id as string }
}

export async function ackCoverage(key: string, note: string) {
  const m = await manager(); if ('error' in m) return m
  const { error } = await m.supabase.from('coverage_acks')
    .upsert({ key, note: note.trim() || null, acked_by: m.meId, acked_at: new Date().toISOString() })
  if (error) return { error: /coverage_acks/.test(error.message) ? NEED_SQL : error.message }
  revalidatePath('/substitutions')
  return { ok: true as const }
}

export async function unackCoverage(key: string) {
  const m = await manager(); if ('error' in m) return m
  const { error } = await m.supabase.from('coverage_acks').delete().eq('key', key)
  if (error) return { error: error.message }
  revalidatePath('/substitutions')
  return { ok: true as const }
}
