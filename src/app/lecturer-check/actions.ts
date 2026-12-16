'use server'
import { createClient } from '@/lib/supabase/server'
import { getLecturerOverview, getReviewDetail } from './review-actions'
import { getMonthlyDeclarationFor } from '../substitutions/actions'
import { loadLecturerOrders, orderText } from '@/lib/lecturer-orders'
import { loadLecturerRates, effectiveRates } from '@/lib/lecturer-rates'
import { loadCheckCuts, loadOverRemoved, overCutKey } from '@/lib/lecturer-check-cuts'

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
  /** колко от часовете над норматив са ИФО (декларирани, ако има декларация; иначе по график) */
  overIfo: number
  overHasDecl?: boolean   // подал е декларация (и с 0 часа — не се връщаме към графика)
  /** застъпвания — по ден („01.10: ИФО 1–3 (…) ↔ заместване ЦОУД №1: ЦОУД 1–3 (…)“) */
  clashes: string[]
  /** колко часа са платени два пъти */
  clashHours: number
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
  const row = (r: any) => (rows[r.staffId] = rows[r.staffId] || { staffId: r.staffId, name: r.name, position: r.position, overPlanned: 0, overDeclared: 0, subBudget: 0, subNp: 0, overIfo: 0, clashes: [], clashHours: 0 })
  ;(subRes.data || []).forEach((r: any) => { if (r.np + r.budget > 0) { const x = row(r); x.subBudget = r.budget; x.subNp = r.np; x.clashes = r.clashes || []; x.clashHours = r.clashHours || 0 } })
  if (over) (overRes.data || []).forEach((r: any) => {
    if (r.planned + r.declared > 0) {
      const x = row(r); x.overPlanned = r.planned; x.overDeclared = r.declared; x.overHasDecl = !!r.hasDecl; x.overIfo = r.hasDecl ? r.ifoDeclared : r.ifoPlanned
      if (!x.clashes.length) { x.clashes = r.clashes || []; x.clashHours = r.clashHours || 0 }   // същите (един и същ преглед)
    }
  })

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
// Редовете по дни в „Отчитане“. mark: removed — махнат от колегата; cut — махнат при проверката (може да се върне);
// key/keys — за поправката: заместване — „subId|дд.мм.гггг|паралелка“ (selfHours — горната граница при връщане),
// над норматив — „slotId|гггг-мм-дд“ за всеки час в реда
export type DetailLine = {
  date: string; orderRef?: string; cls: string; subject: string; hours: number; absent?: string
  mark?: 'declared' | 'missing' | 'absent' | 'removed' | 'cut'; orig?: number
  key?: string; selfHours?: number; cut?: number; keys?: string[]; day?: string
}
export async function getCellDetail(staffId: string, kind: CheckKind, from: string, to: string): Promise<{ lines?: DetailLine[]; hasDecl?: boolean; error?: string }> {
  const { error } = await manager()
  if (error) return { error }

  if (kind !== 'over') {
    const r: any = await getMonthlyDeclarationFor(staffId, from, to)
    if (r.error) return { error: r.error }
    const np = kind === 'sub_np'
    const isoOf = (d: string) => d.split('.').reverse().join('-')
    const keyOf = (x: any) => `${x.subId}|${x.date}|${x.cls}`
    // с корекциите на колегата и поправките при проверката: намалените — „(от N)“, махнатите изцяло — задраскани
    const lines: DetailLine[] = [
      ...(r.data.rows as any[]).filter(x => x.bsch === np)
        .map(x => ({ date: x.date, orderRef: x.orderRef, cls: x.cls, subject: x.subject, hours: x.hours, absent: x.absentName,
          ...(x.orig ? { orig: x.orig } : {}), key: keyOf(x), day: isoOf(x.date), selfHours: x.selfHours ?? x.hours, ...(x.cut ? { cut: x.cut } : {}) })),
      ...((r.data.removed || []) as any[]).filter(x => x.bsch === np)
        .map(x => ({ date: x.date, cls: x.cls, subject: '', hours: 0, absent: x.absentName, mark: (x.by === 'check' ? 'cut' : 'removed') as DetailLine['mark'], orig: x.orig,
          key: keyOf(x), day: isoOf(x.date), selfHours: x.by === 'check' ? x.orig : 0 })),
    ].sort((a, b) => isoOf(a.date).localeCompare(isoOf(b.date)))
    return { lines }
  }

  // над норматив: по дати, като в декларацията (Образец 3) — декларирани / недекларирани / в отсъствие / махнати при проверката
  const d: any = await getReviewDetail(staffId, from, to)
  if (d.error) return { error: d.error }
  const hasDecl = (d.over as any[]).some(s => s.dates.some((x: any) => x.declared))
  const map: Record<string, DetailLine> = {}
  ;(d.over as any[]).forEach(s => s.dates.forEach((x: any) => {
    // още няма подадена декларация → редовете са графикът (не се задраскват); задраскват се дните в отсъствие и махнатите
    const mark = x.absent ? 'absent' : x.cut ? 'cut' : x.removed ? 'removed' : !hasDecl || x.declared ? 'declared' : 'missing'
    const key = `${x.date}|${s.holder}|${s.subject}|${mark}`
    const m = (map[key] = map[key] || { date: x.date.split('-').reverse().join('.'), cls: s.holder, subject: s.subject, hours: 0, mark, keys: [], day: x.date })
    m.hours++
    m.keys!.push(`${s.slotId}|${x.date}`)
  }))
  const lines = Object.values(map).sort((a, b) => a.date.split('.').reverse().join('').localeCompare(b.date.split('.').reverse().join('')))
  return { lines, hasDecl }
}

// Поправка при проверката (деловодството): маха / връща час.
//  • заместване: key + hours — колко остават (selfHours = без поправка → записът се трие)
//  • над норматив: keys + cut — махни / върни часовете
export async function setCheckCut(p:
  | { staffId: string; kind: 'sub'; key: string; day: string; hours: number; selfHours: number }
  | { staffId: string; kind: 'over'; keys: string[]; cut: boolean }) {
  const { supabase, me, error } = await manager()
  if (error || !me) return { error: error || 'Нямате права' }
  const SQL = 'Пуснете SQL файла 2026-12-14_lecturer_check_cuts.sql'
  if (p.kind === 'sub') {
    if (!p.key || !/^\d{4}-\d{2}-\d{2}$/.test(p.day)) return { error: 'Невалиден ред' }
    const h = Math.max(0, Math.min(p.selfHours, Math.round(p.hours)))
    const { error: e } = h >= p.selfHours
      ? await supabase.from('lecturer_check_cuts').delete().match({ staff_id: p.staffId, kind: 'sub', key: p.key })
      : await supabase.from('lecturer_check_cuts').upsert({ staff_id: p.staffId, kind: 'sub', key: p.key, day: p.day, hours: h, created_by: me.id, created_at: new Date().toISOString() })
    return e ? { error: /lecturer_check_cuts/.test(e.message) ? SQL : e.message } : { ok: true }
  }
  const rows = p.keys.map(k => ({ k, day: k.split('|')[1] || '' })).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.day))
  if (!rows.length) return { error: 'Невалиден ред' }
  const { error: e } = p.cut
    ? await supabase.from('lecturer_check_cuts').upsert(rows.map(x => ({ staff_id: p.staffId, kind: 'over', key: x.k, day: x.day, hours: 0, created_by: me.id, created_at: new Date().toISOString() })))
    : await supabase.from('lecturer_check_cuts').delete().eq('staff_id', p.staffId).eq('kind', 'over').in('key', rows.map(x => x.k))
  return e ? { error: /lecturer_check_cuts/.test(e.message) ? SQL : e.message } : { ok: true }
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
    if (r?.data) out.push({ ...r.data, staffId: id })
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
  // махнатите при проверката не влизат и в разпечатката от деловодството
  const cut = (await loadCheckCuts(supabase, from, to, [staffId])).over[staffId] || new Set<string>()
  // и махнатите от самия колега („Редакция“) — както в неговата декларация
  const removed = (await loadOverRemoved(supabase, from, to, [staffId]))[staffId] || new Set<string>()

  const items = (slots || []).flatMap((s: any) => {
    const dates = (fromDecl
      ? (declared[s.id] || [])
      : (cal || []).filter((c: any) => c.day_of_week === s.day && c.date >= s.date_from && c.date <= s.date_to && !isAbsent(c.date)).map((c: any) => c.date)
    ).filter((d: string) => !cut.has(overCutKey(s.id, d)) && !removed.has(overCutKey(s.id, d)))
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

// ── ДЕКЛАРАЦИИ ЗА ПЕРИОДА — обратна връзка: кой има лекторски, кой е генерирал (кога, с колко часа),
// чия хартия е получена, проверена, изплатена. Работилниците се броят по месеците вътре в периода.
export type DeclKindKey = 'np' | 'budget' | 'over' | 'ifo' | 'workshop'
export type DeclState = 'none' | 'received' | 'ok' | 'issue' | 'paid'
export type DeclGen = { at: string; by: string | null; hours: Record<string, number>; total: number }
export type DeclOverviewRow = {
  staffId: string; name: string; position: string
  hours: Partial<Record<DeclKindKey, number>>
  state: Partial<Record<DeclKindKey, DeclState>>
  gen: DeclGen | null; genCount: number
  /** последно генерираните часове по вид (от всички записи в дневника); overAll — подадена над норматив отпреди дневника (с ИФО) */
  genKinds: Partial<Record<DeclKindKey | 'overAll', number>>
  clashes: number
}
export async function getDeclOverview(from: string, to: string): Promise<{ error?: string; rows?: DeclOverviewRow[]; logReady?: boolean }> {
  const { supabase, error } = await manager()
  if (error) return { error }
  const period = { from, to }
  const cm: any = await getCheckMonth(period, period)
  if (cm.error) return { error: cm.error }
  const rows: Record<string, DeclOverviewRow> = {}
  const row = (id: string, name = '—', position = '') => (rows[id] ||= { staffId: id, name, position, hours: {}, state: {}, gen: null, genCount: 0, genKinds: {}, clashes: 0 })
  ;(cm.data as CheckRow[]).forEach(r => {
    const x = row(r.staffId, r.name, r.position)
    if (r.subNp > 0) x.hours.np = r.subNp
    if (r.subBudget > 0) x.hours.budget = r.subBudget
    const ov = (r.overHasDecl ? r.overDeclared : r.overPlanned) - (r.overIfo || 0)
    if (ov > 0) x.hours.over = ov
    if (r.overIfo > 0) x.hours.ifo = r.overIfo
    x.clashes = r.clashHours || 0
  })

  // работилници за родители — записаните в периода (астрономически часове)
  const { workshopHours } = await import('@/lib/parent-workshops')
  const { data: wsAll } = await supabase.from('parent_workshops').select('staff_id, date, time_from, time_to').gte('date', from).lte('date', to)
  // само определените водещи; една и съща работилница (ден + час), записана два пъти, се брои веднъж
  const { data: leaders } = await supabase.from('parent_workshop_leaders').select('staff_id')
  const lead = new Set((leaders || []).map((l: any) => l.staff_id))
  const seenWs = new Set<string>()
  const ws = (wsAll || []).filter((w: any) => {
    const k = `${w.staff_id}|${w.date}|${w.time_from}|${w.time_to}`
    if (!lead.has(w.staff_id) || seenWs.has(k)) return false
    seenWs.add(k); return true
  })
  const wsH: Record<string, number> = {}
  ws.forEach((w: any) => { wsH[w.staff_id] = (wsH[w.staff_id] || 0) + workshopHours(w.time_from, w.time_to) })
  Object.entries(wsH).forEach(([id, h]) => { if (h > 0) row(id).hours.workshop = Math.round(h * 100) / 100 })

  const ids = Object.keys(rows)
  if (!ids.length) return { rows: [], logReady: true }
  const missingNames = ids.filter(id => rows[id].name === '—')

  // хартията: отметките на деловодството
  const toState = (c: any): DeclState => c.paid_at ? 'paid' : c.status === 'ok' ? 'ok' : c.status === 'issue' ? 'issue' : c.received_at ? 'received' : 'none'
  const RANK: Record<DeclState, number> = { none: 0, received: 1, issue: 1, ok: 2, paid: 3 }
  const { data: ch } = await supabase.from('lecturer_checks').select('staff_id, kind, period_from, period_to, received_at, status, paid_at')
    .gte('period_from', from).lte('period_to', to).in('staff_id', ids)
  const wsChecks: Record<string, DeclState> = {}   // `${staffId}|${месец}` → състояние
  ;(ch || []).forEach((c: any) => {
    const x = rows[c.staff_id]; if (!x) return
    if (c.kind === 'workshop') { wsChecks[`${c.staff_id}|${String(c.period_from).slice(0, 7)}`] = toState(c); return }
    if (c.period_from !== from || c.period_to !== to) return
    const k: DeclKindKey | null = c.kind === 'sub_np' ? 'np' : c.kind === 'sub_budget' ? 'budget' : c.kind === 'over' ? 'over' : null
    if (k) x.state[k] = toState(c)
    if (k === 'over') x.state.ifo = toState(c)   // ИФО се отмята заедно с над норматив
  })
  // работилници: най-слабото състояние от месеците с работилници (напр. октомври проверен, септември — не)
  Object.keys(wsH).forEach(id => {
    const months = Array.from(new Set((ws || []).filter((w: any) => w.staff_id === id).map((w: any) => String(w.date).slice(0, 7))))
    rows[id].state.workshop = months.map(m => wsChecks[`${id}|${m}`] || 'none').reduce((a, st) => RANK[st] < RANK[a] ? st : a, 'paid' as DeclState)
  })

  // кой е генерирал: дневникът; за над норматив — и подадените в системата преди дневника
  let logReady = true
  const { data: logs, error: lErr } = await supabase.from('lecturer_decl_log').select('staff_id, hours, total_hours, generated_by, created_at')
    .gte('period_from', from).lte('period_to', to).in('staff_id', ids).order('created_at', { ascending: false })
  if (lErr) logReady = false
  const byIds = new Set<string>()
  ;(logs || []).forEach((l: any) => {
    const x = rows[l.staff_id]; if (!x) return
    x.genCount++
    Object.entries((l.hours || {}) as Record<string, number>).forEach(([k, v]) => { if (x.genKinds[k as DeclKindKey] === undefined) x.genKinds[k as DeclKindKey] = Number(v) || 0 })
    if (!x.gen) { x.gen = { at: l.created_at, by: l.generated_by && l.generated_by !== l.staff_id ? l.generated_by : null, hours: l.hours || {}, total: Number(l.total_hours) || 0 }; if (x.gen.by) byIds.add(x.gen.by) }
  })
  const { data: decls } = await supabase.from('lecturer_declarations').select('staff_id, total_hours, created_at')
    .eq('period_from', from).eq('period_to', to).in('staff_id', ids)
  ;(decls || []).forEach((d: any) => {
    const x = rows[d.staff_id]; if (!x || x.gen) return
    x.gen = { at: d.created_at, by: null, hours: { over: Number(d.total_hours) || 0 }, total: Number(d.total_hours) || 0 }; x.genCount = 1
    x.genKinds = { overAll: Number(d.total_hours) || 0 }
  })

  const need = Array.from(new Set([...missingNames, ...byIds]))
  if (need.length) {
    const { data: ppl } = await supabase.from('staff_profiles').select('id, first_name, last_name, position').in('id', need)
    const nm: Record<string, any> = Object.fromEntries((ppl || []).map((p: any) => [p.id, p]))
    missingNames.forEach(id => { const p = nm[id]; if (p) { rows[id].name = `${p.first_name} ${p.last_name}`; rows[id].position = p.position || '' } })
    Object.values(rows).forEach(x => { if (x.gen?.by) { const p = nm[x.gen.by]; x.gen.by = p ? `${p.first_name} ${p.last_name}` : 'деловодството' } })
  }
  return { rows: Object.values(rows).sort((a, b) => a.name.localeCompare(b.name, 'bg')), logReady }
}
