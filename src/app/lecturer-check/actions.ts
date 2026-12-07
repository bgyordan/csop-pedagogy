'use server'
import { createClient } from '@/lib/supabase/server'
import { getLecturerOverview, getReviewDetail } from '../lecturer-review/actions'
import { getMonthlyDeclarationFor } from '../substitutions/actions'
import { loadLecturerOrders, orderText } from '@/lib/lecturer-orders'
import { loadLecturerRates, effectiveRates } from '@/lib/lecturer-rates'

// „Отчитане лекторски“ — контролният лист по хартиените декларации.
// Самата декларация е на хартия; тук се пазят само отметките: получена → ОК / несъответствие → изплатена.

export type CheckKind = 'over' | 'sub_budget' | 'sub_np' | 'workshop'
export type Check = {
  staffId: string; kind: CheckKind; from: string; to: string
  receivedAt: string | null; status: 'ok' | 'issue' | null; note: string | null
  hoursAtCheck: number | null; paidAt: string | null
}
export type CheckRow = {
  staffId: string; name: string; position: string
  overPlanned: number; overDeclared: number; subBudget: number; subNp: number
}

const MANAGERS = ['admin', 'zdud', 'director', 'secretary']

async function manager() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { supabase, me: null, error: 'Не сте влезли' }
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!MANAGERS.includes(me?.role || '')) return { supabase, me: null, error: 'Нямате права' }
  return { supabase, me, error: '' }
}

// Месецът: заместване = този месец; над норматив = периодът, който СВЪРШВА с този месец (окт. → септ.–окт.), за септември — няма
export async function getCheckMonth(month: { from: string; to: string }, over: { from: string; to: string } | null) {
  const { supabase, error } = await manager()
  if (error) return { error }

  const subRes: any = await getLecturerOverview(month.from, month.to)
  if (subRes.error) return { error: subRes.error }
  const overRes: any = !over ? { data: [] }
    : (over.from === month.from && over.to === month.to) ? subRes
    : await getLecturerOverview(over.from, over.to)
  if (overRes.error) return { error: overRes.error }

  const rows: Record<string, CheckRow> = {}
  const row = (r: any) => (rows[r.staffId] = rows[r.staffId] || { staffId: r.staffId, name: r.name, position: r.position, overPlanned: 0, overDeclared: 0, subBudget: 0, subNp: 0 })
  ;(subRes.data || []).forEach((r: any) => { if (r.np + r.budget > 0) { const x = row(r); x.subBudget = r.budget; x.subNp = r.np } })
  if (over) (overRes.data || []).forEach((r: any) => { if (r.planned + r.declared > 0) { const x = row(r); x.overPlanned = r.planned; x.overDeclared = r.declared } })

  const periods = [month, ...(over ? [over] : [])]
  const { data: ch, error: chErr } = await supabase.from('lecturer_checks')
    .select('staff_id, kind, period_from, period_to, received_at, status, note, hours_at_check, paid_at')
    .or(periods.map(p => `and(period_from.eq.${p.from},period_to.eq.${p.to})`).join(','))
  if (chErr) return { error: /lecturer_checks/.test(chErr.message) ? 'Пуснете SQL файла 2026-10-10_lecturer_checks.sql' : chErr.message }
  const checks: Check[] = (ch || []).map((c: any) => ({
    staffId: c.staff_id, kind: c.kind, from: c.period_from, to: c.period_to,
    receivedAt: c.received_at, status: c.status, note: c.note,
    hoursAtCheck: c.hours_at_check === null ? null : Number(c.hours_at_check), paidAt: c.paid_at,
  }))

  return { data: Object.values(rows).sort((a, b) => a.name.localeCompare(b.name, 'bg')), checks }
}

// Редовете на клетката — същите като в хартиената декларация
export type DetailLine = { date: string; orderRef?: string; cls: string; subject: string; hours: number; absent?: string; mark?: 'declared' | 'missing' | 'absent' }
export async function getCellDetail(staffId: string, kind: CheckKind, from: string, to: string): Promise<{ lines?: DetailLine[]; hasDecl?: boolean; error?: string }> {
  const { error } = await manager()
  if (error) return { error }

  if (kind !== 'over') {
    const r: any = await getMonthlyDeclarationFor(staffId, from, to)
    if (r.error) return { error: r.error }
    const lines = (r.data.rows as any[]).filter(x => x.bsch === (kind === 'sub_np'))
      .map(x => ({ date: x.date, orderRef: x.orderRef, cls: x.cls, subject: x.subject, hours: x.hours, absent: x.absentName }))
    return { lines }
  }

  // над норматив: по дати, като в декларацията (Образец 3) — декларирани / недекларирани / в отсъствие
  const d: any = await getReviewDetail(staffId, from, to)
  if (d.error) return { error: d.error }
  const hasDecl = (d.over as any[]).some(s => s.dates.some((x: any) => x.declared))
  const map: Record<string, DetailLine> = {}
  ;(d.over as any[]).forEach(s => s.dates.forEach((x: any) => {
    // още няма подадена декларация → редовете са графикът (не се задраскват); задраскват се само дните в отсъствие
    const mark = x.absent ? 'absent' : !hasDecl || x.declared ? 'declared' : 'missing'
    const key = `${x.date}|${s.holder}|${s.subject}|${mark}`
    const m = (map[key] = map[key] || { date: x.date.split('-').reverse().join('.'), cls: s.holder, subject: s.subject, hours: 0, mark })
    m.hours++
  }))
  const lines = Object.values(map).sort((a, b) => a.date.split('.').reverse().join('').localeCompare(b.date.split('.').reverse().join('')))
  return { lines, hasDecl }
}

// Отметка: received / ok / issue / paid / reset (изтрива реда — всичко отначало)
export async function setCheck(p: { staffId: string; kind: CheckKind; from: string; to: string; action: 'received' | 'ok' | 'issue' | 'paid' | 'unpaid' | 'reset'; note?: string; hours?: number }) {
  const { supabase, me, error } = await manager()
  if (error || !me) return { error: error || 'Нямате права' }
  const key = { staff_id: p.staffId, kind: p.kind, period_from: p.from, period_to: p.to }
  const now = new Date().toISOString()

  if (p.action === 'reset') {
    const { error: e } = await supabase.from('lecturer_checks').delete().match(key)
    return e ? { error: e.message } : { ok: true }
  }
  const { data: cur } = await supabase.from('lecturer_checks').select('received_at').match(key).maybeSingle()
  const patch: any = { ...key }
  if (!cur?.received_at) { patch.received_at = now; patch.received_by = me.id }
  if (p.action === 'ok' || p.action === 'issue') {
    patch.status = p.action; patch.note = p.action === 'issue' ? (p.note || '').trim() || null : null
    patch.hours_at_check = p.hours ?? null; patch.checked_at = now; patch.checked_by = me.id
  }
  if (p.action === 'paid') { patch.paid_at = now; patch.paid_by = me.id }
  if (p.action === 'unpaid') { patch.paid_at = null; patch.paid_by = null }
  const { error: e } = await supabase.from('lecturer_checks').upsert(patch, { onConflict: 'staff_id,kind,period_from,period_to' })
  if (e) return { error: /lecturer_checks/.test(e.message) ? 'Пуснете SQL файла 2026-10-10_lecturer_checks.sql' : e.message }
  return { ok: true }
}

// Данните за декларацията за заместване на колега(и) — за печат от „Отчитане лекторски“ (управа и деловодство)
export async function getSubDeclarations(staffIds: string[], from: string, to: string) {
  const { error } = await manager()
  if (error) return { error }
  const out: any[] = []
  for (const id of staffIds) {
    const r: any = await getMonthlyDeclarationFor(id, from, to)
    if (r?.data) out.push(r.data)
  }
  return { data: out }
}

/**
 * Преглед на декларацията за над норматив на колега (без да се подава) — същите данни, с които колегата я тегли:
 * ако вече е подал за периода — подадените дати; иначе графикът без дните в отпуск/болничен.
 */
export async function getOverDeclPreview(staffId: string, from: string, to: string) {
  const { supabase, error } = await manager()
  if (error) return { error }
  const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
  const { data: p } = await supabase.from('staff_profiles').select('first_name, last_name, position, role, therapy_role').eq('id', staffId).single()
  if (!p) return { error: 'Няма такъв служител' }

  const { data: slots } = await supabase.from('lecturer_slots')
    .select('id, day, period, holder_type, holder_label, date_from, date_to, subject:subjects(name)')
    .eq('staff_id', staffId).eq('academic_year_id', cy?.id)
  const { data: cal } = await supabase.from('academic_calendar_days')
    .select('date, day_of_week').gte('date', from).lte('date', to).eq('is_school_day', true)
  const { data: abs } = await supabase.from('substitutions').select('date_from, date_to')
    .eq('absent_staff_id', staffId).lte('date_from', to).gte('date_to', from)
  const isAbsent = (d: string) => (abs || []).some((a: any) => d >= a.date_from && d <= a.date_to)

  // подадена декларация за периода → нейните дати
  const { data: decls } = await supabase.from('lecturer_declarations')
    .select('entries').eq('staff_id', staffId).lte('period_from', to).gte('period_to', from)
  const declared: Record<string, string[]> = {}
  ;(decls || []).forEach((d: any) => ((d.entries as any[]) || []).forEach(e => {
    (declared[e.slotId] ||= []).push(...(e.dates || []).filter((x: string) => x >= from && x <= to))
  }))
  const fromDecl = Object.keys(declared).length > 0

  const items = (slots || []).flatMap((s: any) => {
    const dates = fromDecl
      ? (declared[s.id] || [])
      : (cal || []).filter((c: any) => c.day_of_week === s.day && c.date >= s.date_from && c.date <= s.date_to && !isAbsent(c.date)).map((c: any) => c.date)
    return dates.map((iso: string) => ({ iso, period: s.period, subject: s.subject?.name || '', holderType: s.holder_type || '', holderLabel: s.holder_label || '', validFrom: s.date_from, validTo: s.date_to }))
  })
  if (!items.length) return { error: 'Няма часове над норматив за този период' }

  const orders = (await loadLecturerOrders(supabase, cy?.id, staffId))[staffId] || {}
  return { data: {
    teacherName: `${p.first_name} ${p.last_name}`,
    position: p.position || 'Учител/старши учител на ДУИ',
    isSpeech: p.role === 'speech_therapist' || p.therapy_role === 'speech_therapist',
    orderOver: orderText(orders.over), orderIfo: orderText(orders.ifo),
    missingOrder: { over: !orders.over, ifo: !orders.ifo },
    rate: effectiveRates(await loadLecturerRates(supabase)).over,
    items, fromDecl,
  } }
}
