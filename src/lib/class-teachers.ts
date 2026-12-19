// Класните ръководители на паралелките — с „по образец“: ако класният е в дълъг отпуск и на негово място
// има назначен (запис в „Отсъствия и замествания“ с cover_type = 'contract' за деня), показва се назначеният
// („Иванова (по образец за Петрова)“) — той реално работи с родителите.
// Заместванията се четат със service-role (колегата може да няма право да ги чете), само на сървъра.
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'

const nm = (p: any) => `${p?.first_name || ''} ${p?.last_name || ''}`.trim()

export async function classTeacherNames(supabase: SupabaseClient, classIds: string[], yearId: string, day: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  if (!classIds.length || !yearId) return out
  const { data: cta } = await supabase.from('class_teacher_assignments').select('class_id, staff_id').in('class_id', classIds).eq('academic_year_id', yearId)
  const rows = ((cta || []) as any[]).filter(r => r.staff_id)
  if (!rows.length) return out
  const ids = Array.from(new Set(rows.map(r => r.staff_id as string)))
  let db: SupabaseClient = supabase
  try { db = createAdminClient() } catch {}
  const { data: subs } = await db.from('substitutions').select('absent_staff_id, substitute_staff_id')
    .in('absent_staff_id', ids).eq('cover_type', 'contract').lte('date_from', day).gte('date_to', day)
  const subOf: Record<string, string> = {}
  ;((subs || []) as any[]).forEach(s => { if (s.substitute_staff_id) subOf[s.absent_staff_id] = s.substitute_staff_id })
  const allIds = Array.from(new Set([...ids, ...Object.values(subOf)]))
  const { data: ppl } = await db.from('staff_profiles').select('id, first_name, last_name').in('id', allIds)
  const name: Record<string, string> = {}
  ;((ppl || []) as any[]).forEach(p => { name[p.id] = nm(p) })
  const by: Record<string, string[]> = {}
  rows.forEach(r => {
    const t = name[r.staff_id] || ''
    const s = subOf[r.staff_id]
    const label = s && name[s] ? `${name[s]} (по образец за ${t})` : t
    if (label) (by[r.class_id] ||= []).push(label)
  })
  Object.entries(by).forEach(([k, v]) => { out[k] = Array.from(new Set(v)).join(', ') })
  return out
}
