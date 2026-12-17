import { createClient } from '@/lib/supabase/server'
import { teachingStaffIds } from '@/lib/teaching-staff'
import { redirect } from 'next/navigation'
import { BackButton } from '@/components/ui/BackButton'
import SubstitutionsClient from './SubstitutionsClient'
import { getCoverageGaps } from './actions'
import { isOpenEnd } from '@/lib/open-end'
import { declarationPeriods, deadlineOf, sofiaTodayIso } from '@/lib/declaration-periods'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { getUncoveredFromDate, type CoverageGap } from '@/lib/coverage-gaps'
export const dynamic = 'force-dynamic'
export interface SubRow {
  id: string
  /** отпуск в няколко периода по едно заявление: кой поред е този период и колко са */
  group?: { i: number; n: number; id: string } | null
  absentName: string
  absentStaffId: string
  absentRole: string | null
  substituteName: string | null
  substituteId: string | null
  dateFrom: string
  dateTo: string
  reason: string
  hasOrder: boolean
  orderNumber?: string | null   // номер на заповедта РД-08 от регистъра („041/12.10.2026г.“)
  noHours?: boolean   // заповедта е издадена без часове (разписанието беше непълно)
  bsch: boolean
  manualNumber: string | null
  manualDate: string | null
  noOrder: boolean
  overNorm: boolean
  /** кога е въведено — подредбата по подразбиране е хронологична (последно въведените горе) */
  createdAt?: string | null
  /** заместване „по споразумение“ (доп. споразумение до завръщане) — без лекторски и заповед */
  contract?: boolean
  overlapOk?: boolean   // застъпването със собствените часове на заместника е потвърдено „Знам“ (съвместяване)
  /** № / дата на споразумението */
  contractNote?: string | null
  // няколко заместника — периоди по заместник (празно = един заместник)
  assigns: { staffId: string; name: string; from: string; to: string; periods?: number[] | null; orderId?: string | null }[]
  // заместник на заместника: колега, който поема дни след издадената заповед → своя заповед
  partOrders: { staffId: string; name: string; from: string; to: string; orderNumber: string | null }[]
  // заместник, който отсъства в дни, в които замества тук → кой поема
  conflicts: { staffId: string; name: string; from: string; to: string; suggestedId?: string | null }[]
  // дни, в които заместникът отсъства, а заместник на заместника не е нужен (поето по съвместяване)
  noCover: { id: string; staffId: string; name: string; from: string; to: string }[]
  // разпределение по дни: учебни дни с часове на отсъстващия, които никой не покрива → кой поема
  gaps: { from: string; to: string; days: string[] }[]
  // дни, отбелязани „нарочно без заместник“ (напр. първия ден)
  gapOk: { id: string; from: string; to: string }[]
  /** периодът е изцяло в неучебни дни по календара (ваканция, празници) → не чака заместник */
  noSchoolDays?: boolean
  /** колко учебни дни има в периода (по календара); null/липсва — не знаем (без крайна дата или без календар) */
  schoolDayCount?: number | null
  /** входящата молба, от която е дошло отсъствието (служител + датата на молбата) */
  leaveDoc?: { id: string; number: string } | null
}
export default async function SubstitutionsPage({ searchParams }: { searchParams: Promise<{ y?: string; todo?: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: profile } = await supabase
    .from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  const canManage = ['admin', 'zdud', 'director', 'secretary'].includes(profile?.role || '')
  if (!canManage) redirect('/dashboard')

  // Учебна година: по подразбиране текущата — списъкът не тегли всички години наведнъж.
  // Прозорецът е от началото на годината до деня преди следващата (лятото остава към своята година);
  // най-новата е без горна граница, най-старата — без долна. „y=all“ показва всичко.
  const { y, todo } = await searchParams
  // от таблото („Замествания — за действие“): направо на таба „За действие“ с филтъра
  const initialTodo = todo === 'nosub' || todo === 'noorder' ? todo : undefined
  const { data: yearsRaw } = await supabase.from('academic_years').select('id, name, start_date, is_current').order('start_date')
  const years = (yearsRaw || []) as { id: string; name: string; start_date: string; is_current: boolean }[]
  const curYear = y === 'all' ? null : (years.find(v => v.id === y) || years.find(v => v.is_current) || years[years.length - 1] || null)
  const idx = curYear ? years.indexOf(curYear) : -1
  const dayBefore = (iso: string) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) }
  const dayAfter = (iso: string) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }
  const winFrom = curYear && idx > 0 ? curYear.start_date : null
  const winTo = curYear && idx < years.length - 1 ? dayBefore(years[idx + 1].start_date) : null
  const inWindow = <T extends { gte: any; lte: any }>(q: T): T => {
    let r: any = q
    if (winFrom) r = r.gte('date_to', winFrom)
    if (winTo) r = r.lte('date_from', winTo)
    return r
  }

  // Всичко за списъка се чете наведнъж (успоредно), а не едно след друго
  const [mainRes, grpRes, asgRes, staffRes, teaching, contractRes, ncRes] = await Promise.all([
    // на страници (fetchAll): при „всички години“ редовете минават 1000 и иначе се изрязват тихо
    fetchAll(() => inWindow(supabase
      .from('substitutions')
      .select(`id, created_at, date_from, date_to, reason, absent_staff_id, substitute_staff_id, substitution_order_id, manual_order_number, manual_order_date, no_order_needed, bsch_eligible, over_norm, leave_order_date,
        absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name, role),
        sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name)`))
      .order('date_from', { ascending: false }).order('id')),
    // отпуск в няколко периода (leave_group) — „период 1 от 2“; преди SQL файла — без него
    fetchAll(() => inWindow(supabase.from('substitutions').select('id, leave_group, date_from').not('leave_group', 'is', null)).order('date_from').order('id')),
    // разпределение при няколко заместника — зарежда се заедно със списъка (без да се отваря редакция)
    fetchAll(() => inWindow(supabase
      .from('substitution_assignments')
      .select('*, sub:staff_profiles!substitution_assignments_substitute_staff_id_fkey(first_name, last_name)'))
      .order('date_from').order('id')),
    supabase.from('staff_profiles').select('id, first_name, last_name, role').eq('is_active', true),
    // с преподавателска заетост (разписание / ИЧ / учебен план) — заместват се, независимо от ролята
    teachingStaffIds(supabase),
    // заместване „по споразумение“ — отделно, за да не падне списъкът преди SQL файла 2026-12-10_substitution_cover_contract.sql
    supabase.from('substitutions').select('id, note').eq('cover_type', 'contract'),
    // дни без заместник на заместника (поето по съвместяване); преди SQL файла 2026-12-04 — празно
    fetchAll(() => inWindow(supabase.from('substitution_no_cover')
      .select('id, substitution_id, staff_id, date_from, date_to, st:staff_profiles!substitution_no_cover_staff_id_fkey(first_name, last_name)'))
      .order('date_from').order('id')),
  ])
  const noCoverBy: Record<string, SubRow['noCover']> = {}
  ;(((ncRes as any).error ? [] : (ncRes as any).data) || []).forEach((n: any) => {
    ;(noCoverBy[n.substitution_id] ||= []).push({ id: n.id, staffId: n.staff_id, name: n.st ? `${n.st.first_name} ${n.st.last_name}` : '—', from: n.date_from, to: n.date_to })
  })
  // [from, to] без дните, отбелязани „без заместник“ — какво още чака решение
  const minus = (from: string, to: string, cuts: { from: string; to: string }[]) => {
    let parts = [{ from, to }]
    cuts.forEach(c => {
      parts = parts.flatMap(p => {
        if (c.to < p.from || c.from > p.to) return [p]
        const out: { from: string; to: string }[] = []
        if (c.from > p.from) out.push({ from: p.from, to: dayBefore(c.from) })
        if (c.to < p.to) out.push({ from: dayAfter(c.to), to: p.to })
        return out
      })
    })
    return parts
  }
  const data = mainRes.data
  const asg = asgRes.data
  const staffRaw = staffRes.data

  const groupBy: Record<string, { i: number; n: number; id: string }> = {}
  if (!(grpRes as any).error) {
    const by: Record<string, string[]> = {}
    ;((grpRes as any).data || []).forEach((r: any) => { (by[r.leave_group] ||= []).push(r.id) })
    Object.entries(by).forEach(([gid, ids]) => { if (ids.length > 1) ids.forEach((id, i) => { groupBy[id] = { i: i + 1, n: ids.length, id: gid } }) })
  }

  const assignsBy: Record<string, SubRow['assigns']> = {}
  ;(asg || []).forEach((a: any) => {
    ;(assignsBy[a.substitution_id] ||= []).push({
      staffId: a.substitute_staff_id,
      name: a.sub ? `${a.sub.first_name} ${a.sub.last_name}` : '—',
      from: a.date_from, to: a.date_to, periods: a.periods?.length ? a.periods : null, orderId: 'order_id' in a ? (a.order_id ?? null) : undefined,
    })
  })

  // номерата на заповедите (колона „Заповед“) и кои са издадени без часове (лилавото отличаване) — с едно четене
  const orderIds = Array.from(new Set([
    ...(data || []).map((r: any) => r.substitution_order_id),
    ...(asg || []).map((a: any) => a.order_id),
  ].filter(Boolean))) as string[]
  const orderNum: Record<string, string> = {}
  const noHoursIds = new Set<string>()
  const chunks: string[][] = []
  for (let i = 0; i < orderIds.length; i += 200) chunks.push(orderIds.slice(i, i + 200))
  const orderRes = await Promise.all(chunks.map(ids => supabase.from('orders').select('id, number, without_hours').in('id', ids)))
  orderRes.forEach(({ data: os }) => (os || []).forEach((o: any) => {
    orderNum[o.id] = o.number || ''
    if (o.without_hours === true) noHoursIds.add(o.id)
  }))

  // кой кога отсъства (по регистъра) — за „заместник на заместника“
  const absencesBy: Record<string, { id: string; from: string; to: string; subId: string | null }[]> = {}
  ;(data || []).forEach((r: any) => { (absencesBy[r.absent_staff_id] ||= []).push({ id: r.id, from: r.date_from, to: r.date_to, subId: r.substitute_staff_id || (assignsBy[r.id] || [])[0]?.staffId || null }) })
  const fmtNm = (p: any) => p ? `${p.first_name} ${p.last_name}` : '—'
  function conflictsOf(r: any) {
    const cov = (assignsBy[r.id] || []).length
      ? assignsBy[r.id].map(a => ({ staffId: a.staffId, name: a.name, from: a.from, to: a.to }))
      : r.substitute_staff_id ? [{ staffId: r.substitute_staff_id, name: fmtNm(r.sub), from: r.date_from, to: r.date_to }] : []
    const out: SubRow['conflicts'] = []
    cov.forEach(c => (absencesBy[c.staffId] || []).forEach(a => {
      if (a.id === r.id || a.to < c.from || a.from > c.to) return
      const lo = a.from > c.from ? a.from : c.from, hi = a.to < c.to ? a.to : c.to
      // дните, решени „без заместник (съвместяване)“, не чакат повече
      const cuts = (noCoverBy[r.id] || []).filter(n => n.staffId === c.staffId)
      minus(lo, hi, cuts).forEach(({ from, to }) => {
        if (!out.some(x => x.staffId === c.staffId && x.from === from && x.to === to)) out.push({ staffId: c.staffId, name: c.name, from, to, suggestedId: a.subId })
      })
    }))
    return out
  }
  // части след издадената заповед: редовете без своя заповед (или със своя, различна от основната)
  function partOrdersOf(r: any) {
    if (!r.substitution_order_id) return []
    const by: Record<string, SubRow['partOrders'][number]> = {}
    ;(assignsBy[r.id] || []).forEach(a => {
      if (a.orderId === r.substitution_order_id || a.orderId === undefined) return
      const k = `${a.staffId}|${a.orderId || ''}`
      const cur = by[k]
      if (!cur) by[k] = { staffId: a.staffId, name: a.name, from: a.from, to: a.to, orderNumber: a.orderId ? (orderNum[a.orderId] || null) : null }
      else { if (a.from < cur.from) cur.from = a.from; if (a.to > cur.to) cur.to = a.to }
    })
    return Object.values(by)
  }

  const contractMap = new Map<string, string | null>(((contractRes as any).error ? [] : ((contractRes as any).data || [])).map((c: any) => [c.id, c.note || null]))
  const rows: SubRow[] = (data || []).map((r: any) => ({
    id: r.id,
    group: groupBy[r.id] || null,
    absentName: r.absent ? `${r.absent.first_name} ${r.absent.last_name}` : '—',
    absentStaffId: r.absent_staff_id,
    absentRole: r.absent?.role || null,
    substituteName: r.sub ? `${r.sub.first_name} ${r.sub.last_name}` : null,
    substituteId: r.substitute_staff_id,
    dateFrom: r.date_from,
    dateTo: r.date_to,
    reason: r.reason,
    hasOrder: !!r.substitution_order_id,
    orderNumber: r.substitution_order_id ? (orderNum[r.substitution_order_id] || null) : null,
    noHours: !!r.substitution_order_id && noHoursIds.has(r.substitution_order_id),
    bsch: r.bsch_eligible === true,
    manualNumber: r.manual_order_number || null,
    manualDate: r.manual_order_date || null,
    noOrder: r.no_order_needed === true,
    overNorm: r.over_norm !== false,
    createdAt: r.created_at || null,
    ...(contractMap.has(r.id) ? { contract: true, contractNote: contractMap.get(r.id) || null } : {}),
    assigns: assignsBy[r.id] || [],
    partOrders: partOrdersOf(r),
    conflicts: conflictsOf(r),
    // „нарочно без заместник“ се пази като ред в substitution_no_cover със staff_id = отсъстващия
    noCover: (noCoverBy[r.id] || []).filter(n => n.staffId !== r.absent_staff_id),
    gaps: [],
    gapOk: (noCoverBy[r.id] || []).filter(n => n.staffId === r.absent_staff_id).map(n => ({ id: n.id, from: n.from, to: n.to })),
  }))
  // Молбата във входящата кореспонденция, от която е дошло отсъствието:
  //  • по ключа correspondence_id (SQL файл 2026-12-08); • стари без ключ — служител + датата на молбата,
  //    само ако в този ден има ЕДИН входящ документ от служителя (иначе не знаем кой е — без връзка)
  const withDoc = (data || []).filter((r: any) => r.leave_order_date)
  if (withDoc.length) {
    const lk = await supabase.from('substitutions').select('id, correspondence_id').in('id', withDoc.map((r: any) => r.id))
    const keyOf: Record<string, string> = {}
    if (!lk.error) (lk.data || []).forEach((x: any) => { if (x.correspondence_id) keyOf[x.id] = x.correspondence_id })
    const staffIds = Array.from(new Set(withDoc.map((r: any) => r.absent_staff_id)))
    const dates = Array.from(new Set(withDoc.map((r: any) => r.leave_order_date)))
    const { data: docs } = await supabase.from('correspondence').select('id, number, staff_id, date')
      .eq('direction', 'incoming').in('staff_id', staffIds).in('date', dates)
    const byId: Record<string, { id: string; number: string }> = {}
    const byKey: Record<string, { id: string; number: string }[]> = {}
    ;(docs || []).forEach((c: any) => { byId[c.id] = { id: c.id, number: c.number }; (byKey[`${c.staff_id}|${c.date}`] ||= []).push({ id: c.id, number: c.number }) })
    const missing = Object.values(keyOf).filter(id => !byId[id])
    if (missing.length) {
      const { data: more } = await supabase.from('correspondence').select('id, number').in('id', missing)
      ;(more || []).forEach((c: any) => { byId[c.id] = { id: c.id, number: c.number } })
    }
    withDoc.forEach((r: any) => {
      const row = rows.find(x => x.id === r.id)
      if (!row) return
      const cand = byKey[`${r.absent_staff_id}|${r.leave_order_date}`] || []
      row.leaveDoc = keyOf[r.id] ? (byId[keyOf[r.id]] || null) : cand.length === 1 ? cand[0] : null
    })
  }

  // Отсъствие изцяло в неучебни дни (по календара) → не „чака заместник“.
  // Ако календарът няма дни за периода (напр. стара година) — не знаем, оставяме както е.
  // (и със записан заместник, ако заповедта още не е издадена — заповед за неучебни дни е без нито един час).
  // Тук се броят и учебните дни на всеки период (за колоната „Период“).
  const finite = rows.filter(r => !isOpenEnd(r.dateTo))
  const calDays: { date: string; is_school_day: boolean }[] = []
  if (finite.length) {
    const lo = finite.reduce((m, r) => r.dateFrom < m ? r.dateFrom : m, finite[0].dateFrom)
    const hi = finite.reduce((m, r) => r.dateTo > m ? r.dateTo : m, finite[0].dateTo)
    const days = calDays
    for (let off = 0; ; off += 1000) {
      const { data: cal } = await supabase.from('academic_calendar_days').select('date, is_school_day')
        .gte('date', lo).lte('date', hi).order('date').range(off, off + 999)
      days.push(...((cal || []) as any[]))
      if (!cal || cal.length < 1000) break
    }
    finite.forEach(r => {
      const inR = days.filter(d => d.date >= r.dateFrom && d.date <= r.dateTo)
      const school = inR.filter(d => d.is_school_day).length
      r.schoolDayCount = inR.length ? school : null
      if (!r.hasOrder && !r.manualNumber) r.noSchoolDays = inR.length > 0 && school === 0
    })
  }

  // „Заместникът отсъства“ — само в УЧЕБНИ дни: ако и заместникът е в отпуск в неучебни дни
  // (напр. 29–31.12, коледна ваканция), няма часове за поемане → не е проблем и не вади реда в „Без заместник“.
  // Дни, за които календарът мълчи (стара година), остават както са.
  if (calDays.length) {
    const cal = new Map(calDays.map(d => [d.date, d.is_school_day]))
    rows.forEach(r => {
      r.conflicts = r.conflicts.flatMap(c => {
        const ds: string[] = []
        for (let d = c.from; d <= c.to; d = dayAfter(d)) ds.push(d)
        if (ds.some(d => !cal.has(d))) return [c]
        const school = ds.filter(d => cal.get(d))
        return school.length ? [{ ...c, from: school[0], to: school[school.length - 1] }] : []
      })
    })
  }

  // потвърдено „Знам“ застъпване със собствените часове (преди SQL файла 2026-12-17 — няма такива)
  const okRes = await supabase.from('substitutions').select('id').eq('overlap_ok', true)
  if (!okRes.error) { const ok = new Set((okRes.data || []).map((x: any) => x.id)); rows.forEach(r => { if (ok.has(r.id)) r.overlapOk = true }) }

  // Дни без заместник — само при разпределение по дни (един заместник покрива целия период),
  // с крайна дата и в текущата учебна година (часовете се четат от текущото разписание)
  const curStart = years.find(v => v.is_current)?.start_date || ''
  const gapItems = rows
    .filter(r => r.assigns.length > 0 && !isOpenEnd(r.dateTo) && r.dateTo >= curStart)
    .map(r => ({ id: r.id, absentId: r.absentStaffId, from: r.dateFrom, to: r.dateTo,
      assigns: r.assigns.map(a => ({ from: a.from, to: a.to })), okCuts: r.gapOk }))
  const gapsBy = gapItems.length ? await getCoverageGaps(gapItems) : {}
  // Само за неотчетени месеци: периодът е отчетен след срока за декларациите (10-о число на следващия месец).
  // Стар непокрит ден (напр. 15.09 при издадена заповед) вече не се пита.
  const today = sofiaTodayIso()
  const openFrom = declarationPeriods('sub', today).filter(p => deadlineOf(p.to) >= today).map(p => p.from).sort()[0] || today
  rows.forEach(r => {
    r.gaps = (gapsBy[r.id] || [])
      .map(g => { const days = g.days.filter(d => d >= openFrom); return days.length ? { ...g, from: days[0], days } : null })
      .filter(Boolean) as SubRow['gaps']
  })

  const staff = (staffRaw || []).map((s: any) => ({ ...s, teaching: teaching.has(s.id) }))
  // „По образец“: титулярят може да е неактивен (майчинство, дълъг отпуск) — затова всички служители
  const { data: allStaffRaw } = await supabase.from('staff_profiles').select('id, first_name, last_name, role, is_active').order('last_name')
  // карта „непокрито от дата“ — само за администратора
  let uncovered: CoverageGap[] = []
  if (profile?.role === 'admin') { try { uncovered = await getUncoveredFromDate(today) } catch { uncovered = [] } }

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto animate-in fade-in duration-500">
      <BackButton />
      <header className="mb-5 flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[11px] text-slate-500 uppercase tracking-widest">Лекторски</div>
          <h1 className="text-2xl font-light text-[#0f2240] leading-tight mt-0.5">Отсъствия и замествания</h1>
        </div>
        <div className="text-sm text-slate-500 tabular-nums">
          {rows.length} записа{curYear ? ` · ${curYear.name}` : ''}
        </div>
      </header>
      <SubstitutionsClient rows={rows} staff={staff || []}
        years={[...years].reverse().map(v => ({ id: v.id, name: v.name }))}
        yearId={curYear?.id || 'all'}
        schoolYearStart={curYear ? Number(curYear.start_date.slice(0, 4)) : null}
        initialTodo={initialTodo}
        allStaff={(allStaffRaw || []) as any}
        uncovered={uncovered} />
    </div>
  )
}
