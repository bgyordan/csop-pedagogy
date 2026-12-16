'use server'
import { createClient } from '@/lib/supabase/server'
import { denyUnlessRole, SUBS_ROLES } from '@/lib/require-role'
import { replaceRows } from '@/lib/safe-replace'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import { isPedagogical } from '@/lib/pedagogues'
import { checkDeclarablePeriod } from '@/lib/declaration-periods'
import { loadLecturerRates, effectiveRates } from '@/lib/lecturer-rates'
import { loadCheckCuts } from '@/lib/lecturer-check-cuts'
import { coudPeriod, periodsOverlap, PERIOD_LABEL, PERIOD_TIMES } from '@/lib/periods'
import { NP_KT, ktOn, type KtPart } from '@/lib/kt'
import { nextOrderSeq, orderNumberText, insertNumberedOrder } from '@/lib/delo-seq'
import { isOpenEnd } from '@/lib/open-end'
import { firstLaborDays } from '@/lib/bg-holidays'
import { likeSafe } from '@/lib/search'

// Днешна дата по българско време (сървърът е в UTC — след полунощ даваше вчерашна дата)
function sofiaToday() {
  const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Sofia' }))
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

// ── Памет в рамките на ЕДНА заявка ──
// Справките (декларации, отчет за МОН, часове по колеги) обикалят десетки замествания и за всяко
// питаха базата наново за календара, разписанието и заповедта. Тук отговорите се помнят, докато трае
// заявката (ключът е самата връзка към базата — всяко действие отваря нова, затова нищо не „застоява“).
type ReqCache = {
  cal?: { lo: string; hi: string; days: { iso: string; dow: number; term: number }[] }
  slots: Map<string, Promise<Record<number, Slot[]>>>
  eff: Map<string, Promise<TermSlots>>
  obr: Map<string, Promise<ObrRec[]>>
  scheds: Map<string, Promise<Record<string, { term: number; name: string; classId: string }>>>
  orders: Map<string, Promise<{ number: string | null; date: string | null } | null>>
}
const reqCaches = new WeakMap<object, ReqCache>()
function reqCache(supabase: any): ReqCache {
  let c = reqCaches.get(supabase)
  if (!c) { c = { slots: new Map(), eff: new Map(), obr: new Map(), scheds: new Map(), orders: new Map() }; reqCaches.set(supabase, c) }
  return c
}
// Номер и дата на заповед от регистъра — по веднъж за заявка
function orderInfo(supabase: any, id: string): Promise<{ number: string | null; date: string | null } | null> {
  const c = reqCache(supabase)
  let p = c.orders.get(id)
  if (!p) {
    p = (async () => (await supabase.from('orders').select('number, date').eq('id', id).maybeSingle()).data || null)()
    c.orders.set(id, p)
  }
  return p
}

// Работни дни (пон-пет) между две дати, като { date: ISO, dow: 1..5, term: 1|2 }
// Календарът се чете веднъж за най-широкия поискан период; следващите питания се режат от него.
async function workdays(supabase: any, from: string, to: string): Promise<{ iso: string; dow: number; term: number }[]> {
  if (!from || !to || from > to) return []
  const c = reqCache(supabase)
  if (!c.cal || from < c.cal.lo || to > c.cal.hi) {
    const lo = c.cal && c.cal.lo < from ? c.cal.lo : from
    const hi = c.cal && c.cal.hi > to ? c.cal.hi : to
    const days: { iso: string; dow: number; term: number }[] = []
    // на страници — над 1000 учебни дни (няколко години назад) базата връща само първите 1000
    for (let off = 0; ; off += 1000) {
      const { data } = await supabase
        .from('academic_calendar_days')
        .select('date, day_of_week, term')
        .gte('date', lo).lte('date', hi).eq('is_school_day', true)
        .order('date').range(off, off + 999)
      ;(data || []).forEach((d: any) => days.push({ iso: d.date, dow: d.day_of_week, term: d.term === 2 ? 2 : 1 }))
      if (!data || data.length < 1000) break
    }
    c.cal = { lo, hi, days }
  }
  return c.cal.days.filter(d => d.iso >= from && d.iso <= to)
}

// ЦОУД етикет за възпитател (по coud_groups.teacher_id)
// НП при болничен (чл. 162): финансират се само първите 2 работни дни от болничния
// (тези, които плаща работодателят). Връща множеството НП дни или null = всички дни са НП.
// Отпуск по няколко члена (parts): денят е НП, ако членът му е от НП-списъка (при чл. 162 — първите 2 дни болничен);
// напр. чл. 155 + чл. 160 → дните по чл. 160 (неплатен) се плащат от бюджета.
async function npDays(supabase: any, sub: { date_from: string; date_to: string; kt_article?: string | null; bsch_eligible?: boolean | null }, parts?: KtPart[]): Promise<Set<string> | null> {
  if (sub.bsch_eligible !== true) return new Set()
  // болничен (чл. 162): работодателят плаща първите 2 РАБОТНИ дни (пн–пт без празниците; ваканцията е работна),
  // от 3-тия — НОИ. По НП може само в тези 2 дни — ако в тях няма часове (напр. ваканция), по НП няма нищо.
  if (!parts || parts.length === 0) {
    if (sub.kt_article !== '162') return null
    return new Set(firstLaborDays(sub.date_from, 2))
  }
  const all = await workdays(supabase, sub.date_from, sub.date_to)
  const out = new Set<string>()
  // начало на всяка част с чл. 162 → първите ѝ 2 работни дни
  const sickStarts = parts.filter(p => p.kt === '162').map(p => p.from)
  if (sub.kt_article === '162') {
    // основният член е болничен: от началото на записа до първата част с друг член
    sickStarts.push(sub.date_from)
  }
  const sickEmployer = new Set(sickStarts.flatMap(f => firstLaborDays(f, 2)))
  for (const w of all) {
    const kt = ktOn(parts, sub.kt_article, w.iso)
    if (kt === '162') { if (sickEmployer.has(w.iso)) out.add(w.iso) }
    else if (NP_KT.has(kt)) out.add(w.iso)
  }
  return out
}

// Частите с друг член от КТ: substitution_id -> [{ from, to, kt }] (без SQL-а — празно)
async function ktPartsBySub(supabase: any, subIds: string[]): Promise<Record<string, KtPart[]>> {
  const out: Record<string, KtPart[]> = {}
  if (subIds.length === 0) return out
  const { data, error } = await supabase.from('substitution_kt_parts').select('substitution_id, date_from, date_to, kt_article').in('substitution_id', subIds).order('date_from')
  if (error) return out
  ;(data || []).forEach((r: any) => { (out[r.substitution_id] ||= []).push({ from: r.date_from, to: r.date_to, kt: r.kt_article }) })
  return out
}
export async function getKtParts(substitutionId: string) {
  const supabase = await createClient()
  return { data: (await ktPartsBySub(supabase, [substitutionId]))[substitutionId] || [] }
}
export async function saveKtParts(substitutionId: string, parts: KtPart[]) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  const { error: dErr } = await supabase.from('substitution_kt_parts').delete().eq('substitution_id', substitutionId)
  if (dErr) return parts.length ? { error: 'Пуснете SQL файла 2026-10-12_substitution_kt_parts.sql (отпуск по няколко члена)' } : { success: true }
  const clean = parts.filter(p => p.kt && p.from && p.to && p.from <= p.to)
  if (clean.length > 0) {
    const { error } = await supabase.from('substitution_kt_parts').insert(clean.map(p => ({ substitution_id: substitutionId, date_from: p.from, date_to: p.to, kt_article: p.kt })))
    if (error) return { error: error.message }
  }
  revalidatePath('/substitutions')
  return { success: true }
}
// Разпределение „няколко заместника“: substitution_id -> [{ staffId, from, to, periods }]
// periods — само тези часове в дните (заместване по часове, напр. всеки ИЧ от различен колега); null = всички
type Range = { from: string; to: string; periods?: number[] | null }
async function assignmentsBySub(supabase: any, subIds: string[]): Promise<Record<string, ({ staffId: string } & Range)[]>> {
  const out: Record<string, ({ staffId: string } & Range)[]> = {}
  if (subIds.length === 0) return out
  let { data, error } = await supabase.from('substitution_assignments')
    .select('substitution_id, substitute_staff_id, date_from, date_to, periods').in('substitution_id', subIds)
  if (error) ({ data } = await supabase.from('substitution_assignments')   // без миграцията 2026-10-09 — само по дни
    .select('substitution_id, substitute_staff_id, date_from, date_to').in('substitution_id', subIds))
  ;(data || []).forEach((a: any) => {
    if (!out[a.substitution_id]) out[a.substitution_id] = []
    out[a.substitution_id].push({ staffId: a.substitute_staff_id, from: a.date_from, to: a.date_to, periods: a.periods?.length ? a.periods : null })
  })
  return out
}
// Кой заместник кои дни (и часове) покрива в едно заместване: при разпределение — по неговите редове,
// иначе основният заместник покрива целия период
function coverageOf(sub: { substitute_staff_id: string | null; date_from: string; date_to: string }, assigns?: ({ staffId: string } & Range)[]) {
  const m: Record<string, Range[]> = {}
  if (assigns && assigns.length > 0) {
    assigns.forEach(a => { (m[a.staffId] = m[a.staffId] || []).push({ from: a.from, to: a.to, periods: a.periods ?? null }) })
  } else if (sub.substitute_staff_id) {
    m[sub.substitute_staff_id] = [{ from: sub.date_from, to: sub.date_to }]
  }
  return m
}
const inRanges = (iso: string, rs: Range[]) => rs.some(r => iso >= r.from && iso <= r.to)
/** Часовете от деня, които покрива заместникът (по редовете му) */
const coveredItems = <T extends { period: number }>(iso: string, items: T[], rs: Range[]): T[] => {
  const on = rs.filter(r => iso >= r.from && iso <= r.to)
  if (on.some(r => !r.periods)) return items
  const ps = new Set(on.flatMap(r => r.periods || []))
  return items.filter(it => ps.has(it.period))
}

const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

// Дните, в които колегата САМ е отсъстващ (запис в „Замествания“) — тогава не е заместил никого,
// дори ако разпределението още не е прехвърлено → в тези дни няма лекторски за заместване.
async function absenceRanges(supabase: any, from: string, to: string): Promise<Record<string, { from: string; to: string }[]>> {
  const out: Record<string, { from: string; to: string }[]> = {}
  const { data } = await supabase.from('substitutions').select('absent_staff_id, date_from, date_to')
    .lte('date_from', to).gte('date_to', from)
  ;(data || []).forEach((a: any) => { (out[a.absent_staff_id] ||= []).push({ from: a.date_from, to: a.date_to }) })
  return out
}
const isAbsentOn = (abs: Record<string, { from: string; to: string }[]>, staffId: string, iso: string) =>
  (abs[staffId] || []).some(r => iso >= r.from && iso <= r.to)

// Корекциите на колегата по декларацията за заместване („Редакция“ в „Моите лекторски“): може само да маха часове.
// declaration_edits.data.subHours: „subId|дд.мм.гггг|паралелка“ → часове (0 = махнат). Управата, заповедта за изплащане
// и файлът за МОН трябва да броят като хартията, която колегата е подписал → прилагаме ги и тук.
// Връща staffId → ключ → часове (само ключовете с дата в [from, to]).
type SubEdits = Record<string, Record<string, number>>
async function subEditsFor(supabase: any, from: string, to: string, staffIds?: string[]): Promise<SubEdits> {
  let q = supabase.from('declaration_edits').select('staff_id, data').lte('period_from', to).gte('period_to', from)
  if (staffIds?.length) q = q.in('staff_id', staffIds)
  const { data, error } = await q
  const out: SubEdits = {}
  if (error) return out
  ;(data || []).forEach((r: any) => Object.entries((r.data?.subHours || {}) as Record<string, number>).forEach(([k, h]) => {
    const d = k.split('|')[1] || ''
    const iso = d.split('.').reverse().join('-')
    if (iso >= from && iso <= to) (out[r.staff_id] ||= {})[k] = Number(h) || 0
  }))
  return out
}
const subEditKey = (subId: string, iso: string, cls: string) => `${subId}|${iso.split('-').reverse().join('.')}|${cls}`
/** Часовете от деня след корекцията на колегата: по паралелка — първите N (както в неговата декларация) */
function applySubEdit<T extends { cls: string }>(edits: Record<string, number> | undefined, subId: string, iso: string, items: T[]): { kept: T[]; removed: number } {
  if (!edits) return { kept: items, removed: 0 }
  const seen: Record<string, number> = {}
  const kept = items.filter(it => {
    const cap = edits[subEditKey(subId, iso, it.cls)]
    if (cap === undefined) return true
    seen[it.cls] = (seen[it.cls] || 0) + 1
    return seen[it.cls] <= cap
  })
  return { kept, removed: items.length - kept.length }
}
/** Корекцията на колегата, после поправката при проверката (деловодството) — в този ред */
function applyBothEdits<T extends { cls: string }>(mine: Record<string, number> | undefined, cut: Record<string, number> | undefined, subId: string, iso: string, items: T[]) {
  const a = applySubEdit(mine, subId, iso, items)
  const b = applySubEdit(cut, subId, iso, a.kept)
  return { kept: b.kept, self: a.kept, removed: a.removed + b.removed }
}

// Собствени заповеди на части от разпределението (заместник на заместника): subId -> staffId -> order_id.
// Само тези, различни от основната заповед на заместването. Без миграцията 2026-10-30 — празно.
// Заместник на заместника — заповедите са ПО ДНИ: един и същ колега може да е заместник по основната заповед
// в едни дни и по своя (отделна) заповед в други. Връща за всеки ред от разпределението с ОТДЕЛНА заповед
// неговия период + номера, за да се избира заповедта за всяка дата поотделно.
type PartRange = { from: string; to: string; number: string; date: string }
async function partOrderRangesBySub(supabase: any, subs: { id: string; substitution_order_id?: string | null }[]): Promise<Record<string, Record<string, PartRange[]>>> {
  const out: Record<string, Record<string, PartRange[]>> = {}
  if (subs.length === 0) return out
  const main: Record<string, string | null> = Object.fromEntries(subs.map(x => [x.id, x.substitution_order_id || null]))
  const { data, error } = await supabase.from('substitution_assignments')
    .select('substitution_id, substitute_staff_id, date_from, date_to, order_id').in('substitution_id', subs.map(x => x.id)).not('order_id', 'is', null)
  if (error || !data?.length) return out
  const own = (data as any[]).filter(a => a.order_id !== main[a.substitution_id])
  const ids = Array.from(new Set(own.map(a => a.order_id)))
  if (ids.length === 0) return out
  const { data: os } = await supabase.from('orders').select('id, number, date').in('id', ids)
  const byId: Record<string, { number: string; date: string }> = {}
  ;(os || []).forEach((o: any) => { byId[o.id] = { number: o.number || '', date: o.date || '' } })
  own.forEach(a => { const o = byId[a.order_id]; if (o) ((out[a.substitution_id] ||= {})[a.substitute_staff_id] ||= []).push({ from: a.date_from, to: a.date_to, ...o }) })
  return out
}
const partOrderOn = (m: Record<string, Record<string, PartRange[]>>, subId: string, staffId: string, iso: string) =>
  (m[subId]?.[staffId] || []).find(r => r.from <= iso && r.to >= iso) || null

// Номер за Word, когато заповедта НЕ се завежда (само преглед) — същото броене като в регистъра (src/lib/delo-seq.ts)
async function previewOrderNo(supabase: any) {
  const orderDate = sofiaToday()
  return { orderDate, orderNumber: orderNumberText(await nextOrderSeq(supabase, orderDate), orderDate) }
}

async function coudLabel(supabase: any, staffId: string): Promise<string> {
  const { data } = await supabase.from('coud_groups').select('name').eq('teacher_id', staffId).limit(1).maybeSingle()
  if (!data?.name) return 'ЦОУД група'
  // името вече може да съдържа „ЦОУД“ (напр. „ЦОУД №1“) — не го повтаряме
  return /ЦОУД/i.test(data.name) ? `група ${data.name}` : `група ЦОУД ${data.name}`
}
type Slot = { day: number; period: number; subject: string; cls: string; w?: number; classId?: string }
// Тежест за седмичната норма (като в редактора на разписанието): обикновен час = 1, „позволява вземане“ = 0,7, „Час на класа“ винаги 1
const slotWeight = (name: string, pullout: boolean) => (!pullout || (name || '').toLowerCase().includes('час на класа')) ? 1 : 0.7
// Праг за контрол „пълно разписание“ (норма 21, но съвместни часове/терапии свалят тежестта) — от 20 нагоре = пълно
const WEEK_NORM = 20
// Часове седмично по учебния план (НЕИСПУО) на служителя за срока — редовете, които се нареждат в разписанието:
// паралелка, ИЧ или ЦОУД (без терапиите на специалистите — редове без паралелка/група)
// Пълно ли е разписанието на отсъстващия (иначе заповедта излиза „без часове“).
// С учебен план (НЕИСПУО) — поне толкова наредени часа, колкото са по плана.
// Без план: учител/възпитател — поне WEEK_NORM седмично; управата (директор, ЗДУД, ЗДАСД) има по 2–4 часа —
// пълно е при поне един час. Особени случаи (часове, поделени с колега и т.н.) — ръчно: force = „разписанието е пълно“.
function scheduleIncomplete(role: string | null | undefined, planH: number, placedCount: number, weekHours: number, force = false) {
  if (force) return false
  if (planH > 0) return placedCount < Math.floor(planH)
  if (['admin', 'zdud', 'director'].includes(role || '')) return placedCount === 0
  return weekHours < WEEK_NORM
}
async function planWeekHours(_supabase: any, yearId: string | undefined, staffId: string, term: number) {
  if (!yearId) return 0
  const supabase = createAdminClient() // учебният план на отсъстващия — и за деловодството
  const { data } = await supabase.from('curriculum_lines').select('hours_t1, hours_t2, class_id, coud_group_id, individual')
    .eq('academic_year_id', yearId).eq('staff_id', staffId)
  return (data || []).filter((l: any) => l.class_id || l.coud_group_id || l.individual)
    .reduce((a: number, l: any) => a + Number((term === 2 ? l.hours_t2 : l.hours_t1) || 0), 0)
}
// Всички часове на служител ПО СРОКОВЕ: паралелки (schedule_slots) + ИФО (teacher_ifo_slots)
// + ЦОУД (educator_slots). Ако за II срок още няма въведено разписание — ползва I срок.
// Разписанията на паралелките за годината (id → срок, паралелка) — еднакви за всички служители
function schedulesOf(supabase: any, yearId: string | undefined) {
  const c = reqCache(supabase), k = yearId || ''
  let p = c.scheds.get(k)
  if (!p) {
    p = (async () => {
      const { data: scheds } = await supabase
        .from('class_schedules').select('id, term, class_id, class:classes(name)').eq('academic_year_id', yearId)
      const info: Record<string, { term: number; name: string; classId: string }> = {}
      ;(scheds || []).forEach((s: any) => { info[s.id] = { term: s.term === 2 ? 2 : 1, name: s.class?.name || '', classId: s.class_id } })
      return info
    })()
    c.scheds.set(k, p)
  }
  return p
}
// Собствените часове на един служител (въведени на негово име) — четат се веднъж за заявка
function ownSlotsByTerm(supabase: any, staffId: string, yearId: string | undefined): Promise<Record<number, Slot[]>> {
  const c = reqCache(supabase), k = `${staffId}|${yearId || ''}`
  let p = c.slots.get(k)
  if (!p) { p = loadSlotsByTerm(supabase, staffId, yearId); c.slots.set(k, p) }
  return p
}

// ── „По образец“ ──
// Служител, назначен на мястото на титуляр за период (запис в „Отсъствия и замествания“ с cover_type = 'contract':
// отсъстващ = титулярят, заместник = назначеният). За всеки ден от периода часовете на назначения СА часовете
// на титуляря — не „свои + чужди“: предишните му часове в този период не важат. Извън периода — своите.
// Верига (53 ← 53а ← 53б): ако титулярят няма свои часове, а самият той е „по образец“ на чуждо място —
// часовете са на мястото, което е заемал (позицията). Нищо не се мести в базата → миналите месеци не се пипат.
type ObrRec = { absent: string; from: string; to: string }
export type TermSlots = Record<number, Slot[]> & {
  /** часовете за конкретен ден (с отчитане на „по образец“) */
  on: (iso: string, term: number) => Slot[]
}
function obrazecOf(supabase: any, staffId: string): Promise<ObrRec[]> {
  const c = reqCache(supabase)
  let p = c.obr.get(staffId)
  if (!p) {
    p = (async () => {
      // service-role: само четене на кой на чие място е (нужно и за декларациите на обикновен колега)
      const { data, error } = await createAdminClient().from('substitutions')
        .select('absent_staff_id, date_from, date_to').eq('substitute_staff_id', staffId).eq('cover_type', 'contract')
      if (error) return []   // преди SQL файла 2026-12-10_substitution_cover_contract.sql — няма записи „по образец“
      return (data || []).map((r: any) => ({ absent: r.absent_staff_id, from: r.date_from, to: r.date_to }))
    })()
    c.obr.set(staffId, p)
  }
  return p
}
type Seg = { from: string; to: string; slots: Record<number, Slot[]> }
// Часовете на „мястото“ на служител за [from, to] — на отрязъци
async function positionSegs(supabase: any, staffId: string, yearId: string | undefined, from: string, to: string, depth: number): Promise<Seg[]> {
  const own = await ownSlotsByTerm(supabase, staffId, yearId)
  if (own[1].length || own[2].length || depth > 4) return [{ from, to, slots: own }]
  const out: Seg[] = []
  for (const r of await obrazecOf(supabase, staffId)) {
    const lo = r.from > from ? r.from : from, hi = r.to < to ? r.to : to
    if (lo > hi || r.absent === staffId) continue
    out.push(...await positionSegs(supabase, r.absent, yearId, lo, hi, depth + 1))
  }
  return out
}
async function loadEffective(supabase: any, staffId: string, yearId: string | undefined): Promise<TermSlots> {
  const own = await ownSlotsByTerm(supabase, staffId, yearId)
  const segs: Seg[] = []
  for (const r of await obrazecOf(supabase, staffId)) {
    if (r.absent === staffId) continue
    segs.push(...await positionSegs(supabase, r.absent, yearId, r.from, r.to, 1))
  }
  const res = { 1: own[1], 2: own[2] } as unknown as TermSlots
  res.on = (iso: string, term: number) => {
    const sg = segs.find(x => x.from <= iso && x.to >= iso)
    return (sg ? sg.slots : own)[term] || []
  }
  return res
}
// Часовете на служител за заявката — със „по образец“ (по дни: .on(iso, term)); [1]/[2] — собствените
function slotsByTerm(supabase: any, staffId: string, yearId: string | undefined): Promise<TermSlots> {
  const c = reqCache(supabase), k = `${staffId}|${yearId || ''}`
  let p = c.eff.get(k)
  if (!p) { p = loadEffective(supabase, staffId, yearId); c.eff.set(k, p) }
  return p
}
// Разписанието на отсъстващия се чете със service-role: деловодството (а и заместникът при декларациите)
// няма право да чете чуждите ИФО / ЦОУД часове → без тях разписанието изглеждаше непълно („без часове“).
// Само четене на часове; кой може да вика действията се проверява в самите действия.
async function loadSlotsByTerm(_supabase: any, staffId: string, yearId: string | undefined): Promise<Record<number, Slot[]>> {
  const supabase = createAdminClient()
  const out: Record<number, Slot[]> = { 1: [], 2: [] }
  const info = await schedulesOf(supabase, yearId)
  const ids = Object.keys(info)
  if (ids.length > 0) {
    const { data: slots } = await supabase
      .from('schedule_slots').select('schedule_id, day, period, subject:subjects(name, allows_pullout)')
      .in('schedule_id', ids).eq('staff_id', staffId)
    ;(slots || []).forEach((sl: any) => {
      const i = info[sl.schedule_id]
      if (i) out[i.term].push({ day: sl.day, period: sl.period, subject: sl.subject?.name || '', cls: i.name, classId: i.classId, w: slotWeight(sl.subject?.name || '', !!sl.subject?.allows_pullout) })
    })
  }
  const { data: ifo } = await supabase
    .from('teacher_ifo_slots').select('day, period, term, subject:subjects(name, allows_pullout), student:students(first_name, last_name)')
    .eq('teacher_id', staffId).eq('academic_year_id', yearId)
  ;(ifo || []).forEach((sl: any) => out[sl.term === 2 ? 2 : 1].push({
    day: sl.day, period: sl.period, subject: sl.subject?.name || '', w: slotWeight(sl.subject?.name || '', !!sl.subject?.allows_pullout),
    cls: sl.student ? `ИФО ${sl.student.first_name} ${sl.student.last_name}` : 'ИФО',
  }))
  const { data: edu } = await supabase.from('educator_slots')
    .select('day, period, activity, term').eq('educator_id', staffId).eq('academic_year_id', yearId)
  if (edu && edu.length) {
    const label = await coudLabel(supabase, staffId)
    edu.forEach((sl: any) => out[sl.term === 2 ? 2 : 1].push({ day: sl.day, period: coudPeriod(sl.period), subject: sl.activity, cls: label }))
  }
  if (out[2].length === 0) out[2] = out[1]
  return out
}
// Генерира заповед за заместване: вади часовете на отсъстващия, създава РД-08 в orders,
// връща данните за Word генератора.
// ── Отпуск в няколко периода (leave_group) ──
// Редовете на едно заявление, ако могат да вървят с ОБЩА заповед: един заместник, без разпределение по дни,
// без части с друг член, без ръчен номер и без различни заповеди. Иначе null — всеки период си е отделно.
async function leaveGroupOf(supabase: any, sub: any): Promise<{ id: string; date_from: string; date_to: string }[] | null> {
  const g: any = await supabase.from('substitutions').select('leave_group').eq('id', sub.id).single()
  const lg = g.error ? null : g.data?.leave_group
  if (!lg) return null
  const { data: sib } = await supabase.from('substitutions')
    .select('id, date_from, date_to, substitute_staff_id, substitution_order_id, manual_order_number')
    .eq('leave_group', lg).eq('absent_staff_id', sub.absent_staff_id).order('date_from')
  const rows = (sib || []) as any[]
  if (rows.length < 2) return null
  if (rows.some(r => r.substitute_staff_id !== sub.substitute_staff_id || r.manual_order_number)) return null
  if (new Set(rows.map(r => r.substitution_order_id || '')).size > 1) return null
  const ids = rows.map(r => r.id)
  const { data: asg } = await supabase.from('substitution_assignments').select('substitution_id').in('substitution_id', ids).limit(1)
  if ((asg || []).length) return null
  const parts = await ktPartsBySub(supabase, ids)
  if (ids.some(id => (parts[id] || []).length)) return null
  return rows.map(r => ({ id: r.id, date_from: r.date_from, date_to: r.date_to }))
}

/**
 * Периодите на едно отсъствие (отпуск в няколко периода): период 1 е самият ред (mainId), а `extra` — останалите.
 * Всеки период е свой ред (за да се броят само реалните дни), свързани с leave_group; заместникът, членът от КТ,
 * НП, заповедта и т.н. се копират от период 1. Издадена заповед → периодите не се променят.
 */
export async function saveLeavePeriods(mainId: string, extra: { id?: string; from: string; to: string }[], opts: { deleting?: boolean } = {}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  const cols = 'id, absent_staff_id, substitute_staff_id, date_from, date_to, kt_article, reason, bsch_eligible, over_norm, no_order_needed, leave_order_date, leave_order_number, substitution_order_id, manual_order_number, manual_order_date, leave_group'
  const mr: any = await supabase.from('substitutions').select(cols).eq('id', mainId).single()
  if (mr.error) {
    if (/leave_group/.test(mr.error.message || '')) return extra.length ? { error: 'Пуснете SQL файла 2026-11-06_substitutions_leave_group.sql (няколко периода)' } : { success: true }
    return { error: mr.error.message }
  }
  const main = mr.data
  for (const p of extra) {
    if (!p.from || !p.to) return { error: 'Попълнете от – до на всеки период' }
    if (p.to < p.from) return { error: '„До“ е преди „от“ в някой период' }
  }
  const all = [{ from: main.date_from, to: main.date_to }, ...extra].sort((a, b) => a.from.localeCompare(b.from))
  for (let i = 1; i < all.length; i++) if (all[i].from <= all[i - 1].to) return { error: 'Периодите се застъпват' }

  const { data: sibData } = main.leave_group
    ? await supabase.from('substitutions').select('id, date_from, date_to, substitution_order_id, manual_order_number').eq('leave_group', main.leave_group).neq('id', mainId)
    : { data: [] as any[] }
  const sibs = (sibData || []) as any[]
  const issued = !!(main.substitution_order_id || main.manual_order_number)
  const same = sibs.length === extra.length && extra.every(p => sibs.some(s => s.id === p.id && s.date_from === p.from && s.date_to === p.to))
  if (issued && !same && !opts.deleting) return { error: 'Заповедта е издадена — периодите не се променят (издадена заповед не се редактира)' }

  // застъпване с други отсъствия на същия колега (извън това отсъствие)
  const mine = new Set([mainId, ...sibs.map(s => s.id)])
  const { data: others } = await supabase.from('substitutions').select('id, date_from, date_to').eq('absent_staff_id', main.absent_staff_id)
  const d = (x: string) => x.split('-').reverse().join('.')
  for (const p of extra) {
    const o = (others || []).find((x: any) => !mine.has(x.id) && x.date_from <= p.to && x.date_to >= p.from)
    if (o) return { error: `Вече има отсъствие ${d(o.date_from)} – ${d(o.date_to)} — застъпва се с периода ${d(p.from)} – ${d(p.to)}` }
  }

  // общото на всички периоди — от период 1
  const common = {
    absent_staff_id: main.absent_staff_id, substitute_staff_id: main.substitute_staff_id, kt_article: main.kt_article, reason: main.reason,
    bsch_eligible: main.bsch_eligible, over_norm: main.over_norm, no_order_needed: main.no_order_needed,
    leave_order_date: main.leave_order_date, leave_order_number: main.leave_order_number,
    substitution_order_id: main.substitution_order_id, manual_order_number: main.manual_order_number, manual_order_date: main.manual_order_date,
  }
  if (extra.length === 0) {
    // при изтриване на цялото отсъствие — всички периоди (общата заповед се освобождава с период 1)
    const del = sibs.filter(s => opts.deleting || (!s.substitution_order_id && !s.manual_order_number)).map(s => s.id)
    if (del.length) await supabase.from('substitutions').delete().in('id', del)
    if (main.leave_group && del.length === sibs.length) await supabase.from('substitutions').update({ leave_group: null }).eq('id', mainId)
    revalidatePath('/substitutions')
    return { success: true }
  }
  const group = main.leave_group || crypto.randomUUID()
  if (!main.leave_group) await supabase.from('substitutions').update({ leave_group: group }).eq('id', mainId)
  const keep = new Set(extra.filter(p => p.id).map(p => p.id))
  const gone = sibs.filter(s => !keep.has(s.id)).map(s => s.id)
  if (gone.length) await supabase.from('substitutions').delete().in('id', gone)
  for (const p of extra.filter(p => p.id)) {
    const { error } = await supabase.from('substitutions').update({ ...common, date_from: p.from, date_to: p.to, leave_group: group }).eq('id', p.id!)
    if (error) return { error: error.message }
  }
  const add = extra.filter(p => !p.id)
  if (add.length) {
    const { error } = await supabase.from('substitutions').insert(add.map(p => ({ ...common, date_from: p.from, date_to: p.to, leave_group: group })))
    if (error) return { error: error.message }
  }
  // връзката към молбата (correspondence_id) → и на новите периоди; преди SQL файла 2026-12-08 — тихо нищо
  if (group) {
    const lk: any = await supabase.from('substitutions').select('correspondence_id').eq('id', mainId).maybeSingle()
    if (!lk.error && lk.data?.correspondence_id) await supabase.from('substitutions').update({ correspondence_id: lk.data.correspondence_id }).eq('leave_group', group).is('correspondence_id', null)
  }
  revalidatePath('/substitutions')
  return { success: true }
}

/** Заместникът на един период → и на другите периоди от същото заявление, които още нямат заместник и заповед. */
export async function syncLeaveGroupSubstitute(substitutionId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  const g: any = await supabase.from('substitutions').select('leave_group, absent_staff_id, substitute_staff_id').eq('id', substitutionId).single()
  if (g.error || !g.data?.leave_group || !g.data.substitute_staff_id) return { success: true, n: 0 }
  const { data: sib } = await supabase.from('substitutions').select('id, substitute_staff_id, substitution_order_id, manual_order_number')
    .eq('leave_group', g.data.leave_group).eq('absent_staff_id', g.data.absent_staff_id).neq('id', substitutionId)
  const ids = ((sib || []) as any[]).filter(r => !r.substitute_staff_id && !r.substitution_order_id && !r.manual_order_number).map(r => r.id)
  if (!ids.length) return { success: true, n: 0 }
  const { data: asg } = await supabase.from('substitution_assignments').select('substitution_id').in('substitution_id', ids)
  const busy = new Set((asg || []).map((a: any) => a.substitution_id))
  const free = ids.filter(id => !busy.has(id))
  if (free.length) await supabase.from('substitutions').update({ substitute_staff_id: g.data.substitute_staff_id }).in('id', free)
  revalidatePath('/substitutions')
  return { success: true, n: free.length }
}

export async function generateSubstitution(substitutionId: string, overNorm: boolean = true, register: boolean = true, forceHours: boolean = false) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  const { data: me } = await supabase.from('staff_profiles').select('id').eq('user_id', user.id).single()

  // 1. Заместването
  const { data: sub } = await supabase
    .from('substitutions')
    .select(`id, absent_staff_id, substitute_staff_id, date_from, date_to, reason, leave_order_number, leave_order_date, bsch_eligible, kt_article, substitution_order_id, manual_order_number, manual_order_date,
       absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name, position, role),
      sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name, position)`)
    .eq('id', substitutionId).single()
  if (!sub) return { error: 'Заместването не е намерено' }
  if (!sub.substitute_staff_id) return { error: 'Няма избран заместник' }

  if (isOpenEnd(sub.date_to)) return { error: 'Отсъствието още няма крайна дата, а заповедта се издава за точен период. Въведете докога е и опитайте пак.' }
  // Отпуск в няколко периода по едно заявление (leave_group) → ЕДНА заповед за всички периоди,
  // когато са с един и същ заместник, без разпределение по дни, без части с друг член и без отделни заповеди.
  const group = await leaveGroupOf(supabase, sub)

  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).single()

  // 2. Часовете на отсъстващия — по срокове (денят в периода решава кое разписание важи)
  const byTerm = await slotsByTerm(supabase, sub.absent_staff_id, cy?.id)

  // Пазим избора лекторски/вътрешно — от него зависи дали часовете влизат в декларацията
  await supabase.from('substitutions').update({ over_norm: sub.bsch_eligible === true ? true : overNorm }).in('id', group ? group.map(g => g.id) : [substitutionId])

  // 3. Разгъваме по работни дни в периода (при няколко периода — само дните на периодите, без празнините)
  const wds = group
    ? (await Promise.all(group.map(g => workdays(supabase, g.date_from, g.date_to)))).flat()
    : await workdays(supabase, sub.date_from, sub.date_to)
  const days = wds.map(wd => ({
    date: wd.iso.split('-').reverse().join('.'),
    items: byTerm.on(wd.iso, wd.term).filter(s => s.day === wd.dow).map(s => ({ period: s.period, subject: s.subject, cls: s.cls })),
  }))
  // часовете, които реално попадат в периода (за паралелките в текста на заповедта)
  const usedTerms = Array.from(new Set(wds.map(w => w.term)))
  const bySlot: Slot[] = (usedTerms.length ? usedTerms : [1]).flatMap(t => byTerm.on(wds.find(w => w.term === t)?.iso || sub.date_from, t))
  // НП при болничен (чл. 162): НП само за първите 2 работни дни, останалите — бюджет
  const kparts = (await ktPartsBySub(supabase, [substitutionId]))[substitutionId] || []
  // учебните дни от двата работни дни на работодателя → НП; останалите → бюджет
  let npSplit: { npFrom: string; npTo: string; budgetFrom: string; budgetTo: string } | null = null
  let noNpDays = false
  if (!group && kparts.length === 0 && sub.bsch_eligible === true && (sub as any).kt_article === '162') {
    const emp = new Set(firstLaborDays(sub.date_from, 2))
    const npW = wds.filter(w => emp.has(w.iso)), restW = wds.filter(w => !emp.has(w.iso))
    if (npW.length === 0) noNpDays = true                          // двата дни са без часове (ваканция) → всичко от бюджета
    else if (restW.length) npSplit = { npFrom: npW[0].iso, npTo: npW[npW.length - 1].iso, budgetFrom: restW[0].iso, budgetTo: sub.date_to }
  }
  // няколко члена → кои дни са по НП и кои от бюджета, като непрекъснати периоди
  let funding: { np: { from: string; to: string }[]; budget: { from: string; to: string }[] } | null = null
  if (kparts.length > 0 && sub.bsch_eligible === true) {
    const npSet = await npDays(supabase, sub as any, kparts)
    const runs = { np: [] as { from: string; to: string }[], budget: [] as { from: string; to: string }[] }
    let cur: { kind: 'np' | 'budget'; from: string; to: string } | null = null
    for (const w of wds) {
      const kind = npSet === null || npSet.has(w.iso) ? 'np' : 'budget'
      if (cur && cur.kind === kind) cur.to = w.iso
      else { if (cur) runs[cur.kind].push({ from: cur.from, to: cur.to }); cur = { kind, from: w.iso, to: w.iso } }
    }
    if (cur) runs[cur.kind].push({ from: cur.from, to: cur.to })
    if (runs.np.length && runs.budget.length) funding = runs
  }

  const absentName = sub.absent ? `${(sub.absent as any).first_name} ${(sub.absent as any).last_name}` : ''
  const subName = sub.sub ? `${(sub.sub as any).first_name} ${(sub.sub as any).last_name}` : ''
  // Разписанието е ПЪЛНО, когато са наредени поне толкова часа, колкото са по учебния план (НЕИСПУО)
  // на човека за срока — независимо от нормата (21 седмично за учител, 144 / 72 годишно за управата).
  // Без учебен план — по старото правило: поне 20 седмични часа (с тежест 0,7 за „вземане“).
  // Непълно (учителят още не е въвел разписанието си) → заповед БЕЗ часове; декларациите после четат готовото разписание.
  const normTerm = wds.length ? wds[0].term : 1
  const normSlots = byTerm.on(wds.length ? wds[0].iso : sub.date_from, normTerm)   // „по образец“ — часовете на мястото
  const weekHours = Math.round(normSlots.reduce((a, s) => a + (s.w ?? 1), 0) * 10) / 10
  const placedCount = normSlots.length
  const planH = await planWeekHours(supabase, cy?.id, sub.absent_staff_id, normTerm)
  const noHours = scheduleIncomplete((sub.absent as any)?.role, planH, placedCount, weekHours, forceHours)
  // целта, спрямо която се мери (за съобщението)
  const targetHours = planH > 0 ? Math.round(planH * 10) / 10 : ['admin', 'zdud', 'director'].includes((sub.absent as any)?.role || '') ? 1 : WEEK_NORM
  const placedHours = planH > 0 ? placedCount : weekHours

  let orderNumber = '', orderDate = ''
  if (sub.substitution_order_id) {
    // Заповедта вече е издадена → само я изтегляме пак, със СЪЩИЯ номер и дата (нов номер не се взима)
    const o = await orderInfo(supabase, sub.substitution_order_id)
    orderNumber = o?.number || '…………'
    orderDate = o?.date || sofiaToday()
    // Разписанието вече е пълно → заповедта излиза с часове, махаме отличаването в регистъра
    if (!noHours) await supabase.from('orders').update({ without_hours: false }).eq('id', sub.substitution_order_id)
  } else if ((sub as any).manual_order_number) {
    // Заповедта е с РЪЧЕН номер (въведен от деловодството) → само генерираме Word с него, нищо ново в регистъра
    orderNumber = (sub as any).manual_order_number
    orderDate = (sub as any).manual_order_date || sofiaToday()
  } else {
    // 4–5. Номер от общия брояч на регистъра (деловодна година 15.09–14.09) и запис в orders (РД-08)
    if (register) {
      const order = await insertNumberedOrder(supabase, sofiaToday(), {
        title: `Заповед за заместване на ${absentName}`,
        nomenclature_item: 'РД-08',
        description: `Заместник: ${subName}, ${group ? 'периоди ' + group.map(g => `${g.date_from.split('-').reverse().join('.')}–${g.date_to.split('-').reverse().join('.')}`).join(', ') : `период ${sub.date_from.split('-').reverse().join('.')}–${sub.date_to.split('-').reverse().join('.')}`}`,
        created_by: me?.id || null,
        without_hours: noHours,
      })
      if ('error' in order) return { error: 'Грешка при създаване на заповедта: ' + order.error }
      orderDate = sofiaToday(); orderNumber = order.number
      // 6. Връзваме заповедта към заместването (+ към редовете на разпределението — те са покрити от нея)
      const { error: linkErr } = await supabase.from('substitutions').update({ substitution_order_id: order.id }).in('id', group ? group.map(g => g.id) : [substitutionId])
      if (linkErr) {
        // без връзка заповедта остава „сираче“, а нов опит би взел втори номер → махаме я и казваме
        await supabase.from('orders').delete().eq('id', order.id)
        return { error: 'Заповедта не се свърза със заместването (' + linkErr.message + '). Нищо не е вписано — опитайте пак.' }
      }
      await supabase.from('substitution_assignments').update({ order_id: order.id }).eq('substitution_id', substitutionId).is('order_id', null)
      ;(sub as any).substitution_order_id = order.id
    } else {
      const no = await previewOrderNo(supabase)
      orderDate = no.orderDate; orderNumber = no.orderNumber
    }
  }

    // Няколко заместника (ако има разпределение)
  const asCols = 'date_from, date_to, over_norm, sub:staff_profiles!substitution_assignments_substitute_staff_id_fkey(first_name, last_name, position)'
  const withP: any = await supabase.from('substitution_assignments')
    .select(asCols + ', periods, order_id').eq('substitution_id', substitutionId).order('date_from')
  const assignsAll: any[] | null = withP.error
    ? (await supabase.from('substitution_assignments').select(asCols).eq('substitution_id', substitutionId).order('date_from')).data
    : withP.data
  // издадената заповед покрива само своите редове; дните на заместник на заместника са в негова заповед
  const mainId = (sub as any).substitution_order_id || null
  const assigns = (assignsAll || []).filter((a: any) => !mainId || a.order_id === undefined || a.order_id === mainId)
  const substitutes = assigns.map((a: any) => ({
    periods: a.periods?.length ? a.periods as number[] : null,   // само тези часове (заместване по часове)
    name: a.sub ? `${a.sub.first_name} ${a.sub.last_name}` : '',
    position: a.sub?.position || 'учител',
    // лекторски/вътрешно е избор за ЦЯЛОТО заместване (иначе т.1 и т.3 си противоречат)
    from: a.date_from, to: a.date_to, overNorm: sub.bsch_eligible === true ? true : overNorm,
  }))
  // ЗДУД за контрол
  const { data: zdud } = await supabase.from('staff_profiles').select('first_name, last_name').eq('role', 'zdud').eq('is_active', true).limit(1).maybeSingle()

  revalidatePath('/substitutions')

  // Данни за Word генератора (клиентът вика saveAs)
  return {
    success: true,
    data: {
      orderNumber, orderDate,
      absentName, substituteName: subName,
            substitutePosition: (sub.sub as any)?.position || 'учител',
      absentPosition: (sub.absent as any)?.position || 'учител',
      className: noHours ? '' : bySlot.length ? Array.from(new Set(bySlot.map(s => s.cls).filter(Boolean))).join(', ') : '—',
      holderType: bySlot.some(s => (s.cls || '').startsWith('ИФО')) && !bySlot.some(s => !(s.cls || '').startsWith('ИФО')) ? 'ifo' : 'class',
      reason: sub.reason || 'vacation',
      overNorm: sub.bsch_eligible === true ? true : overNorm,
      leaveRef: sub.leave_order_number ? `заповед за отпуск № ${sub.leave_order_number}` : (sub.reason === 'sick' ? 'болничен лист' : 'заявление'),
      dateFrom: group ? group[0].date_from : sub.date_from, dateTo: group ? group[group.length - 1].date_to : sub.date_to,
      periods: group ? group.map(g => ({ from: g.date_from, to: g.date_to })) : undefined,
      zdudName: zdud ? `${zdud.first_name} ${zdud.last_name}` : '',
            yearName: cy?.name || '',
      rate: effectiveRates(await loadLecturerRates(supabase)).sub,   // € за учебен час на заместника (и по НП)
      isBsch: sub.bsch_eligible === true && !noNpDays,
      npSplit, funding,
      noHours, weekHours, targetHours, placedHours,
      days: noHours ? [] : days,
      substitutes,
    },
  }
}
// ── ПРЕИЗДАВАНЕ НА ИЗДАДЕНА ЗАПОВЕД ──
// По избор от редакцията (и при вече започнало заместване) → след нея заповедта се изтегля отново със СЪЩИЯ номер и дата
// (generateSubstitution вижда, че е издадена, и не взима нов номер). Тук: записът в регистъра следва новото
// (заглавие, описание), старото подписано копие се маха, а новото разпределение по дни се връзва към заповедта.
export async function prepareReissue(substitutionId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  const { data: sub } = await supabase.from('substitutions')
    .select(`date_from, date_to, substitution_order_id, manual_order_number,
      absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name),
      sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name)`)
    .eq('id', substitutionId).single()
  if (!sub) return { error: 'Заместването не е намерено' }
  // ръчен номер (деловодството) → в регистъра на JORDAN няма запис; Word излиза пак с ръчния номер
  if (!sub.substitution_order_id) return (sub as any).manual_order_number ? { success: true } : { error: 'Заместването няма издадена заповед' }
  const nm = (p: any) => (p ? `${p.first_name} ${p.last_name}` : '')
  const d = (iso: string) => iso.split('-').reverse().join('.')
  const { error } = await supabase.from('orders').update({
    title: `Заповед за заместване на ${nm(sub.absent)}`,
    description: `Заместник: ${nm(sub.sub)}, период ${d(sub.date_from)}–${d(sub.date_to)} (преиздадена)`,
    file_url: null, file_name: null,
  }).eq('id', sub.substitution_order_id)
  if (error) return { error: 'Регистърът не се обнови: ' + error.message }
  await supabase.from('substitution_assignments').update({ order_id: sub.substitution_order_id }).eq('substitution_id', substitutionId).is('order_id', null)
  revalidatePath('/substitutions')
  revalidatePath('/orders')
  return { success: true }
}

// ── ЗАМЕСТНИК НА ЗАМЕСТНИКА ──
// Заместникът се разболява/отсъства по време на заместване: дните му в това заместване минават към друг човек.
// Заместването си остава на титуляря (неговият член от КТ, НП, заповед за отпуск) — сменя се само кой поема дните.
// Издадената заповед не се пипа; новият заместник получава нова заповед (generatePartOrder).
// Подменя разпределението по дни „всичко или нищо“: ако новото не се запише, връща старото.
// (Досега: изтриване → запис; при грешка в записа разпределението изчезваше.)
function replaceAssignments(supabase: any, substitutionId: string, rows: Record<string, unknown>[]): Promise<string | null> {
  return replaceRows(supabase, 'substitution_assignments', { substitution_id: substitutionId }, rows)
}

export async function reassignCoverage(substitutionId: string, fromStaffId: string, toStaffId: string, from: string, to: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  if (!toStaffId) return { error: 'Избери кой поема дните' }
  if (toStaffId === fromStaffId) return { error: 'Избери друг колега' }
  const { data: sub } = await supabase.from('substitutions')
    .select('absent_staff_id, substitute_staff_id, date_from, date_to, substitution_order_id').eq('id', substitutionId).single()
  if (!sub) return { error: 'Заместването не е намерено' }
  if (toStaffId === sub.absent_staff_id) return { error: 'Не може отсъстващият да замества сам себе си' }
  const res = await supabase.from('substitution_assignments')
    .select('substitute_staff_id, date_from, date_to, over_norm, periods, order_id').eq('substitution_id', substitutionId).order('date_from')
  if (res.error) return { error: 'Пуснете SQL файла 2026-10-30_substitution_part_orders.sql (заместник на заместника)' }
  const base: any[] = res.data && res.data.length ? res.data
    : sub.substitute_staff_id ? [{ substitute_staff_id: sub.substitute_staff_id, date_from: sub.date_from, date_to: sub.date_to, over_norm: true, periods: null, order_id: sub.substitution_order_id || null }] : []
  const out: any[] = []
  let moved = false
  for (const r of base) {
    if (r.substitute_staff_id !== fromStaffId || r.date_to < from || r.date_from > to) { out.push(r); continue }
    const lo = r.date_from > from ? r.date_from : from
    const hi = r.date_to < to ? r.date_to : to
    if (r.date_from < lo) out.push({ ...r, date_to: addDays(lo, -1) })
    out.push({ ...r, substitute_staff_id: toStaffId, date_from: lo, date_to: hi, order_id: null })
    if (r.date_to > hi) out.push({ ...r, date_from: addDays(hi, 1) })
    moved = true
  }
  if (!moved) return { error: 'В тези дни колегата не замества в това заместване' }
  const err = await replaceAssignments(supabase, substitutionId, out.map(({ periods, ...r }) => ({
    substitution_id: substitutionId, substitute_staff_id: r.substitute_staff_id, date_from: r.date_from, date_to: r.date_to,
    over_norm: r.over_norm !== false, order_id: r.order_id ?? null, ...(periods && periods.length ? { periods } : {}),
  })))
  if (err) return { error: err }
  revalidatePath('/substitutions')
  return { success: true }
}

// ── КОГО ЗАМЕСТВА ОТСЪСТВАЩИЯТ в тези дни ──
// Когато колега отсъства, трябва да се покрият ВСИЧКИ часове, които е щял да работи: и неговите (разписанието),
// и тези, в които той замества друг. Тук — вторите: по едно на всяко заместване, с дните и часовете.
// Пропускат се дните, вече отбелязани „без заместник (съвместяване)“, и тези, вече прехвърлени на друг.
export type CoverDuty = { subId: string; titular: string; from: string; to: string; hasOrder: boolean; days: { iso: string; hours: string[] }[]; runs: { from: string; to: string }[] }
export async function getCoverDuties(staffId: string, from: string, to: string): Promise<CoverDuty[]> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !staffId || !from || !to || from > to) return []
  const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
  const { data: subs } = await supabase.from('substitutions')
    .select('id, absent_staff_id, substitute_staff_id, date_from, date_to, substitution_order_id, absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name)')
    .lte('date_from', to).gte('date_to', from).neq('absent_staff_id', staffId)
  if (!subs?.length) return []
  // „по образец“ не е задължение „по заповед“: часовете на титуляря вече СА часовете на назначения —
  // заместникът му ги получава от самото отсъствие (иначе същата група се дава на двама)
  const ctr = await supabase.from('substitutions').select('id').in('id', subs.map((x: any) => x.id)).eq('cover_type', 'contract')
  const ctrIds = new Set((ctr.error ? [] : ctr.data || []).map((x: any) => x.id))
  const subsX = (subs as any[]).filter(x => !ctrIds.has(x.id))
  if (!subsX.length) return []
  const assignMap = await assignmentsBySub(supabase, subsX.map((x: any) => x.id))
  const nc = await supabase.from('substitution_no_cover').select('substitution_id, date_from, date_to').eq('staff_id', staffId).lte('date_from', to).gte('date_to', from)
  const noCover: Record<string, Range[]> = {}
  ;(nc.error ? [] : nc.data || []).forEach((n: any) => { (noCover[n.substitution_id] ||= []).push({ from: n.date_from, to: n.date_to }) })

  const out: CoverDuty[] = []
  for (const sub of subsX) {
    const ranges = coverageOf(sub, assignMap[sub.id])[staffId]
    if (!ranges) continue
    const lo = sub.date_from > from ? sub.date_from : from
    const hi = sub.date_to < to ? sub.date_to : to
    const byTerm = await slotsByTerm(supabase, sub.absent_staff_id, cy?.id)
    const days = (await workdays(supabase, lo, hi))
      .filter(w => inRanges(w.iso, ranges) && !inRanges(w.iso, noCover[sub.id] || []))
      .map(w => ({
        iso: w.iso,
        hours: coveredItems(w.iso, byTerm.on(w.iso, w.term).filter(x => x.day === w.dow).sort((a, b) => a.period - b.period), ranges)
          .map(x => `${PERIOD_LABEL[x.period] ?? x.period}${x.period <= 7 ? '. час' : ''} · ${x.cls}${x.subject ? ' — ' + x.subject : ''}`),
      }))
      .filter(d => d.hours.length > 0)
    if (!days.length) continue
    // непрекъснати отрязъци без дните „без заместник“ — за прехвърлянето (да не прехвърли и тях)
    let runs = [{ from: days[0].iso, to: days[days.length - 1].iso }]
    ;(noCover[sub.id] || []).forEach(c => {
      runs = runs.flatMap(r => {
        if (c.to < r.from || c.from > r.to) return [r]
        const parts: { from: string; to: string }[] = []
        if (c.from > r.from) parts.push({ from: r.from, to: addDays(c.from, -1) })
        if (c.to < r.to) parts.push({ from: addDays(c.to, 1), to: r.to })
        return parts
      })
    })
    out.push({
      subId: sub.id, titular: sub.absent ? `${sub.absent.first_name} ${sub.absent.last_name}` : '—',
      from: days[0].iso, to: days[days.length - 1].iso, hasOrder: !!sub.substitution_order_id, days, runs,
    })
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.titular.localeCompare(b.titular, 'bg'))
}

// Заместник на заместника НЕ Е НУЖЕН: заместникът отсъства, но децата са поети по съвместяване.
// Без нова заповед и без лекторски — дните на отсъстващия заместник и без това отпадат от декларациите му.
// Записът само пази следа и маха предупреждението „кой поема часовете“.
export async function markNoCover(substitutionId: string, staffId: string, from: string, to: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  if (!substitutionId || !staffId || !from || !to || from > to) return { error: 'Невалиден период' }
  const { data: me } = await supabase.from('staff_profiles').select('id').eq('user_id', user.id).single()
  const { error } = await supabase.from('substitution_no_cover').insert({
    substitution_id: substitutionId, staff_id: staffId, date_from: from, date_to: to, created_by: me?.id || null,
  })
  if (error) return { error: /does not exist|schema cache/i.test(error.message) ? 'Пуснете SQL файла 2026-12-04_substitution_no_cover.sql' : error.message }
  revalidatePath('/substitutions')
  return { success: true }
}

export async function undoNoCover(id: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  const { error } = await supabase.from('substitution_no_cover').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidatePath('/substitutions')
  return { success: true }
}

// ── Дни без заместник (при разпределение по дни между няколко колеги) ──
// Учебен ден, в който отсъстващият има часове, а никой от разпределението не го покрива
// (и не е отбелязан „нарочно без заместник“). Връща непрекъснати отрязъци по заместване.
export async function getCoverageGaps(items: {
  id: string; absentId: string; from: string; to: string
  assigns: { from: string; to: string }[]; okCuts: { from: string; to: string }[]
}[]): Promise<Record<string, { from: string; to: string; days: string[] }[]>> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const out: Record<string, { from: string; to: string; days: string[] }[]> = {}
  if (!user || items.length === 0) return out
  const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
  const lo = items.reduce((m, x) => x.from < m ? x.from : m, items[0].from)
  const hi = items.reduce((m, x) => x.to > m ? x.to : m, items[0].to)
  await workdays(supabase, lo, hi)   // календарът — с едно четене за всички
  const absents = Array.from(new Set(items.map(x => x.absentId)))
  const slots = await Promise.all(absents.map(a => slotsByTerm(supabase, a, cy?.id)))
  const byAbsent: Record<string, TermSlots> = Object.fromEntries(absents.map((a, i) => [a, slots[i]]))
  for (const it of items) {
    const bt = byAbsent[it.absentId]
    const wds = await workdays(supabase, it.from, it.to)
    const known = bt[1].length > 0 || bt[2].length > 0 || wds.some(w => bt.on(w.iso, w.term).length > 0)
    const runs: { from: string; to: string; days: string[] }[] = []
    let cur: { from: string; to: string; days: string[] } | null = null
    for (const w of wds) {
      const hasHours = !known || bt.on(w.iso, w.term).some(s => s.day === w.dow)
      const covered = it.assigns.some(a => a.from <= w.iso && a.to >= w.iso)
      const ok = it.okCuts.some(c => c.from <= w.iso && c.to >= w.iso)
      if (hasHours && !covered && !ok) {
        if (cur) { cur.to = w.iso; cur.days.push(w.iso) } else { cur = { from: w.iso, to: w.iso, days: [w.iso] }; runs.push(cur) }
      } else if (covered || ok) cur = null   // покрит / нарочно непокрит ден прекъсва отрязъка; ден без часове — не
    }
    if (runs.length) out[it.id] = runs
  }
  return out
}

// Ден без заместник → колега го поема: нов ред в разпределението (без заповед).
// Ако заповедта за заместването вече е издадена — под реда излиза „Поема дни“ за отделна заповед.
export async function assignGapDays(substitutionId: string, toStaffId: string, from: string, to: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  if (!toStaffId) return { error: 'Избери кой поема дните' }
  if (!from || !to || from > to) return { error: 'Невалиден период' }
  const { data: sub } = await supabase.from('substitutions')
    .select('absent_staff_id, over_norm, bsch_eligible').eq('id', substitutionId).single()
  if (!sub) return { error: 'Заместването не е намерено' }
  if (toStaffId === sub.absent_staff_id) return { error: 'Не може отсъстващият да замества сам себе си' }
  const { data: rows } = await supabase.from('substitution_assignments')
    .select('substitute_staff_id, date_from, date_to').eq('substitution_id', substitutionId).order('date_from')
  if ((rows || []).some((r: any) => r.date_from <= to && r.date_to >= from)) return { error: 'Част от тези дни вече са разпределени — обнови страницата' }
  const { error } = await supabase.from('substitution_assignments').insert({
    substitution_id: substitutionId, substitute_staff_id: toStaffId, date_from: from, date_to: to,
    over_norm: sub.bsch_eligible === true ? true : sub.over_norm !== false, order_id: null,
  })
  if (error) return { error: error.message }
  // представителният заместник е този с най-ранния ден (както при запис от формата)
  const first: any = (rows || [])[0]
  if (!first || from < first.date_from) await supabase.from('substitutions').update({ substitute_staff_id: toStaffId }).eq('id', substitutionId)
  revalidatePath('/substitutions')
  return { success: true }
}

// Отделна заповед за част от заместването (заместник на заместника): само дните/часовете на този колега,
// които не са в издадената заповед. Ако вече има своя заповед — изтегля се пак, със същия номер.
export async function generatePartOrder(substitutionId: string, staffId: string, forceHours: boolean = false) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  const { data: me } = await supabase.from('staff_profiles').select('id').eq('user_id', user.id).single()
  const { data: sub } = await supabase
    .from('substitutions')
    .select(`id, absent_staff_id, date_from, date_to, reason, leave_order_number, bsch_eligible, kt_article, over_norm, substitution_order_id,
       absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name, position, role)`)
    .eq('id', substitutionId).single()
  if (!sub) return { error: 'Заместването не е намерено' }
  if (isOpenEnd(sub.date_to)) return { error: 'Отсъствието още няма крайна дата, а заповедта се издава за точен период. Въведете докога е и опитайте пак.' }
  const res = await supabase.from('substitution_assignments')
    .select('id, date_from, date_to, periods, order_id').eq('substitution_id', substitutionId).eq('substitute_staff_id', staffId).order('date_from')
  if (res.error) return { error: 'Пуснете SQL файла 2026-10-30_substitution_part_orders.sql (заместник на заместника)' }
  const mine: any[] = res.data || []
  const own = mine.filter(a => a.order_id && a.order_id !== sub.substitution_order_id)
  const existingId: string | null = own[0]?.order_id || null
  const parts = existingId ? own.filter(a => a.order_id === existingId) : mine.filter(a => !a.order_id)
  if (parts.length === 0) return { error: 'Няма дни за отделна заповед за този колега' }
  const { data: person } = await supabase.from('staff_profiles').select('first_name, last_name, position').eq('id', staffId).single()
  const subName = person ? `${person.first_name} ${person.last_name}` : ''
  const absentName = sub.absent ? `${(sub.absent as any).first_name} ${(sub.absent as any).last_name}` : ''

  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).single()
  const byTerm = await slotsByTerm(supabase, sub.absent_staff_id, cy?.id)
  const ranges: Range[] = parts.map(a => ({ from: a.date_from, to: a.date_to, periods: a.periods?.length ? a.periods : null }))
  const from = parts.map(a => a.date_from).sort()[0]
  const to = parts.map(a => a.date_to).sort().slice(-1)[0]
  const wds = (await workdays(supabase, from, to)).filter(w => inRanges(w.iso, ranges))
  const covered = wds.map(wd => ({ wd, items: coveredItems(wd.iso, byTerm.on(wd.iso, wd.term).filter(s => s.day === wd.dow), ranges) }))
  const days = covered.map(({ wd, items }) => ({ date: wd.iso.split('-').reverse().join('.'), items: items.map(s => ({ period: s.period, subject: s.subject, cls: s.cls })) }))
  const bySlot = covered.flatMap(c => c.items)

  // НП / бюджет по дни — по правилата на заместването на титуляря (чл. 162: първите 2 дни; няколко члена)
  let funding: { np: { from: string; to: string }[]; budget: { from: string; to: string }[] } | null = null
  const isBsch = sub.bsch_eligible === true
  if (isBsch) {
    const npSet = await npDays(supabase, sub as any, (await ktPartsBySub(supabase, [substitutionId]))[substitutionId] || [])
    if (npSet !== null) {
      const runs = { np: [] as { from: string; to: string }[], budget: [] as { from: string; to: string }[] }
      let cur: { kind: 'np' | 'budget'; from: string; to: string } | null = null
      for (const w of wds) {
        const kind = npSet.has(w.iso) ? 'np' : 'budget'
        if (cur && cur.kind === kind) cur.to = w.iso
        else { if (cur) runs[cur.kind].push({ from: cur.from, to: cur.to }); cur = { kind, from: w.iso, to: w.iso } }
      }
      if (cur) runs[cur.kind].push({ from: cur.from, to: cur.to })
      if (runs.np.length && runs.budget.length) funding = runs
    }
  }
  const overNorm = isBsch ? true : (sub as any).over_norm !== false

  // пълно ли е разписанието на титуляря (иначе заповедта е без часове — като основната)
  const normTerm = wds.length ? wds[0].term : 1
  const normSlots = byTerm.on(wds.length ? wds[0].iso : from, normTerm)
  const weekHours = Math.round(normSlots.reduce((a, s) => a + (s.w ?? 1), 0) * 10) / 10
  const planH = await planWeekHours(supabase, cy?.id, sub.absent_staff_id, normTerm)
  const noHours = scheduleIncomplete((sub.absent as any)?.role, planH, normSlots.length, weekHours, forceHours)

  let orderNumber = '', orderDate = ''
  if (existingId) {
    const o = await orderInfo(supabase, existingId)
    orderNumber = o?.number || '…………'; orderDate = o?.date || sofiaToday()
    if (!noHours) await supabase.from('orders').update({ without_hours: false }).eq('id', existingId)
  } else {
    const fmtD = (d: string) => d.split('-').reverse().join('.')
    const order = await insertNumberedOrder(supabase, sofiaToday(), {
      title: `Заповед за заместване на ${absentName}`,
      nomenclature_item: 'РД-08',
      description: `Заместник: ${subName}, период ${fmtD(from)}–${fmtD(to)} (поема дните на друг заместник)`,
      created_by: me?.id || null,
      without_hours: noHours,
    })
    if ('error' in order) return { error: 'Грешка при създаване на заповедта: ' + order.error }
    orderNumber = order.number; orderDate = sofiaToday()
    await supabase.from('substitution_assignments').update({ order_id: order.id }).in('id', parts.map(a => a.id))
  }

  const { data: zdud } = await supabase.from('staff_profiles').select('first_name, last_name').eq('role', 'zdud').eq('is_active', true).limit(1).maybeSingle()
  revalidatePath('/substitutions')
  return {
    success: true,
    data: {
      orderNumber, orderDate,
      absentName, substituteName: subName,
      substitutePosition: person?.position || 'учител',
      absentPosition: (sub.absent as any)?.position || 'учител',
      className: noHours ? '' : bySlot.length ? Array.from(new Set(bySlot.map(x => x.cls).filter(Boolean))).join(', ') : '—',
      holderType: bySlot.some(x => (x.cls || '').startsWith('ИФО')) && !bySlot.some(x => !(x.cls || '').startsWith('ИФО')) ? 'ifo' : 'class',
      reason: sub.reason || 'vacation',
      overNorm,
      leaveRef: sub.leave_order_number ? `заповед за отпуск № ${sub.leave_order_number}` : (sub.reason === 'sick' ? 'болничен лист' : 'заявление'),
      dateFrom: from, dateTo: to,
      zdudName: zdud ? `${zdud.first_name} ${zdud.last_name}` : '',
      yearName: cy?.name || '',
      rate: effectiveRates(await loadLecturerRates(supabase)).sub,
      isBsch,
      npSplit: null, funding,
      noHours, weekHours, targetHours: planH > 0 ? Math.round(planH * 10) / 10 : WEEK_NORM, placedHours: planH > 0 ? normSlots.length : weekHours,
      days: noHours ? [] : days,
      substitutes: [],
    },
  }
}

// ── Данни за ДЕКЛАРАЦИЯ на заместника (НП Приложение 2 или вътрешна) ──
export async function getDeclarationData(substitutionId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: me } = await supabase.from('staff_profiles').select('id').eq('user_id', user.id).single()

  const { data: sub } = await supabase
    .from('substitutions')
    .select(`id, absent_staff_id, substitute_staff_id, date_from, date_to, bsch_eligible, substitution_order_id, manual_order_number, manual_order_date,
      absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name),
      sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name, position)`)
    .eq('id', substitutionId).single()
  if (!sub) return { error: 'Не е намерено' }
  if (isOpenEnd(sub.date_to)) return { error: 'Отсъствието е без крайна дата. Въведете докога е и опитайте пак.' }

  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).single()

  // заповедта за заместване (ако е издадена) — за orderRef
  let orderRef = 'Заповед № …'
  if (sub.substitution_order_id) {
    const o = await orderInfo(supabase, sub.substitution_order_id)
    if (o?.number) orderRef = `Заповед № ${orderRefText(o.number, o.date)}`
  } else if ((sub as any).manual_order_number) {
    orderRef = `Заповед № ${orderRefText((sub as any).manual_order_number, (sub as any).manual_order_date)}`
  }

  // часовете на отсъстващия — по срокове
  const byTerm = await slotsByTerm(supabase, sub.absent_staff_id, cy?.id)

  // разгъваме по работни дни
  const out: { date: string; cls: string; subject: string; hours: number }[] = []
   const wds = await workdays(supabase, sub.date_from, sub.date_to)
  for (const w of wds) {
    const wd = w.dow
    const dayItems = byTerm.on(w.iso, w.term).filter(s => s.day === wd)
    const dateStr = w.iso.split('-').reverse().join('.')
    if (dayItems.length > 0) {
      const byCls: Record<string, { subjects: string[]; hours: number }> = {}
      dayItems.forEach(it => {
        if (!byCls[it.cls]) byCls[it.cls] = { subjects: [], hours: 0 }
        if (it.subject && !byCls[it.cls].subjects.includes(it.subject)) byCls[it.cls].subjects.push(it.subject)
        byCls[it.cls].hours++
      })
      Object.entries(byCls).forEach(([cls, v]) => out.push({ date: dateStr, cls, subject: v.subjects.join('; '), hours: v.hours }))
    }
  }
  const totalHours = out.reduce((a, r) => a + r.hours, 0)

  const MONTHS = ['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември']
  const monthName = MONTHS[new Date(sub.date_from + 'T00:00').getMonth()]

  return {
    success: true,
    isBsch: sub.bsch_eligible === true,
    data: {
      substituteName: sub.sub ? `${(sub.sub as any).first_name} ${(sub.sub as any).last_name}` : '',
      substitutePosition: (sub.sub as any)?.position || 'учител',
      absentName: sub.absent ? `${(sub.absent as any).first_name} ${(sub.absent as any).last_name}` : '',
      orderRef, monthName,
      periodFrom: sub.date_from, periodTo: sub.date_to,
      yearName: cy?.name || '',
      rows: out, totalHours,
    },
  }
}
// ── Няколко заместника (под-периоди) ──
export async function getAssignments(substitutionId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('substitution_assignments')
    .select('*')
    .eq('substitution_id', substitutionId).order('date_from')
  return { data: data || [] }
}

export async function saveAssignments(substitutionId: string, rows: { substitute_staff_id: string; date_from: string; date_to: string; over_norm: boolean; periods?: number[] | null; order_id?: string | null }[]) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  // по часове — само ако колоната я има (иначе старото разпределение не се трие)
  if (rows.some(r => r.periods && r.periods.length)) {
    const { error: pErr } = await supabase.from('substitution_assignments').select('periods').limit(1)
    if (pErr) return { error: 'Пуснете SQL файла 2026-10-09_substitution_assignment_periods.sql (заместване по часове)' }
  }
  // Заповедите на частите (заместник на заместника): нов ред наследява заповедта на стар ред на същия
  // човек, който го съдържа. Издадената заповед не се пипа — нови дни/хора остават „за нова заповед“.
  const oldRes = await supabase.from('substitution_assignments').select('substitute_staff_id, date_from, date_to, order_id').eq('substitution_id', substitutionId)
  const hasOrderCol = !oldRes.error
  let old: any[] = oldRes.data || []
  const { data: s0 } = hasOrderCol
    ? await supabase.from('substitutions').select('substitute_staff_id, date_from, date_to, substitution_order_id').eq('id', substitutionId).maybeSingle()
    : { data: null as any }
  if (hasOrderCol && old.length === 0 && s0?.substitution_order_id && s0.substitute_staff_id) old = [{ ...s0, order_id: s0.substitution_order_id }]
  // Свързана (вече издадена) заповед, а нито един ред от разпределението още няма заповед → тя покрива
  // ЦЯЛОТО разпределение (не са „дни след заповедта“ — те се появяват само ако някой ред вече е с нея).
  const coverAll: string | null = hasOrderCol && s0?.substitution_order_id && !old.some(o => o.order_id) ? s0.substitution_order_id : null
  const orderOf = (r: { substitute_staff_id: string; date_from: string; date_to: string }) =>
    coverAll ?? old.find(o => o.order_id && o.substitute_staff_id === r.substitute_staff_id && o.date_from <= r.date_from && o.date_to >= r.date_to)?.order_id ?? null
  // подменяме старите с новите „всичко или нищо“ (при грешка старото разпределение се връща)
  // periods само ако има разделяне по часове (без миграцията колоната я няма)
  const err = await replaceAssignments(supabase, substitutionId, rows.map(({ periods, order_id, ...r }: any) => ({
    substitution_id: substitutionId, ...r,
    ...(periods && periods.length ? { periods } : {}),
    ...(hasOrderCol ? { order_id: order_id !== undefined ? order_id : orderOf(r) } : {}),
  })))
  if (err) return { error: /periods/.test(err) ? 'Пуснете SQL файла 2026-10-09_substitution_assignment_periods.sql (заместване по часове)' : err }
  revalidatePath('/substitutions')
  return { success: true }
}
// ── МЕСЕЧНА обобщена декларация за ЗАМЕСТВАНЕ (всички замествания на заместника за месеца) ──
export async function getMonthlyDeclaration(first: string, last: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: me } = await supabase.from('staff_profiles').select('id, first_name, middle_name, last_name, position').eq('user_id', user.id).single()
  if (!me) return { error: 'Профил не е намерен' }

  // колегата генерира от 5-то число след периода до срока (deadlineOf) (сеп.–окт. заедно, после по месеци)
  const pc = checkDeclarablePeriod(first, last, 'sub')
  if (!pc.ok) return { error: pc.error }
  // без замествания — празни данни (не грешка), за да се изтеглят декларациите над норматив / ИФО
  return buildMonthlyDeclaration(supabase, me, first, last, true)
}

// Преглед „Какво ще влезе“ — същите редове, но без ограничението за срока (само четене на моите замествания).
// Изтеглянето пак минава през getMonthlyDeclaration, което пази срока.
export async function getMyMonthlyPreview(first: string, last: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: me } = await supabase.from('staff_profiles').select('id, first_name, middle_name, last_name, position').eq('user_id', user.id).single()
  if (!me) return { error: 'Профил не е намерен' }
  return buildMonthlyDeclaration(supabase, me, first, last, true)
}

// Същите редове като в декларацията на колегата — за „Отчитане лекторски“ (управа и деловодство)
export async function getMonthlyDeclarationFor(staffId: string, first: string, last: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: viewer } = await supabase.from('staff_profiles').select('role').eq('user_id', user.id).single()
  if (!['admin', 'zdud', 'director', 'secretary'].includes(viewer?.role || '')) return { error: 'Нямате права' }
  const { data: me } = await supabase.from('staff_profiles').select('id, first_name, middle_name, last_name, position').eq('id', staffId).single()
  if (!me) return { error: 'Профил не е намерен' }
  return buildMonthlyDeclaration(supabase, me, first, last, false, true)
}

// withEdits — с корекциите на колегата (за управата); колегата сам ги прилага в картата си (за да може да ги върне)
async function buildMonthlyDeclaration(supabase: any, me: { id: string; first_name: string; middle_name?: string | null; last_name: string; position?: string | null }, first: string, last: string, allowEmpty = false, withEdits = false) {
  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).single()

  // всички мои замествания, застъпващи месеца — като основен заместник ИЛИ в разпределение по дни
  const { data: myAs } = await supabase.from('substitution_assignments').select('substitution_id').eq('substitute_staff_id', me.id)
  const asIds = Array.from(new Set((myAs || []).map((a: any) => a.substitution_id)))
  let q = supabase
    .from('substitutions')
    .select(`id, absent_staff_id, substitute_staff_id, date_from, date_to, bsch_eligible, kt_article, over_norm, substitution_order_id, manual_order_number, manual_order_date,
      absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name)`)
    .lte('date_from', last).gte('date_to', first)
  q = asIds.length > 0 ? q.or(`substitute_staff_id.eq.${me.id},id.in.(${asIds.join(',')})`) : q.eq('substitute_staff_id', me.id)
  const { data: subs } = await q
  if (!subs || subs.length === 0) {
    if (!allowEmpty) return { error: 'Няма замествания за този месец' }
    // колегата: без замествания — празни данни (името и ставката трябват за ръчно добавено заместване)
    return { success: true, data: {
      substituteName: [me.first_name, me.middle_name, me.last_name].filter(Boolean).join(' '),
      substitutePosition: me.position || 'учител',
      periodFrom: first, periodTo: last,
      monthName: `периода ${first.split('-').reverse().join('.')} – ${last.split('-').reverse().join('.')}`, year: new Date(first).getFullYear(), yearName: cy?.name || '',
      rows: [], totalHours: 0, npHours: 0, budgetHours: 0,
      rate: effectiveRates(await loadLecturerRates(supabase)).sub,
    } }
  }
  const assignMap = await assignmentsBySub(supabase, subs.map((x: any) => x.id))
  const ktMap = await ktPartsBySub(supabase, subs.map((x: any) => x.id))
  const partOrders = await partOrderRangesBySub(supabase, subs as any[])
  const absMap = await absenceRanges(supabase, first, last)
  const myEdits = withEdits ? (await subEditsFor(supabase, first, last, [me.id]))[me.id] : undefined
  // поправките при проверката — винаги (и колегата вижда декларацията с тях)
  const myCuts = (await loadCheckCuts(supabase, first, last, [me.id])).sub[me.id]
  // махнатите часове (за „Отчитане“ и за колегата — задраскани, с колко са били; by — кой ги е махнал)
  const removed: { subId: string; date: string; cls: string; bsch: boolean; hours: number; orig: number; absentName: string; by: 'self' | 'check' }[] = []


  // selfHours — след корекцията на колегата (преди проверката); cut — махнати при проверката
  const rows: { subId: string; date: string; orderRef: string; cls: string; subject: string; hours: number; orig?: number; selfHours?: number; cut?: number; items?: { period: number; subject: string }[]; bsch: boolean; kt: string; absentName: string }[] = []

  for (const sub of subs) {
    // само моите дни в това заместване
    const myRanges = coverageOf(sub as any, assignMap[sub.id])[me.id] || []
    if (myRanges.length === 0) continue
    // orderRef — „011/18.09.2026г.“; ръчният номер е без дата → добавяме датата на заповедта
    let orderRef = '—'
    if (sub.substitution_order_id) {
      const o = await orderInfo(supabase, sub.substitution_order_id)
      if (o?.number) orderRef = orderRefText(o.number, o.date)
    } else if (sub.manual_order_number) {
      orderRef = orderRefText(sub.manual_order_number, sub.manual_order_date)
    }
    // заместник на заместника — дните по моя (отделна) заповед получават нейния номер; останалите — основната
    // часовете на отсъстващия — по срокове
    const byTerm = await slotsByTerm(supabase, sub.absent_staff_id, cy?.id)

    // само учебните дни в ПРЕСЕЧЕНИЕТО на заместването и месеца
    const lo = sub.date_from > first ? sub.date_from : first
    const hi = sub.date_to < last ? sub.date_to : last
    const wds = await workdays(supabase, lo, hi)
    const npSet = await npDays(supabase, sub, ktMap[sub.id])
    for (const w of wds) {
      if (!inRanges(w.iso, myRanges)) continue
      if (isAbsentOn(absMap, me.id, w.iso)) continue   // в този ден самият аз отсъствам — не съм заместил
      const isNp = npSet === null ? true : npSet.has(w.iso)
      // вътрешно заместване (в рамките на нормата) не се плаща → не влиза в бюджетната декларация
      if (!isNp && (sub as any).over_norm === false) continue
      const allItems = coveredItems(w.iso, byTerm.on(w.iso, w.term).filter(s => s.day === w.dow), myRanges)
      if (allItems.length === 0) continue
      const both = applyBothEdits(myEdits, myCuts, sub.id, w.iso, allItems)
      const dayItems = both.kept
      const dateStr = w.iso.split('-').reverse().join('.')
      // по паралелка: колко бяха преди корекцията и колко — след корекцията на колегата
      const origBy: Record<string, number> = {}, selfBy: Record<string, number> = {}
      allItems.forEach(it => { origBy[it.cls] = (origBy[it.cls] || 0) + 1 })
      both.self.forEach(it => { selfBy[it.cls] = (selfBy[it.cls] || 0) + 1 })
      const absentNm = sub.absent ? `${(sub.absent as any).first_name} ${(sub.absent as any).last_name}` : ''
      Object.entries(origBy).forEach(([cls, n]) => {
        const left = dayItems.filter(it => it.cls === cls).length
        const self = selfBy[cls] || 0
        if (left === 0) removed.push({ subId: sub.id, date: dateStr, cls, bsch: isNp, hours: 0, orig: self > 0 ? self : n, absentName: absentNm, by: self > 0 ? 'check' : 'self' })
      })
      // по паралелка: предметите с броя часове („Математика (2); Социални умения (1)“)
      const byCls: Record<string, { subjects: Record<string, number>; hours: number; items: { period: number; subject: string }[] }> = {}
      dayItems.forEach(it => {
        if (!byCls[it.cls]) byCls[it.cls] = { subjects: {}, hours: 0, items: [] }
        if (it.subject) byCls[it.cls].subjects[it.subject] = (byCls[it.cls].subjects[it.subject] || 0) + 1
        byCls[it.cls].hours++
        byCls[it.cls].items.push({ period: it.period, subject: it.subject || '' })   // по час — за НП декларацията (тема на всеки час)
      })
      const own = partOrderOn(partOrders, sub.id, me.id, w.iso)
      const dayRef = own?.number ? orderRefText(own.number, own.date) : orderRef
      Object.entries(byCls).forEach(([cls, v]) => rows.push({
        subId: sub.id, date: dateStr, orderRef: dayRef, cls,
        subject: Object.keys(v.subjects).length > 1 ? Object.entries(v.subjects).map(([n, c]) => `${n} (${c})`).join('; ') : Object.keys(v.subjects).join(''),
        hours: v.hours, items: v.items, ...(origBy[cls] !== v.hours ? { orig: origBy[cls] } : {}),
        selfHours: selfBy[cls] || 0, ...((selfBy[cls] || 0) > v.hours ? { cut: (selfBy[cls] || 0) - v.hours } : {}),
               bsch: isNp, kt: ktOn(ktMap[sub.id], sub.kt_article, w.iso),
        absentName: sub.absent ? `${(sub.absent as any).first_name} ${(sub.absent as any).last_name}` : '',
      }))
    }
  }

  rows.sort((a, b) => {
    const [da, ma] = a.date.split('.'), [db, mb] = b.date.split('.')
    return (ma + da).localeCompare(mb + db)
  })
  const totalHours = rows.reduce((a, r) => a + r.hours, 0)
  const npHours = rows.filter(r => r.bsch).reduce((a, r) => a + r.hours, 0)
  const budgetHours = totalHours - npHours

  const MONTHS = ['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември']
  return {
    success: true,
    data: {
      substituteName: [me.first_name, (me as any).middle_name, me.last_name].filter(Boolean).join(' '),
      substitutePosition: me.position || 'учител',
      periodFrom: first, periodTo: last,
      monthName: `периода ${first.split('-').reverse().join('.')} – ${last.split('-').reverse().join('.')}`, year: new Date(first).getFullYear(), yearName: cy?.name || '',
      rows, totalHours, npHours, budgetHours, removed,
      rate: effectiveRates(await loadLecturerRates(supabase)).sub,   // ставка €/час — попълва реда в бюджетната декларация
    },
  }
}
// ── МОН ОТЧЕТ (НП „Без свободен час") — всички НП замествания за период, редове за импорт ──
// Ставката — заместване по НП от „Проверка лекторски“ (lecturer_rates), не от избор в страницата
export async function getMonExport(first: string, last: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  // в МОН файла: ставка на час, която с осигуровките от работодателя не надвишава тавана (7,38 / 1,2332 → 5,98 €)
  const { npMon: rate, npCap, employerPct } = effectiveRates(await loadLecturerRates(supabase))
  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).single()

  // всички НП замествания, застъпващи периода
  const { data: subs } = await supabase
    .from('substitutions')
    .select(`id, absent_staff_id, substitute_staff_id, date_from, date_to, kt_article, substitution_order_id, manual_order_number, manual_order_date, bsch_eligible,
      sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name, position, role)`)
    .eq('bsch_eligible', true)
    .lte('date_from', last).gte('date_to', first)
  if (!subs || subs.length === 0) return { error: 'Няма НП замествания за този период' }

  // разпределения по дни + имената/длъжностите на всички заместници в тях
  const assignMap = await assignmentsBySub(supabase, subs.map((x: any) => x.id))
  const ktMap = await ktPartsBySub(supabase, subs.map((x: any) => x.id))
  const partOrders = await partOrderRangesBySub(supabase, subs as any[])
  const absMap = await absenceRanges(supabase, first, last)
  const edits = await subEditsFor(supabase, first, last)
  const cuts = (await loadCheckCuts(supabase, first, last)).sub
  const extraIds = Array.from(new Set(Object.values(assignMap).flat().map(a => a.staffId)))
  const people: Record<string, { name: string; position: string; role: string }> = {}
  ;(subs as any[]).forEach(x => { if (x.substitute_staff_id && x.sub) people[x.substitute_staff_id] = { name: `${x.sub.first_name} ${x.sub.last_name}`, position: x.sub.position || '', role: x.sub.role || '' } })
  if (extraIds.length > 0) {
    const { data: ppl } = await supabase.from('staff_profiles').select('id, first_name, last_name, position, role').in('id', extraIds)
    ;(ppl || []).forEach((p: any) => { people[p.id] = { name: `${p.first_name} ${p.last_name}`, position: p.position || '', role: p.role || '' } })
  }


  // вече подадените в МОН дни (без SQL файла 2026-12-11_mon_np_limit.sql — няма такива)
  const submitted = new Set<string>()
  {
    const { data: sd, error: sErr } = await supabase.from('mon_np_submitted').select('substitution_id, staff_id, day')
      .in('substitution_id', subs.map((x: any) => x.id)).gte('day', first).lte('day', last)
    if (!sErr) (sd || []).forEach((x: any) => submitted.add(`${x.substitution_id}|${x.staff_id}|${x.day}`))
  }

  // за всяко заместване — брой учебни часове в пресечението с периода
  const rows: any[] = []
  for (const sub of subs) {
    let orderNumber = '', orderDate = ''
    if (sub.substitution_order_id) {
      const o = await orderInfo(supabase, sub.substitution_order_id)
      if (o) { orderNumber = o.number || ''; orderDate = o.date || '' }
    } else if (sub.manual_order_number) {
      orderNumber = sub.manual_order_number; orderDate = sub.manual_order_date || ''
    }
    // часовете на отсъстващия по срок и ден
    const byTerm = await slotsByTerm(supabase, sub.absent_staff_id, cy?.id)
    const dayItems = (iso: string, term: number, dow: number) => byTerm.on(iso, term).filter(x => x.day === dow)
    // учебни дни в пресечението
    const lo = sub.date_from > first ? sub.date_from : first
    const hi = sub.date_to < last ? sub.date_to : last
    // само минали и днешни дни — бъдещите още не са взети (в МОН се подава вече положен труд)
    const today = sofiaToday()
    const wds = (await workdays(supabase, lo, hi)).filter(w => w.iso <= today)
    const parts = ktMap[sub.id]
    const npSet = await npDays(supabase, sub, parts)   // при чл. 162 — само първите 2 работни дни; при няколко члена — по члена на деня
    // по един ред за всеки заместник (и член от КТ) — само неговите дни
    const cov = coverageOf(sub as any, assignMap[sub.id])
    for (const [staffId, ranges] of Object.entries(cov)) {
      // по член от КТ И по заповед (заместник на заместника — дните по отделната заповед са отделен ред)
      const byKt: Record<string, { kt: string; num: string; date: string; hours: number; days: { iso: string; hours: number }[]; removed: number }> = {}
      wds.forEach(w => {
        if ((npSet === null || npSet.has(w.iso)) && inRanges(w.iso, ranges) && !isAbsentOn(absMap, staffId, w.iso)) {
          const kt = ktOn(parts, sub.kt_article, w.iso) || '155'
          const own = partOrderOn(partOrders, sub.id, staffId, w.iso)
          const num = own?.number || orderNumber, date = own?.date || orderDate
          const k = `${kt}|${num}|${date}`
          const r = applyBothEdits(edits[staffId], cuts[staffId], sub.id, w.iso, coveredItems(w.iso, dayItems(w.iso, w.term, w.dow), ranges))
          const b = (byKt[k] ||= { kt, num, date, hours: 0, days: [], removed: 0 })
          // вече подадени в МОН дни не влизат отново (ЕИС ги помни — mon_np_submitted)
          if (submitted.has(`${sub.id}|${staffId}|${w.iso}`)) { (b as any).already = ((b as any).already || 0) + r.kept.length; return }
          b.hours += r.kept.length
          b.removed += r.removed
          if (r.kept.length) b.days.push({ iso: w.iso, hours: r.kept.length })
        }
      })
      for (const { kt, num: oNum, date: oDate, hours, days, removed, ...rest } of Object.values(byKt)) {
      const already = Number((rest as any).already || 0)
      if (hours === 0 && already === 0) continue
      const person = people[staffId] || { name: '', position: '', role: '' }
      // непедагогически = не е педагогически специалист по ЗПУО (по роля)
      const isNonSpec = !isPedagogical(person.role)
      const perDay = (h: number) => {
        const amount = +(h * rate).toFixed(2)
        return { amount, insurance: Math.min(+(amount * employerPct / 100).toFixed(2), Math.max(0, +(h * npCap - amount).toFixed(2))) }
      }
      rows.push({
        key: `${sub.id}|${staffId}|${kt}|${oNum}`, subId: sub.id, staffId,
        days: days.map(d => ({ ...d, ...perDay(d.hours) })),
        corrected: removed > 0, already, noOrder: !String(oNum || '').trim(),
        name: person.name,
        // в портала номерът и датата са отделни полета → само номера („014“), без „/23.09.2026г.“
        docType: 'Заповед', docNumber: String(oNum).split('/')[0].trim(), docDate: oDate,
        hoursTaken: hours, nonSpecHoursTaken: isNonSpec ? hours : 0,
        kt, amount: +(hours * rate).toFixed(2),
        // осигуровките за сметка на работодателя; общо ≤ часове × тавана (при закръгляне — до тавана)
        insurance: Math.min(+(hours * rate * employerPct / 100).toFixed(2), Math.max(0, +(hours * npCap - +(hours * rate).toFixed(2)).toFixed(2))),
      })
      }
    }
  }
  if (rows.length === 0) return { error: 'Няма часове за отчет в този период' }
  return { success: true, data: { rows, yearName: cy?.name || '', first, last, npCap, rate, employerPct } }
}

// ── ЧАСОВЕ ПО ЗАМЕСТВАНЕ по служител за период (за месечния преглед) ──
// np = часове по НП; budget = платени от бюджета (без вътрешните „в рамките на нормата“)
// onlyStaff — само за този заместник (за подробностите в „Проверка лекторски“); days — по дни, с часовете
export async function getSubstitutionHoursByStaff(first: string, last: string, onlyStaff?: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).single()

  const { data: subs } = await supabase
    .from('substitutions')
    .select('id, absent_staff_id, substitute_staff_id, date_from, date_to, bsch_eligible, kt_article, over_norm')
    .lte('date_from', last).gte('date_to', first)
  // by = по отсъстващ: кого е замествал и колко часа (НП / бюджет)
  type Day = { iso: string; subId: string; absentId: string; np: boolean; items: { period: number; cls: string; subject: string }[] }
  const out: Record<string, { np: number; budget: number; by: Record<string, { np: number; budget: number }>; days: Day[] }> = {}
  if (!subs || subs.length === 0) return { data: out }

  const assignMap = await assignmentsBySub(supabase, subs.map((x: any) => x.id))
  const ktMap = await ktPartsBySub(supabase, subs.map((x: any) => x.id))
  const absMap = await absenceRanges(supabase, first, last)
  const edits = await subEditsFor(supabase, first, last, onlyStaff ? [onlyStaff] : undefined)
  const cuts = (await loadCheckCuts(supabase, first, last, onlyStaff ? [onlyStaff] : undefined)).sub
  const slotCache: Record<string, TermSlots> = {}
  for (const sub of subs as any[]) {
    if (!slotCache[sub.absent_staff_id]) slotCache[sub.absent_staff_id] = await slotsByTerm(supabase, sub.absent_staff_id, cy?.id)
    const byTerm = slotCache[sub.absent_staff_id]
    const lo = sub.date_from > first ? sub.date_from : first
    const hi = sub.date_to < last ? sub.date_to : last
    const wds = await workdays(supabase, lo, hi)
    const npSet = await npDays(supabase, sub, ktMap[sub.id])
    const cov = coverageOf(sub, assignMap[sub.id])
    for (const [staffId, ranges] of Object.entries(cov)) {
      if (onlyStaff && staffId !== onlyStaff) continue
      for (const w of wds) {
        if (!inRanges(w.iso, ranges)) continue
        if (isAbsentOn(absMap, staffId, w.iso)) continue   // заместникът сам отсъства този ден — няма лекторски
        const dayItems = applyBothEdits(edits[staffId], cuts[staffId], sub.id, w.iso, coveredItems(w.iso, byTerm.on(w.iso, w.term).filter(x => x.day === w.dow), ranges))
          .kept
        const h = dayItems.length
        if (h === 0) continue
        const isNp = npSet === null ? true : npSet.has(w.iso)
        if (!isNp && sub.over_norm === false) continue   // вътрешно — не се плаща
        const o = (out[staffId] = out[staffId] || { np: 0, budget: 0, by: {}, days: [] })
        o.days.push({ iso: w.iso, subId: sub.id, absentId: sub.absent_staff_id, np: isNp, items: dayItems.map(x => ({ period: x.period, cls: x.cls, subject: x.subject })) })
        const b = (o.by[sub.absent_staff_id] = o.by[sub.absent_staff_id] || { np: 0, budget: 0 })
        if (isNp) { o.np += h; b.np += h } else { o.budget += h; b.budget += h }
      }
    }
  }
  return { data: out }
}

// ── ПРЕДУПРЕЖДЕНИЕ: заместникът има ли свой час, който се застъпва ПО ВРЕМЕ с часовете на отсъстващия ──
// parts = кой заместник кои дни покрива. Връща по един ред на конфликтен ден (първите 8).
export async function checkSubstituteOverlap(absentId: string, parts: { staffId: string; from: string; to: string; periods?: number[] | null }[]) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !absentId || parts.length === 0) return { conflicts: [] as string[], total: 0 }
  const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
  const absent = await slotsByTerm(supabase, absentId, cy?.id)
  const cache: Record<string, TermSlots> = {}
  const { data: ppl } = await supabase.from('staff_profiles').select('id, first_name, last_name').in('id', parts.map(p => p.staffId))
  const nameOf: Record<string, string> = {}
  ;(ppl || []).forEach((p: any) => { nameOf[p.id] = `${p.first_name} ${p.last_name}` })
  const DOW = ['', 'пон', 'вт', 'ср', 'чет', 'пет']
  const out: string[] = []
  let total = 0
  for (const part of parts) {
    if (!cache[part.staffId]) cache[part.staffId] = await slotsByTerm(supabase, part.staffId, cy?.id)
    const own = cache[part.staffId]
    const wds = await workdays(supabase, part.from, part.to)
    for (const w of wds) {
      const a = absent.on(w.iso, w.term).filter(s => s.day === w.dow && (!part.periods || part.periods.includes(s.period)))
      const b = own.on(w.iso, w.term).filter(s => s.day === w.dow)
      const hit = a.flatMap(x => b.filter(y => periodsOverlap(x.period, y.period)).map(y => ({ x, y })))[0]
      if (!hit) continue
      total++
      if (out.length < 8) out.push(`${nameOf[part.staffId] || ''}, ${DOW[w.dow]} ${w.iso.split('-').reverse().slice(0, 2).join('.')}: свой ${PERIOD_LABEL[hit.y.period]}${hit.y.period <= 7 ? '. час' : ''} (${PERIOD_TIMES[hit.y.period]}) ↔ ${PERIOD_LABEL[hit.x.period]}${hit.x.period <= 7 ? '. час' : ''} на отсъстващия (${PERIOD_TIMES[hit.x.period]})`)
    }
    // и спрямо ДРУГИТЕ му замествания в тези дни (двама отсъстващи в едно и също време → един час, платен два пъти)
    const { data: myAs } = await supabase.from('substitution_assignments').select('substitution_id')
      .eq('substitute_staff_id', part.staffId).lte('date_from', part.to).gte('date_to', part.from)
    const asIds = Array.from(new Set((myAs || []).map((x: any) => x.substitution_id)))
    let q = supabase.from('substitutions').select('id, absent_staff_id, substitute_staff_id, date_from, date_to')
      .lte('date_from', part.to).gte('date_to', part.from).neq('absent_staff_id', absentId)
    q = asIds.length ? q.or(`substitute_staff_id.eq.${part.staffId},id.in.(${asIds.join(',')})`) : q.eq('substitute_staff_id', part.staffId)
    const { data: others } = await q
    if (others?.length) {
      const assignMap = await assignmentsBySub(supabase, others.map((x: any) => x.id))
      const { data: oNames } = await supabase.from('staff_profiles').select('id, first_name, last_name').in('id', others.map((x: any) => x.absent_staff_id))
      const oName: Record<string, string> = Object.fromEntries((oNames || []).map((p: any) => [p.id, `${p.first_name} ${p.last_name}`]))
      for (const o of others as any[]) {
        const ranges = coverageOf(o, assignMap[o.id])[part.staffId] || []
        if (!ranges.length) continue
        const oSlots = await slotsByTerm(supabase, o.absent_staff_id, cy?.id)
        for (const w of wds) {
          if (!inRanges(w.iso, ranges)) continue
          const a = absent.on(w.iso, w.term).filter(x => x.day === w.dow && (!part.periods || part.periods.includes(x.period)))
          const b = coveredItems(w.iso, oSlots.on(w.iso, w.term).filter(x => x.day === w.dow), ranges)
          const hit = a.flatMap(x => b.filter(y => periodsOverlap(x.period, y.period)).map(y => ({ x, y })))[0]
          if (!hit) continue
          total++
          if (out.length < 8) out.push(`${nameOf[part.staffId] || ''}, ${DOW[w.dow]} ${w.iso.split('-').reverse().slice(0, 2).join('.')}: вече замества ${oName[o.absent_staff_id] || 'колега'} в ${PERIOD_LABEL[hit.y.period]}${hit.y.period <= 7 ? '. час' : ''} (${PERIOD_TIMES[hit.y.period]})`)
        }
      }
    }
  }
  return { conflicts: out, total }
}

// Изтрива заместване докрай и проверява, че е изтрито (досега грешка от базата оставаше незабелязана):
//  • разпределението по дни (substitution_assignments);
//  • заповедта РД-08: ако е без качен файл — номерът става „резервиран“ в регистъра (за друг документ);
//    ако има качен (подписан) файл — остава, само се отвързва;
//  • самото заместване.
export async function deleteSubstitution(substitutionId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: me } = await supabase.from('staff_profiles').select('role').eq('user_id', user.id).single()
  if (!['admin', 'zdud', 'director', 'secretary'].includes(me?.role || '')) return { error: 'Нямате права' }

  const { data: sub } = await supabase.from('substitutions')
    .select('id, date_from, date_to, substitution_order_id, absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name)')
    .eq('id', substitutionId).maybeSingle()
  if (!sub) return { error: 'Заместването не е намерено (може вече да е изтрито)' }
  // часове от него вече са подадени в МОН → не се трие тихо (подаденото остава в лимита без запис зад него)
  {
    const { data: sentMon, error: smErr } = await supabase.from('mon_np_submitted').select('id').eq('substitution_id', substitutionId).limit(1)
    if (!smErr && sentMon?.length) return { error: 'Часове от това заместване вече са подадени в МОН. Първо отменете подаването в „Отчет НП (МОН)“, после изтрийте.' }
  }

  const { error: aErr } = await supabase.from('substitution_assignments').delete().eq('substitution_id', substitutionId)
  if (aErr) return { error: 'Разпределението по дни не се изтри: ' + aErr.message }

  let orderNote = ''
  if (sub.substitution_order_id) {
    const { data: o } = await supabase.from('orders').select('id, number, file_url, title').eq('id', sub.substitution_order_id).maybeSingle()
    const { error: uErr } = await supabase.from('substitutions').update({ substitution_order_id: null }).eq('id', substitutionId)
    if (uErr) return { error: 'Заповедта не се отвърза: ' + uErr.message }
    // освобождаваме номера само ако заповедта е генерирана от заместванията и не е вързана към друго заместване
    // (избрана от регистъра заповед — напр. обща за няколко замествания — остава непокътната)
    const { count: others } = await supabase.from('substitutions').select('id', { count: 'exact', head: true }).eq('substitution_order_id', sub.substitution_order_id)
    const generated = !!o?.title?.startsWith('Заповед за заместване')
    if (o && !o.file_url && generated && !others) {
      const who = sub.absent ? `${(sub.absent as any).first_name} ${(sub.absent as any).last_name}` : ''
      const d = (x: string) => x.split('-').reverse().join('.')
      await supabase.from('orders').update({
        is_reserved: true, title: 'Резервиран номер', without_hours: false,
        description: `Освободен — изтрито заместване на ${who}, ${d(sub.date_from)}–${d(sub.date_to)}`,
      }).eq('id', o.id)
      orderNote = `Заповед № ${o.number} е освободена като резервиран номер.`
    } else if (o) {
      orderNote = `Заповед № ${o.number} остава в регистъра${o.file_url ? ' (има качен файл)' : ''}.`
    }
  }

  const { data: gone, error } = await supabase.from('substitutions').delete().eq('id', substitutionId).select('id')
  if (error) return { error: 'Заместването не се изтри: ' + error.message }
  if (!gone || gone.length === 0) return { error: 'Заместването не се изтри (няма права за изтриване в базата)' }
  revalidatePath('/substitutions')
  revalidatePath('/lecturer-check')
  return { success: true, orderNote }
}

// ── Часовете на отсъстващия по дни (за разпределяне на заместването по часове) ──
// Към всеки час: паралелката и нейният класен — за ненатрапчивата подсказка „какво има в деня“ и „Попълни с класните“.
export type AbsentHour = { period: number; label: string; cls?: string; classTeacherId?: string | null; classTeacherName?: string | null }
export async function getAbsentHours(absentId: string, from: string, to: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !absentId || !from || !to) return { data: {} as Record<string, AbsentHour[]> }
  const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
  const byTerm = await slotsByTerm(supabase, absentId, cy?.id)
  const wds = await workdays(supabase, from, to)
  // класните на паралелките, в които отсъстващият има часове
  const classIds = Array.from(new Set(wds.flatMap(w => byTerm.on(w.iso, w.term)).map(s => s.classId).filter(Boolean))) as string[]
  const ct: Record<string, { id: string; name: string }> = {}
  if (classIds.length) {
    const { data: cta } = await supabase.from('class_teacher_assignments')
      .select('class_id, staff:staff_profiles(id, first_name, last_name, is_active)').in('class_id', classIds).eq('academic_year_id', cy?.id)
    ;(cta || []).forEach((a: any) => {
      if (a.staff?.is_active && a.staff.id !== absentId && !ct[a.class_id]) ct[a.class_id] = { id: a.staff.id, name: `${a.staff.first_name} ${a.staff.last_name}` }
    })
  }
  const out: Record<string, AbsentHour[]> = {}
  wds.forEach(w => {
    out[w.iso] = byTerm.on(w.iso, w.term).filter(s => s.day === w.dow).sort((a, b) => a.period - b.period)
      .map(s => ({
        period: s.period, label: `${PERIOD_LABEL[s.period] ?? s.period}${s.period <= 7 ? '. час' : ''} · ${s.cls}${s.subject ? ' — ' + s.subject : ''}`,
        cls: s.classId ? s.cls : (s.cls.startsWith('ИФО') ? 'ИФО' : s.cls),
        classTeacherId: s.classId ? ct[s.classId]?.id ?? null : null,
        classTeacherName: s.classId ? ct[s.classId]?.name ?? null : null,
      }))
  })
  return { data: out }
}

/** Номерът на заповедта за декларацията: „011/18.09.2026г.“. Ако номерът вече е с дата (регистъра) — както е;
 *  иначе (ръчен номер „1222“) добавяме датата на заповедта. */
function orderRefText(number: string, date?: string | null) {
  const n = (number || '').trim()
  if (!n || n.includes('/') || !date) return n
  const [y, m, d] = String(date).slice(0, 10).split('-')
  return y && m && d ? `${n}/${d}.${m}.${y}г.` : n
}

// ── Заповед от регистъра за заместване („Вече е издадена“) ──
async function subManager() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: me } = await supabase.from('staff_profiles').select('role').eq('user_id', user.id).single()
  return ['admin', 'zdud', 'director', 'secretary'].includes(me?.role || '') ? supabase : null
}
export type RegistryOrder = { id: string; number: string; date: string; title: string }

/** Търсене в регистъра на заповедите по номер или заглавие — най-новите първо */
export async function searchSubstitutionOrders(q: string): Promise<{ list: RegistryOrder[]; error?: string }> {
  const supabase = await subManager()
  if (!supabase) return { error: 'Нямате права', list: [] }
  let qq = supabase.from('orders').select('id, number, date, title').not('is_reserved', 'is', true).order('date', { ascending: false }).order('seq', { ascending: false, nullsFirst: false }).limit(30)
  const s = q.trim().replace(/[%,()]/g, ' ').trim()
  if (s) qq = qq.or(`number.ilike.%${likeSafe(s)}%,title.ilike.%${likeSafe(s)}%`)
  const { data, error } = await qq
  if (error) return { error: error.message, list: [] }
  return { list: (data || []).map((o: any) => ({ id: o.id, number: o.number || '', date: o.date || '', title: o.title || '' })) }
}

/** Вързаната към заместването заповед (за редакцията) */
export async function getSubstitutionOrder(substitutionId: string): Promise<{ order: RegistryOrder | null }> {
  const supabase = await subManager()
  if (!supabase) return { order: null }
  const { data: sub } = await supabase.from('substitutions').select('substitution_order_id').eq('id', substitutionId).maybeSingle()
  if (!sub?.substitution_order_id) return { order: null }
  const { data: o } = await supabase.from('orders').select('id, number, date, title').eq('id', sub.substitution_order_id).maybeSingle()
  return { order: o ? { id: o.id, number: o.number || '', date: o.date || '', title: o.title || '' } : null }
}

// „Поема дни“ след издадената заповед, които всъщност СА в нея (напр. денят е бил пропуснат в ЕИС,
// но заповедта на хартия го покрива) — свързва тези редове с издадената заповед, без нова заповед.
// Обратното — отново „без заповед“ — става със същата функция и undo=true.
export async function attachPartToMainOrder(substitutionId: string, staffId: string, undo: boolean = false) {
  const supabase = await createClient()
  const denied = await denyUnlessRole(supabase, SUBS_ROLES)
  if (denied) return { error: denied }
  const { data: sub } = await supabase.from('substitutions').select('substitution_order_id').eq('id', substitutionId).maybeSingle()
  if (!sub?.substitution_order_id) return { error: 'Заместването няма издадена заповед' }
  let q = supabase.from('substitution_assignments').update({ order_id: undo ? null : sub.substitution_order_id })
    .eq('substitution_id', substitutionId).eq('substitute_staff_id', staffId)
  q = undo ? q.eq('order_id', sub.substitution_order_id) : q.is('order_id', null)
  const { error } = await q
  if (error) return { error: error.message }
  revalidatePath('/substitutions')
  return { success: true }
}
