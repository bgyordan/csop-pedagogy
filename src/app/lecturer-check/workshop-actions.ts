'use server'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { WORKSHOP_DEFAULT_RATE, type Workshop } from '@/lib/parent-workshops'
import { orderText } from '@/lib/lecturer-orders'

// „Отчитане лекторски“ → „Работилници“: заповедта и водещите за годината, месечните отчети и отметките.

const MANAGERS = ['admin', 'zdud', 'director', 'secretary']
const SQL_HINT = 'Пуснете SQL файла 2026-12-07_parent_workshops.sql'

async function manager() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { supabase, ok: false }
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  return { supabase, ok: MANAGERS.includes(me?.role || ''), meId: me?.id as string | undefined }
}

export type WsSetup = { orderId: string | null; orderNumber: string; orderTitle: string; orderRef: string; rate: number; leaderIds: string[] }
export type WsLeaderRow = { staffId: string; name: string; position: string; items: Workshop[] }
export type WsCheck = { staffId: string; receivedAt: string | null; status: 'ok' | 'issue' | null; note: string | null; hoursAtCheck: number | null; paidAt: string | null }

export async function getWorkshopsMonth(from: string, to: string): Promise<{ error?: string; setup?: WsSetup; rows?: WsLeaderRow[]; checks?: WsCheck[]; staff?: { id: string; name: string; position: string }[]; yearName?: string }> {
  const { supabase, ok } = await manager()
  if (!ok) return { error: 'Нямате права' }
  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).maybeSingle()

  const { data: setup, error: sErr } = await supabase.from('parent_workshop_setup').select('order_id, rate, order:orders(id, number, title)').eq('academic_year_id', cy?.id).maybeSingle()
  if (sErr) return { error: SQL_HINT }
  const { data: leaders } = await supabase.from('parent_workshop_leaders').select('staff_id').eq('academic_year_id', cy?.id)
  const leaderIds = (leaders || []).map((l: any) => l.staff_id as string)

  const { data: staff } = await supabase.from('staff_profiles').select('id, first_name, last_name, position, is_active').order('first_name')
  const people = (staff || []).filter((s: any) => s.is_active !== false || leaderIds.includes(s.id))
    .map((s: any) => ({ id: s.id as string, name: `${s.first_name} ${s.last_name}`, position: s.position || '' }))
  const byId = Object.fromEntries(people.map(s => [s.id, s]))

  const { data: ws } = await supabase.from('parent_workshops').select('id, staff_id, date, time_from, time_to, topic, parents')
    .gte('date', from).lte('date', to).order('date').order('time_from')
  const items: Record<string, Workshop[]> = {}
  ;(ws || []).forEach((w: any) => (items[w.staff_id] ||= []).push({ id: w.id, staffId: w.staff_id, date: w.date, timeFrom: w.time_from, timeTo: w.time_to, topic: w.topic, parents: w.parents || 0 }))

  // водещите + всеки, който има записи за месеца (напр. махнат по-късно от списъка)
  const ids = Array.from(new Set([...leaderIds, ...Object.keys(items)]))
  const rows: WsLeaderRow[] = ids.map(id => ({ staffId: id, name: byId[id]?.name || '—', position: byId[id]?.position || '', items: items[id] || [] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'bg'))

  const { data: ch } = await supabase.from('lecturer_checks').select('staff_id, received_at, status, note, hours_at_check, paid_at')
    .eq('kind', 'workshop').eq('period_from', from).eq('period_to', to)
  const checks: WsCheck[] = (ch || []).map((c: any) => ({ staffId: c.staff_id, receivedAt: c.received_at, status: c.status, note: c.note, hoursAtCheck: c.hours_at_check === null ? null : Number(c.hours_at_check), paidAt: c.paid_at }))

  const o: any = (setup as any)?.order
  return {
    yearName: cy?.name || '',
    setup: {
      orderId: (setup as any)?.order_id || null, orderNumber: o?.number || '', orderTitle: o?.title || '',
      orderRef: o ? orderText({ id: o.id, number: o.number || '', title: o.title || '' }) : 'Заповед № …………………',
      rate: Number((setup as any)?.rate) || WORKSHOP_DEFAULT_RATE, leaderIds,
    },
    rows, checks, staff: people,
  }
}

/** Заповедта (от регистъра), ставката и водещите за текущата учебна година */
export async function saveWorkshopSetup(p: { orderId: string | null; rate: number; leaderIds: string[] }) {
  const { supabase, ok, meId } = await manager()
  if (!ok) return { error: 'Нямате права' }
  const rate = Math.round(Number(p.rate) * 100) / 100
  if (!(rate > 0)) return { error: 'Невалидна ставка' }
  const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).maybeSingle()
  if (!cy) return { error: 'Няма текуща учебна година' }

  const { error: e1 } = await supabase.from('parent_workshop_setup').upsert(
    { academic_year_id: cy.id, order_id: p.orderId, rate, updated_at: new Date().toISOString(), updated_by: meId || null },
    { onConflict: 'academic_year_id' })
  if (e1) return { error: /parent_workshop/.test(e1.message) ? SQL_HINT : e1.message }

  const want = Array.from(new Set(p.leaderIds.filter(Boolean)))
  const { data: cur } = await supabase.from('parent_workshop_leaders').select('staff_id').eq('academic_year_id', cy.id)
  const have = (cur || []).map((r: any) => r.staff_id as string)
  const gone = have.filter(id => !want.includes(id))
  const add = want.filter(id => !have.includes(id))
  if (gone.length) {
    const { error } = await supabase.from('parent_workshop_leaders').delete().eq('academic_year_id', cy.id).in('staff_id', gone)
    if (error) return { error: error.message }
  }
  if (add.length) {
    const { error } = await supabase.from('parent_workshop_leaders').insert(add.map(staff_id => ({ academic_year_id: cy.id, staff_id })))
    if (error) return { error: error.message }
  }
  revalidatePath('/lecturer-check')
  revalidatePath('/my-workshops')
  return { ok: true }
}
