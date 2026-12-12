'use server'
// НП „Без свободен час“ — лимит, подадени в МОН дни, проверка на декларациите (за избора по подразбиране).
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

const MGMT = ['admin', 'zdud', 'director']
async function manager() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' as const }
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!MGMT.includes(me?.role || '')) return { error: 'Нямате права' as const }
  return { supabase, meId: me!.id as string }
}
const NEED_SQL = 'Пуснете SQL файла 2026-12-11_mon_np_limit.sql'

export type MonNpState = {
  ready: boolean                       // има ли таблиците
  limit: number | null                 // лимит в евро (с осигуровките)
  from: string | null; to: string | null
  used: number                         // подадено в периода (сума + осигуровки)
  batches: { at: string; total: number; days: number }[]   // последните подавания
}

export async function getMonNpState(): Promise<MonNpState | { error: string }> {
  const m = await manager()
  if ('error' in m) return { error: m.error! }
  const { supabase } = m
  const { data: st, error } = await supabase.from('mon_np_settings').select('limit_eur, period_from, period_to').eq('id', 1).maybeSingle()
  if (error) return { ready: false, limit: null, from: null, to: null, used: 0, batches: [] }
  const from = st?.period_from || null, to = st?.period_to || null
  let q = supabase.from('mon_np_submitted').select('amount, insurance, batch_at, day')
  if (from) q = q.gte('day', from)
  if (to) q = q.lte('day', to)
  const { data: rows } = await q
  let used = 0
  const byBatch: Record<string, { total: number; days: number }> = {}
  ;(rows || []).forEach((r: any) => {
    const v = Number(r.amount) + Number(r.insurance)
    used += v
    const b = (byBatch[r.batch_at] ||= { total: 0, days: 0 }); b.total += v; b.days++
  })
  const batches = Object.entries(byBatch).map(([at, b]) => ({ at, total: Math.round(b.total * 100) / 100, days: b.days }))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
  return { ready: true, limit: st?.limit_eur != null ? Number(st.limit_eur) : null, from, to, used: Math.round(used * 100) / 100, batches }
}

export async function saveMonNpSettings(v: { limit: number | null; from: string | null; to: string | null }) {
  const m = await manager()
  if ('error' in m) return { error: m.error }
  if (v.limit != null && (!Number.isFinite(v.limit) || v.limit < 0)) return { error: 'Въведете лимит в евро, напр. 3500' }
  if (v.from && v.to && v.to < v.from) return { error: '„До“ е преди „от“' }
  const { error } = await m.supabase.from('mon_np_settings').upsert({
    id: 1, limit_eur: v.limit, period_from: v.from || null, period_to: v.to || null, updated_at: new Date().toISOString(), updated_by: m.meId,
  })
  if (error) return { error: /mon_np_settings/.test(error.message) ? NEED_SQL : error.message }
  revalidatePath('/mon-export')
  return { success: true }
}

// Отбелязва дните като подадени в МОН (едно подаване = един batch_at). Повторно подаден ден се прескача.
export async function markMonSubmitted(items: { subId: string; staffId: string; days: { iso: string; hours: number; amount: number; insurance: number }[] }[]) {
  const m = await manager()
  if ('error' in m) return { error: m.error }
  const at = new Date().toISOString()
  const rows = items.flatMap(it => it.days.map(d => ({
    substitution_id: it.subId, staff_id: it.staffId, day: d.iso, hours: d.hours, amount: d.amount, insurance: d.insurance, batch_at: at, batch_by: m.meId,
  })))
  if (!rows.length) return { error: 'Няма избрани записи' }
  const { error } = await m.supabase.from('mon_np_submitted').upsert(rows, { onConflict: 'substitution_id,staff_id,day', ignoreDuplicates: true })
  if (error) return { error: /mon_np_submitted/.test(error.message) ? NEED_SQL : error.message }
  revalidatePath('/mon-export')
  return { success: true, days: rows.length }
}

// Отменя едно подаване (напр. файлът не е качен) — дните пак стават свободни
export async function undoMonBatch(at: string) {
  const m = await manager()
  if ('error' in m) return { error: m.error }
  const { error } = await m.supabase.from('mon_np_submitted').delete().eq('batch_at', at)
  if (error) return { error: error.message }
  revalidatePath('/mon-export')
  return { success: true }
}

// Получени ли са декларациите по НП на колегите за периода (Марина): получена/ok/изплатена, без „несъответствие“
export async function getNpCheckStatus(first: string, last: string, staffIds: string[]): Promise<Record<string, 'ok' | 'issue' | 'none'>> {
  const m = await manager()
  if ('error' in m || !staffIds.length) return {}
  const { data } = await m.supabase.from('lecturer_checks').select('staff_id, status, paid_at, received_at, period_from, period_to')
    .eq('kind', 'sub_np').in('staff_id', staffIds).lte('period_from', last).gte('period_to', first)
  // по МЕСЕЦ: декларацията за декември не важи за януари → ключ „служител|ГГГГ-ММ“
  const out: Record<string, 'ok' | 'issue' | 'none'> = {}
  ;(data || []).forEach((c: any) => {
    // „Отчитане“ вече има само „получена“ → получената декларация се брои за готова
    const s = c.status === 'issue' ? 'issue' : (c.status === 'ok' || c.paid_at || c.received_at) ? 'ok' : 'none'
    for (let m = String(c.period_from).slice(0, 7); m <= String(c.period_to).slice(0, 7);) {
      const k = `${c.staff_id}|${m}`
      const prev = out[k]
      out[k] = prev === 'issue' || s === 'issue' ? 'issue' : prev === 'none' || s === 'none' ? 'none' : 'ok'
      const [y, mm] = m.split('-').map(Number)
      m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`
    }
  })
  return out
}
