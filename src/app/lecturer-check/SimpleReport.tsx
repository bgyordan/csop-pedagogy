'use client'
// „Отчитане лекторски“ — просто: кой колко часа има по видове за периода и една отметка „приета“ (проверена и наред).
// Проверката Марина я прави в НЕИСПУО и личния състав; час, който не се плаща, маха сама в подробностите по дни
// („−“; „+“ го връща) — така сумите, декларацията и файлът за МОН броят само платените часове.
// Без „генерирал“, „остаряла“, проверена/несъответствие/изплатена — данните от тях остават, само не се показват.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Search, Check, Printer, ChevronDown, X, FileDown, AlertTriangle } from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { smartMatch } from '@/lib/search'
import { declarationPeriods, defaultPeriod } from '@/lib/declaration-periods'
import { generateMonthlyDeclarationsBatch, generateMonthlyNPDeclaration, generateMonthlyBudgetDeclaration } from '@/lib/docx-substitution'
import { downloadLecturerDeclarations, declPeriodLabel } from '@/lib/lecturer-decl'
import { logDeclGenerated } from '@/lib/decl-log-actions'
import Collapse from '@/components/ui/Collapse'
import { SkeletonRows } from '@/components/ui/Skeleton'
import DetailTable from './DetailTable'
import WorkshopsCheck from './WorkshopsCheck'
import { getDeclOverview, getCellDetail, setCheck, setCheckCut, getSubDeclarations, getOverDeclPreview, type DeclOverviewRow, type CheckKind, type DetailLine } from './actions'

type K = 'np' | 'budget' | 'over' | 'ifo' | 'workshop'
const COLS: { k: K; label: string }[] = [
  { k: 'np', label: 'НП' }, { k: 'budget', label: 'Бюджет' }, { k: 'over', label: 'Над норматив' }, { k: 'ifo', label: 'ИФО' }, { k: 'workshop', label: 'Работилници' },
]
// за подробностите и отметката: ИФО е в декларацията „над норматив“
const CHECK_KIND: Record<K, CheckKind> = { np: 'sub_np', budget: 'sub_budget', over: 'over', ifo: 'over', workshop: 'workshop' }
// изглед: всичко или само един вид декларации (колоните и колегите с часове в тях)
type View = 'all' | 'sub' | 'over'
const VIEW_COLS: Record<View, K[]> = { all: ['np', 'budget', 'over', 'ifo', 'workshop'], sub: ['np', 'budget'], over: ['over', 'ifo'] }
const num = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',')

// месеците в периода (за работилниците — отметките им са по месеци)
function monthsIn(from: string, to: string) {
  const out: { from: string; to: string }[] = []
  let y = +from.slice(0, 4), m = +from.slice(5, 7)
  while (`${y}-${String(m).padStart(2, '0')}` <= to.slice(0, 7)) {
    const last = new Date(y, m, 0).getDate()
    out.push({ from: `${y}-${String(m).padStart(2, '0')}-01`, to: `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}` })
    if (++m > 12) { m = 1; y++ }
  }
  return out
}

export default function SimpleReport() {
  const { toast } = useToast()
  const months = useMemo(() => declarationPeriods('sub'), [])
  const [monthKey, setMonthKey] = useState(() => defaultPeriod(months).key)
  const month = months.find(m => m.key === monthKey) || months[0]
  const [rows, setRows] = useState<DeclOverviewRow[] | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  // отворени подробности: колега + кои видове (натиснато име → всичките му видове в изгледа; число → само този)
  const [open, setOpen] = useState<{ staffId: string; kinds: K[] } | null>(null)
  const [detail, setDetail] = useState<Record<string, { lines: DetailLine[]; hasDecl?: boolean } | 'loading'>>({})
  const [view, setView] = useState<View>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const [printMenu, setPrintMenu] = useState(false)
  const [wsOpen, setWsOpen] = useState(false)

  const load = useCallback(async () => {
    setRows(null); setError(''); setOpen(null); setDetail({})
    try {
      const r = await getDeclOverview(month.from, month.to)
      if (r.error) { setError(r.error); setRows([]); return }
      setRows((r.rows || []).sort((a, b) => a.name.localeCompare(b.name, 'bg')))
    } catch {
      setError('Не се зареди — вероятно JORDAN е обновен. Презаредете страницата (F5).'); setRows([])
    }
  }, [month.from, month.to])
  useEffect(() => { load() }, [load])

  // отметката „приета“ — за видовете в избрания изглед (в „Всички“ — за всичките му декларации)
  const kindsOf = (r: DeclOverviewRow) => COLS.filter(c => VIEW_COLS[view].includes(c.k) && (r.hours[c.k] || 0) > 0).map(c => c.k)
  const received = (r: DeclOverviewRow) => kindsOf(r).every(k => (r.state[k] || 'none') !== 'none')
  const inView = (r: DeclOverviewRow) => VIEW_COLS[view].some(k => (r.hours[k] || 0) > 0)
  const visible = (rows || []).filter(r => inView(r) && (!search.trim() || smartMatch(`${r.name} ${r.position}`, search)))
  const nReceived = visible.filter(received).length

  async function loadDetail(r: DeclOverviewRow, k: K) {
    const id = `${r.staffId}|${k}`
    if (detail[id]) return
    setDetail(p => ({ ...p, [id]: 'loading' }))
    const res = await getCellDetail(r.staffId, CHECK_KIND[k], month.from, month.to)
    if (res.error) { toast(res.error, 'error'); setDetail(p => { const x = { ...p }; delete x[id]; return x }); return }
    setDetail(p => ({ ...p, [id]: { lines: res.lines || [], hasDecl: res.hasDecl } }))
  }
  // поправка при проверката: −1 / +1 час на реда; после — наново подробностите и сумите (без да се затварят)
  const [cutBusy, setCutBusy] = useState<string | null>(null)
  async function cut(r: DeclOverviewRow, k: K, l: DetailLine, delta: -1 | 1) {
    const id = l.key || (l.keys || []).join(',')
    setCutBusy(id)
    try {
      const res: any = CHECK_KIND[k] === 'over'
        ? await setCheckCut({ staffId: r.staffId, kind: 'over', keys: [(l.keys || [])[0]], cut: delta < 0 })
        : await setCheckCut({ staffId: r.staffId, kind: 'sub', key: l.key!, day: l.day!, hours: l.hours + delta, selfHours: l.selfHours ?? l.hours })
      if (res?.error) { toast(res.error, 'error'); setCutBusy(null); return }
      const [d, o] = await Promise.all([getCellDetail(r.staffId, CHECK_KIND[k], month.from, month.to), getDeclOverview(month.from, month.to)])
      if (!d.error) setDetail(p => ({ ...p, [`${r.staffId}|${k}`]: { lines: d.lines || [], hasDecl: d.hasDecl } }))
      if (!o.error && o.rows) {
        const fresh = Object.fromEntries(o.rows.map(x => [x.staffId, x]))
        setRows(p => (p || []).map(x => fresh[x.staffId] ? { ...x, hours: fresh[x.staffId].hours } : x))
      }
    } catch { toast('Не се записа — презаредете страницата (F5)', 'error') }
    setCutBusy(null)
  }
  // над норматив и ИФО са в една декларация — при натиснато име се показва веднъж
  function detailKinds(r: DeclOverviewRow): K[] {
    const ks = shownCols.map(c => c.k).filter(k => k !== 'workshop' && (r.hours[k] || 0) > 0)
    return ks.includes('over') ? ks.filter(k => k !== 'ifo') : ks
  }
  function showDetail(r: DeclOverviewRow, kinds: K[]) {
    const same = open?.staffId === r.staffId && open.kinds.join() === kinds.join()
    if (same || !kinds.length) { setOpen(null); return }
    setOpen({ staffId: r.staffId, kinds })
    kinds.forEach(k => loadDetail(r, k))
  }

  async function toggleReceived(r: DeclOverviewRow) {
    const was = received(r)
    if (was && !await confirmDialog(`Махни отметката „приета“ за ${r.name}?`)) return
    setBusy(r.staffId)
    const kinds = Array.from(new Set(kindsOf(r).map(k => CHECK_KIND[k])))
    try {
      for (const kind of kinds) {
        const spans = kind === 'workshop' ? monthsIn(month.from, month.to) : [{ from: month.from, to: month.to }]
        for (const s of spans) {
          const res: any = await setCheck({ staffId: r.staffId, kind, from: s.from, to: s.to, action: was ? 'reset' : 'received' })
          if (res?.error) { toast(res.error, 'error'); setBusy(null); return }
        }
      }
      setRows(p => (p || []).map(x => x.staffId !== r.staffId ? x : {
        ...x, state: { ...x.state, ...Object.fromEntries(kindsOf(x).map(k => [k, was ? 'none' : 'received'])) },
      }))
    } catch { toast('Не се записа — презаредете страницата (F5)', 'error') }
    setBusy(null)
  }

  // декларации за заместване — за печат вместо колегите (за подпис)
  async function printAll(kind: 'np' | 'budget') {
    setPrintMenu(false)
    const who = visible.filter(r => (r.hours[kind] || 0) > 0)
    if (!who.length) { toast(kind === 'np' ? 'Няма часове по НП' : 'Няма часове от бюджета', 'error'); return }
    setBusy('print')
    try {
      const res: any = await getSubDeclarations(who.map(r => r.staffId), month.from, month.to)
      if (res?.error) { toast(res.error, 'error'); setBusy(null); return }
      const list = (res.data || []).filter((d: any) => d.rows.some((x: any) => kind === 'np' ? x.bsch : !x.bsch))
      await generateMonthlyDeclarationsBatch(list, kind, month.label)
      toast(`${list.length} декларации в един файл`)
      list.forEach((d: any) => logDeclGenerated({ staffId: d.staffId, from: month.from, to: month.to, hours: kind === 'np' ? { np: d.npHours } : { budget: d.budgetHours } }).catch(() => {}))
    } catch { toast('Грешка при генериране', 'error') }
    setBusy(null)
  }

  const shownCols = COLS.filter(c => VIEW_COLS[view].includes(c.k) && (rows || []).some(r => (r.hours[c.k] || 0) > 0))
  const viewCount = (v: View) => (rows || []).filter(r => VIEW_COLS[v].some(k => (r.hours[k] || 0) > 0)).length

  // декларация за един колега: заместване (НП / бюджет) — Word за подпис; над норматив / ИФО — преглед (същия Word като на колегата)
  async function oneDecl(r: DeclOverviewRow, k: K) {
    const id = `decl|${r.staffId}|${k}`
    setBusy(id)
    try {
      if (k === 'np' || k === 'budget') {
        const res: any = await getSubDeclarations([r.staffId], month.from, month.to)
        const d = res?.data?.[0]
        if (res?.error || !d) { toast(res?.error || 'Няма данни за декларацията', 'error'); setBusy(null); return }
        k === 'np' ? await generateMonthlyNPDeclaration(d) : await generateMonthlyBudgetDeclaration(d)
        logDeclGenerated({ staffId: r.staffId, from: month.from, to: month.to, hours: k === 'np' ? { np: d.npHours } : { budget: d.budgetHours } }).catch(() => {})
      } else {
        const res: any = await getOverDeclPreview(r.staffId, month.from, month.to)
        if (res?.error || !res?.data) { toast(res?.error || 'Няма данни за декларацията', 'error'); setBusy(null); return }
        const d = res.data
        const n = await downloadLecturerDeclarations({ ...d, periodLabel: declPeriodLabel(month.label, month.from, month.to), tagSuffix: '_ПРЕГЛЕД' })
        const miss = [n.over && d.missingOrder.over ? 'над норматив' : '', n.ifo && d.missingOrder.ifo ? 'ИФО' : ''].filter(Boolean)
        if (miss.length) toast(`Няма вързана заповед за ${miss.join(' и ')} — в декларацията е „Заповед № …“`, 'error')
        else toast(`${n.over && n.ifo ? 'Един файл с две декларации (над норматив + ИФО)' : 'Декларацията'} · ${d.fromDecl ? 'по подадените дати' : 'по графика (още не е подадена)'}`)
      }
    } catch { toast('Грешка при генериране', 'error') }
    setBusy(null)
  }

  return (
    <div className="space-y-4">
      {/* изглед: всички · заместване · над норматив */}
      <div className="inline-flex p-1 rounded-xl bg-slate-100">
        {([['all', 'Всички'], ['sub', 'Заместване'], ['over', 'Над норматив']] as const).map(([v, label]) => (
          <button key={v} type="button" onClick={() => { setView(v); setOpen(null) }}
            className={`px-4 py-1.5 rounded-lg text-sm transition ${view === v ? 'bg-white shadow-sm text-[#0f2240] font-medium' : 'text-slate-500 hover:text-slate-700'}`}>
            {label}{rows && <span className="ml-1.5 text-xs text-slate-400 tabular-nums">{viewCount(v)}</span>}
          </button>
        ))}
      </div>

      {/* период, търсене, печат */}
      <div className="flex flex-wrap items-center gap-2">
        <select value={monthKey} onChange={e => setMonthKey(e.target.value)}
          className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm cursor-pointer focus:outline-none">
          {months.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Търси колега…"
            className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-slate-400" />
          {search && <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"><X size={13} /></button>}
        </div>
        {visible.length > 0 && <span className="text-sm text-slate-500 tabular-nums">Приети: <b className="font-medium text-slate-800">{nReceived}</b> от {visible.length}</span>}
        {view !== 'over' && <div className="relative ml-auto">
          <button type="button" onClick={() => setPrintMenu(o => !o)} disabled={busy === 'print'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 hover:border-slate-400 disabled:opacity-50">
            {busy === 'print' ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} Декларации за печат <ChevronDown size={13} />
          </button>
          {printMenu && (
            <div className="absolute right-0 mt-1 w-64 z-20 bg-white border border-slate-200 rounded-xl shadow-lg p-1 text-sm">
              <button onClick={() => printAll('np')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50">Заместване по НП — всички</button>
              <button onClick={() => printAll('budget')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50">Заместване от бюджета — всички</button>
            </div>
          )}
        </div>}
      </div>

      {rows === null ? <SkeletonRows n={6} /> : error ? (
        <div className="px-4 py-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">{error}</div>
      ) : visible.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl px-6 py-10 text-center text-sm text-slate-500">
          {rows.length ? 'Няма колега с това име.' : 'Няма лекторски часове за този период.'}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="text-left px-4 py-2 font-medium">Колега</th>
                  {shownCols.map(c => <th key={c.k} className="text-right px-3 py-2 font-medium">{c.label}</th>)}
                  <th className="text-center px-3 py-2 font-medium w-28">Приета</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(r => {
                  const got = received(r)
                  const openKs = open?.staffId === r.staffId ? open.kinds : []
                  return [
                    <tr key={r.staffId} className="border-b border-slate-100">
                      <td className="px-4 py-2">
                        <button type="button" onClick={() => showDetail(r, detailKinds(r))} title="Часовете от декларацията — по дни"
                          className="text-left group">
                          <div className={`group-hover:text-[#0f2240] group-hover:underline underline-offset-4 decoration-slate-300 ${openKs.length ? 'text-[#0f2240] font-medium' : 'text-slate-800'}`}>{r.name}</div>
                          <div className="text-[11px] text-slate-400">{r.position}</div>
                          {r.clashes > 0 && (
                            <div className="text-[11px] text-amber-700 inline-flex items-center gap-1" title="Един и същ час е платен два пъти — напр. заместване в часа на собствения лекторски или две замествания по едно и също време. Отворете името за подробности.">
                              <AlertTriangle size={11} /> {num(r.clashes)} ч. платени два пъти
                            </div>
                          )}
                        </button>
                      </td>
                      {shownCols.map(c => {
                        const h = r.hours[c.k] || 0
                        const isOpen = openKs.includes(c.k) || (c.k === 'ifo' && openKs.includes('over'))
                        return (
                          <td key={c.k} className="px-3 py-2 text-right tabular-nums">
                            {h > 0 ? (
                              c.k === 'workshop' ? <span className="text-slate-700">{num(h)}</span> :
                                <button type="button" onClick={() => showDetail(r, [c.k])} title="Подробности по дни"
                                  className={`px-2 py-0.5 rounded-md hover:bg-slate-100 underline decoration-dotted underline-offset-4 decoration-slate-300 ${isOpen ? 'bg-slate-100 text-[#0f2240] font-medium' : 'text-slate-700'}`}>
                                  {num(h)}
                                </button>
                            ) : <span className="text-slate-200">—</span>}
                          </td>
                        )
                      })}
                      <td className="px-3 py-2 text-center">
                        <button type="button" onClick={() => toggleReceived(r)} disabled={busy === r.staffId}
                          title={got ? 'Декларацията е проверена и приета — натисни, за да махнеш отметката' : 'Отбележи, че декларацията е проверена и е наред'}
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border transition ${got ? 'bg-emerald-50 border-emerald-300 text-emerald-700' : 'bg-white border-slate-300 text-transparent hover:border-slate-500 hover:text-slate-300'}`}>
                          {busy === r.staffId ? <Loader2 size={13} className="animate-spin text-slate-400" /> : <Check size={15} />}
                        </button>
                      </td>
                    </tr>,
                    openKs.length ? (
                      <tr key={`${r.staffId}-d`} className="border-b border-slate-100 bg-slate-50/60">
                        <td colSpan={shownCols.length + 2} className="px-4 py-3">
                          <Collapse open>
                          <div className="space-y-4">
                          {openKs.map(k => {
                            const d = detail[`${r.staffId}|${k}`]
                            const isOver = k === 'over' || k === 'ifo'
                            const label = isOver && (r.hours.ifo || 0) > 0 && (r.hours.over || 0) > 0 ? 'Над норматив и ИФО' : COLS.find(c => c.k === k)?.label
                            return (
                              <div key={k}>
                                <div className="flex flex-wrap items-center gap-2 mb-2">
                                  <span className="text-xs text-slate-500"><b className="font-medium text-slate-700">{label}</b> · както е в декларацията на колегата (зачеркнатото не се плаща; „−“ маха час при проверката)</span>
                                  <button type="button" onClick={() => oneDecl(r, k)} disabled={busy === `decl|${r.staffId}|${k}`}
                                    title={isOver ? 'Същият Word, който колегата изтегля — без да се подава нищо' : 'Декларацията за подпис (Word)'}
                                    className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 hover:border-[#0f2240] disabled:opacity-50">
                                    {busy === `decl|${r.staffId}|${k}` ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />}
                                    {isOver ? 'Преглед на декларацията' : 'Декларация (Word)'}
                                  </button>
                                </div>
                                {d === 'loading' || !d
                                  ? <div className="flex items-center gap-2 text-sm text-slate-400 py-2"><Loader2 size={14} className="animate-spin" /> Зареждане…</div>
                                  : (<>
                                    <DetailTable kind={CHECK_KIND[k]} lines={d.lines} onCut={(l, delta) => cut(r, k, l, delta)} busyKey={cutBusy} />
                                    {d.lines.some(l => l.mark === 'removed' || (l.orig !== undefined && (l.selfHours ?? l.hours) < l.orig)) && (
                                      <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} /> Колегата е махнал часове в декларацията си („Редакция“) — броят се както на хартията.</div>
                                    )}
                                    {isOver && !d.hasDecl && (
                                      <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-amber-700"><AlertTriangle size={13} /> Колегата още не е подал декларацията през системата — показан е графикът.</div>
                                    )}
                                  </>)}
                              </div>
                            )
                          })}
                          </div>
                          </Collapse>
                        </td>
                      </tr>
                    ) : null,
                  ]
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* работилниците за родители имат своя заповед и декларации — отделно, свито */}
      <div className="bg-white border border-slate-200 rounded-2xl">
        <button type="button" onClick={() => setWsOpen(o => !o)} className="w-full flex items-center gap-2 px-4 py-3 text-sm text-slate-700">
          <ChevronDown size={15} className={`transition-transform ${wsOpen ? 'rotate-180' : ''}`} /> Работилници за родители — заповед и декларации за печат
        </button>
        {wsOpen && <div className="px-4 pb-4"><WorkshopsCheck period={{ from: month.from, to: month.to, label: month.label }} today={new Date().toISOString().slice(0, 10)} /></div>}
      </div>
    </div>
  )
}
