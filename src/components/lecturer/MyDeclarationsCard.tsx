'use client'
// „Моите декларации“ — един бутон, един Word файл за периода, всяка декларация на своя страница:
// заместване НП, заместване бюджет, над норматив, ИФО / логопед (само тези, по които има часове).
// Генерира се от 5-то число на месеца след периода до срока (10-то, удължено при почивни дни). Над норматив влиза
// по графика, без дните в отпуск/болничен и без неучебните дни; декларацията се записва за проверката.
// Прегледът „Какво ще влезе“ се вижда през целия период (по дати, махнатите — задраскани с причината);
// срокът ограничава само бутона за изтегляне.
// РЕДАКЦИЯ (от 5-то до срока): декларацията е за ВЗЕТИ часове — колегата може САМО ДА МАХА от изведените:
//  • над норматив / ИФО / логопед: щраква дата → маха часа (напр. ИФО детето не е дошло); дни, които ЕИС е
//    задраскала (отпуск/болничен, неучебен ден), не се връщат;
//  • заместване: „−“ часове на ред (до 0 = махнат); не се добавя — пропуснато заместване въвежда Ванина
//    в „Отсъствия и замествания“.
// Корекциите влизат в Word файла и (за над норматив) в записа за проверката; Марина сверява на хартия.
// ПРОВЕРКАТА: часовете, махнати от деловодството в „Отчитане“, излизат задраскани „махнат при проверката“ —
// не влизат в декларацията и колегата не може да ги върне. „Приета“ — декларацията е проверена и е наред.
import { useEffect, useState } from 'react'
import { Loader2, FileDown, CalendarClock, Lock, AlertTriangle, Pencil, Check, Plus, Minus, X, RotateCcw, BadgeCheck } from 'lucide-react'
import { useToast } from '@/components/ui/Toast'
import { declarationPeriods, genPeriod, sofiaTodayIso } from '@/lib/declaration-periods'
import { getMonthlyDeclaration, getMyMonthlyPreview } from '@/app/substitutions/actions'
import { getMyLecturerDates, submitLecturerDeclaration, getMyDeclContext, getMyDeclEdits, saveMyDeclEdits, getMyDeclAccepted } from '@/app/my-lecturer/actions'
import { generateAllMyDeclarations } from '@/lib/docx-substitution'
import { buildLecturerDecls, declPeriodLabel, type DeclItem } from '@/lib/lecturer-decl'
import { logDeclGenerated } from '@/lib/decl-log-actions'
import { findClashes } from '@/lib/lecturer-clash'

const fmt = (iso: string) => iso.split('-').reverse().join('.')
const DAY_L = ['', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък']
type Ctx = { teacherName: string; position: string; orderOver: string; orderIfo: string; rate: number; isSpeech: boolean; hasSlots: boolean }
type SubRow = { subId: string; date: string; orderRef: string; cls: string; subject: string; hours: number; cut?: number; items?: { period: number; subject: string }[]; bsch: boolean; kt: string; absentName: string; manual?: boolean }
type Manual = { id: string; iso: string; absentName: string; cls: string; subject: string; hours: number }
const rowKey = (r: SubRow) => `${r.subId}|${r.date}|${r.cls}`
const dmyToIso = (d: string) => d.split('.').reverse().join('-')
type OverRow = { slotId: string; dates: string[]; absent?: string[]; cut?: string[]; off?: { date: string; note: string }[]; day?: number; period: number; subject: string; holderType?: string; holderLabel: string; validFrom?: string; validTo?: string }

export default function MyDeclarationsCard({ onDone }: { onDone?: () => void }) {
  const { toast } = useToast()
  const periods = declarationPeriods('over', sofiaTodayIso())
  const [key, setKey] = useState(() => genPeriod(periods).key)
  const period = periods.find(p => p.key === key) || periods[0]
  const today = sofiaTodayIso()
  const [ctx, setCtx] = useState<Ctx | null>(null)
  const [sub, setSub] = useState<any | null>(null)   // данните за заместването (и празни — за ставката и името)
  const [over, setOver] = useState<OverRow[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [accepted, setAccepted] = useState(false)

  // ── редакция ──
  const [edit, setEdit] = useState(false)
  const [removed, setRemoved] = useState<Set<string>>(new Set())    // над норматив: махнати „slotId|дата“
  const [restored, setRestored] = useState<Set<string>>(new Set())  // над норматив: върнати дни (системата ги води в отпуск)
  const [subHours, setSubHours] = useState<Record<string, number>>({})  // заместване: часове на ред (0 = махнат)
  const [manual, setManual] = useState<Manual[]>([])                 // заместване: добавени ръчно (бюджет)
  const [addOpen, setAddOpen] = useState(false)
  const [nf, setNf] = useState({ iso: '', absentName: '', cls: '', subject: '', hours: 1 })
  const k2 = (slotId: string, d: string) => `${slotId}|${d}`
  const toggleIn = (set: (f: (p: Set<string>) => Set<string>) => void, k: string) => set(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n })
  function resetEdits() { setRemoved(new Set()); setRestored(new Set()); setSubHours({}); setManual([]); setAddOpen(false) }
  // запис на корекциите за периода — при „Готово“, „Върни като в системата“ и при изтегляне
  const editsNow = () => ({ removed: [...removed], restored: [] as string[], subHours, manual: [] as Manual[] })
  async function persistEdits(e = editsNow(), quiet = false) {
    const r: any = await saveMyDeclEdits(period.from, period.to, e)
    if (r?.error) toast(r.error, 'error')
    else if (!quiet) toast('Корекциите са запазени')
  }
  async function revertAll() {
    resetEdits()
    await persistEdits({ removed: [], restored: [], subHours: {}, manual: [] }, true)
    toast('Върнато като в системата')
  }
  const changed = removed.size + restored.size + Object.keys(subHours).length + manual.length > 0

  useEffect(() => { getMyDeclContext().then((r: any) => { if (!r.error) setCtx(r) }) }, [])
  useEffect(() => {
    setSub(null); setOver([]); resetEdits(); setEdit(false); setAccepted(false)
    if (!ctx) return
    let alive = true
    setLoading(true)
    Promise.all([
      getMyMonthlyPreview(period.from, period.to),
      ctx.hasSlots ? getMyLecturerDates(period.from, period.to) : Promise.resolve({ rows: [] }),
      getMyDeclEdits(period.from, period.to),
      getMyDeclAccepted(period.from, period.to),
    ]).then(([s, o, ed, ac]: any[]) => {
      if (!alive) return
      setAccepted(!!ac?.accepted)
      setSub(s?.data || null)
      setOver((o?.rows || []) as OverRow[])
      // запазените корекции за периода (при ново влизане да не се губят)
      const e = ed?.data
      if (e) {
        // само махане: върнати дни и ръчно добавени от по-рано не се зареждат; часове — само надолу
        setRemoved(new Set(e.removed || []))
        setSubHours(e.subHours || {})
      }
      setLoading(false)
    })
    return () => { alive = false }
  }, [period.key, ctx]) // eslint-disable-line react-hooks/exhaustive-deps

  // над норматив — по графика без дните в отпуск/болничен и без махнатите от колегата
  const taken = (r: OverRow) => {
    const ab = new Set([...(r.absent || []), ...(r.cut || [])])
    return r.dates.filter(d => !ab.has(d) && !removed.has(k2(r.slotId, d)))
  }
  const overItems: DeclItem[] = over.flatMap(r => taken(r).map(iso => ({ iso, period: r.period, subject: r.subject, holderType: r.holderType, holderLabel: r.holderLabel, validFrom: r.validFrom, validTo: r.validTo })))
  const ifoH = overItems.filter(i => i.holderType === 'ifo').length
  const overH = overItems.length - ifoH

  // заместване — корекциите върху данните (и върху пресните при изтегляне)
  function applySubEdits(data: any) {
    if (!data) return null
    const base: SubRow[] = (data.rows || []).map((r: SubRow) => {
      const h0 = subHours[rowKey(r)]
      if (h0 === undefined) return r
      const h = Math.min(h0, r.hours)   // не над останалото след проверката
      return { ...r, hours: h, items: (r.items || []).slice(0, h) }
    }).filter((r: SubRow) => r.hours > 0)
    const extra: SubRow[] = manual.map(m => ({ subId: m.id, date: fmt(m.iso), orderRef: '—', cls: m.cls, subject: m.subject, hours: m.hours, items: [], bsch: false, kt: '', absentName: m.absentName, manual: true }))
    const rows = [...base, ...extra].sort((a, b) => dmyToIso(a.date).localeCompare(dmyToIso(b.date)))
    const totalHours = rows.reduce((a, r) => a + r.hours, 0)
    const npHours = rows.filter(r => r.bsch).reduce((a, r) => a + r.hours, 0)
    return { ...data, rows, totalHours, npHours, budgetHours: totalHours - npHours }
  }
  const subE = applySubEdits(sub)
  const subRows: SubRow[] = subE?.rows || []
  const npH = subE?.npHours || 0, budgetH = subE?.budgetHours || 0
  const parts = [
    npH && { label: 'Заместване НП', h: npH },
    budgetH && { label: 'Заместване бюджет', h: budgetH },
    overH && { label: ctx?.isSpeech ? 'Над норматив (логопед)' : 'Над норматив', h: overH },
    ifoH && { label: 'ИФО', h: ifoH },
  ].filter(Boolean) as { label: string; h: number }[]
  // заместванията — по отсъстващ колега (дати, часове, заповед), за да се види какво влиза
  const groups = Object.values(subRows.reduce((m: Record<string, any>, r) => {
    const g = m[r.subId] || (m[r.subId] = { id: r.subId, absent: r.absentName, dates: [] as string[], np: 0, budget: 0, order: r.orderRef, manual: !!r.manual })
    if (!g.dates.includes(r.date)) g.dates.push(r.date)
    if (r.bsch) g.np += r.hours; else g.budget += r.hours
    return m
  }, {})) as { id: string; absent: string; dates: string[]; np: number; budget: number; order: string; manual: boolean }[]
  // в редакция — всички редове от системата (и махнатите, за да се върнат) + ръчните
  const editRows: (SubRow & { orig: number; cur: number })[] = [
    ...((sub?.rows || []) as SubRow[]).map(r => ({ ...r, orig: r.hours, cur: Math.min(subHours[rowKey(r)] ?? r.hours, r.hours) })),
    ...manual.map(m => ({ subId: m.id, date: fmt(m.iso), orderRef: '—', cls: m.cls, subject: m.subject, hours: m.hours, bsch: false, kt: '', absentName: m.absentName, manual: true, orig: m.hours, cur: m.hours })),
  ].sort((a, b) => dmyToIso(a.date).localeCompare(dmyToIso(b.date)))
  function setRowHours(r: SubRow & { orig: number }, h: number) {
    if (r.manual) { setManual(prev => prev.map(m => m.id === r.subId ? { ...m, hours: Math.max(1, Math.min(7, h)) } : m)); return }
    const max = r.orig                   // само намаляване — не се добавят часове
    const v = Math.max(0, Math.min(max, h))
    setSubHours(prev => { const n = { ...prev }; if (v === r.orig) delete n[rowKey(r)]; else n[rowKey(r)] = v; return n })
  }
  // заместване — махнатото при проверката (деловодството): по ред „дата · паралелка · N ч.“
  const subCuts = [
    ...((sub?.rows || []) as SubRow[]).filter(r => (r.cut || 0) > 0).map(r => ({ date: r.date, cls: r.cls, absent: r.absentName, h: r.cut || 0 })),
    ...((sub?.removed || []) as any[]).filter(x => x.by === 'check').map(x => ({ date: x.date as string, cls: x.cls as string, absent: x.absentName as string, h: Number(x.orig) || 0 })),
  ].sort((a, b) => dmyToIso(a.date).localeCompare(dmyToIso(b.date)))
  const maxDay = period.to < today ? period.to : today
  function addManual() {
    if (!nf.iso || nf.iso < period.from || nf.iso > maxDay) { toast(`Дата от ${fmt(period.from)} до ${fmt(maxDay)}`, 'error'); return }
    if (!nf.absentName.trim() || !nf.cls.trim()) { toast('Попълнете кого сте заместили и паралелката', 'error'); return }
    setManual(prev => [...prev, { id: `manual-${Date.now()}`, iso: nf.iso, absentName: nf.absentName.trim(), cls: nf.cls.trim(), subject: nf.subject.trim(), hours: Math.max(1, Math.min(7, nf.hours || 1)) }])
    setNf({ iso: '', absentName: nf.absentName, cls: nf.cls, subject: '', hours: 1 })
    setAddOpen(false)
  }

  async function gen() {
    if (!ctx || !parts.length || !period.genOpen) return
    setBusy(true)
    try {
      // заместванията — наново, през проверката на срока (сървърът пази срока), с корекциите
      const fresh: any = await getMonthlyDeclaration(period.from, period.to)
      if (fresh?.error) { toast(fresh.error, 'error'); setBusy(false); return }
      const e = applySubEdits(fresh?.data || null)
      const subData = e && e.rows.length ? e : null
      // над норматив се записва за проверката (заменя по-ранна непроверена за периода)
      if (overItems.length) {
        const entries = over.map(r => ({ slotId: r.slotId, dates: taken(r) })).filter(x => x.dates.length)
        const res: any = await submitLecturerDeclaration(period.from, period.to, entries)
        if (res.error) { toast(res.error, 'error'); setBusy(false); return }
      }
      const b = buildLecturerDecls({ teacherName: ctx.teacherName, position: ctx.position, periodLabel: declPeriodLabel(period.label),
        orderOver: ctx.orderOver, orderIfo: ctx.orderIfo, isSpeech: ctx.isSpeech, rate: ctx.rate, items: overItems })
      await persistEdits(editsNow(), true)
      const n = await generateAllMyDeclarations(subData, b.docs, `декларации_${period.label.replace(/\s+/g, '_')}_${ctx.teacherName.replace(/\s+/g, '_')}.docx`)
      // обратна връзка за деловодството: кой кога е генерирал и с колко часа (тихо — грешка не спира изтеглянето)
      logDeclGenerated({ from: period.from, to: period.to, hours: { np: subData?.npHours || 0, budget: subData?.budgetHours || 0, over: overH, ifo: ifoH } }).catch(() => {})
      toast(n > 1 ? `Изтеглен е един файл с ${n} декларации — всяка на своя страница` : 'Декларацията е изтеглена')
      setEdit(false)
      onDone?.()
    } catch { toast('Грешка при генериране', 'error') }
    setBusy(false)
  }

  // застъпване: в един и същи час — заместване и мой час над норматив / ИФО, или две замествания (физически не може)
  const clashes = findClashes([
    ...overItems.map(i => ({ date: i.iso, period: i.period, what: i.holderType === 'ifo' ? 'ИФО' : 'над норматив' })),
    ...subRows.flatMap(r => (r.items || []).map(it => ({ date: dmyToIso(r.date), period: it.period, what: `заместване ${r.cls}` }))),
  ]).lines

  const nothing = parts.length === 0 && !(sub?.rows || []).length && over.every(r => !r.dates.length && !(r.off || []).length) && subCuts.length === 0
  const inp = 'px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:border-[#0f2240]'
  const stepBtn = 'w-6 h-6 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:border-[#0f2240] disabled:opacity-30 disabled:hover:border-slate-200'

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-end gap-3 p-4 border-b border-slate-100">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Моите декларации за</label>
          <select value={key} onChange={e => setKey(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none cursor-pointer">
            {periods.map(p => <option key={p.key} value={p.key}>{p.label}{p.genOpen ? ' — сега' : !p.open ? ` — от ${fmt(p.opensOn)}` : ' — мина'}</option>)}
          </select>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {period.genOpen && !loading && ctx && (
            <button onClick={() => { if (edit) persistEdits(editsNow(), !changed); setEdit(v => !v) }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm border transition-colors ${edit ? 'bg-slate-100 border-slate-300 text-slate-800' : 'bg-white border-slate-300 text-slate-700 hover:border-[#0f2240]'}`}>
              {edit ? <><Check size={15} /> Готово</> : <><Pencil size={14} /> Редакция</>}
            </button>
          )}
          <button onClick={gen} disabled={busy || loading || !period.genOpen || !parts.length}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-white text-sm font-medium hover:opacity-90 disabled:opacity-40" style={{ backgroundColor: '#0f2240' }}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />} Изтегли декларациите{parts.length ? ` · ${parts.reduce((a, p) => a + p.h, 0)} ч.` : ''}
          </button>
        </div>
      </div>

      <div className="px-4 py-3 space-y-3">
        {!period.genOpen && (
          <div className="flex items-center gap-2 text-[13px] text-slate-500">
            <Lock size={14} className="text-slate-400 shrink-0" />
            {period.open
              ? <>Срокът ({fmt(period.opensOn)} – {fmt(period.closesOn)}) мина — обърнете се към ЗДУД или ЗАС.</>
              : <>Изтегляне от <b className="font-medium text-slate-700">{fmt(period.opensOn)}</b> до <b className="font-medium text-slate-700">{fmt(period.closesOn)}</b>. Отдолу е какво ще влезе; корекции („Редакция“) — при изтеглянето.</>}
          </div>
        )}
        {edit && (
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] px-3 py-2 rounded-xl bg-sky-50/60 border border-sky-100 text-slate-600">
            <Pencil size={13} className="text-sky-600 shrink-0" />
            <span className="flex-1 min-w-0">Декларацията е за взети часове — можете само да махнете час, който не сте взели: щракнете датата; при заместване — „−“. Задрасканите от JORDAN дни (отпуск/болничен) не се връщат.</span>
            {changed && <button onClick={revertAll} className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800"><RotateCcw size={12} /> Върни като в системата</button>}
          </div>
        )}
        {loading || !ctx ? (
          <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 size={15} className="animate-spin" /> Зареждане…</div>
        ) : nothing && !edit ? (
          <div className="flex items-center gap-2 text-sm text-slate-400"><CalendarClock size={15} /> Няма часове за деклариране за {period.label}.</div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Какво ще влезе · {period.label}
              {changed && !edit && <span className="normal-case tracking-normal font-normal text-[11px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-100">с ваши корекции</span>}
              {accepted && <span className="normal-case tracking-normal font-normal text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1" title="Деловодството е проверило декларацията и е наред"><BadgeCheck size={12} /> Приета</span>}
            </div>
            {clashes.length > 0 && (
              <div className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-[12.5px] text-rose-800 space-y-0.5">
                <div className="font-medium flex items-center gap-1.5"><AlertTriangle size={13} /> В един и същи час — два платени часа:</div>
                {clashes.map((x, k) => <div key={k}>· {x}</div>)}
                <div className="text-rose-700/80">Едното не е взето: махнете с „Редакция“ часа, който не сте взели — или, ако сте взели и двата, се обърнете към ЗДУД.</div>
              </div>
            )}
            {parts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {parts.map(p => (
                  <span key={p.label} className="text-[12.5px] px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">{p.label} · <b className="font-medium">{p.h} ч.</b></span>
                ))}
              </div>
            )}
            {/* над норматив — по часове от графика, всяка дата; махнатите са задраскани с причината */}
            {over.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl">
                {over.map(r => {
                  const ab = new Set(r.absent || [])
                  const ct = new Set(r.cut || [])
                  const items = [
                    ...r.dates.map(d => {
                      const k = k2(r.slotId, d)
                      const kind = ct.has(d) ? 'cut' : removed.has(k) ? 'removed' : ab.has(d) ? (restored.has(k) ? 'restored' : 'absent') : d > today ? 'future' : 'ok'
                      const note = kind === 'cut' ? 'махнат при проверката — не се плаща'
                        : kind === 'removed' ? 'махнат от вас — не е взет'
                        : kind === 'restored' ? 'върнат от вас — системата го води в отпуск/болничен'
                        : kind === 'absent' ? 'отпуск / болничен' : kind === 'future' ? 'предстои' : ''
                      return { d, k, kind, note }
                    }),
                    ...(r.off || []).map(o => ({ d: o.date, k: '', kind: 'off', note: o.note })),
                  ].sort((x, y) => x.d.localeCompare(y.d))
                  if (!items.length) return null
                  const h = taken(r).length
                  return (
                    <div key={r.slotId} className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="text-[13px] text-slate-800 flex-1 min-w-0 truncate">
                          {r.holderType === 'ifo' ? 'ИФО' : 'Над норматив'} · {r.day ? DAY_L[r.day] + ', ' : ''}{r.period}. час · {r.subject}{r.holderLabel && <span className="text-slate-400"> · {r.holderLabel}</span>}
                        </div>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 shrink-0">{h} ч.</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {items.map(it => {
                          const cls = `text-[11.5px] tabular-nums px-1.5 py-0.5 rounded-md border ${
                            it.kind === 'ok' ? 'bg-white border-slate-200 text-slate-700'
                            : it.kind === 'restored' ? 'bg-sky-50 border-sky-200 text-sky-700'
                            : it.kind === 'future' ? 'bg-white border-dashed border-slate-200 text-slate-400'
                            : it.kind === 'removed' ? 'bg-amber-50 border-amber-200 text-amber-600 line-through'
                            : it.kind === 'cut' ? 'bg-violet-50 border-violet-200 text-violet-500 line-through'
                            : 'bg-rose-50/50 border-rose-100 text-rose-400 line-through'}`
                          // само махане: щракват се изведените (и махнатите — за връщане); задрасканите от ЕИС — не
                          const click = edit && (it.kind === 'ok' || it.kind === 'removed')
                          if (!click) return <span key={it.d} title={it.note || 'влиза'} className={cls}>{fmt(it.d).slice(0, 5)}</span>
                          const onClick = () => toggleIn(setRemoved, it.k)
                          return (
                            <button key={it.d} type="button" onClick={onClick}
                              title={it.kind === 'ok' ? 'Взет — щракнете, ако не е взет' : `${it.note} (щракнете, за да го върнете)`}
                              className={`${cls} cursor-pointer hover:border-[#0f2240]`}>{fmt(it.d).slice(0, 5)}</button>
                          )
                        })}
                      </div>
                      {r.holderType === 'ifo' && !edit && (
                        <div className="text-[11px] text-slate-400 mt-1">Ако ИФО детето не е дошло в даден ден — „Редакция“ и щракнете датата (при изтеглянето, от 5-то до срока).</div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {/* заместване */}
            {edit ? (
              <div className="border border-slate-100 rounded-xl">
                <div className="px-3 py-2 text-[12px] text-slate-500 border-b border-slate-100 bg-slate-50/50">Заместване — по дни</div>
                {editRows.length === 0 && <div className="px-3 py-2 text-[13px] text-slate-400">Няма записани замествания за периода.</div>}
                <div className="divide-y divide-slate-100">
                  {editRows.map(r => {
                    const off = r.cur === 0
                    return (
                      <div key={rowKey(r)} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 ${off ? 'opacity-60' : ''}`}>
                        <span className="text-[12.5px] tabular-nums text-slate-500 w-11 shrink-0">{r.date.slice(0, 5)}</span>
                        <div className={`min-w-0 flex-1 text-[13px] ${off ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                          {r.absentName ? `Заместване на ${r.absentName}` : 'Заместване'} · {r.cls}{r.subject && <span className="text-slate-400"> · {r.subject}</span>}
                        </div>
                        {r.bsch
                          ? <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100">НП</span>
                          : <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">бюджет</span>}
                        {r.manual && <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-100">добавено от вас</span>}
                        <div className="flex items-center gap-1">
                          <button type="button" className={stepBtn} disabled={r.manual ? r.cur <= 1 : r.cur <= 0} onClick={() => setRowHours(r, r.cur - 1)} title="Час по-малко"><Minus size={12} /></button>
                          <span className="w-9 text-center text-[12.5px] tabular-nums text-slate-700">{r.cur} ч.</span>
                          <button type="button" className={stepBtn} disabled={r.cur >= r.orig} onClick={() => setRowHours(r, r.cur + 1)} title="Върни час (до изведеното)"><Plus size={12} /></button>
                        </div>
                        {r.manual && <button type="button" onClick={() => setManual(prev => prev.filter(m => m.id !== r.subId))} className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="Махни"><X size={13} /></button>}
                      </div>
                    )
                  })}
                </div>
                <div className="px-3 py-2 border-t border-slate-100 text-[11px] text-slate-400">Пропуснато заместване се въвежда от Ванина в „Отсъствия и замествания“.</div>
              </div>
            ) : groups.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl">
                {groups.map(g => (
                  <div key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] text-slate-800">Заместване на {g.absent}</div>
                      <div className="text-[11.5px] text-slate-500">{g.dates.join(', ')}</div>
                    </div>
                    {g.np > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100">НП · {g.np} ч.</span>}
                    {g.budget > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">Бюджет · {g.budget} ч.</span>}
                    {g.manual
                      ? <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-100">добавено от вас</span>
                      : g.order === '—'
                        ? <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200" title="Без регистрирана заповед полето „Заповед №“ остава празно"><AlertTriangle size={11} /> няма заповед</span>
                        : <span className="text-[11px] text-slate-400">Зап. № {g.order}</span>}
                  </div>
                ))}
              </div>
            )}
            {subCuts.length > 0 && (
              <div className="px-3 py-2 rounded-xl border border-violet-100 bg-violet-50/50 text-[12.5px] text-slate-600">
                <div className="text-violet-700 font-medium mb-0.5">Махнато при проверката — не се плаща</div>
                {subCuts.map((c, i) => (
                  <div key={i} className="tabular-nums"><span className="line-through text-slate-400">{c.date.slice(0, 5)} · {c.cls}</span> · {c.h} ч.{c.absent && <span className="text-slate-400"> · заместване на {c.absent}</span>}</div>
                ))}
              </div>
            )}
            {(over.length > 0) && (
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                <span><span className="inline-block w-2.5 h-2.5 rounded-sm border border-slate-300 bg-white align-middle mr-1" />влиза</span>
                {over.some(r => r.dates.some(d => d > today)) && <span><span className="inline-block w-2.5 h-2.5 rounded-sm border border-dashed border-slate-300 align-middle mr-1" />предстои</span>}
                {(edit || removed.size > 0) && <span><span className="inline-block w-2.5 h-2.5 rounded-sm border border-amber-200 bg-amber-50 align-middle mr-1" />махнат от вас</span>}
                {over.some(r => (r.cut || []).length > 0) && <span><span className="inline-block w-2.5 h-2.5 rounded-sm border border-violet-200 bg-violet-50 align-middle mr-1" />махнат при проверката</span>}
                <span><span className="inline-block w-2.5 h-2.5 rounded-sm border border-rose-200 bg-rose-50 align-middle mr-1" />не влиза (отпуск/болничен, неучебен ден) — посочете датата за причината</span>
              </div>
            )}
          </div>
        )}
      </div>
      <p className="text-[11px] text-slate-400 px-4 py-2.5 bg-slate-50/60 border-t border-slate-100">
        Един файл, всяка декларация на своя страница. Първият период е от началото на учебната година до края на октомври, после всеки месец.
        Генерира се от 5-то число на следващия месец и подписаната декларация се предава до 10-то; ако 10-то е почивен ден или около него има празници — срокът се удължава до следващия работен ден.
        Над норматив влиза по графика — без дните в отпуск/болничен и без неучебните дни; с „Редакция“ махате невзетите часове.
      </p>
    </section>
  )
}
