'use client'
import { useState, useMemo, useEffect, Fragment } from 'react'
import { useRouter } from 'next/navigation'
import { smartMatch } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'
import { Search, Plus, X, Loader2, Check, ArrowRight, CalendarClock, UserX, Pencil, Trash2, ChevronDown, ChevronLeft, ChevronRight, Download, ArrowUpDown, ArrowUp, ArrowDown, AlertTriangle, FileText, Lock } from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { cn } from '@/lib/utils'
import { saveLeavePeriods, generateSubstitution, prepareReissue, generatePartOrder, attachPartToMainOrder, reassignCoverage, markNoCover, undoNoCover, assignGapDays, getCoverDuties, getAssignments, saveAssignments, checkSubstituteOverlap, deleteSubstitution, getAbsentHours, getKtParts, saveKtParts, getSubstitutionOrder, type RegistryOrder } from './actions'
import RegistryOrderPick from './RegistryOrderPick'
import KtPartsEditor, { ktPartsError } from '@/components/KtPartsEditor'
import type { KtPart } from '@/lib/kt'
import { generateSubstitutionOrder } from '@/lib/docx-substitution'
import SubstituteDayCanvas, { PALETTE } from './SubstituteDayCanvas'
import CoverDuties, { dutyPickOf, type DutyPick } from './CoverDuties'
import type { CoverDuty } from './actions'
import type { SubRow } from './page'
import type { CoverageGap } from '@/lib/coverage-gaps'
import ObrazecPanel, { UncoveredCard } from './ObrazecPanel'
import { canSubstitute, canBeSubstituted } from '@/lib/pedagogues'
import { isOpenEnd } from '@/lib/open-end'
import { declarationPeriods, deadlineOf, sofiaTodayIso } from '@/lib/declaration-periods'
import { syncLeaveNote } from '../correspondence/actions'

import { reasonFromKt, KT_ARTICLES, fmt, orderRef, MONTHS_BG, firstOwner, mapToRows, rowsToMap, shortName, uniqueSubs, OverNormPick, PersonCombo, DateField, EndDateField, REASON_BADGE, schoolMonths, MorePeriods, type Staff, type AssignRow } from './sub-helpers'

const addDaysIso = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }


// Подредбата с думи (над списъка)
const SORT_LABEL: Record<string, string> = {
  entered: 'последно въведените най-горе',
  when: 'отсъстващите сега, после предстоящите',
  absent_asc: 'по отсъстващ, А–Я', absent_desc: 'по отсъстващ, Я–А',
  sub_asc: 'по заместник, А–Я', sub_desc: 'по заместник, Я–А',
  from_asc: 'по период, най-ранните горе', from_desc: 'по период, най-късните горе',
  order_asc: 'по № заповед, най-старите горе', order_desc: 'по № заповед, най-новите горе',
}

export default function SubstitutionsClient({ rows: initial, staff, years = [], yearId = 'all', schoolYearStart = null, initialTodo, allStaff = [], uncovered = [] }: {
  rows: SubRow[]; staff: Staff[]
  years?: { id: string; name: string }[]; yearId?: string; schoolYearStart?: number | null
  initialTodo?: 'nosub' | 'noorder'
  /** всички служители (и неактивните) — за титуляря при „По образец“ */
  allStaff?: (Staff & { is_active?: boolean | null })[]
  /** непокрити часове/деца от дата — само за администратора */
  uncovered?: CoverageGap[]
}) {
  // „По образец“ (назначен на мястото на титуляр до завръщане) — в отделен раздел, не в общия списък
  const [view, setView] = useState<'list' | 'obrazec'>('list')
  const SCHOOL_MONTHS_FILTER = useMemo(() => schoolMonths(schoolYearStart), [schoolYearStart])
  const supabase = createClient()
  const { toast } = useToast()
  const [rows, setRows] = useState<SubRow[]>(initial)
  const router = useRouter()
  // след router.refresh() идват пресметнатите на сървъра части/конфликти
  useEffect(() => { setRows(initial) }, [initial])

  // ── Заместник на заместника ──
  const [pick, setPick] = useState<Record<string, string>>({})   // ключ конфликт → кой поема
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const cKey = (r: SubRow, c: SubRow['conflicts'][number]) => `${r.id}|${c.staffId}|${c.from}|${c.to}`
  async function doReassign(r: SubRow, c: SubRow['conflicts'][number]) {
    const k = cKey(r, c)
    const to = pick[k] ?? c.suggestedId ?? ''
    if (!to) { toast('Избери кой поема дните', 'error'); return }
    setBusyKey(k)
    const res: any = await reassignCoverage(r.id, c.staffId, to, c.from, c.to)
    setBusyKey(null)
    if (res?.error) { toast(res.error, 'error'); return }
    toast(r.hasOrder ? 'Дните са прехвърлени — издай заповедта за новия заместник' : 'Дните са прехвърлени')
    router.refresh()
  }
  // Заместник на заместника не е нужен — децата са поети по съвместяване (без заповед и без лекторски)
  async function doNoCover(r: SubRow, c: SubRow['conflicts'][number]) {
    const k = cKey(r, c)
    setBusyKey(k)
    const res: any = await markNoCover(r.id, c.staffId, c.from, c.to)
    setBusyKey(null)
    if (res?.error) { toast(res.error, 'error'); return }
    toast('Отбелязано — без заместник в тези дни (съвместяване)')
    router.refresh()
  }
  async function doUndoNoCover(id: string) {
    setBusyKey(`nc|${id}`)
    const res: any = await undoNoCover(id)
    setBusyKey(null)
    if (res?.error) { toast(res.error, 'error'); return }
    router.refresh()
  }
  // Ден без заместник (разпределение по дни) → колега го поема или е нарочно без заместник
  const gKey = (r: SubRow, g: SubRow['gaps'][number]) => `gap|${r.id}|${g.from}`
  async function doAssignGap(r: SubRow, g: SubRow['gaps'][number]) {
    const k = gKey(r, g)
    if (!pick[k]) { toast('Избери кой поема дните', 'error'); return }
    setBusyKey(k)
    const res: any = await assignGapDays(r.id, pick[k], g.from, g.to)
    setBusyKey(null)
    if (res?.error) { toast(res.error, 'error'); return }
    toast(r.hasOrder || r.manualNumber ? 'Записано — заповедта е издадена без тези дни, издай отделна заповед под реда' : 'Записано')
    router.refresh()
  }
  async function doGapOk(r: SubRow, g: SubRow['gaps'][number]) {
    const k = gKey(r, g)
    setBusyKey(k)
    const res: any = await markNoCover(r.id, r.absentStaffId, g.from, g.to)
    setBusyKey(null)
    if (res?.error) { toast(res.error, 'error'); return }
    toast('Отбелязано — нарочно без заместник')
    router.refresh()
  }
  // „Разписанието е пълно“ — ръчно потвърждение, когато системата смята, че часовете не стигат
  function confirmHours(name: string, d: any) {
    const placed = String(d.placedHours ?? d.weekHours ?? 0).replace('.', ',')
    const target = String(d.targetHours ?? 20).replace('.', ',')
    return confirmDialog(
      `В разписанието на ${name || 'отсъстващия'} има ${placed} ч., а се очакват ${target} ч. — затова заповедта е БЕЗ часове.\n\n` +
      `Ако разписанието всъщност е пълно (напр. часове, поделени с колега), издай я с наличните часове? Номерът остава същият.`,
      { title: 'Разписанието изглежда непълно', confirmLabel: 'Пълно е — с часовете' },
    )
  }
  // денят е пропуснат само в ЕИС, а издадената заповед го покрива → без нова заповед
  async function attachPart(r: SubRow, p: SubRow['partOrders'][number]) {
    const main = r.orderNumber ? `№ ${r.orderNumber.split('/')[0]}` : 'издадената'
    if (!(await confirmDialog(`Дните на ${p.name} (${p.from === p.to ? fmt(p.from) : `${fmt(p.from)} – ${fmt(p.to)}`}) са включени в заповед ${main} и не трябва отделна заповед?`,
      { title: 'Покрито от издадената заповед', confirmLabel: 'Да, покрито е' }))) return
    const k = `part|${r.id}|${p.staffId}`
    setBusyKey(k)
    const res = await attachPartToMainOrder(r.id, p.staffId)
    setBusyKey(null)
    if ('error' in res) { toast(res.error as string, 'error'); return }
    toast(`Дните са към заповед ${main}`)
    router.refresh()
  }

  async function genPart(r: SubRow, p: SubRow['partOrders'][number]) {
    const k = `part|${r.id}|${p.staffId}`
    setBusyKey(k)
    let res: any = await generatePartOrder(r.id, p.staffId)
    if (res?.error) { toast(res.error, 'error'); setBusyKey(null); return }
    if (res.data?.noHours && await confirmHours(r.absentName, res.data)) {
      const again: any = await generatePartOrder(r.id, p.staffId, true)
      if (!again?.error) res = again
    }
    try { await generateSubstitutionOrder(res.data) } catch (e) { /* noop */ }
    setBusyKey(null)
    toast(p.orderNumber ? 'Заповедта е изтеглена отново (същият номер)' : `Заповед № ${res.data.orderNumber} за ${p.name} — създадена и изтеглена`)
    router.refresh()
  }
  // само учители и възпитатели (при редакция запазваме и вече избрания, ако е друг)
  // кой може да замества: учители/възпитатели, всеки с часове по разписание,
  // и управата (директор, ЗДУД, ЗДАСД) — те също са педагогически специалисти и понякога поемат часове
  const pedStaff = (...keep: string[]) => staff.filter(s =>
    canSubstitute(s.role) || !!(s as any).teaching || ['admin', 'zdud', 'director'].includes(s.role || '') || keep.includes(s.id))
  // отсъстващ: учители и възпитатели + всеки с часове (напр. управата с преподавателска заетост)
  const absentStaff = (...keep: string[]) => staff.filter(s => canBeSubstituted(s) || keep.includes(s.id))
  // кой се замества (учител/възпитател или с часове) — за останалите (логопед, психолог, помощник) е само отсъствие
  const [search, setSearch] = useState('')
  const [npOnly, setNpOnly] = useState(false)
  const [periodIdx, setPeriodIdx] = useState(-1)
  // „само отсъства“ — отпуск на колега, който не се замества (специалист, помощник) и няма заместник:
  // въвежда се, за да се вижда в „Днес отсъстват“; в таблицата по подразбиране е скрит
  // „само отсъствия“ (без заместване — специалисти, помощници, неучебни дни) се виждат по подразбиране; филтърът ги скрива
  // „Само със заместване“ (превключвателят до стъпките): скрива отсъствията, които не се заместват — специалисти,
  // помощници, отпуск в неучебни дни. Изборът се помни на това устройство.
  const [showAbsentOnly, setShowAbsentOnlyRaw] = useState(true)
  useEffect(() => { try { if (localStorage.getItem('eis-subs-only-covered') === '1') setShowAbsentOnlyRaw(false) } catch {} }, [])
  const setShowAbsentOnly = (v: boolean) => { setShowAbsentOnlyRaw(v); try { localStorage.setItem('eis-subs-only-covered', v ? '0' : '1') } catch {} }
  // „за довършване“: бърз филтър на записите без заместник / без заповед
  // Стъпки (вместо табове): Всички · Без заместник · Чака заповед · Приключени · Не се заместват
  type Step = 'all' | 'nosub' | 'noorder' | 'done' | 'absent'
  const [step, setStep] = useState<Step>(initialTodo ?? 'all')
  const todo = step !== 'all' ? step : null
  // ден от лентата „Тази седмица“ (ISO) — показва само отсъстващите в този ден
  const [day, setDay] = useState<string | null>(null)
  const [weekOff, setWeekOff] = useState(0)
  // вид: болничен / отпуск / друго
  const [kind, setKind] = useState('')
  // Подредба с клик върху заглавието на колоната (като в регистъра „Заповеди“): <колона>_asc / _desc.
  // По подразбиране 'when': първо текущите, после предстоящите (най-близките горе), накрая миналите —
  // така новите отсъствия (напр. за празниците) са горе, а не най-долу при „без заповед“.
  const [sort, setSort] = useState('entered')   // по подразбиране: хронология — последно въведените най-горе
  const [moreOpen, setMoreOpen] = useState(false)
  // отпуск в няколко периода: „Създай заповед“ само на период 1 — заповедта е обща (същият заместник, без разпределение по дни)
  const sharedOrderWithFirst = (r: SubRow) => {
    if (!r.group || r.group.i === 1 || !r.substituteId || r.assigns?.length) return false
    const first = rows.find(x => x.group?.id === r.group!.id && x.group?.i === 1)
    return !!first && !first.hasOrder && first.substituteId === r.substituteId && !first.assigns?.length
  }
  // трябва му заместник (учител/възпитател или с часове), а още няма
  // „по споразумение“ е покрито, дори заместникът още да не е в ЕИС (новоназначен — името е в бележката)
  const needsSub = (r: SubRow) => !r.substituteName && !r.assigns?.length && !r.noSchoolDays && !r.contract
    && (canSubstitute(r.absentRole) || !!staff.find(s => s.id === r.absentStaffId)?.teaching)
  // има заместник, но заповедта още не е издадена (нито е отбелязана ръчна / „без заповед“ / обща с период 1)
  const needsOrder = (r: SubRow) => (!!r.substituteName || !!r.assigns?.length) && !r.noSchoolDays
    && !r.hasOrder && !r.manualNumber && !r.noOrder && !sharedOrderWithFirst(r)
  // „За действие“: няма заместник, няма заповед или заповедта е „без часове“
  const isTodo = (r: SubRow) => needsSub(r) || needsOrder(r) || (r.hasOrder && !!r.noHours) || (r.gaps?.length ?? 0) > 0
  const isAbsentOnly = (r: any) => !r.substituteName && !(r.assigns?.length) && !r.contract
    && (r.noSchoolDays || (!canSubstitute(r.absentRole) && !staff.find(s => s.id === r.absentStaffId)?.teaching))
  // стъпка 1: някой трябва да поеме часовете (няма заместник, ден без покритие, заместникът отсъства)
  const stepNoSub = (r: SubRow) => needsSub(r) || (r.gaps?.length ?? 0) > 0 || (r.conflicts?.length ?? 0) > 0
  // стъпка 2: заместникът е ясен, но заповедта липсва / е без часове / заместник на заместника чака своя
  const stepNoOrder = (r: SubRow) => !stepNoSub(r) && (needsOrder(r) || (r.hasOrder && !!r.noHours) || (r.partOrders || []).some(p => !p.orderNumber))
  const stepOf = (r: SubRow): Exclude<Step, 'all'> =>
    stepNoSub(r) ? 'nosub' : stepNoOrder(r) ? 'noorder' : isAbsentOnly(r) ? 'absent' : 'done'
  const [genId, setGenId] = useState<string | null>(null)
  const [overNormMap, setOverNormMap] = useState<Record<string, boolean>>(() => Object.fromEntries(initial.map(r => [r.id, r.overNorm !== false])))
  const [registerMap, setRegisterMap] = useState<Record<string, boolean>>({})

  // Разгънат ред — преглед на разпределението по дни (без редакция)
  const [openId, setOpenId] = useState<string | null>(null)
  const [openDays, setOpenDays] = useState<string[]>([])
  const [openLoading, setOpenLoading] = useState(false)
  const [openHours, setOpenHours] = useState<Record<string, { period: number; label: string }[]>>({})
  async function toggleOpen(r: SubRow) {
    if (openId === r.id) { setOpenId(null); return }
    setOpenId(r.id); setOpenDays([]); setOpenHours({}); setOpenLoading(true)
    if (r.assigns.some(a => a.periods?.length)) getAbsentHours(r.absentStaffId, r.dateFrom, r.dateTo).then((x: any) => setOpenHours(x?.data || {}))
    const { data } = await supabase.from('academic_calendar_days')
      .select('date').gte('date', r.dateFrom).lte('date', r.dateTo).eq('is_school_day', true).order('date')
    setOpenDays((data || []).map((x: any) => x.date)); setOpenLoading(false)
  }
  const viewMap = (r: SubRow, days: string[]) => rowsToMap(r.assigns, days)
  const nameById = (id: string) => { const p = staff.find(x => x.id === id); return p ? `${p.first_name} ${p.last_name}` : '—' }
  const toAssigns = (rs: AssignRow[]): SubRow['assigns'] =>
    rs.map(x => ({ staffId: x.substitute_staff_id, name: nameById(x.substitute_staff_id), from: x.date_from, to: x.date_to, periods: x.periods ?? null }))

  // Създаване
  const [showNew, setShowNew] = useState(false)
  const [orderMode, setOrderMode] = useState<'create' | 'manual' | 'none'>('create')
  const [nManualNumber, setNManualNumber] = useState('')
  const [nManualDate, setNManualDate] = useState('')
  const [nLinked, setNLinked] = useState<RegistryOrder | null>(null)
  const [nOverNorm, setNOverNorm] = useState(true)
  // „по споразумение“: назначен с доп. споразумение до завръщане — без лекторски и заповед за заместване
  const [nContract, setNContract] = useState(false)
  const [nContractNote, setNContractNote] = useState('')
  const [absentId, setAbsentId] = useState('')
  const newSubstitutableRole = !absentId || absentStaff().some(s => s.id === absentId)
  const [subId, setSubId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('sick')
  const [bsch, setBsch] = useState(false)
    const [ktArticle, setKtArticle] = useState('155')
  const [ktParts, setKtParts] = useState<KtPart[]>([])
  const [eKtParts, setEKtParts] = useState<KtPart[]>([])
  const [eKtArticle, setEKtArticle] = useState('155')
  const [saving, setSaving] = useState(false)

  // Редакция
  const [editId, setEditId] = useState<string | null>(null)
  const [eAbsent, setEAbsent] = useState('')
  const [eSub, setESub] = useState('')
  const [eFrom, setEFrom] = useState('')
  const [eTo, setETo] = useState('')
  const [eExtra, setEExtra] = useState<{ id?: string; from: string; to: string }[]>([])   // периоди 2, 3… при редакция
  const [nExtra, setNExtra] = useState<{ from: string; to: string }[]>([])                // периоди 2, 3… при ново
  const [eReason, setEReason] = useState('sick')
  const [eBsch, setEBsch] = useState(false)
  const [eManualNumber, setEManualNumber] = useState('')
  const [eManualDate, setEManualDate] = useState('')
  const [eNoOrder, setENoOrder] = useState(false)
  // заповед от регистъра: undefined — не е пипана (не се записва), null — без, иначе избраната
  const [eLinked, setELinked] = useState<RegistryOrder | null>(null)
  const [eLinkedTouched, setELinkedTouched] = useState(false)
  const [eOverNorm, setEOverNorm] = useState(true)
  const [eContract, setEContract] = useState(false)
  const [eContractNote, setEContractNote] = useState('')
  const [eSaving, setESaving] = useState(false)
  // Когато отсъства директорът: кой изпълнява функциите на директор (отделно от кой води часовете ѝ).
  // Колегите в „Днес отсъстват“ виждат само него, не учителя, който поема часовете.
  const [nActing, setNActing] = useState('')
  const [eActing, setEActing] = useState('')
  const isDirectorId = (id: string) => staff.find(x => x.id === id)?.role === 'director'
  async function saveActing(id: string, actingId: string) {
    const { error } = await supabase.from('substitutions').update({ acting_staff_id: actingId || null }).eq('id', id)
    if (error) toast(/acting_staff_id/.test(error.message) ? 'Пуснете SQL файла 2026-11-05_substitutions_acting.sql' : 'Грешка: ' + error.message, 'error')
  }

  // Няколко заместника — единен модел: карта „ден → заместник"
  const [multiOpen, setMultiOpen] = useState(false)
  const [dayMap, setDayMap] = useState<Record<string, string>>({})
  const [schoolDays, setSchoolDays] = useState<string[]>([])
  const [pendingRanges, setPendingRanges] = useState<AssignRow[] | null>(null)

  // активният период е този на отворения поток (редакция или нова форма)
  const pf = editId ? eFrom : from
  const pt = editId ? eTo : to

  // Учебните дни на периода — директно от календара (RLS read=all)
  useEffect(() => {
    if (!multiOpen || !pf || !pt) { setSchoolDays([]); return }
    let cancelled = false
    ;(async () => {
      const { data } = await supabase
        .from('academic_calendar_days')
        .select('date').gte('date', pf).lte('date', pt).eq('is_school_day', true).order('date')
      if (!cancelled) setSchoolDays((data || []).map((x: any) => x.date))
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [multiOpen, pf, pt])

  // Периодът е изцяло в неучебни дни по календара (ваканция, празници) → само отсъствие, без заместване.
  // Само при един период и крайна дата; ако календарът няма дни за периода — не знаем (false).
  const [holidayOnly, setHolidayOnly] = useState(false)
  const pExtra = editId ? eExtra.length : nExtra.length
  useEffect(() => {
    if (!pf || !pt || isOpenEnd(pt) || pExtra > 0) { setHolidayOnly(false); return }
    let cancelled = false
    ;(async () => {
      const { data } = await supabase.from('academic_calendar_days').select('is_school_day').gte('date', pf).lte('date', pt)
      const days = (data || []) as { is_school_day: boolean }[]
      if (!cancelled) setHolidayOnly(days.length > 0 && !days.some(d => d.is_school_day))
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pf, pt, pExtra])
  // при издадена заповед редакцията не се опростява — заповедта си остава
  const issuedRow = editId ? rows.find(x => x.id === editId) : null
  const issuedRaw = !!editId && !!(issuedRow?.hasOrder || (issuedRow as any)?.manualNumber)
  // Издадена заповед → по избор се отключва и се преиздава със СЪЩИЯ номер и дата (и при вече започнало заместване —
  // деловодството решава). Само без отделни заповеди за заместник на заместника (те са към старото разпределение).
  const canReissue = issuedRaw && !!issuedRow && !(issuedRow.partOrders || []).length
  const [reissue, setReissue] = useState(false)
  const reissuing = reissue && canReissue
  const editIssued = issuedRaw && !reissuing
  const eHoliday = !!editId && holidayOnly && !editIssued
  // редакция на колега, чиято длъжност не се замества (логопед, психолог, помощник) и няма заместник →
  // само отсъствие: без заместник, лекторски и заповед (както при „Ново отсъствие“)
  const editRow = editId ? rows.find(x => x.id === editId) : null
  const eNoSub = !!editId && !!eAbsent && !editIssued && !eHoliday && !absentStaff().some(s => s.id === eAbsent)
    && !editRow?.substituteId && !editRow?.assigns?.length
  const eSkip = eHoliday || eNoSub
  // новото отсъствие: заместване само ако длъжността се замества и периодът не е изцяло неучебен
  const newSubstitutable = newSubstitutableRole && !(!editId && holidayOnly)
  const holidayNote = (f: string, t: string) => <div className="px-3 py-2 text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/60">{f && t ? `${fmt(f)}${f !== t ? ` – ${fmt(t)}` : ''}` : 'Периодът'} — неучебни дни. Само отсъствие, без заместник и заповед.</div>

  // Часовете на отсъстващия по дни — за разделяне на ден по часове (напр. всеки ИЧ в ИФО от различен колега)
  type DayHours = Record<string, { period: number; label: string }[]>
  const [absHours, setAbsHours] = useState<DayHours>({})
  const multiAbsent = editId ? eAbsent : absentId
  useEffect(() => {
    if (!multiOpen || !multiAbsent || !pf || !pt) { setAbsHours({}); return }
    let cancelled = false
    getAbsentHours(multiAbsent, pf, pt).then((r: any) => { if (!cancelled) setAbsHours(r?.data || {}) })
    return () => { cancelled = true }
  }, [multiOpen, multiAbsent, pf, pt])

  // „Ново отсъствие“ за човек и дни, които ВЕЧЕ имат запис → веднага показваме съществуващия (с „Отвори записа“),
  // вместо да се попълва втори запис, който „Запази“ така или иначе ще спре
  const [existingNew, setExistingNew] = useState<{ id: string; from: string; to: string }[]>([])
  useEffect(() => {
    // проверява се още с „от“ (без „до“ — само този ден), за да не изглежда, че ще се позволи
    const toChk = to || from
    if (!showNew || !absentId || !from || toChk < from) { setExistingNew([]); return }
    let cancelled = false
    supabase.from('substitutions').select('id, date_from, date_to').eq('absent_staff_id', absentId).lte('date_from', toChk).gte('date_to', from).order('date_from')
      .then(({ data }: any) => { if (!cancelled) setExistingNew((data || []).map((x: any) => ({ id: x.id, from: x.date_from, to: x.date_to }))) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNew, absentId, from, to])

  // Часовете, в които отсъстващият САМ замества колега в тези дни — решават се в същата форма
  const [duties, setDuties] = useState<CoverDuty[]>([])
  const [dutyPicks, setDutyPicks] = useState<Record<string, DutyPick>>({})
  const formOpen = showNew || !!editId
  useEffect(() => {
    setDutyPicks({})
    if (!formOpen || !multiAbsent || !pf || !pt || pf > pt) { setDuties([]); return }
    let cancelled = false
    // „не се знае до кога“ — гледаме първите 2 седмици (заместванията се въвеждат с краен срок)
    const hi = isOpenEnd(pt) ? addDaysIso(pf, 14) : pt
    getCoverDuties(multiAbsent, pf, hi).then(d => { if (!cancelled) setDuties(d || []) })
    return () => { cancelled = true }
  }, [formOpen, multiAbsent, pf, pt])
  // При редакция: вече РЕШЕНИТЕ часове, в които отсъстващият е замествал (друг ги поема / без заместник) — само за сведение
  const resolvedDuties = useMemo(() => {
    if (!editId || !eAbsent || !eFrom || !eTo) return [] as { key: string; titular: string; from: string; to: string; text: string }[]
    const lo = (a: string) => (a > eFrom ? a : eFrom), hi = (b: string) => (b < eTo ? b : eTo)
    return rows.filter(r => r.id !== editId && r.absentStaffId !== eAbsent && r.dateFrom <= eTo && r.dateTo >= eFrom).flatMap(r => {
      const out: { key: string; titular: string; from: string; to: string; text: string }[] = []
      r.noCover.filter(n => n.staffId === eAbsent && n.from <= eTo && n.to >= eFrom)
        .forEach(n => out.push({ key: n.id, titular: r.absentName, from: lo(n.from), to: hi(n.to), text: 'без заместник (съвместяване)' }))
      // заместването е разделено и отсъстващият е в него → дните в отсъствието му поема друг
      if (r.assigns.some(a => a.staffId === eAbsent))
        r.assigns.filter(a => a.staffId !== eAbsent && a.from <= eTo && a.to >= eFrom)
          .forEach(a => out.push({ key: `${r.id}|${a.staffId}|${a.from}`, titular: r.absentName, from: lo(a.from), to: hi(a.to), text: `поема ${a.name}` }))
      return out
    })
  }, [editId, eAbsent, eFrom, eTo, rows])

  // Прилага решенията за тези часове след записа на отсъствието; makeOrders — да издаде и заповедите за новите колеги
  async function applyDuties(absent: string, makeOrders: boolean) {
    const errs: string[] = []
    const later: string[] = []
    let orders = 0
    for (const d of duties) {
      const p = dutyPickOf(dutyPicks, d.subId)
      if (p.mode === 'later' || (p.mode === 'person' && !p.to)) { later.push(d.titular); continue }
      if (p.mode === 'none') {
        const r: any = await markNoCover(d.subId, absent, d.from, d.to)
        if (r?.error) errs.push(r.error)
        continue
      }
      let ok = true
      for (const run of d.runs) {
        const r: any = await reassignCoverage(d.subId, absent, p.to, run.from, run.to)
        if (r?.error) { errs.push(`${d.titular}: ${r.error}`); ok = false; break }
      }
      // заместник на заместника при издадена заповед → нова заповед само за неговите дни
      if (ok && makeOrders && d.hasOrder) {
        const g: any = await generatePartOrder(d.subId, p.to)
        if (g?.error) errs.push(`${d.titular}: ${g.error}`)
        else { try { await generateSubstitutionOrder(g.data) } catch { /* noop */ } orders++ }
      }
    }
    return { errs, later, orders }
  }

  // При редакция: разгъваме заредените периоди в картата, щом учебните дни са налични
  useEffect(() => {
    if (!pendingRanges || schoolDays.length === 0) return
    setDayMap(rowsToMap(pendingRanges.map(r => ({ staffId: r.substitute_staff_id, from: r.date_from, to: r.date_to, periods: r.periods })), schoolDays))
    setPendingRanges(null)
  }, [pendingRanges, schoolDays])

  // Лекторски / вътрешно — записва се веднага (от него зависи дали часовете се плащат)
  async function toggleOverNorm(id: string) {
    const next = !(overNormMap[id] !== false)
    setOverNormMap(p => ({ ...p, [id]: next }))
    const { error } = await supabase.from('substitutions').update({ over_norm: next }).eq('id', id)
    if (error) { setOverNormMap(p => ({ ...p, [id]: !next })); toast('Грешка при запис', 'error') }
  }

  // Предупреждение: заместникът има свой час, застъпващ се по време с часовете на отсъстващия
  const [overlap, setOverlap] = useState<{ conflicts: string[]; total: number } | null>(null)
  const ovAbsent = editId ? eAbsent : absentId
  const ovParts = useMemo(() => {
    const f = editId ? eFrom : from, t = editId ? eTo : to, single = editId ? eSub : subId
    if (!(editId || showNew) || !f || !t) return []
    if (multiOpen) return mapToRows(dayMap, schoolDays).map(r => ({ staffId: r.substitute_staff_id, from: r.date_from, to: r.date_to, periods: r.periods ?? null }))
    return single ? [{ staffId: single, from: f, to: t }] : []
  }, [editId, showNew, eFrom, eTo, from, to, eSub, subId, multiOpen, dayMap, schoolDays])
  const ovKey = JSON.stringify([ovAbsent, ovParts])
  useEffect(() => {
    if (!ovAbsent || ovParts.length === 0) { setOverlap(null); return }
    let off = false
    const tm = setTimeout(async () => {
      const res: any = await checkSubstituteOverlap(ovAbsent, ovParts)
      if (!off) setOverlap(res && res.total > 0 ? res : null)
    }, 400)
    return () => { off = true; clearTimeout(tm) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ovKey])
  // „Знам“: застъпването със собствените часове е съзнателно (съвместяване, напр. вътрешно заместване) —
  // помни се за заместването и не се показва като предупреждение. Двойно платен час („вече замества“) няма „Знам“.
  const [overlapAck, setOverlapAck] = useState<Record<string, boolean>>({})
  const ackKey = editId || ('new|' + ovKey)   // ново отсъствие: „Знам“ важи за тези хора и дати
  const overlapDouble = !!overlap?.conflicts.some(c => c.includes('вече замества'))
  const overlapKnown = !overlapDouble && (overlapAck[ackKey] ?? (editId ? !!rows.find(x => x.id === editId)?.overlapOk : false))
  async function ackOverlap(v: boolean) {
    setOverlapAck(p => ({ ...p, [ackKey]: v }))
    if (!editId) return
    const { error } = await supabase.from('substitutions').update({ overlap_ok: v }).eq('id', editId)
    if (error) toast('„Знам“ важи само сега — за да се помни, пуснете SQL файла 2026-12-17_substitution_overlap_ok.sql', 'error')
    else setRows(prev => prev.map(r => r.id === editId ? { ...r, overlapOk: v } : r))
  }
  const overlapBox = overlap && (overlapKnown ? (
    <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 text-[12px]">
      <Check size={13} className="text-emerald-600 shrink-0" />
      <span className="flex-1">Застъпване със собствените часове на заместника ({overlap.total} {overlap.total === 1 ? 'ден' : 'дни'}) — известно, съвместяване.</span>
      <button type="button" onClick={() => ackOverlap(false)} className="text-slate-400 hover:text-[#0f2240] underline decoration-dotted">покажи</button>
    </div>
  ) : (
    <div className="px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[12px] space-y-0.5">
      <div className="font-medium">Заместникът има свои часове или друго заместване по същото време ({overlap.total} {overlap.total === 1 ? 'ден' : 'дни'}):</div>
      {overlap.conflicts.map((c, i) => <div key={i}>· {c}</div>)}
      {overlap.total > overlap.conflicts.length && <div>· … и още {overlap.total - overlap.conflicts.length}</div>}
      {overlap.conflicts.some(c => c.includes('вече замества'))
        ? <div className="text-amber-900 font-medium pt-0.5">Две замествания в един и същ час не може да се платят и двете — сменете заместника или часовете.</div>
        : <div className="flex items-center gap-3 pt-0.5">
            <span className="text-amber-700/80 flex-1">Може да е нормално (замества до обяд, после си води часовете; при вътрешно заместване — съвместяване) — провери и реши.</span>
            <button type="button" onClick={() => ackOverlap(true)} className="shrink-0 px-3 py-1 rounded-lg border border-amber-300 bg-white text-amber-900 font-medium hover:bg-amber-100">Знам</button>
          </div>}
    </div>
  ))

  // заместникът вече замества друг колега в същия час → един час, платен два пъти; само след изрично потвърждение
  async function confirmDoublePay() {
    const n = overlap?.conflicts.filter(c => c.includes('вече замества')).length || 0
    if (!n) return true
    return confirmDialog('Заместникът вече замества друг колега в същия час (вижте жълтото поле).\nЕдин час не може да се плати два пъти.\n\nЗапиши все пак?')
  }

  async function genOrder(id: string) {
    setGenId(id)
    const row = rows.find(r => r.id === id)
    const overNorm = row?.bsch ? true : (overNormMap[id] !== false)
    const register = true // заповедта винаги се завежда (регистрация = има номер)
    let res: any = await generateSubstitution(id, overNorm, register)
    if (res.error) { toast(res.error, 'error'); setGenId(null); return }
    // Системата смята разписанието за непълно → човекът може да потвърди, че е пълно (особени случаи:
    // часове, поделени с колега, различен учебен план…). Тогава същата заповед излиза с наличните часове.
    if (res.data?.noHours && await confirmHours(row?.absentName || '', res.data)) {
      const again: any = await generateSubstitution(id, overNorm, register, true)
      if (!again.error) res = again
    }
    try { await generateSubstitutionOrder(res.data) } catch (e) { /* noop */ }
    const wasIssued = !!row?.hasOrder || !!(row as any)?.manualNumber
    if (!(row as any)?.manualNumber) setRows(prev => prev.map(r => r.id === id ? { ...r, hasOrder: true, noHours: !!res.data?.noHours, orderNumber: res.data?.orderNumber || r.orderNumber } : r))
    if ((res.data?.periods || []).length > 1) router.refresh()   // общата заповед покрива и другите периоди
    const tail = res.data?.noHours ? ` — БЕЗ часове: разписанието на отсъстващия е ${String(res.data.placedHours ?? res.data.weekHours).replace('.', ',')} от ${String(res.data.targetHours ?? 20).replace('.', ',')} ч. (изтегли я пак, когато е пълно)` : ''
    toast((wasIssued ? 'Заповедта е изтеглена отново (същият номер)' : 'Заповедта е създадена и изтеглена') + tail)
    setGenId(null)
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const per = periodIdx >= 0 ? SCHOOL_MONTHS_FILTER[periodIdx] : null
    return rows.filter(r => {
      if (r.contract) return false   // „По образец“ — в своя раздел
      if (step !== 'all' && stepOf(r) !== step) return false
      if (day && !(r.dateFrom <= day && r.dateTo >= day)) return false
      if (npOnly && !r.bsch) return false
      if (!showAbsentOnly && isAbsentOnly(r)) return false
      if (kind && r.reason !== kind) return false
      if (per && !(r.dateFrom <= per.last && r.dateTo >= per.first)) return false
      if (q && !(smartMatch(r.absentName, q) || smartMatch(r.substituteName || '', q))) return false
      return true
    })
  }, [rows, search, npOnly, periodIdx, showAbsentOnly, step, day, kind]) // eslint-disable-line react-hooks/exhaustive-deps
  const absentOnlyCount = useMemo(() => rows.filter(isAbsentOnly).length, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  const stepCount = useMemo(() => {
    const vis = rows.filter(r => !r.contract && (!r.group || r.group.i === 1))
    const c = { all: 0, nosub: 0, noorder: 0, done: 0, absent: 0 }
    vis.forEach(r => { c[stepOf(r)]++; if (showAbsentOnly || !isAbsentOnly(r)) c.all++ })
    return c
  }, [rows, showAbsentOnly]) // eslint-disable-line react-hooks/exhaustive-deps
  // стъпката се изпразни (напр. издадена е последната заповед) → обратно към „Всички“
  useEffect(() => { if (step !== 'all' && step !== 'done' && stepCount[step] === 0) setStep('all') }, [step, stepCount])

  // „Тази седмица“: пн–пт; за всеки ден — колко отсъстват и колко още нямат заместник
  const week = useMemo(() => {
    const t = sofiaTodayIso()
    const base = new Date(t + 'T12:00:00Z')
    const dow = (base.getUTCDay() + 6) % 7   // пн = 0
    base.setUTCDate(base.getUTCDate() - dow + weekOff * 7)
    const WD = ['пн', 'вт', 'ср', 'чт', 'пт']
    return WD.map((wd, i) => {
      const d = new Date(base); d.setUTCDate(base.getUTCDate() + i)
      const iso = d.toISOString().slice(0, 10)
      const on = rows.filter(r => !r.contract && r.dateFrom <= iso && r.dateTo >= iso && (showAbsentOnly || !isAbsentOnly(r)))
      const open = on.filter(r => needsSub(r) || (r.gaps || []).some(g => g.days?.includes(iso) || (g.from <= iso && g.to >= iso))).length
      return { iso, wd, label: `${iso.slice(8, 10)}.${iso.slice(5, 7)}`, n: new Set(on.map(r => r.absentStaffId)).size, open, isToday: iso === t, isPast: iso < t }
    })
  }, [rows, weekOff, showAbsentOnly]) // eslint-disable-line react-hooks/exhaustive-deps


  // отпуск в няколко периода (едно заявление, една заповед) — в списъка е ЕДИН ред, както всички други:
  // показва се период 1, а датите са от първия до последния ден, с периодите дребно отдолу
  const leavePeriods = useMemo(() => {
    const m: Record<string, { from: string; to: string }[]> = {}
    rows.forEach(r => { if (r.group) (m[r.group.id] ||= []).push({ from: r.dateFrom, to: r.dateTo }) })
    Object.values(m).forEach(l => l.sort((a, b) => a.from.localeCompare(b.from)))
    return m
  }, [rows])
  // учебни дни в периода (при отпуск в няколко периода — сборът); null = не знаем (без крайна дата / без календар)
  const dayCount = (r: SubRow): number | null => {
    const list = r.group ? rows.filter(x => x.group?.id === r.group!.id) : [r]
    if (list.some(x => x.schoolDayCount == null)) return null
    return list.reduce((a, x) => a + (x.schoolDayCount || 0), 0)
  }
  const collapsed = useMemo(() => {
    const seen = new Set<string>()
    const out: SubRow[] = []
    filtered.forEach(r => {
      if (!r.group) { out.push(r); return }
      if (seen.has(r.group.id)) return
      seen.add(r.group.id)
      out.push(rows.find(x => x.group?.id === r.group!.id && x.group.i === 1) || r)
    })
    return out
  }, [filtered, rows])

  // Една плоска подредба (без групи по месеци) — по избор в „Подреди“.
  // Ключ за подредба по № на заповед: номерата почват от 1 всяка деловодна година (15.09–14.09),
  // затова първо годината (от датата в номера „041/12.10.2026г.“), после поредният номер.
  // Иначе стара заповед с голям номер от миналата година излиза „най-нова“.
  const orderNo = (r: SubRow) => {
    const txt = String(r.orderNumber || r.manualNumber || '')
    const m = txt.match(/\d+/)
    if (!m) return Number.POSITIVE_INFINITY // без заповед — накрая
    const d = txt.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/) || (r.manualDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
    let y: number, mo: number, day: number
    if (d && d[0].includes('.')) { day = Number(d[1]); mo = Number(d[2]); y = Number(d[3]) }
    else if (d) { y = Number(d[1]); mo = Number(d[2]); day = Number(d[3]) }
    else { const [yy, mm, dd] = r.dateFrom.split('-').map(Number); y = yy; mo = mm; day = dd }
    const deloYear = mo > 9 || (mo === 9 && day >= 15) ? y : y - 1
    return deloYear * 100000 + Number(m[0])
  }
  const groups = useMemo(() => {
    const [key, dir] = (sort || 'when').split('_')
    const today = sofiaTodayIso()
    // краят на отсъствието (при отпуск в няколко периода — последният ден)
    const endOf = (r: SubRow) => r.group ? (leavePeriods[r.group.id]?.slice(-1)[0]?.to || r.dateTo) : r.dateTo
    const isPast = (r: SubRow) => endOf(r) < today
    const k = dir === 'desc' ? -1 : 1
    const bg = (x: string, y: string) => x.localeCompare(y, 'bg')
    const cmp = (a: SubRow, b: SubRow): number => {
      switch (key) {
        case 'order': {
          const x = orderNo(a), y = orderNo(b)
          if (x === y) return 0
          if (x === Number.POSITIVE_INFINITY) return 1   // без заповед — винаги накрая
          if (y === Number.POSITIVE_INFINITY) return -1
          return (x - y) * k
        }
        case 'absent': return bg(a.absentName, b.absentName) * k
        case 'sub': {
          const x = a.substituteName || '', y = b.substituteName || ''
          if (!x !== !y) return x ? -1 : 1               // без заместник — накрая
          return bg(x, y) * k
        }
        case 'to': return a.dateTo.localeCompare(b.dateTo) * k
        // хронология на въвеждане: най-новите горе (asc — най-старите)
        case 'entered': return (b.createdAt || '').localeCompare(a.createdAt || '') * (dir === 'asc' ? -1 : 1)
        case 'when': {
          const pa = isPast(a), pb = isPast(b)
          if (pa !== pb) return pa ? 1 : -1                // минали — накрая
          return pa ? b.dateFrom.localeCompare(a.dateFrom) // минали: най-скорошните горе
                    : a.dateFrom.localeCompare(b.dateFrom) // текущи/предстоящи: най-близките горе
        }
        default: return a.dateFrom.localeCompare(b.dateFrom) * k
      }
    }
    const items = [...collapsed].sort((a, b) => cmp(a, b) || a.dateFrom.localeCompare(b.dateFrom) || bg(a.absentName, b.absentName))
    if (!items.length) return []
    // „Без заместник“ / „Без заповед“: отсъствията, свършили в вече отчетен месец (след 10-о число на следващия) — отделно, най-долу
    if (step === 'nosub' || step === 'noorder') {
      const openFrom = declarationPeriods('sub', today).filter(p => deadlineOf(p.to) >= today).map(p => p.from).sort()[0] || today
      const cur = items.filter(r => isOpenEnd(r.dateTo) || r.dateTo >= openFrom)
      const old = items.filter(r => !isOpenEnd(r.dateTo) && r.dateTo < openFrom)
      if (old.length) return [
        ...(cur.length ? [{ key: 'cur', label: 'Текущи', items: cur }] : []),
        { key: 'old', label: 'От минали месеци (вече отчетени)', items: old },
      ]
    }
    // по подразбиране — на секции: Днес · Предстоящи · Минали
    if (key === 'when' && !day) {
      const now = items.filter(r => !isPast(r) && r.dateFrom <= today)
      const next = items.filter(r => r.dateFrom > today)
      const past = items.filter(isPast)
      return [
        ...(now.length ? [{ key: 'now', label: 'Отсъстват сега', items: now }] : []),
        ...(next.length ? [{ key: 'next', label: 'Предстоящи', items: next }] : []),
        ...(past.length ? [{ key: 'past', label: 'Минали', items: past }] : []),
      ]
    }
    return [{ key: 'all', label: '', items }]
  }, [collapsed, sort, step, day, leavePeriods]) // eslint-disable-line react-hooks/exhaustive-deps

  function mapRow(r: any): SubRow {
    return {
      id: r.id, absentName: r.absent ? `${r.absent.first_name} ${r.absent.last_name}` : '—',
      absentStaffId: r.absent_staff_id,
      absentRole: r.absent?.role || null,
      substituteName: r.sub ? `${r.sub.first_name} ${r.sub.last_name}` : null,
      substituteId: r.substitute_staff_id, dateFrom: r.date_from, dateTo: r.date_to,
           reason: r.reason, hasOrder: !!r.substitution_order_id, bsch: r.bsch_eligible === true, ktArticle: r.kt_article,
      manualNumber: r.manual_order_number || null, manualDate: r.manual_order_date || null, noOrder: r.no_order_needed === true,
      overNorm: r.over_norm !== false, createdAt: r.created_at || null,
      assigns: [], partOrders: [], conflicts: [], noCover: [], gaps: [], gapOk: [],
    } as SubRow
  }
  const selectCols = `id, created_at, date_from, date_to, reason, substitute_staff_id, substitution_order_id, manual_order_number, manual_order_date, no_order_needed, bsch_eligible, kt_article, over_norm,
    absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name, role),
    sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name)`

  function resetMulti() { setMultiOpen(false); setDayMap({}); setSchoolDays([]); setPendingRanges(null) }

  // Един отсъстващ — едно заместване за дадени дни: застъпващ се запис би удвоил часовете (лекторски, декларации, НП).
  // Връща текст за грешката или '' ако няма застъпване.
  async function overlapMsg(absent: string, f: string, t: string, exceptId?: string) {
    let q = supabase.from('substitutions').select('id, date_from, date_to, reason').eq('absent_staff_id', absent).lte('date_from', t).gte('date_to', f)
    if (exceptId) q = q.neq('id', exceptId)
    const { data } = await q
    if (!data || data.length === 0) return ''
    const d = (x: string) => x.split('-').reverse().join('.')
    const list = data.map((x: any) => `${d(x.date_from)}–${d(x.date_to)}${x.reason === 'sick' ? ' (болничен)' : x.reason === 'vacation' ? ' (отпуск)' : ''}`).join(', ')
    return `За този служител вече има заместване за ${list}. Редактирайте съществуващото (смяна на основанието, дните или заместника), вместо да въвеждате ново.`
  }

  // Разпределение по дни: кои учебни дни с часове на отсъстващия остават без заместник
  // (същото правило като балончето „Непокрити“ в календара) → питаме преди запис.
  // „Запази така“ = тези дни са нарочно без заместник → връща ги на отрязъци, за да се отбележат
  // (иначе после списъкът пита втори път). false = отказ.
  async function confirmGaps(okCuts: { from: string; to: string }[] = []): Promise<false | { from: string; to: string }[]> {
    const known = Object.keys(absHours).length > 0
    const WD = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота']
    const lbl = (iso: string) => `${WD[new Date(iso + 'T00:00').getDay()]} ${iso.slice(8, 10)}.${iso.slice(5, 7)}`
    const out: string[] = []
    const runs: { from: string; to: string }[] = []
    let cur: { from: string; to: string } | null = null
    schoolDays.forEach(iso => {
      const hs = absHours[iso] || []
      if (known && !hs.length) return                       // ден без часове — не прекъсва отрязъка
      if (okCuts.some(c => c.from <= iso && c.to >= iso)) { cur = null; return }   // вече е „нарочно без заместник“
      const split = Object.keys(dayMap).filter(k => k.startsWith(iso + '|'))
      if (split.length) {
        const miss = hs.filter(h => !dayMap[`${iso}|${h.period}`]).length
        if (miss) out.push(`${lbl(iso)} (${miss} ч.)`)
        cur = null
      } else if (!dayMap[iso]) {
        out.push(lbl(iso))
        if (cur) cur.to = iso; else { cur = { from: iso, to: iso }; runs.push(cur) }
      } else cur = null
    })
    if (!out.length) return []
    const ok = await confirmDialog(
      `Без заместник ${out.length === 1 ? 'остава' : 'остават'}: ${out.join(', ')}.\n\nЗа ${out.length === 1 ? 'този ден' : 'тези дни'} няма да има заповед и лекторски. Да запазя ли така?`,
      { title: 'Ден без заместник', confirmLabel: 'Запази така' })
    return ok ? runs : false
  }
  // отбелязва потвърдените дни като „нарочно без заместник“ (тихо — грешка не спира записа)
  async function markGapRuns(substitutionId: string, absent: string, runs: { from: string; to: string }[]) {
    for (const r of runs) { try { await markNoCover(substitutionId, absent, r.from, r.to) } catch { /* noop */ } }
  }

  // „Запази“ никога не остава да се върти: ако ЕИС е обновена, докато страницата е отворена,
  // старата страница не намира функциите на сървъра → грешка → съобщение вместо вечно въртене
  async function saveNew() {
    try { await saveNewInner() }
    catch { setSaving(false); toast('Записът не мина — вероятно JORDAN е обновен. Презаредете страницата (F5) и опитайте пак.', 'error') }
  }
  async function saveNewInner() {
    if (!absentId || !from || !to) { toast('Отсъстващ и срок са задължителни', 'error'); return }
    if (nExtra.some(p => !p.from || !p.to)) { toast('Попълнете от – до на всеки период', 'error'); return }
    if (!isOpenEnd(to) && to < from || nExtra.some(p => p.to < p.from)) { toast('„До“ е преди „от“ — проверете датите', 'error'); return }
    for (const p of nExtra) { const d2 = await overlapMsg(absentId, p.from, p.to); if (d2) { toast(d2, 'error'); return } }
    const subbable = newSubstitutable
    if (isOpenEnd(to) && (multiOpen || nExtra.length)) { toast('При „не се знае до кога“ изберете един заместник и един период — разпределение по дни се прави, когато има крайна дата', 'error'); return }
    const kErr = ktPartsError(ktParts, from, to)
    if (kErr) { toast(kErr, 'error'); return }
    const dup = await overlapMsg(absentId, from, to)
    if (dup) { toast(dup, 'error'); return }
    if (!await confirmDoublePay()) return
    const gapRuns = subbable && multiOpen ? await confirmGaps() : []
    if (gapRuns === false) return
    setSaving(true)
    const primary = !subbable ? '' : multiOpen ? firstOwner(dayMap, schoolDays) : subId
    const { data, error } = await supabase.from('substitutions').insert({
      absent_staff_id: absentId, substitute_staff_id: primary || null,
      date_from: from, date_to: to, reason: reasonFromKt(ktArticle), bsch_eligible: subbable && bsch && !nContract, kt_article: ktArticle,
      // „Вече е издадена“: избрана от регистъра → връзваме я; иначе ръчен номер
      ...(orderMode === 'manual' && nLinked && !nContract ? { substitution_order_id: nLinked.id } : {}),
      manual_order_number: orderMode === 'manual' && !nLinked && !nContract ? (nManualNumber.trim() || null) : null,
      manual_order_date: orderMode === 'manual' && !nLinked && !nContract ? (nManualDate || null) : null,
      no_order_needed: !subbable || orderMode === 'none' || nContract,
      over_norm: nContract ? false : bsch ? true : nOverNorm,
      // по споразумение — документът е споразумението (№/дата в бележката); без лекторски и заповед
      ...(subbable && nContract ? { cover_type: 'contract', note: nContractNote.trim() || null } : {}),
    }).select(selectCols).single()
    if (error || !data) { toast('Грешка при запис', 'error'); setSaving(false); return }
    if (isDirectorId(absentId) && nActing) await saveActing(data.id, nActing)
    if (ktParts.length > 0) {
      const kr: any = await saveKtParts(data.id, ktParts)
      if (kr?.error) toast(kr.error, 'error')
    }
    // периоди 2, 3… — преди заповедта, за да е една обща
    if (nExtra.length) {
      const pr: any = await saveLeavePeriods(data.id, nExtra)
      if (pr?.error) toast(pr.error, 'error')
    }
    if (subbable && multiOpen) {
      const ar: any = await saveAssignments(data.id, mapToRows(dayMap, schoolDays))
      if (ar?.error) toast(ar.error, 'error')
      else if (gapRuns.length) await markGapRuns(data.id, absentId, gapRuns)
    }
    let newRow: any = mapRow(data)
    if (subbable && nContract) { newRow.contract = true; newRow.contractNote = nContractNote.trim() || null }
    if (orderMode === 'manual' && nLinked && !nContract) newRow.orderNumber = nLinked.number
    if (multiOpen) newRow.assigns = toAssigns(mapToRows(dayMap, schoolDays))
    // „Създай заповед" при запис: генерира Word + завежда номер (само ако има заместник)
    if (subbable && orderMode === 'create' && primary && !nContract) {
      const overNorm = bsch ? true : nOverNorm
      const res: any = await generateSubstitution(data.id, overNorm, true)
      if (res.error) { toast(res.error, 'error') }
      else { try { await generateSubstitutionOrder(res.data) } catch (e) { /* noop */ } newRow = { ...newRow, hasOrder: true, noHours: !!res.data?.noHours, orderNumber: res.data?.orderNumber || null } }
    }
    // часовете, в които отсъстващият сам замества колеги — решени в същата форма
    const dutyRes = duties.length ? await applyDuties(absentId, orderMode === 'create') : null
    // отсъстващият замества някого в тези дни? → предупреждение (редовете се оцветяват след обновяването)
    const covering = dutyRes ? [] : rows.filter(x => x.dateFrom <= data.date_to && x.dateTo >= data.date_from && (
      x.assigns.length ? x.assigns.some(a => a.staffId === absentId && a.from <= data.date_to && a.to >= data.date_from)
                       : x.substituteId === absentId))
    setRows(prev => [newRow, ...prev])
    setOverNormMap(p => ({ ...p, [newRow.id]: newRow.overNorm }))
    if (!subbable) setShowAbsentOnly(true)   // да се вижда току-що въведеното отсъствие (без заместване)
    if (dutyRes?.errs.length) toast(dutyRes.errs.join(' · '), 'error')
    else if (dutyRes?.later.length) toast(`Записано. За часовете на ${dutyRes.later.join(', ')} — реши по-късно (жълтата лента под реда)`)
    else if (dutyRes) toast(dutyRes.orders ? `Записано — и ${dutyRes.orders} ${dutyRes.orders === 1 ? 'заповед' : 'заповеди'} за заместник на заместника` : 'Записано — с всички часове')
    else toast(subbable ? 'Записано' : 'Отсъствието е записано — колегите го виждат в „Днес отсъстват“')
    // Заместник на заместника: новият заместник поема и часовете, които отсъстващият е замествал в тези дни
    if (covering.length) {
      const who = newRow.absentName, by = newRow.substituteName
      const list = covering.map(x => x.absentName).join(', ')
      if (primary && by && await confirmDialog(
        `${who} замества ${list} в тези дни.\n\n${by} да поеме ли и тези часове? Заместването на ${list} се разделя по дни; издадената заповед не се пипа — за ${by} се издава нова.`,
        { title: 'Заместник на заместника', confirmLabel: `Да, ${by} поема` })) {
        let err = ''
        for (const x of covering) {
          const lo = x.dateFrom > data.date_from ? x.dateFrom : data.date_from
          const hi = x.dateTo < data.date_to ? x.dateTo : data.date_to
          const res: any = await reassignCoverage(x.id, absentId, primary, lo, hi)
          if (res?.error) err = res.error
        }
        toast(err || `${by} поема и часовете на ${list} — издай заповедта под реда`, err ? 'error' : undefined)
      } else {
        toast(`${who} замества ${list} в тези дни — посочи кой поема (жълтия ред)`, 'error')
      }
    }
    router.refresh()   // части/конфликти (заместник на заместника) се смятат на сървъра
    setAbsentId(''); setSubId(''); setFrom(''); setTo(''); setReason('sick'); setBsch(false); setKtArticle('155'); setKtParts([]); setOrderMode('create'); setNManualNumber(''); setNManualDate(''); setNLinked(null); setNOverNorm(true); setNContract(false); setNContractNote(''); setShowNew(false); setSaving(false)
    setNExtra([]); setNActing('')
    resetMulti()
  }

  async function loadAssigns(id: string) {
    const res: any = await getAssignments(id)
    const ranges: AssignRow[] = (res.data || []).map((x: any) => ({ substitute_staff_id: x.substitute_staff_id, date_from: x.date_from, date_to: x.date_to, over_norm: x.over_norm !== false, periods: x.periods?.length ? x.periods : null }))
    if (ranges.length > 0) { setPendingRanges(ranges); setMultiOpen(true) }
    else { setPendingRanges(null); setMultiOpen(false); setDayMap({}) }
  }
  function startEdit(r: SubRow) {
    setEditId(r.id)
    setReissue(false)
    setDayMap({}); setSchoolDays([])
    loadAssigns(r.id)
    setEAbsent(absentIdByRow[r.id] || '')
    setESub(r.substituteId || '')
    setEExtra(r.group ? rows.filter(x => x.group?.id === r.group!.id && x.id !== r.id).sort((a, b) => a.dateFrom.localeCompare(b.dateFrom)).map(x => ({ id: x.id, from: x.dateFrom, to: x.dateTo })) : [])
    setEFrom(r.dateFrom); setETo(r.dateTo); setEReason(r.reason); setEBsch(!!(r as any).bsch); setEKtArticle((r as any).ktArticle || '155')
    setEKtParts([]); getKtParts(r.id).then((x: any) => setEKtParts(x?.data || []))
    setEManualNumber((r as any).manualNumber || ''); setEManualDate((r as any).manualDate || ''); setENoOrder(!!(r as any).noOrder)
    setELinked(null); setELinkedTouched(false)
    if (r.hasOrder) getSubstitutionOrder(r.id).then(x => setELinked(x.order))
    setEOverNorm(overNormMap[r.id] !== false)
    setEContract(!!r.contract); setEContractNote(r.contractNote || '')
    setEActing('')
    supabase.from('substitutions').select('acting_staff_id').eq('id', r.id).maybeSingle()
      .then(({ data }: any) => setEActing(data?.acting_staff_id || ''))
  }
  // за редакция трябва absent_staff_id — карта id->absentId от initial (page подава absentStaffId в SubRow)
  const absentIdByRow: Record<string, string> = useMemo(() => {
    const m: Record<string, string> = {}
    rows.forEach((r: any) => { if (r.absentStaffId) m[r.id] = r.absentStaffId })
    return m
  }, [rows])

  function closeEdit() { setEditId(null); resetMulti() }

  // „Запази“ никога не остава да се върти: ако ЕИС е обновена, докато страницата е отворена,
  // старата страница не намира функциите на сървъра → грешка → съобщение вместо вечно въртене
  async function saveEdit() {
    try { await saveEditInner() }
    catch { setESaving(false); toast('Записът не мина — вероятно JORDAN е обновен. Презаредете страницата (F5) и опитайте пак.', 'error') }
  }
  async function saveEditInner() {
    if (!editId || !eAbsent || !eFrom || !eTo) { toast('Отсъстващ и срок са задължителни', 'error'); return }
    if (eExtra.some(p => !p.from || !p.to)) { toast('Попълнете от – до на всеки период', 'error'); return }
    if (!isOpenEnd(eTo) && eTo < eFrom || eExtra.some(p => p.to < p.from) || eTo.slice(0, 4) < '2000') { toast('„До“ е преди „от“ — проверете датите', 'error'); return }
    if (isOpenEnd(eTo) && (multiOpen || eExtra.length)) { toast('При „не се знае до кога“ изберете един заместник и един период — разпределение по дни се прави, когато има крайна дата', 'error'); return }
    const kErr = ktPartsError(eKtParts, eFrom, eTo)
    if (kErr) { toast(kErr, 'error'); return }
    if (!editIssued && !await confirmDoublePay()) return
    // Издадена заповед → отсъстващ, период, заместник, НП и вид заместване са заключени (издадена заповед не се пипа);
    // записват се само членът от КТ (+ частите), кой изпълнява функциите на директор и данните за заповедта
    if (editIssued) {
      setESaving(true)
      const { data, error } = await supabase.from('substitutions').update({
        reason: reasonFromKt(eKtArticle), kt_article: eKtArticle,
        ...(eLinkedTouched ? { substitution_order_id: eNoOrder ? null : (eLinked?.id || null) } : {}),
        manual_order_number: eLinked && !eNoOrder ? null : (eManualNumber.trim() || null),
        manual_order_date: eLinked && !eNoOrder ? null : (eManualDate || null),
        no_order_needed: eNoOrder,
      }).eq('id', editId).select(selectCols).single()
      if (error || !data) { toast('Грешка при запис', 'error'); setESaving(false); return }
      const kr: any = await saveKtParts(editId, eKtParts)
      if (kr?.error) { toast(kr.error, 'error'); setESaving(false); return }
      if (isDirectorId(eAbsent)) await saveActing(editId, eActing)
      toast('Записът е обновен')
      router.refresh()
      closeEdit(); setESaving(false)
      return
    }
    const dup = await overlapMsg(eAbsent, eFrom, eTo, editId)
    if (dup) { toast(dup, 'error'); return }
    // „по образец“: смяната на назначения е сериозна — изрично потвърждение
    if (editRow?.contract && editRow.substituteId && eSub && eSub !== editRow.substituteId
      && !await confirmDialog(`Смени ${editRow.substituteName} с ${nameById(eSub)} като назначен на мястото на ${editRow.absentName}?\nАко ${editRow.substituteName} само отсъства за няколко дни — въведете отсъствие на нея/него в общия списък, без да сменяте този запис.`)) return
    if (reissuing && (eSkip || eContract)) { toast('Новият период/колега не се замества със заповед — изтрийте заместването (номерът се освобождава като резервиран).', 'error'); return }
    const useMulti = multiOpen && !eSkip && !eContract
    const gapRuns = useMulti ? await confirmGaps(rows.find(x => x.id === editId)?.gapOk || []) : []
    if (gapRuns === false) return
    setESaving(true)
    const primary = eSkip ? '' : useMulti ? firstOwner(dayMap, schoolDays) : eSub
    const { data, error } = await supabase.from('substitutions').update({
      absent_staff_id: eAbsent, substitute_staff_id: primary || null,
      date_from: eFrom, date_to: eTo, reason: reasonFromKt(eKtArticle), bsch_eligible: eSkip || eContract ? false : eBsch, kt_article: eKtArticle,
      // неучебни дни → само отсъствие: без заместник и без заповед
      ...(eSkip ? { substitution_order_id: null } : eLinkedTouched ? { substitution_order_id: eNoOrder ? null : (eLinked?.id || null) } : {}),
      manual_order_number: eSkip ? null : eLinked && !eNoOrder ? null : (eManualNumber.trim() || null),
      manual_order_date: eSkip ? null : eLinked && !eNoOrder ? null : (eManualDate || null),
      no_order_needed: eSkip || eContract ? true : eNoOrder,
      over_norm: eSkip || eContract ? false : eBsch ? true : eOverNorm,
      // по споразумение ↔ обикновено (полето се пипа само ако е било или става „по споразумение“ — работи и преди SQL файла)
      ...(eContract && !eSkip ? { cover_type: 'contract', note: eContractNote.trim() || null }
        : rows.find(x => x.id === editId)?.contract ? { cover_type: null, note: null } : {}),
    }).eq('id', editId).select(selectCols).single()
    if (error || !data) { toast('Грешка при запис', 'error'); setESaving(false); return }
    const kr: any = await saveKtParts(editId, eKtParts)
    if (kr?.error) { toast(kr.error, 'error'); setESaving(false); return }
    if (isDirectorId(eAbsent)) await saveActing(editId, eActing)
    const mapped: any = mapRow(data); mapped.absentStaffId = eAbsent
    if (eContract && !eSkip) { mapped.contract = true; mapped.contractNote = eContractNote.trim() || null }
    mapped.orderNumber = (data as any).substitution_order_id ? (eLinked?.number || rows.find(x => x.id === editId)?.orderNumber || null) : null
    const eRanges = useMulti ? mapToRows(dayMap, schoolDays) : []
    const ar: any = await saveAssignments(editId, eRanges)
    if (ar?.error) { toast(ar.error, 'error'); setESaving(false); return }
    if (useMulti && gapRuns.length) await markGapRuns(editId, eAbsent, gapRuns)
    mapped.assigns = toAssigns(eRanges)
    setRows(prev => prev.map(x => x.id === editId ? mapped : x))
    setOverNormMap(p => ({ ...p, [editId]: mapped.overNorm }))
    // периодите 2, 3… — общото (заместник, член, заповед) се копира от период 1
    if (eExtra.length || rows.find(x => x.id === editId)?.group) {
      const pr: any = await saveLeavePeriods(editId, eExtra)
      if (pr?.error) { toast(pr.error, 'error'); setESaving(false); router.refresh(); return }
    }
    // отсъствие от молба → и текстът в забележката на молбата следва новия период
    {
      const before = rows.find(x => x.id === editId)
      const oldList = before?.group ? (leavePeriods[before.group.id] || []) : before ? [{ from: before.dateFrom, to: before.dateTo }] : []
      const newList = [{ from: eFrom, to: eTo }, ...eExtra]
      if (before?.leaveDoc && !isOpenEnd(eTo)) {
        const sr = await syncLeaveNote(editId, oldList, newList).catch(() => ({} as any))
        if (sr?.note) toast(sr.note, 'error')
      }
    }
    // часовете, в които отсъстващият сам замества колеги (при редакция — заповедите се издават под реда на титуляря)
    const dutyRes = duties.length ? await applyDuties(eAbsent, false) : null
    // преиздаване: същият номер и дата, нов текст → изтегля се новата заповед
    let reissueMsg = ''
    if (reissuing) {
      const pr: any = await prepareReissue(editId)
      const gr: any = pr?.error ? pr : await generateSubstitution(editId, eBsch ? true : eOverNorm, true)
      if (gr?.error) reissueMsg = `Записано, но заповедта не се преиздаде: ${gr.error}`
      else {
        try { await generateSubstitutionOrder(gr.data) } catch { /* noop */ }
        reissueMsg = `Заповед № ${gr.data?.orderNumber || ''} е преиздадена със същия номер — подпишете и качете новото копие`
      }
    }
    if (dutyRes?.errs.length) toast(dutyRes.errs.join(' · '), 'error')
    else if (reissueMsg) toast(reissueMsg, reissueMsg.startsWith('Записано, но') ? 'error' : undefined)
    else toast(eExtra.length ? `Записано — ${eExtra.length + 1} периода, един заместник, една заповед` : 'Записът е обновен')
    router.refresh()   // части/конфликти (заместник на заместника) се смятат на сървъра
    closeEdit(); setESaving(false)
  }

  async function del() {
    if (!editId) return
    const row = rows.find(x => x.id === editId)
    const nPer = row?.group ? (leavePeriods[row.group.id]?.length || 1) : 1
    if (!await confirmDialog(`Изтрий това ${nPer > 1 ? `отсъствие (всичките ${nPer} периода)` : row?.contract ? 'записване „по образец“' : 'заместване'}?${(row as any)?.hasOrder ? '\nЗаповедта към него се освобождава като резервиран номер в регистъра (ако няма качен файл).' : ''}`)) return
    // отпуск в няколко периода — първо другите периоди (без заповед), после период 1
    if (row?.group) { const pr: any = await saveLeavePeriods(editId, [], { deleting: true }); if (pr?.error) { toast(pr.error, 'error'); return } }
    // на сървъра: разпределение, заповед и самото заместване — с проверка, че наистина е изтрито
    const res: any = await deleteSubstitution(editId)
    if (res?.error) { toast(res.error, 'error'); return }
    setRows(prev => prev.filter(x => x.id !== editId))
    toast(res.orderNote ? `Изтрито. ${res.orderNote}` : 'Изтрито')
    closeEdit()
  }

  const obrazecRows = rows.filter(r => r.contract)
  return (
    <div className="space-y-4">
      {uncovered.length > 0 && <UncoveredCard items={uncovered} />}
      {/* Два раздела: общият списък (лекторски, заповеди) и редките замени „По образец“ */}
      <div className="flex items-center gap-1.5 border-b border-slate-200">
        {([['list', 'Отсъствия и замествания', null], ['obrazec', 'По образец', obrazecRows.length]] as const).map(([k, label, n]) => (
          <button key={k} type="button" onClick={() => setView(k)}
            className={`px-4 py-2 -mb-px text-sm border-b-2 transition-colors ${view === k ? 'border-[#0f2240] text-[#0f2240] font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {label}{n !== null && n > 0 && <span className="ml-1.5 text-[11px] px-1.5 py-px rounded-full bg-violet-100 text-violet-700 tabular-nums">{n}</span>}
          </button>
        ))}
      </div>
      {view === 'obrazec' && (
        <ObrazecPanel rows={obrazecRows} allStaff={allStaff} activeStaff={staff} onEdit={startEdit} />
      )}
      {view === 'list' && (<>
      {/* Лента с контроли — като в деловодството */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 shadow-[0_1px_6px_rgba(15,34,64,0.08)]">
        <div className="flex items-center gap-2 flex-wrap">
          {!showNew && (
            <button onClick={() => { setShowNew(true); resetMulti() }}
              className="flex items-center gap-1.5 text-xs font-medium px-4 py-2 rounded-xl border-2 border-[#0f2240] text-[#0f2240] bg-white hover:bg-[#0f2240] hover:text-white transition-all whitespace-nowrap flex-shrink-0">
              <Plus size={14} /> Ново отсъствие
            </button>
          )}
          {years.length > 1 && (
            <select value={yearId} title="Учебна година"
              onChange={e => { setPeriodIdx(-1); router.push(`/substitutions?y=${e.target.value}`) }}
              className="text-xs font-medium border border-slate-200 rounded-xl px-3 py-2 bg-slate-50 text-[#0f2240] focus:outline-none focus:border-slate-400 flex-shrink-0 cursor-pointer">
              {years.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              <option value="all">Всички години</option>
            </select>
          )}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Търсене по име…"
              className="pl-8 pr-8 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-slate-400 w-full bg-white" />
            {search && (
              <button type="button" onClick={() => setSearch('')} title="Изчисти"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700">
                <X size={13} />
              </button>
            )}
          </div>
          {/* на телефон заглавният ред е скрит — там подредбата е от това меню */}
          <select value={sort} onChange={e => setSort(e.target.value)} title="Подредба"
            className="md:hidden text-xs font-medium border border-slate-200 rounded-xl px-3 py-2 bg-slate-50 text-[#0f2240] focus:outline-none focus:border-slate-400 flex-shrink-0 cursor-pointer">
            <option value="entered">Последно въведени най-горе</option>
            <option value="when">Сега и предстоящи първо</option>
            <option value="order_desc">По № заповед (най-новите)</option>
            <option value="order_asc">По № заповед (най-старите)</option>
            <option value="from_asc">По дата ↑</option>
            <option value="from_desc">По дата ↓</option>
            <option value="absent_asc">По отсъстващ А–Я</option>
            <option value="absent_desc">По отсъстващ Я–А</option>
          </select>
          <div className="relative flex-shrink-0">
            <button type="button" onClick={() => setMoreOpen(v => !v)}
              className={`inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl border transition-colors whitespace-nowrap ${
                (npOnly || kind) ? 'bg-slate-100 border-slate-300 text-slate-800 font-medium' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}>
              Още <ChevronDown size={12} className={moreOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
            </button>
            {moreOpen && (
              <div className="absolute right-0 mt-1.5 z-30 w-64 bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_rgba(15,34,64,0.14)] p-3 space-y-2.5">
                <label className="block">
                  <span className="text-[11px] text-slate-500">Вид отсъствие</span>
                  <select value={kind} onChange={e => setKind(e.target.value)}
                    className="mt-0.5 w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50">
                    <option value="">Всички видове</option>
                    <option value="sick">Болнични</option>
                    <option value="vacation">Отпуски</option>
                    <option value="other">Други</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={npOnly} onChange={e => setNpOnly(e.target.checked)} /> само по НП
                </label>
                {(npOnly || kind) && (
                  <button type="button" onClick={() => { setNpOnly(false); setKind('') }}
                    className="text-[11px] text-slate-500 hover:text-slate-800 underline">изчисти</button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Тази седмица — кой отсъства по дни; червено = още без заместник. Клик върху ден = само него */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 shadow-[0_1px_6px_rgba(15,34,64,0.08)]">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => { setWeekOff(w => w - 1); setDay(null) }} title="Предишна седмица"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-50"><ChevronLeft size={15} /></button>
          <div className="grid grid-cols-5 gap-1.5 flex-1">
            {week.map(d => (
              <button key={d.iso} type="button" onClick={() => setDay(day === d.iso ? null : d.iso)}
                title={day === d.iso ? 'Покажи всички дни' : `Покажи само отсъстващите на ${d.label}`}
                className={`rounded-xl border px-2.5 py-1.5 text-left transition ${day === d.iso ? 'border-[#0f2240] ring-1 ring-[#0f2240] bg-slate-50' : d.isToday ? 'border-[#0f2240]/60 bg-sky-50/60' : 'border-slate-200 hover:border-slate-400'} ${d.isPast && day !== d.iso ? 'opacity-60' : ''}`}>
                {/* датата е водеща; отдолу — колко отсъстват (с думи, за да не се бърка с дата) */}
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11px] text-slate-500">{d.wd}</span>
                  <span className="text-sm font-semibold text-slate-800 tabular-nums">{d.label}</span>
                  {d.isToday && <span className="ml-auto text-[9.5px] font-semibold tracking-wider px-1.5 py-px rounded bg-[#0f2240] text-white">ДНЕС</span>}
                </div>
                <div className="mt-0.5 text-[11px] leading-tight">
                  {d.n === 0
                    ? <span className="text-slate-400">няма отсъстващи</span>
                    : <span className="text-slate-600">{d.n === 1 ? '1 отсъства' : `${d.n} отсъстват`}</span>}
                  {d.open > 0 && <span className="text-red-600 font-medium"> · {d.open} без зам.</span>}
                </div>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => { setWeekOff(w => w + 1); setDay(null) }} title="Следваща седмица"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-50"><ChevronRight size={15} /></button>
        </div>
        {weekOff !== 0 && (
          <button type="button" onClick={() => { setWeekOff(0); setDay(null) }} className="mt-1 ml-9 text-[11px] text-slate-500 hover:text-slate-800 underline">към тази седмица</button>
        )}
      </div>

      {/* Стъпки: какво чака действие — и колко */}
      <div className="flex items-center gap-2 flex-wrap">
        {([
          ['all', 'Всички', 'text-slate-400'],
          ['nosub', '① Без заместник', 'text-red-600 font-semibold'],
          ['noorder', '② Чака заповед', 'text-amber-600 font-semibold'],
          ['done', '✓ Приключени', 'text-emerald-600'],
          ['absent', 'Не се заместват', 'text-slate-400'],
        ] as const).map(([k, label, tone]) => {
          const n = stepCount[k]
          if (n === 0 && (k === 'nosub' || k === 'noorder' || k === 'absent')) return null
          if (k === 'absent' && !showAbsentOnly) return null
          return (
            <button key={k} type="button" onClick={() => setStep(k)}
              className={`px-3 py-1.5 rounded-full border text-xs whitespace-nowrap transition ${step === k ? 'text-white border-[#0f2240]' : 'bg-white border-slate-200 text-slate-600 hover:border-slate-400'}`}
              style={step === k ? { backgroundColor: '#0f2240' } : {}}>
              {label} <span className={`tabular-nums ml-1 ${step === k ? 'text-white/70' : tone}`}>{n}</span>
            </button>
          )
        })}
        <div className="ml-auto flex items-center gap-2 flex-wrap">
        {absentOnlyCount > 0 && (
          <button type="button" role="switch" aria-checked={!showAbsentOnly}
            onClick={() => { const next = !showAbsentOnly; setShowAbsentOnly(next); if (!next && step === 'absent') setStep('all') }}
            title={`Скрива отсъствията, които не се заместват — специалисти, помощници, отпуск в неучебни дни (${absentOnlyCount})`}
            className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full border border-slate-200 bg-white text-xs text-slate-600 hover:border-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
            <span className={`relative inline-block w-8 h-[18px] rounded-full transition-colors ${!showAbsentOnly ? 'bg-[#0f2240]' : 'bg-slate-300'}`}>
              <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-all ${!showAbsentOnly ? 'left-[16px]' : 'left-[2px]'}`} />
            </span>
            Само със заместване
          </button>
        )}
        <select value={periodIdx} onChange={e => setPeriodIdx(Number(e.target.value))} title="Месец"
          className={`text-xs border rounded-full px-3 py-1.5 cursor-pointer focus:outline-none ${periodIdx >= 0 ? 'border-[#0f2240] text-[#0f2240] font-medium bg-slate-50' : 'border-slate-200 text-slate-600 bg-white'}`}>
          <option value={-1}>Всички месеци</option>
          {SCHOOL_MONTHS_FILTER.map((m, i) => <option key={i} value={i}>{m.label}</option>)}
        </select>
        </div>
      </div>
      {day && (
        <div className="flex items-center gap-2 text-xs text-slate-600 px-1">
          Само отсъстващите на <b className="text-slate-800">{fmt(day)}</b>
          <button type="button" onClick={() => setDay(null)} className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 underline"><X size={12} /> всички дни</button>
        </div>
      )}

      {showNew && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowNew(false)}>
        <div className="bg-white rounded-2xl max-w-5xl w-full shadow-2xl border border-slate-100 p-5 md:p-6 space-y-3 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h3 className="text-sm font-semibold text-slate-800">Ново отсъствие (болничен / отпуск / друго)</h3>
            <button onClick={() => setShowNew(false)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600"><X size={16} /></button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Отсъстващ *</label>
              {/* всеки служител — и логопед, психолог, помощник (те само отсъстват, без заместник) */}
              <PersonCombo people={staff} value={absentId} onChange={setAbsentId} placeholder="Търси по име…" excludeId={subId} />
              {isDirectorId(absentId) && (
                <div className="mt-2">
                  <label className="block text-xs text-slate-500 mb-1">Изпълнява функциите на директор</label>
                  <PersonCombo people={staff} value={nActing} onChange={setNActing} placeholder="Търси по име…" excludeId={absentId} />
                  <p className="text-[10px] text-slate-400 mt-0.5">Напр. ЗДУД. Колегите и таблото показват него, не кой поема часовете.</p>
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Заместник</label>
              {!newSubstitutableRole
                ? <div className="px-3 py-2 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">Не се замества — колегите го виждат в „Днес отсъстват“</div>
                : !editId && holidayOnly ? holidayNote(from, to)
                : multiOpen
                ? <div className="px-3 py-2 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">Задава се по дни долу ↓</div>
                : <><PersonCombo people={pedStaff()} value={subId} onChange={setSubId} placeholder="Търси по име…" excludeId={absentId} />
                  {nContract && !subId && <p className="mt-1 text-[11px] text-slate-400">Новоназначен, още не е в JORDAN? Оставете празно — впишете името в полето за споразумението.</p>}</>}
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">От *</label>
              {/* без ограничение назад — замествания се въвеждат и със закъснение (напр. за миналия месец) */}
              <DateField value={from} toast={toast} onChange={v => { setFrom(v); if (to && v > to) setTo('') }} />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">До *</label>
              <EndDateField value={to} min={from || undefined} toast={toast} onChange={setTo} />
            </div>
            <MorePeriods list={nExtra} onChange={setNExtra} disabled={multiOpen} />
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-500 mb-1">Вид отпуск / член от КТ на титуляря</label>
              <select value={ktArticle} onChange={e => setKtArticle(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-slate-400 cursor-pointer">
                {KT_ARTICLES.map(a => <option key={a.v} value={a.v}>{a.l}</option>)}
              </select>
              {nExtra.length === 0 && <div className="mt-1.5"><KtPartsEditor parts={ktParts} onChange={setKtParts} from={from} to={to} base={ktArticle} /></div>}
            </div>
          </div>
          {existingNew.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-3 space-y-2">
              {existingNew.map(x => {
                const r = rows.find(y => y.id === x.id)
                const who = r ? (r.assigns.length ? uniqueSubs(r.assigns).map(a => a.name).join(', ') : r.substituteName) : null
                const ord = r ? orderRef(r) : null
                // „по образец“: титулярят отсъства, на неговото място е назначен — ако назначеният отсъства,
                // отсъствието се въвежда на НЕГО (ЕИС смята часовете му като тези на титуляря)
                if (r?.contract) return (
                  <div key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-amber-900">
                    <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                    <span>
                      {r.absentName} е по образец {x.from === x.to ? fmt(x.from) : `${fmt(x.from)} – ${fmt(x.to)}`}
                      {r.substituteName ? <> — на нейно/негово място е <b className="font-medium">{r.substituteName}</b>.</> : ' — назначеният още не е избран.'}
                    </span>
                    {r.substituteId && (
                      <button type="button" onClick={() => {
                        const lo = from > x.from ? from : x.from
                        const hi = to && to < x.to ? to : (to || lo)
                        setAbsentId(r.substituteId!); setFrom(lo); setTo(hi > x.to ? x.to : hi)
                      }}
                        className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-amber-300 text-amber-800 hover:bg-amber-100">
                        <ArrowRight size={12} /> Отсъствие на {r.substituteName}
                      </button>
                    )}
                  </div>
                )
                return (
                  <div key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-amber-900">
                    <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                    <span>
                      За {r?.absentName || 'този колега'} вече има отсъствие {x.from === x.to ? fmt(x.from) : `${fmt(x.from)} – ${fmt(x.to)}`}
                      {r && <span className="font-light"> · заместник: {who || 'няма'}{ord ? ` · заповед № ${ord.n}` : ''}</span>}
                    </span>
                    {r ? (
                      <button type="button" onClick={() => { setShowNew(false); startEdit(r) }}
                        className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-amber-300 text-amber-800 hover:bg-amber-100">
                        <Pencil size={12} /> Отвори записа
                      </button>
                    ) : <span className="ml-auto text-[11px] font-light text-amber-700">(в друга учебна година)</span>}
                  </div>
                )
              })}
              <p className="text-[11px] font-light text-amber-800">Промени (заместник, дни, часовете, в които колегата сам замества) се правят в съществуващия запис — втори за същите дни не се въвежда.</p>
            </div>
          )}
          {newSubstitutable && !existingNew.length && (<>
          {!nContract && <label className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-sm cursor-pointer transition-all ${bsch ? 'bg-[#0f2240] text-white border-[#0f2240]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
            <input type="checkbox" checked={bsch} onChange={e => setBsch(e.target.checked)} className="sr-only" />
            По НП „Без свободен час"
          </label>}

          <div className={`border-t border-slate-100 pt-3 ${nContract ? 'hidden' : ''}`}>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={multiOpen} disabled={nExtra.length > 0} onChange={e => { setMultiOpen(e.target.checked); if (!e.target.checked) setDayMap({}) }} className="rounded" />
              Няколко заместника{nExtra.length > 0 && <span className="text-[11px] text-slate-400">(само при един период)</span>}
            </label>
            {multiOpen && (
              <div className="mt-3">
                {(!from || !to)
                  ? <p className="text-[13px] text-slate-500">Първо въведи периода (От / До), после разпредели дните.</p>
                  : schoolDays.length === 0
                    ? <p className="text-[13px] text-slate-500">Няма учебни дни в този период.</p>
                    : <SubstituteDayCanvas schoolDays={schoolDays} staff={pedStaff().filter(s => s.id !== absentId)} value={dayMap} onChange={setDayMap} hours={absHours} />}
              </div>
            )}
          </div>

          <CoverDuties duties={duties} picks={dutyPicks} onPick={(id, p) => setDutyPicks(m => ({ ...m, [id]: p }))}
            people={pedStaff()} absentId={absentId} absentName={staff.find(x => x.id === absentId) ? `${staff.find(x => x.id === absentId)!.first_name} ${staff.find(x => x.id === absentId)!.last_name}` : ''}
            defaultTo={multiOpen ? '' : subId} />

          <div className="border-t border-slate-100 pt-3 space-y-2.5">
            {!bsch && <OverNormPick value={nOverNorm} onChange={setNOverNorm} />}
            {nContract ? (
              <div className="reveal-panel space-y-2">
                <p className="text-[12px] text-slate-500">Назначен по образец (до завръщане на титуляра): без лекторски часове и без заповед за заместване. Не влиза в декларациите и в „Отчитане“.</p>
                <input value={nContractNote} onChange={e => setNContractNote(e.target.value)} placeholder="№ / дата на споразумението; кой е назначен, ако не е в JORDAN"
                  className="w-full sm:w-80 px-3 py-1.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-[#0f2240]" />
              </div>
            ) : <>
            <div className="text-xs text-slate-500">Заповед за заместване</div>
            <div className="flex flex-wrap gap-1.5">
              {([['create', 'Създай заповед'], ['manual', 'Вече е издадена'], ['none', 'Без заповед']] as const).map(([v, l]) => (
                <button key={v} type="button" onClick={() => setOrderMode(v)}
                  className="px-3 py-1.5 rounded-xl text-sm border transition-all"
                  style={orderMode === v ? { backgroundColor: '#475569', color: '#fff', borderColor: '#475569' } : { backgroundColor: '#fff', color: '#475569', borderColor: '#e2e8f0' }}>
                  {l}
                </button>
              ))}
            </div>
            {orderMode === 'create' && (
              <div key="create" className="reveal-panel space-y-2">
                <p className="text-[12px] text-slate-500">При запис системата генерира заповедта (Word) и я завежда с номер{!(multiOpen ? true : !!subId) ? ' — първо посочи заместник' : ''}.</p>
              </div>
            )}
            {orderMode === 'manual' && (
              <div key="manual" className="reveal-panel space-y-2">
                <RegistryOrderPick value={nLinked} onChange={setNLinked} />
                {!nLinked && <>
                  <p className="text-[11px] text-slate-400">или — ако не е заведена в регистъра — номер и дата на ръка:</p>
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-2">
                    <input value={nManualNumber} onChange={e => setNManualNumber(e.target.value)} placeholder="№ на издадената заповед"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-slate-200" />
                    <input type="date" value={nManualDate} onChange={e => setNManualDate(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-slate-200" />
                  </div>
                </>}
              </div>
            )}
            </>}
          </div>

          </>)}

          {!editId && !nContract && overlapBox}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button onClick={() => setShowNew(false)} className="px-4 py-2 rounded-xl text-sm bg-white border border-slate-200 hover:bg-slate-100 text-slate-700">Отказ</button>
            <button onClick={saveNew} disabled={saving || !absentId || !from || !to || existingNew.length > 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-50 hover:opacity-90" style={{ backgroundColor: '#0f2240' }}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Запази
            </button>
          </div>
        </div>
        </div>
      )}

      {/* Как е подреден списъкът — с думи; заглавията на колоните са бутони за подредба */}
      <div className="hidden md:flex items-center gap-2 px-1 text-[11.5px] text-slate-500">
        <ArrowUpDown size={12} className="text-slate-400" />
        Подредено: <b className="font-medium text-slate-700">{SORT_LABEL[sort] || 'по избраната колона'}</b>
        <span className="text-slate-400">· натиснете заглавие на колона, за да подредите по нея</span>
        {sort !== 'entered' && (
          <button type="button" onClick={() => setSort('entered')} className="ml-auto text-slate-500 hover:text-slate-800 underline whitespace-nowrap">последно въведени най-горе</button>
        )}
      </div>
      {/* Заглавен ред */}
      <div className="hidden md:grid grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_132px_250px] gap-3 px-3 py-1.5 rounded-xl bg-slate-100 border-b border-slate-200">
        {([['Отсъстващ', 'absent', 'А–Я', 'Я–А'], ['Заместник', 'sub', 'А–Я', 'Я–А'], ['Период', 'from', 'най-ранните', 'най-късните'], ['Състояние', 'order', 'най-старите № заповед', 'най-новите № заповед']] as const).map(([h, key, ascT, descT]) => {
          const on = sort === `${key}_asc` ? 'asc' : sort === `${key}_desc` ? 'desc' : null
          const Icon = on === 'asc' ? ArrowUp : on === 'desc' ? ArrowDown : ArrowUpDown
          return (
            <button key={key} type="button" onClick={() => setSort(on === 'asc' ? `${key}_desc` : `${key}_asc`)}
              title={on ? `Подредено по „${h}“ (${on === 'asc' ? ascT : descT}) — натиснете за обратно` : `Подреди по „${h}“`}
              className={`justify-self-start inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium uppercase tracking-wider transition ${on ? 'bg-white text-[#0f2240] border border-slate-300 shadow-sm' : 'text-slate-500 border border-transparent hover:bg-white hover:border-slate-200 hover:text-[#0f2240]'}`}>
              {h}<Icon size={12} className={on ? '' : 'text-slate-400'} />
            </button>
          )
        })}
      </div>

      {/* Редове като карти */}
      <div className="space-y-1.5 anim-list">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl px-6 py-14 text-center shadow-[0_1px_6px_rgba(15,34,64,0.08)]">
            <div className="mx-auto mb-3 w-11 h-11 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400"><CalendarClock size={20} /></div>
            <p className="text-sm text-slate-500">
              {search ? <>Няма резултати за „<span className="text-slate-700">{search}</span>“.</> : npOnly || todo || day || kind || periodIdx >= 0 ? 'Няма замествания по този филтър.' : 'Още няма замествания.'}
            </p>
            {(search || npOnly || todo || day || kind || periodIdx >= 0) && (
              <button type="button" onClick={() => { setSearch(''); setNpOnly(false); setPeriodIdx(-1); setStep('all'); setDay(null); setKind('') }}
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50">
                Изчисти филтрите
              </button>
            )}
          </div>
        ) : groups.map(g => (
          <Fragment key={g.key}>
          {g.label && <div className="flex items-center gap-3 px-1 pt-3 pb-0.5">
            <span className="text-[11px] uppercase tracking-widest text-slate-500">{g.label}</span>
            <span className="text-[11px] text-slate-400 tabular-nums">· {g.items.length} {g.items.length === 1 ? 'заместване' : 'замествания'}</span>
            <span className="flex-1 h-px bg-slate-200" />
          </div>}
          <div className="space-y-1.5 zebra">
          {g.items.map((r, idx) => {
          const multi = r.assigns.length > 0
          const subs = multi ? uniqueSubs(r.assigns) : []
          const isOpen = openId === r.id
          // отваря се при няколко заместника (кой кои дни) или ако има решени дни/части за показване
          const doneParts = r.partOrders.filter(p => p.orderNumber)
          const canOpen = multi || r.gapOk.length > 0 || r.noCover.length > 0 || doneParts.length > 0
          return (
            <div key={r.id} className={`bg-white border rounded-2xl transition-all group shadow-[0_1px_4px_rgba(15,34,64,0.06)] ${isTodo(r) ? 'border-l-[3px] border-l-amber-400' : ''} ${isOpen ? 'border-slate-400 shadow-[0_2px_8px_rgba(15,34,64,0.10)]' : 'border-slate-200 hover:border-slate-400 hover:shadow-[0_2px_8px_rgba(15,34,64,0.10)]'} ${idx % 2 === 1 && !isOpen ? 'bg-slate-50/40' : ''}`}>
            <div onClick={canOpen ? () => (multi ? toggleOpen(r) : setOpenId(isOpen ? null : r.id)) : undefined}
              title={multi ? 'Покажи кой кои дни замества' : canOpen ? 'Покажи решените дни' : undefined}
              className={`px-3 py-2 grid grid-cols-1 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_132px_250px] gap-2 md:gap-3 md:items-center ${canOpen ? 'cursor-pointer' : ''}`}>
              {/* ОТСЪСТВАЩ — блед червен фон */}
              <span className="text-sm text-slate-800 rounded-lg px-2 py-1 flex items-center gap-1.5 min-w-0 bg-rose-50/70 border border-rose-100/80">
                <span className="truncate">{r.absentName}</span>
                {REASON_BADGE[r.reason] && <span className={`shrink-0 text-[10px] px-1.5 py-px rounded-full border ${REASON_BADGE[r.reason].cls}`}>{REASON_BADGE[r.reason].label}</span>}
                {r.bsch && <span className="shrink-0 text-[10px] px-1.5 py-px rounded-full bg-white text-[#0f2240] border border-slate-300" title="По национална програма „Без свободен час“">НП</span>}
                {r.leaveDoc && (
                  <a href={`/correspondence?open=${r.leaveDoc.id}`} onClick={e => e.stopPropagation()}
                    title={`По молба вх. № ${r.leaveDoc.number} — отвори документа (оттам се редактира и периодът)`}
                    className="shrink-0 inline-flex items-center gap-0.5 text-[11px] text-slate-400 hover:text-[#0f2240] hover:underline tabular-nums">
                    <FileText size={11} />вх. {r.leaveDoc.number.split('/')[0]}
                  </a>
                )}
              </span>
              {/* ЗАМЕСТНИК — блед зелен фон, само когато има заместник */}
              {multi ? (
                <span className="flex items-center gap-1 flex-wrap min-w-0 rounded-lg px-2 py-1 bg-emerald-50/70 border border-emerald-100/80">
                  {subs.map((x, i) => { const c = PALETTE[i % PALETTE.length]; return (
                    <span key={x.staffId} title={x.name} className="text-[12px] px-2 py-0.5 rounded-full border whitespace-nowrap"
                      style={{ background: c.bg, borderColor: c.bd, color: c.tx }}>{shortName(x.name)}</span>
                  )})}
                  <ChevronDown size={14} className={`text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </span>
              ) : !r.substituteName && r.contract ? (
                <span className="text-[13px] text-violet-700 rounded-lg px-2 py-1 bg-violet-50/70 border border-violet-100 truncate" title="Назначен с допълнително споразумение — името не е избрано от служителите в JORDAN">
                  назначен по образец{r.contractNote ? <span className="text-violet-500"> · {r.contractNote}</span> : null}
                </span>
              ) : r.substituteName ? (
                <span className="text-sm text-slate-700 rounded-lg px-2 py-1 bg-emerald-50/70 border border-emerald-100/80 truncate flex items-center gap-1.5">
                  <span className="truncate">{r.substituteName}</span>
                  {canOpen && <ChevronDown size={14} className={`text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />}
                </span>
              ) : (
                <span className="text-sm text-slate-300 px-2 py-1">—</span>
              )}
              {/* ПЕРИОД — една клетка; отдолу колко учебни дни има в него */}
              <span className="text-xs text-slate-600 tabular-nums leading-snug" title={r.group ? 'Отпуск в няколко периода по едно заявление — един заместник, една заповед' : undefined}>
                {(r.group ? (leavePeriods[r.group.id] || []) : [{ from: r.dateFrom, to: r.dateTo }]).map(p => (
                  <span key={p.from} className="block whitespace-nowrap">{p.from === p.to ? fmt(p.from) : `${fmt(p.from).slice(0, 5)} – ${fmt(p.to)}`}</span>
                ))}
                {dayCount(r) !== null && <span className="block text-[10.5px] text-slate-400">{dayCount(r) === 1 ? '1 уч. ден' : `${dayCount(r)} уч. дни`}</span>}
                {r.createdAt && <span className="block text-[10.5px] text-slate-400" title="Кога е въведено в JORDAN">въведено {fmt(r.createdAt.slice(0, 10)).slice(0, 5)}</span>}
              </span>
              {/* СЪСТОЯНИЕ — един цветен етикет и най-много едно действие */}
              <div className="flex items-center justify-end gap-1.5 flex-nowrap" onClick={e => e.stopPropagation()}>
                {(() => {
                  const o = orderRef(r)
                  const chip = (cls: string, body: React.ReactNode, title?: string) => <span title={title} className={`inline-flex items-center gap-1 text-[11.5px] px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 ${cls}`}>{body}</span>
                  const dl = (title: string) => (
                    <button onClick={() => genOrder(r.id)} disabled={genId === r.id} title={title}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2240] hover:bg-slate-100 disabled:opacity-50 shrink-0">
                      {genId === r.id ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                    </button>
                  )
                  const inner = !r.bsch && overNormMap[r.id] === false
                    ? <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200 shrink-0" title="В рамките на нормата — без заплащане">вътр.</span> : null
                  if (r.contract) return chip('bg-violet-50 text-violet-700 border-violet-200', <>По образец{r.contractNote ? <span className="text-violet-500"> · {r.contractNote}</span> : null}</>, 'Назначен с допълнително споразумение до завръщане на титуляра — без лекторски и заповед за заместване')
                  if ((r as any).manualNumber) return <>{inner}{chip('bg-emerald-50 text-emerald-700 border-emerald-200', <><Check size={12} /> № {(r as any).manualNumber}</>, 'Ръчно издадена заповед')}{dl('Генерирай заповедта в Word с този номер (нищо ново не се завежда)')}</>
                  if (r.hasOrder && r.noHours) return <>{chip('bg-amber-50 text-amber-800 border-amber-200', <>№ {o?.n} · без часове</>, 'Издадена без часове — разписанието беше непълно')}
                    <button onClick={() => genOrder(r.id)} disabled={genId === r.id} title="Същият номер, вече с часовете"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white border border-amber-300 text-amber-800 hover:bg-amber-50 disabled:opacity-50 shrink-0">
                      {genId === r.id ? <Loader2 size={12} className="animate-spin" /> : 'Обнови'}
                    </button></>
                  if (r.hasOrder) return <>{inner}{chip('bg-emerald-50 text-emerald-700 border-emerald-200', <><Check size={12} /> № {o?.n}{o?.d && <span className="text-emerald-600/70">/{o.d}</span>}</>, `Заповед № ${o?.full || ''}`)}{dl('Изтегли заповедта пак (същият номер)')}</>
                  if (r.noSchoolDays) return chip('bg-slate-50 text-slate-500 border-slate-200', 'Неучебни дни', 'Целият период е в неучебни дни — няма часове, заместник и заповед не трябват')
                  if ((r as any).noOrder) return <>{inner}{chip('bg-slate-50 text-slate-500 border-slate-200', 'Без заповед')}</>
                  if (sharedOrderWithFirst(r)) return chip('bg-slate-50 text-slate-500 border-slate-200', 'Обща заповед — период 1', 'Отпуск в няколко периода — една заповед, издава се от период 1')
                  if (needsSub(r)) return <>{chip('bg-amber-50 text-amber-800 border-amber-200', 'Чака заместник')}
                    <button onClick={() => startEdit(r)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white border border-amber-300 text-amber-800 hover:bg-amber-50 shrink-0">Избери</button></>
                  if (r.substituteId || multi) {
                    const on = r.bsch ? true : (overNormMap[r.id] !== false)
                    return <>
                      {chip('bg-sky-50 text-sky-800 border-sky-200', 'Чака заповед', 'Заместникът е избран — натиснете „Създай“, за да се издаде заповедта')}
                      <button type="button" disabled={r.bsch} onClick={() => { if (!r.bsch) toggleOverNorm(r.id) }}
                        className={`relative inline-flex items-center h-6 rounded-full border transition-colors shrink-0 select-none ${r.bsch ? 'opacity-90 cursor-not-allowed' : ''}`}
                        style={{ width: '58px', backgroundColor: on ? '#64748b' : '#e2e8f0', borderColor: on ? '#64748b' : '#cbd5e1' }}
                        title={r.bsch ? 'По НП винаги е с лекторски' : on ? 'Лекторски (платено) — натисни за вътрешно заместване' : 'Вътрешно (без заплащане) — натисни за лекторски'}>
                        <span className={on ? 'absolute left-1.5 text-[9.5px] font-medium text-white' : 'absolute right-1.5 text-[9.5px] font-medium text-slate-600'}>{on ? 'Лект.' : 'Вътр.'}</span>
                        <span className="absolute top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-all" style={{ left: on ? 'calc(100% - 20px)' : '2px' }} />
                      </button>
                      <button onClick={() => genOrder(r.id)} disabled={genId === r.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white border shrink-0 hover:bg-slate-50 disabled:opacity-50"
                        style={{ color: '#0f2240', borderColor: 'rgba(15,34,64,0.28)' }}>
                        {genId === r.id ? <Loader2 size={12} className="animate-spin" /> : 'Създай'}
                      </button>
                    </>
                  }
                  return chip('bg-slate-50 text-slate-500 border-slate-200', 'Не се замества', 'Длъжността не се замества — колегите го виждат в „Днес отсъстват“')
                })()}
                <button onClick={() => startEdit(r)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all shrink-0" title="Редактирай"><Pencil size={14} /></button>
              </div>
            </div>
            {r.conflicts.length > 0 && (
              <div className="px-4 pb-2.5 pt-2 border-t border-amber-100 bg-amber-50/50 rounded-b-2xl space-y-1.5" onClick={e => e.stopPropagation()}>
                {r.conflicts.map(c => { const k = cKey(r, c); return (
                  <div key={k} className="flex flex-wrap items-center gap-2 text-xs text-amber-800">
                    <AlertTriangle size={13} className="text-amber-500 shrink-0" />
                    <span><b className="font-medium">{c.name}</b> отсъства {c.from === c.to ? fmt(c.from) : `${fmt(c.from)} – ${fmt(c.to)}`} — кой поема часовете на {r.absentName} в тези дни?</span>
                    <div className="w-56"><PersonCombo people={pedStaff()} value={pick[k] ?? c.suggestedId ?? ''} onChange={v => setPick(p => ({ ...p, [k]: v }))} placeholder="Кой поема…" excludeId={c.staffId} /></div>
                    <button onClick={() => doReassign(r, c)} disabled={busyKey === k || !(pick[k] ?? c.suggestedId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-amber-300 text-amber-800 hover:bg-amber-100 disabled:opacity-50">
                      {busyKey === k ? <Loader2 size={12} className="animate-spin" /> : <ArrowRight size={12} />} Прехвърли дните
                    </button>
                    <button onClick={() => doNoCover(r, c)} disabled={busyKey === k}
                      title="Децата са поети по съвместяване — без заместник на заместника, без заповед и без лекторски"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                      Без заместник (съвместяване)
                    </button>
                  </div>
                )})}
              </div>
            )}
            {r.gaps.length > 0 && (
              <div className="px-4 pb-2.5 pt-2 border-t border-amber-100 bg-amber-50/50 rounded-b-2xl space-y-1.5" onClick={e => e.stopPropagation()}>
                {r.gaps.map(g => { const k = gKey(r, g); return (
                  <div key={k} className="flex flex-wrap items-center gap-2 text-xs text-amber-800">
                    <AlertTriangle size={13} className="text-amber-500 shrink-0" />
                    <span><b className="font-medium">Без заместник:</b> {g.days.map(d => fmt(d).slice(0, 5)).join(', ')} — кой поема часовете на {r.absentName}?</span>
                    <div className="w-56"><PersonCombo people={pedStaff()} value={pick[k] ?? ''} onChange={v => setPick(p => ({ ...p, [k]: v }))} placeholder="Кой поема…" excludeId={r.absentStaffId} /></div>
                    <button onClick={() => doAssignGap(r, g)} disabled={busyKey === k || !pick[k]}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-amber-300 text-amber-800 hover:bg-amber-100 disabled:opacity-50">
                      {busyKey === k ? <Loader2 size={12} className="animate-spin" /> : <ArrowRight size={12} />} Поема
                    </button>
                    <button onClick={() => doGapOk(r, g)} disabled={busyKey === k}
                      title="Денят остава без заместник умишлено (напр. първия ден) — без заповед и без лекторски"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                      Нарочно без заместник
                    </button>
                  </div>
                )})}
              </div>
            )}
            {isOpen && r.gapOk.length > 0 && (
              <div className="px-4 pb-2 pt-1.5 border-t border-slate-100 space-y-1" onClick={e => e.stopPropagation()}>
                {r.gapOk.map(n => (
                  <div key={n.id} className="flex flex-wrap items-center gap-2 text-[11px] font-light text-slate-500">
                    <UserX size={12} className="text-slate-400 shrink-0" />
                    <span>{n.from === n.to ? fmt(n.from) : `${fmt(n.from)} – ${fmt(n.to)}`} — нарочно без заместник, без лекторски</span>
                    <button onClick={() => doUndoNoCover(n.id)} disabled={busyKey === `nc|${n.id}`} title="Отмени — пак ще пита кой поема"
                      className="ml-auto p-1 rounded-md text-slate-300 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-50">
                      {busyKey === `nc|${n.id}` ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {isOpen && r.noCover.length > 0 && (
              <div className="px-4 pb-2 pt-1.5 border-t border-slate-100 space-y-1" onClick={e => e.stopPropagation()}>
                {r.noCover.map(n => (
                  <div key={n.id} className="flex flex-wrap items-center gap-2 text-[11px] font-light text-slate-500">
                    <UserX size={12} className="text-slate-400 shrink-0" />
                    <span><span className="text-slate-700">{n.name}</span> отсъства {n.from === n.to ? fmt(n.from) : `${fmt(n.from)} – ${fmt(n.to)}`} — без заместник (съвместяване), без лекторски</span>
                    <button onClick={() => doUndoNoCover(n.id)} disabled={busyKey === `nc|${n.id}`} title="Отмени — пак ще пита кой поема дните"
                      className="ml-auto p-1 rounded-md text-slate-300 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-50">
                      {busyKey === `nc|${n.id}` ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {r.partOrders.some(p => isOpen || !p.orderNumber) && (
              <div className="px-4 pb-2.5 pt-2 border-t border-slate-100 space-y-1.5" onClick={e => e.stopPropagation()}>
                {r.partOrders.filter(p => isOpen || !p.orderNumber).map(p => { const k = `part|${r.id}|${p.staffId}`; return (
                  <div key={k + (p.orderNumber || '')} className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <FileText size={13} className="text-slate-400 shrink-0" />
                    <span>Поема дни: <b className="font-medium text-slate-800">{p.name}</b> · {p.from === p.to ? fmt(p.from) : `${fmt(p.from)} – ${fmt(p.to)}`}</span>
                    {p.orderNumber ? (
                      <button onClick={() => genPart(r, p)} disabled={busyKey === k} title="Изтегли заповедта пак (същият номер)"
                        className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-lg bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 hover:text-[#0f2240] disabled:opacity-50">
                        {busyKey === k ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Заповед № {p.orderNumber.split('/')[0]} <Download size={12} className="opacity-60" />
                      </button>
                    ) : (<>
                      {r.orderNumber && (
                        <button onClick={() => attachPart(r, p)} disabled={busyKey === k} title="Ако денят е пропуснат само в JORDAN, а издадената заповед го покрива — без нова заповед"
                          className="ml-auto text-[11px] text-slate-500 hover:text-[#0f2240] hover:underline disabled:opacity-50">
                          Покрито от № {r.orderNumber.split('/')[0]}
                        </button>
                      )}
                      <button onClick={() => genPart(r, p)} disabled={busyKey === k} title="Нова заповед само за дните на този колега — издадената не се променя"
                        className={cn('inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border hover:bg-slate-50 disabled:opacity-50', !r.orderNumber && 'ml-auto')}
                        style={{ color: '#0f2240', borderColor: 'rgba(15,34,64,0.28)' }}>
                        {busyKey === k ? <Loader2 size={12} className="animate-spin" /> : <>Създай заповед</>}
                      </button>
                    </>)}
                  </div>
                )})}
              </div>
            )}
            {isOpen && multi && (
              <div className="px-4 pb-4 pt-3 border-t border-slate-100">
                {openLoading
                  ? <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 size={14} className="animate-spin" /> Зареждане…</div>
                  : openDays.length === 0
                    ? <p className="text-sm text-slate-400">Няма учебни дни в този период.</p>
                    : <SubstituteDayCanvas readOnly schoolDays={openDays}
                        staff={subs.map(x => { const [f, ...l] = x.name.split(' '); return { id: x.staffId, first_name: f, last_name: l.join(' ') } })}
                        value={viewMap(r, openDays)} hours={openHours} />}
              </div>
            )}
            </div>
          )
          })}
          </div>
          </Fragment>
        ))}
      </div>
      </>)}

      {/* Модал редакция */}
      {editId && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={closeEdit}>
          <div className={`bg-white rounded-2xl max-w-5xl w-full shadow-2xl border border-slate-100 p-5 md:p-6 space-y-4 max-h-[92vh] overflow-y-auto transition-[max-width]`} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2"><Pencil size={15} style={{ color: '#0f2240' }} /> Редакция на заместване</h3>
              <button onClick={closeEdit} className="p-1 rounded-lg text-slate-400 hover:text-slate-600"><X size={18} /></button>
            </div>
            {issuedRaw && (() => { const o = issuedRow ? orderRef(issuedRow) : null; return (
              <div className={`px-3 py-2.5 rounded-xl border text-xs space-y-2 ${reissuing ? 'border-amber-200 bg-amber-50/60 text-amber-900' : 'border-emerald-200 bg-emerald-50/60 text-emerald-900'}`}>
                <div className="flex items-start gap-2">
                  {reissuing ? <Pencil size={14} className="mt-0.5 shrink-0 text-amber-700" /> : <Lock size={14} className="mt-0.5 shrink-0 text-emerald-700" />}
                  {reissuing
                    ? <span>Преиздаване на заповед {o ? `№ ${o.full}` : ''} — променете каквото трябва и „Запази“. Заповедта се изтегля отново със <b className="font-medium">същия номер и дата</b>; качено подписано копие се маха — качете новото.</span>
                    : <span>Заповед {o ? `№ ${o.full}` : ''} е издадена — отсъстващият, периодът, заместникът и видът заместване са заключени (издадена заповед не се пипа).
                      За удължаване — <b className="font-medium">ново отсъствие</b>; за друг заместник за част от дните — „Поема“ от реда (нова заповед). Тук се сменят членът от КТ и данните за заповедта.</span>}
                </div>
                {canReissue && (
                  <button type="button" onClick={() => setReissue(v => !v)} className="ml-6 inline-flex items-center gap-2 cursor-pointer select-none">
                    <span className={`relative inline-block w-9 h-5 rounded-full transition-colors ${reissue ? 'bg-amber-500' : 'bg-slate-300'}`}>
                      <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${reissue ? 'translate-x-4' : ''}`} />
                    </span>
                    <span className="text-[12px] text-slate-700">Промени и преиздай със същия номер</span>
                  </button>
                )}
              </div>
            ) })()}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Отсъстващ *</label>
                <fieldset disabled={editIssued} className={editIssued ? '[&_input]:opacity-70' : ''}>
                  <PersonCombo people={absentStaff(eAbsent)} value={eAbsent} onChange={setEAbsent} placeholder="Търси по име…" excludeId={eSub} />
                </fieldset>
                {isDirectorId(eAbsent) && (
                  <div className="mt-2">
                    <label className="block text-xs text-slate-500 mb-1">Изпълнява функциите на директор</label>
                    <PersonCombo people={staff} value={eActing} onChange={setEActing} placeholder="Търси по име…" excludeId={eAbsent} />
                    <p className="text-[10px] text-slate-400 mt-0.5">Напр. ЗДУД. Колегите и таблото показват него, не кой поема часовете.</p>
                  </div>
                )}
              </div>
              <fieldset disabled={editIssued} className={`contents ${editIssued ? '[&_input]:opacity-70' : ''}`}>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Заместник</label>
                {eHoliday ? holidayNote(eFrom, eTo)
                  : eNoSub ? <div className="px-3 py-2 text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/60">Длъжността не се замества — само отсъствие, без заместник, лекторски и заповед.</div>
                  : multiOpen
                  ? <div className="px-3 py-2 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">Задава се по дни долу ↓</div>
                  : <><PersonCombo people={pedStaff(eSub)} value={eSub} onChange={setESub} placeholder="Търси по име…" excludeId={eAbsent} />
                    {eContract && !eSub && <p className="mt-1 text-[11px] text-slate-400">Новоназначен, още не е в JORDAN? Оставете празно — впишете името в полето за споразумението.</p>}</>}
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">От *</label>
                <DateField value={eFrom} toast={toast} onChange={v => { setEFrom(v); if (eTo && v > eTo) setETo('') }} />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">До *</label>
                <EndDateField value={eTo} min={eFrom || undefined} toast={toast} onChange={setETo} disabled={editIssued} />
              </div>
              {(() => { const er = rows.find(x => x.id === editId); const locked = !!(er?.hasOrder || (er as any)?.manualNumber); return (
                <MorePeriods list={eExtra} onChange={setEExtra} disabled={multiOpen} locked={locked}
                  note={locked && eExtra.length ? 'Заповедта е издадена — периодите не се променят.' : undefined} />
              ) })()}
              </fieldset>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Вид отпуск / член от КТ на титуляря</label>
                <select value={eKtArticle} onChange={e => setEKtArticle(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-slate-400 cursor-pointer">
                  {/* член, който го няма в краткия списък (напр. майчинство 163/164 при „по образец“) — да не се подмени тихо */}
                  {eKtArticle && !KT_ARTICLES.some(a => a.v === eKtArticle) && <option value={eKtArticle}>{eKtArticle === '163' || eKtArticle === '164' ? 'чл. 163 / 164 – майчинство, отглеждане на дете' : `чл. ${eKtArticle}`}</option>}
                  {KT_ARTICLES.map(a => <option key={a.v} value={a.v}>{a.l}</option>)}
                </select>
              </div>
              {eExtra.length === 0 && <div className="md:col-span-2"><KtPartsEditor parts={eKtParts} onChange={setEKtParts} from={eFrom} to={eTo} base={eKtArticle} /></div>}
              <fieldset disabled={editIssued} className="contents">
              {!eSkip && !eContract && <div className="md:col-span-2">
                <label className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-sm cursor-pointer transition-all ${eBsch ? 'bg-[#0f2240] text-white border-[#0f2240]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
                  <input type="checkbox" checked={eBsch} onChange={e => setEBsch(e.target.checked)} className="sr-only" />
                  По НП „Без свободен час"
                </label>
              </div>}
              {!eBsch && !eSkip && <div className="md:col-span-2"><OverNormPick value={eOverNorm} onChange={setEOverNorm} contract={eContract} onContract={!editRow?.contract ? undefined : v => { setEContract(v); if (v) { setEBsch(false); setMultiOpen(false); setDayMap({}) } }} /></div>}
              {eContract && !eSkip && <div className="md:col-span-2 space-y-1.5">
                <p className="text-[12px] text-slate-500">Назначен по образец (до завръщане на титуляра): без лекторски часове и без заповед за заместване.</p>
                <input value={eContractNote} onChange={e => setEContractNote(e.target.value)} placeholder="№ / дата на споразумението; кой е назначен, ако не е в JORDAN"
                  className="w-full sm:w-80 px-3 py-1.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-[#0f2240]" />
              </div>}
              </fieldset>
            </div>

            {/* Заповед: ръчно въведена или без заповед (неучебни дни — няма) */}
            {!eSkip && !eContract && <div className="border-t border-slate-100 pt-3 space-y-2">
              <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">Заповед за заместване</div>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input type="checkbox" checked={eNoOrder} onChange={e => setENoOrder(e.target.checked)} className="rounded" />
                Без заповед (напр. вътрешно заместване)
              </label>
              {!eNoOrder && (
                <div>
                  <label className="block text-[10px] text-slate-400 uppercase tracking-wide mb-1">Заповед от регистъра</label>
                  <RegistryOrderPick value={eLinked} onChange={o => { setELinked(o); setELinkedTouched(true) }} />
                </div>
              )}
              {!eNoOrder && !eLinked && (
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase tracking-wide mb-1">или № на ръка (не е в регистъра)</label>
                    <input value={eManualNumber} onChange={e => setEManualNumber(e.target.value)} placeholder="ако вече е издадена ръчно"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-slate-200" />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase tracking-wide mb-1">Дата</label>
                    <input type="date" value={eManualDate} onChange={e => setEManualDate(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-slate-200" />
                  </div>
                </div>
              )}
              <p className="text-[11px] text-slate-400">Изберете заповедта от регистъра — номерът и датата в декларациите се вземат оттам. Ръчен номер — само ако не е заведена.</p>
            </div>}

            {/* Няколко заместника (при издадена заповед — заключено) */}
            {!eSkip && !eContract && <fieldset disabled={editIssued} className="border-t border-slate-100 pt-3 min-w-0">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input type="checkbox" checked={multiOpen} disabled={eExtra.length > 0} onChange={e => { setMultiOpen(e.target.checked); if (!e.target.checked) setDayMap({}) }} className="rounded" />
                Няколко заместника{eExtra.length > 0 && <span className="text-[11px] text-slate-400">(само при един период)</span>}
              </label>
              {multiOpen && (
                <div className={`mt-3 ${editIssued ? 'pointer-events-none opacity-70' : ''}`}>
                  {(!eFrom || !eTo)
                    ? <p className="text-[13px] text-slate-500">Първо въведи периода (От / До), после разпредели дните.</p>
                    : schoolDays.length === 0
                      ? <p className="text-[13px] text-slate-500">Няма учебни дни в този период.</p>
                      : <SubstituteDayCanvas schoolDays={schoolDays} staff={pedStaff(...Object.values(dayMap)).filter(s => s.id !== eAbsent)} value={dayMap} onChange={setDayMap} hours={absHours} />}
                </div>
              )}
            </fieldset>}

            <CoverDuties duties={duties} picks={dutyPicks} onPick={(id, p) => setDutyPicks(m => ({ ...m, [id]: p }))}
              people={pedStaff()} absentId={eAbsent} absentName={staff.find(x => x.id === eAbsent) ? `${staff.find(x => x.id === eAbsent)!.first_name} ${staff.find(x => x.id === eAbsent)!.last_name}` : ''}
              defaultTo={multiOpen ? '' : eSub} />
            {resolvedDuties.length > 0 && (
              <div className={`${duties.length ? '' : 'border-t border-slate-100 pt-3 '}space-y-1`}>
                <div className="text-xs text-slate-500">Вече решено — часовете, в които колегата замества в тези дни:</div>
                {resolvedDuties.map(d => (
                  <div key={d.key} className="flex items-center gap-2 text-[12px] font-light text-slate-600">
                    <Check size={12} className="text-emerald-500 shrink-0" />
                    <span>Замества <span className="text-slate-800">{d.titular}</span> · {d.from === d.to ? fmt(d.from) : `${fmt(d.from)} – ${fmt(d.to)}`} — {d.text}</span>
                  </div>
                ))}
              </div>
            )}

            {!eContract && overlapBox}
            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <button onClick={del} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm text-rose-600 hover:bg-rose-50"><Trash2 size={14} /> Изтрий</button>
              <div className="flex items-center gap-2">
                <button onClick={closeEdit} className="px-4 py-2 rounded-xl text-sm bg-slate-100 hover:bg-slate-200 text-slate-700">Отказ</button>
                <button onClick={saveEdit} disabled={eSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-60 hover:opacity-90" style={{ backgroundColor: '#0f2240' }}>
                  {eSaving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Запази
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
