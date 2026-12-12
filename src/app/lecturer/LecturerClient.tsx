'use client'
import { useState, useMemo, useEffect } from 'react'
import { Loader2, Check, Save, Search, Plus, X, Trash2, UserRound, Lock, MoveRight, Pencil } from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { getTeacherSchedule, saveLecturerSlots, clearLecturerSlots, removeLecturerSlot, moveLecturerSlot, changeLecturerPeriod } from './actions'
import { slotHours } from './distribute'
import type { Ends } from './distribute'

type Teacher = { id: string; name: string }
type Marked = { id: string; staffId: string; staffName: string; day: number; period: number; subject: string; holderLabel: string; dateFrom: string; dateTo: string; orderNumber: string; term: number; manual?: boolean }
type SchedSlot = { day: number; period: number; subjectId: string | null; subject: string; holderType: string; holderLabel: string }

const DAYS = [{ n: 1, l: 'Пон' }, { n: 2, l: 'Вт' }, { n: 3, l: 'Ср' }, { n: 4, l: 'Чет' }, { n: 5, l: 'Пет' }]
// сутрешните 1–7 и следобедните ИФО (8–13 = „ИФО 1“–„ИФО 6“) — ИФО часовете се маркират на ръка, по ИФО заповедта
const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
const periodLabel = (p: number) => p <= 7 ? `${p}.` : `ИФО ${p - 7}`
function fmt(d: string) { return d ? d.split('-').reverse().join('.') : '' }
// начало на лекторските часове: 15.09 на текущата учебна година
const startYear = () => { const d = new Date(); return d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1 }
const yearStart = () => `${startYear()}-09-15`
// граници на сроковете (МОН): I срок до 30.01, II срок от 03.02
const TERM_START: Record<number, () => string> = { 1: yearStart, 2: () => `${startYear() + 1}-02-03` }
const TERM1_END = () => `${startYear() + 1}-01-30`
export default function LecturerClient({ teachers, marked: initialMarked, schoolDates, ends = {}, initialTeacherId }: {
  academicYearId: string; teachers: Teacher[]; marked: Marked[]; schoolDates: string[]; ends?: Ends; initialTeacherId?: string
}) {
  const { toast } = useToast()
  const [marked, setMarked] = useState<Marked[]>(initialMarked)

  const [teacherId, setTeacherId] = useState('')
  const [tSearch, setTSearch] = useState('')
  const [tOpen, setTOpen] = useState(false)
  const [schedule, setSchedule] = useState<SchedSlot[]>([])
  const [loadingSched, setLoadingSched] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())  // "ден-час"
  const [from, setFrom] = useState(yearStart())
  const [to, setTo] = useState('')
  const [saving, setSaving] = useState(false)
  const [term, setTerm] = useState(1)
  // преместване: избраният вече записан час, който чака нова клетка
  const [moving, setMoving] = useState<Marked | null>(null)
  const [movingBusy, setMovingBusy] = useState(false)
  // смяна на срока на цяла група (период) наведнъж
  const [editGroup, setEditGroup] = useState<{ key: string; oldFrom: string; oldTo: string; from: string; to: string } | null>(null)
  const [editBusy, setEditBusy] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoving(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => { if (initialTeacherId) selectTeacher(initialTeacherId) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const teacherName = teachers.find(t => t.id === teacherId)?.name || ''
  const filtered = teachers.filter(t => t.name.toLowerCase().includes(tSearch.toLowerCase())).slice(0, 40)

  async function loadSchedule(id: string, t: number) {
    setLoadingSched(true); setSchedule([]); setPicked(new Set())
    setFrom(TERM_START[t]()); setTo('')
    const res: any = await getTeacherSchedule(id, t)
    setSchedule(res.slots || [])
    setLoadingSched(false)
  }
  function switchTerm(t: number) {
    if (t === term) return
    setTerm(t)
    setMoving(null)
    if (teacherId) loadSchedule(teacherId, t)
  }

  async function selectTeacher(id: string) {
    setTeacherId(id); setTOpen(false); setTSearch(''); setFrom(TERM_START[term]()); setTo('')
    setLoadingSched(true); setSchedule([]); setPicked(new Set())
    const res: any = await getTeacherSchedule(id, term)
    setSchedule(res.slots || [])
    // НЕ зареждаме записаните в picked — те се показват отделно с периодите си; picked е за нова група
    setLoadingSched(false)
  }

  const slotAt = (day: number, period: number) => schedule.find(s => s.day === day && s.period === period)
  // вече записан лекторски слот (с период) за текущия учител
  const savedAt = (day: number, period: number) => marked.find(m => m.staffId === teacherId && m.day === day && m.period === period && m.term === term)
  async function moveTo(day: number, period: number) {
    if (!moving) return
    const sl = slotAt(day, period)
    if (!sl || savedAt(day, period)) return
    setMovingBusy(true)
    const res: any = await moveLecturerSlot(teacherId, term, { day: moving.day, period: moving.period },
      { day, period, subjectId: sl.subjectId, holderType: sl.holderType, holderLabel: sl.holderLabel })
    setMovingBusy(false)
    if (res.error) { toast(res.error, 'error'); return }
    const mv = moving
    setMarked(prev => prev.map(m => m.id === mv.id
      ? { ...m, day, period, subject: sl.subject, holderLabel: sl.holderLabel, dateTo: res.dateTo, manual: true } : m))
    setMoving(null)
    if (res.lost > 0) toast(`Преместено. Паралелка ${sl.holderLabel} учи до ${fmt(res.dateTo)} — липсват ${res.lost} ч., добавете ги в друг час`, 'error')
    else toast('Преместено')
  }

  function togglePick(day: number, period: number) {
    if (moving) { moveTo(day, period); return }
    const key = `${day}-${period}`
    if (!slotAt(day, period)) return // само реални часове
    if (savedAt(day, period)) return // вече записан — маха се с бутона за премахване
    setPicked(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n })
  }

  const pickedCount = picked.size

  async function save() {
    if (!teacherId) { toast('Изберете учител', 'error'); return }
    if (!from || !to) { toast('Задайте период', 'error'); return }
    if (picked.size === 0) { toast('Маркирайте поне един час', 'error'); return }
    setSaving(true)
    const slots = Array.from(picked).map(key => {
      const [day, period] = key.split('-').map(Number)
      const sl = slotAt(day, period)!
      return { day, period, subjectId: sl.subjectId, holderType: sl.holderType, holderLabel: sl.holderLabel }
    })
    const res: any = await saveLecturerSlots(teacherId, from, to, slots, term)
    if (res.error) { toast(res.error, 'error'); setSaving(false); return }
    // добавяме новите към marked (махаме само същите day/period, ако се презаписват)
    const keys = new Set(slots.map(s => `${s.day}-${s.period}`))
    const kept = marked.filter(m => !(m.staffId === teacherId && m.term === term && keys.has(`${m.day}-${m.period}`)))
    const mine: Marked[] = slots.map((s, i) => ({
      id: `tmp-${Date.now()}-${i}`, staffId: teacherId, staffName: teacherName, day: s.day, period: s.period,
      subject: slotAt(s.day, s.period)?.subject || '', holderLabel: s.holderLabel, dateFrom: from, dateTo: to, orderNumber: '', term, manual: true,
    }))
    setMarked([...mine, ...kept])
    setPicked(new Set())  // чистим за следваща група
    toast('Добавено')
    setSaving(false)
  }

  async function removeTeacher(id: string) {
    if (!await confirmDialog('Изтрий лекторските на този учител?')) return
    await clearLecturerSlots(id)
    setMarked(prev => prev.filter(m => m.staffId !== id))
    if (id === teacherId) setPicked(new Set())
    toast('Изтрито')
  }

  // групиране по учител — общо часа = СУМА по слот × седмиците на СВОЯ период
  const byTeacher = useMemo(() => {
    const m: Record<string, { name: string; count: number; total: number; periods: Set<string>; classes: Set<string> }> = {}
    marked.forEach(x => {
      if (!m[x.staffId]) m[x.staffId] = { name: x.staffName, count: 0, total: 0, periods: new Set(), classes: new Set() }
      m[x.staffId].count++
      m[x.staffId].total += slotHours(schoolDates, x.day, x.dateFrom, x.dateTo, ends)   // точно по календара
      m[x.staffId].periods.add(`${fmt(x.dateFrom)}–${fmt(x.dateTo)}`)
      if (x.holderLabel) m[x.staffId].classes.add(x.holderLabel)
    })
    return Object.entries(m).map(([id, v]) => ({
      id, name: v.name, count: v.count, total: v.total,
      periods: [...v.periods], classes: [...v.classes],
    }))
  }, [marked, schoolDates, ends])
  const grandTotal = byTeacher.reduce((a, t) => a + t.total, 0)

  // цвят по период — за да се виждат групите на избрания учител
  const PERIOD_COLORS = [
    { cell: 'border-emerald-300 bg-emerald-50 text-emerald-800', dot: 'bg-emerald-400' },
    { cell: 'border-sky-300 bg-sky-50 text-sky-800', dot: 'bg-sky-400' },
    { cell: 'border-amber-300 bg-amber-50 text-amber-800', dot: 'bg-amber-400' },
    { cell: 'border-violet-300 bg-violet-50 text-violet-800', dot: 'bg-violet-400' },
    { cell: 'border-rose-300 bg-rose-50 text-rose-800', dot: 'bg-rose-400' },
  ]
  const myGroups = useMemo(() => {
    const g: { key: string; from: string; to: string; count: number }[] = []
    marked.filter(m => m.staffId === teacherId && m.term === term).forEach(m => {
      const key = `${m.dateFrom}|${m.dateTo}`
      const ex = g.find(x => x.key === key)
      if (ex) ex.count++; else g.push({ key, from: m.dateFrom, to: m.dateTo, count: 1 })
    })
    return g.sort((x, y) => x.to.localeCompare(y.to))
  }, [marked, teacherId, term])
  // часове от I срок с период след края на срока — те вече покриват и II срок (риск от двойно броене)
  const spillover = useMemo(() => marked.filter(m => m.staffId === teacherId && m.term === 1 && m.dateTo > TERM1_END()).length, [marked, teacherId])
  // часове за целия период на една група (ч./седм. × учебните седмици на периода — както в общото)
  const groupHours = (count: number, from: string, to: string) => from && to && to >= from ? count * slotHours(schoolDates, 0, from, to, ends) : 0
  // „от дата + брой часове → до дата“: по реалните учебни дни на маркираните часове (както в декларацията);
  // от няколкото възможни дати взима първата, при която и общото (учебни дни ÷ 5) дава същия брой
  const dowOf = (iso: string) => new Date(iso + 'T12:00:00').getDay()
  function endForHours(fromIso: string, days: number[], n: number): string {
    if (!fromIso || !days.length || !(n > 0)) return ''
    const list = schoolDates.filter(d => d >= fromIso).sort()
    let occ = 0, firstOcc = ''
    for (const d of list) {
      occ += days.filter(x => x === dowOf(d)).length
      if (occ > n) break
      if (occ === n) {
        if (!firstOcc) firstOcc = d
        if (groupHours(days.length, fromIso, d) === n) return d
      }
    }
    return firstOcc
  }
  const pickedDays = () => [...picked].map(k => Number(k.split('-')[0]))
  const [hoursN, setHoursN] = useState('')
  const [eHoursN, setEHoursN] = useState('')
  const colorOf = (from: string, to: string) => PERIOD_COLORS[Math.max(0, myGroups.findIndex(g => g.key === `${from}|${to}`)) % PERIOD_COLORS.length]
  const selectedInfo = byTeacher.find(t => t.id === teacherId)

  function closeTeacher() { setMoving(null); setTeacherId(''); setSchedule([]); setPicked(new Set()); setFrom(TERM_START[term]()); setTo(''); setTSearch('') }

  // показваме само часовете, в които учителят има нещо (празните редове се скриват)
  const visiblePeriods = PERIODS.filter(p => schedule.some(s => s.period === p))
  const dayLabel = (n: number) => DAYS.find(d => d.n === n)?.l || ''
  const pickedList = Array.from(picked)
    .map(k => { const [day, period] = k.split('-').map(Number); return { k, day, period, sl: slotAt(day, period) } })
    .sort((a, b) => a.day - b.day || a.period - b.period)
  const withLecturer = new Set(byTeacher.map(t => t.id))

  const Step = ({ n, title, hint }: { n: number; title: string; hint?: string }) => (
    <div className="flex items-baseline gap-2.5 mb-3">
      <span className="h-6 w-6 shrink-0 rounded-full bg-teal-50 border border-teal-200 text-teal-700 text-xs font-medium flex items-center justify-center self-center">{n}</span>
      <h4 className="text-[15px] text-slate-800">{title}</h4>
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </div>
  )

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-6 items-start">
      {/* ── ЛЯВО: списък с определените + обща заповед (не мърда) ── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden lg:sticky lg:top-4">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-slate-800">Определени лекторски</h3>
            <span className="text-xs text-slate-500">общо <span className="font-medium text-slate-800">{grandTotal}</span> ч.</span>
          </div>
          <button onClick={closeTeacher}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100">
            <Plus size={13} /> Учител
          </button>
        </div>

        {byTeacher.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-500">Още няма определени.</div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[65vh] overflow-y-auto">
            {byTeacher.map(t => {
              const sel = t.id === teacherId
              return (
                <div key={t.id} onClick={() => !sel && selectTeacher(t.id)}
                  className={`flex items-center gap-2 px-4 py-3 cursor-pointer group border-l-4 ${sel ? 'bg-teal-50/70 border-l-teal-500' : 'border-l-transparent hover:bg-slate-50'}`}>
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm truncate ${sel ? 'font-medium text-teal-900' : 'text-slate-800'}`}>{t.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{t.count} ч./седм. · общо <span className="text-slate-700">{t.total} ч.</span></div>
                  </div>
                  <button onClick={e => { e.stopPropagation(); removeTeacher(t.id) }}
                    className="p-1.5 rounded-lg text-slate-300 hover:text-rose-600 hover:bg-rose-50 opacity-0 group-hover:opacity-100" title="Изтрий лекторските на учителя"><Trash2 size={13} /></button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ── ДЯСНО ── (min-w-0 — широкото разписание се превърта вътре, а не разтяга страницата) */}
      <div className="min-w-0 bg-white rounded-2xl border border-slate-200 shadow-sm">
        {!teacherId ? (
          /* СТЪПКА 1 — избор на учител, голямо и ясно */
          <div className="p-8 sm:p-10">
            <Step n={1} title="Изберете учител" hint="започнете да пишете името" />
            <div className="relative max-w-xl">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input type="text" value={tSearch} autoFocus
                onChange={e => setTSearch(e.target.value)}
                placeholder="Име на учител…"
                className="w-full pl-11 pr-4 py-3.5 bg-white border-2 border-slate-200 rounded-2xl text-base focus:outline-none focus:border-teal-400 focus:ring-4 focus:ring-teal-50" />
            </div>
            <div className="max-w-xl mt-3 max-h-[50vh] overflow-y-auto rounded-xl border border-slate-100">
              {filtered.map(t => (
                <button key={t.id} onClick={() => selectTeacher(t.id)}
                  className="w-full flex items-center gap-3 text-left px-4 py-2.5 text-sm text-slate-700 hover:bg-teal-50/60 border-b border-slate-50 last:border-b-0">
                  <UserRound size={15} className="text-slate-400 shrink-0" />
                  <span className="flex-1 truncate">{t.name}</span>
                  {withLecturer.has(t.id) && <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">има лекторски</span>}
                </button>
              ))}
              {filtered.length === 0 && <div className="px-4 py-3 text-sm text-slate-500">Няма такъв учител.</div>}
            </div>
          </div>
        ) : (
          <>
            {/* заглавие — ясно кой е избран */}
            <div className="flex items-center justify-between gap-3 px-6 py-5 border-b border-slate-100 bg-teal-50/50 rounded-t-2xl">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-11 w-11 shrink-0 rounded-full bg-white border border-teal-200 text-teal-700 flex items-center justify-center"><UserRound size={20} /></div>
                <div className="min-w-0">
                  <div className="text-xs text-teal-700">Въвеждате лекторски за</div>
                  <div className="text-xl text-slate-800 truncate">{teacherName}</div>
                  {selectedInfo && <div className="text-xs text-slate-500 mt-0.5">{selectedInfo.count} ч./седм. · общо {selectedInfo.total} ч.</div>}
                </div>
              </div>
              {/* срок — по чие разписание маркираме */}
              <div className="inline-flex p-0.5 rounded-xl bg-white border border-slate-200 shrink-0 ml-auto">
                {[1, 2].map(t => (
                  <button key={t} type="button" onClick={() => switchTerm(t)}
                    className={`px-3.5 py-1.5 rounded-lg text-sm transition-all ${term === t ? 'bg-teal-50 shadow-sm text-[#0f2240] border border-teal-200' : 'text-slate-500 hover:text-slate-700 border border-transparent'}`}>
                    {t === 1 ? 'I срок' : 'II срок'}
                  </button>
                ))}
              </div>
              <button type="button" onClick={closeTeacher}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 shrink-0">
                <Check size={14} /> Готово
              </button>
            </div>

            {loadingSched ? (
              <div className="py-16 text-center text-slate-400"><Loader2 size={22} className="animate-spin inline" /></div>
            ) : schedule.length === 0 ? (
              <div className="py-14 text-center text-sm text-slate-500">Този учител няма въведено разписание за {term === 1 ? 'I' : 'II'} срок.</div>
            ) : (
              <div className="p-6 space-y-8">
                {term === 2 && spillover > 0 && (
                  <div className="text-[13px] px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800">
                    {spillover} ч./седм., маркирани в I срок, са с период след {fmt(TERM1_END())} — те вече се броят и през II срок.
                    Ако маркираш тук часове по новото разписание, съкрати онези до {fmt(TERM1_END())}, за да не се броят два пъти.
                  </div>
                )}

                {/* СТЪПКА 2 — часовете */}
                <section>
                  <Step n={2} title="Маркирайте часовете над норматива" hint="щракнете върху клетка" />
                  {myGroups.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs mb-3">
                      <span className="text-slate-500">Вече записани:</span>
                      {myGroups.map(g => (
                        <button key={g.key} type="button" title="Смени срока на тези часове"
                          onClick={() => setEditGroup(e => e?.key === g.key ? null : { key: g.key, oldFrom: g.from, oldTo: g.to, from: g.from, to: g.to })}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border hover:shadow-sm ${colorOf(g.from, g.to).cell} ${editGroup?.key === g.key ? 'ring-2 ring-teal-500 ring-offset-1' : ''}`}>
                          <span className={`h-2 w-2 rounded-full ${colorOf(g.from, g.to).dot}`} /> {fmt(g.from)}–{fmt(g.to)} · {g.count} ч./седм. · <b className="font-medium">{groupHours(g.count, g.from, g.to)} ч.</b>
                          <Pencil size={11} className="opacity-60" />
                        </button>
                      ))}
                    </div>
                  )}
                  {editGroup && (
                    <div className="flex flex-wrap items-end gap-3 mb-3 px-4 py-3 rounded-xl bg-teal-50/60 border border-teal-200 text-[13px]">
                      <div className="text-teal-900 w-full">Нов срок за часовете с период {fmt(editGroup.oldFrom)}–{fmt(editGroup.oldTo)}:</div>
                      <label className="text-xs text-slate-500">От
                        <input type="date" value={editGroup.from} onChange={e => setEditGroup({ ...editGroup, from: e.target.value })}
                          className="block mt-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm" /></label>
                      <label className="text-xs text-slate-500">До
                        <input type="date" value={editGroup.to} min={editGroup.from || undefined} onChange={e => setEditGroup({ ...editGroup, to: e.target.value })}
                          className="block mt-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm" /></label>
                      <label className="text-xs text-slate-500">или брой часове
                        <span className="flex items-center gap-1.5 mt-1">
                          <input type="number" min={1} value={eHoursN} onChange={e => setEHoursN(e.target.value)} placeholder="напр. 8"
                            className="w-20 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm" />
                          <button type="button" disabled={!editGroup.from || !(Number(eHoursN) > 0)}
                            onClick={() => {
                              const days = marked.filter(m => m.staffId === teacherId && m.term === term && m.dateFrom === editGroup.oldFrom && m.dateTo === editGroup.oldTo).map(m => m.day)
                              const d = endForHours(editGroup.from, days, Number(eHoursN))
                              if (d) setEditGroup({ ...editGroup, to: d }); else toast('Не стигат учебните дни до края на годината', 'error')
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40">→ до</button>
                        </span></label>
                      {(() => { const cnt = myGroups.find(g => g.key === editGroup.key)?.count || 0; const was = groupHours(cnt, editGroup.oldFrom, editGroup.oldTo), now = groupHours(cnt, editGroup.from, editGroup.to); return (
                        <div className="text-xs text-slate-600 self-center">
                          {cnt} ч./седм. → <b className="font-medium text-slate-800">{now} ч.</b> за периода{now !== was && <span className="text-slate-400"> (беше {was} ч.)</span>}
                        </div>
                      ) })()}
                      <button type="button" disabled={editBusy || !editGroup.from || !editGroup.to || editGroup.to < editGroup.from} onClick={async () => {
                          const e = editGroup
                          setEditBusy(true)
                          const res: any = await changeLecturerPeriod(teacherId, term, e.oldFrom, e.oldTo, e.from, e.to)
                          setEditBusy(false)
                          if (res.error) { toast(res.error, 'error'); return }
                          setMarked(prev => prev.map(m => m.staffId === teacherId && m.term === term && m.dateFrom === e.oldFrom && m.dateTo === e.oldTo
                            ? { ...m, dateFrom: e.from, dateTo: e.to, manual: true } : m))
                          setEditGroup(null)
                          toast(`Срокът е сменен (${res.count} ч./седм.)`)
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-white text-sm disabled:opacity-40" style={{ backgroundColor: '#0f2240' }}>
                        {editBusy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Запази
                      </button>
                      <button type="button" onClick={() => setEditGroup(null)} className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-600 hover:bg-slate-50">Отказ</button>
                    </div>
                  )}
                  {moving ? (
                    <div className="flex flex-wrap items-center gap-2 mb-3 px-4 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-[13px] text-teal-900">
                      {movingBusy ? <Loader2 size={14} className="animate-spin" /> : <MoveRight size={14} />}
                      Изберете нов час за <b>{moving.subject || 'часа'}</b> ({fmt(moving.dateFrom).slice(0, 5)}–{fmt(moving.dateTo).slice(0, 5)}) — щракнете върху свободна клетка
                      <button onClick={() => setMoving(null)} className="ml-auto px-2.5 py-1 rounded-lg border border-teal-200 bg-white hover:bg-teal-100 text-xs">Отказ (Esc)</button>
                    </div>
                  ) : myGroups.length > 0 && (
                    <div className="text-[11px] text-slate-500 mb-2">За да смените часа — щракнете върху оцветената клетка, после върху новата. × изтрива часа.</div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full border-separate" style={{ borderSpacing: '6px' }}>
                      <thead>
                        <tr><th className="w-10 text-xs font-normal text-slate-400">час</th>
                          {DAYS.map(d => <th key={d.n} className="py-1 text-sm font-medium text-slate-600">{d.l}</th>)}</tr>
                      </thead>
                      <tbody>
                        {visiblePeriods.map(period => (
                          <tr key={period}>
                            <td className={`text-center whitespace-nowrap ${period > 7 ? 'text-[11px] text-violet-600' : 'text-sm text-slate-500'}`}>{periodLabel(period)}</td>
                            {DAYS.map(d => {
                              const sl = slotAt(d.n, period)
                              const key = `${d.n}-${period}`
                              const on = picked.has(key)
                              const saved = savedAt(d.n, period)
                              return (
                                <td key={d.n} className="align-top">
                                  {sl ? (
                                    saved ? (
                                      <div role="button" tabIndex={0} title="Щракнете, за да преместите часа"
                                        onClick={() => setMoving(mv => mv?.id === saved.id ? null : saved)}
                                        className={`relative w-full min-h-[64px] rounded-xl border px-2.5 py-2 text-left cursor-pointer transition-all ${colorOf(saved.dateFrom, saved.dateTo).cell} ${moving?.id === saved.id ? 'ring-2 ring-teal-500 ring-offset-1 shadow-md' : moving ? 'opacity-50' : 'hover:shadow-sm'}`}>
                                        <div className="text-[11px] opacity-80 truncate pr-4 flex items-center gap-1">
                                          {saved.manual && <span title="Сложен на ръка — остава при „Наново“"><Lock size={10} className="shrink-0" /></span>}{sl.holderLabel}
                                        </div>
                                        <div className="text-[13px] truncate">{sl.subject}</div>
                                        <div className="text-[11px] opacity-80 mt-0.5">{fmt(saved.dateFrom).slice(0, 5)}–{fmt(saved.dateTo).slice(0, 5)}</div>
                                        <button onClick={async e => {
                                          e.stopPropagation()
                                          if (moving?.id === saved.id) setMoving(null)
                                          if (!await confirmDialog(`Премахни този лекторски час (${sl.subject}, ${sl.holderLabel})?`)) return
                                          const rr: any = await removeLecturerSlot(teacherId, d.n, period, term)
                                          if (rr?.error) { toast(rr.error, 'error'); return }
                                          setMarked(prev => prev.filter(m => !(m.staffId === teacherId && m.day === d.n && m.period === period && m.term === term)))
                                        }} className="absolute top-1.5 right-1.5 opacity-50 hover:opacity-100 hover:text-rose-600" title="Премахни"><X size={13} /></button>
                                      </div>
                                    ) : (
                                      <button onClick={() => togglePick(d.n, period)}
                                        disabled={movingBusy}
                                        className={`relative w-full min-h-[64px] rounded-xl px-2.5 py-2 text-left transition-all ${moving
                                          ? 'border-2 border-dashed border-teal-300 bg-white text-slate-700 hover:border-teal-500 hover:bg-teal-50'
                                          : on
                                          ? 'border-2 border-teal-500 bg-teal-50 text-teal-900 shadow-sm'
                                          : 'border border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50/30'}`}>
                                        {on && <span className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-teal-500 text-white flex items-center justify-center"><Check size={12} strokeWidth={3} /></span>}
                                        <div className="text-[11px] text-slate-500 truncate pr-5">{sl.holderLabel}</div>
                                        <div className="text-[13px] truncate">{sl.subject}</div>
                                      </button>
                                    )
                                  ) : <div className="min-h-[64px] rounded-xl border border-dashed border-slate-100" />}
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* СТЪПКА 3 — избрани + период + добави */}
                <section>
                  <Step n={3} title="Период и добавяне" />
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5 space-y-4">
                    {/* какво е избрано */}
                    <div className="flex flex-wrap items-center gap-2 min-h-[32px]">
                      {pickedList.length === 0 ? (
                        <span className="text-sm text-slate-500">Още не сте маркирали часове.</span>
                      ) : (
                        <>
                          <span className="text-sm text-slate-700">Избрани <span className="font-medium text-teal-700">{pickedList.length} ч./седм.</span>:</span>
                          {pickedList.map(p => (
                            <span key={p.k} className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-white border border-teal-200 text-xs text-teal-900">
                              {dayLabel(p.day)} {p.period}. ч{p.sl?.holderLabel ? ` · ${p.sl.holderLabel}` : ''}
                              <button onClick={() => togglePick(p.day, p.period)} className="text-teal-400 hover:text-rose-600" title="Махни"><X size={12} /></button>
                            </span>
                          ))}
                          <button onClick={() => setPicked(new Set())} className="text-xs text-slate-500 hover:text-slate-700 underline underline-offset-2 ml-1">изчисти</button>
                        </>
                      )}
                    </div>

                    <div className="flex items-end gap-4 flex-wrap">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1.5">От</label>
                        <input type="date" value={from} onChange={e => { setFrom(e.target.value); if (to && e.target.value > to) setTo('') }}
                          className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-teal-400" />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1.5">До</label>
                        <div className="flex items-center gap-2 flex-wrap">
                          <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)}
                            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-teal-400" />
                          {[
                            ...(term === 1 ? [[TERM1_END(), 'край I срок ' + fmt(TERM1_END()).slice(0, 5)]] : []),
                            // краищата на годината по групи класове (МОН) — часът носи 32/34/36 седмици
                            ...([['1-3', 'I–III'], ['4-6', 'IV–VI'], ['7-11', 'VII–XI']] as const)
                              .filter(([k]) => ends[k]).map(([k, l]) => [ends[k]!, `${l} ${fmt(ends[k]!).slice(0, 5)}`]),
                          ].map(([v, l]) => (
                            <button key={v} type="button" onClick={() => setTo(v)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs border ${to === v ? 'bg-teal-50 border-teal-300 text-teal-800' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'}`}>{l}</button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1.5">или брой часове</label>
                        <div className="flex items-center gap-1.5">
                          <input type="number" min={1} value={hoursN} onChange={e => setHoursN(e.target.value)} placeholder="напр. 8"
                            className="w-20 px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-teal-400" />
                          <button type="button" disabled={!from || !pickedCount || !(Number(hoursN) > 0)}
                            title={!pickedCount ? 'Първо маркирайте часовете' : 'Изчисли „до“ от началната дата и броя часове'}
                            onClick={() => { const d = endForHours(from, pickedDays(), Number(hoursN)); if (d) setTo(d); else toast('Не стигат учебните дни до края на годината', 'error') }}
                            className="px-3 py-2 rounded-xl text-xs border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40">→ до</button>
                        </div>
                      </div>
                      <button onClick={save} disabled={saving || pickedCount === 0 || !from || !to}
                        className="ml-auto inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-white text-sm disabled:opacity-40 hover:opacity-90" style={{ backgroundColor: '#0f2240' }}>
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Добави {pickedCount > 0 ? `${pickedCount} ч./седм.${from && to ? ` = ${groupHours(pickedCount, from, to)} ч.` : ''}` : ''}
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
