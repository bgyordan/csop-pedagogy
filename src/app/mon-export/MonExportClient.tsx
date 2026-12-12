'use client'
// Отчет НП „Без свободен час“ за МОН. Всички лекторски се изплащат както досега — тук се избира КОИ записи
// по НП се подават в МОН (до лимита на програмата). ЕИС помни подадените дни → нищо не се подава два пъти.
import { useEffect, useMemo, useState } from 'react'
import { Loader2, FileSpreadsheet, Check, Undo2, Save } from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { getMonExport } from '../substitutions/actions'
import { generateMonImport } from '@/lib/excel-generator'
import { eurStr } from '@/lib/lecturer-rates'
import { getMonNpState, saveMonNpSettings, markMonSubmitted, undoMonBatch, getNpCheckStatus, type MonNpState } from './actions'

const MONTHS = ['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември']
function schoolMonths() {
  const now = new Date()
  const sy = (now.getMonth() + 1) >= 9 ? now.getFullYear() : now.getFullYear() - 1
  return [9,10,11,12,1,2,3,4,5,6].map(m => ({ m, y: m >= 9 ? sy : sy + 1, label: `${MONTHS[m-1]} ${m >= 9 ? sy : sy + 1}` }))
}
const mFirst = (m: number, y: number) => `${y}-${String(m).padStart(2,'0')}-01`
const mLast = (m: number, y: number) => `${y}-${String(m).padStart(2,'0')}-${String(new Date(y, m, 0).getDate()).padStart(2,'0')}`
const dmy = (iso?: string | null) => iso ? iso.split('-').reverse().join('.') : ''
const r2 = (v: number) => Math.round(v * 100) / 100

type Day = { iso: string; hours: number; amount: number; insurance: number }
type Row = {
  key: string; subId: string; staffId: string; days: Day[]; corrected: boolean; already: number; noOrder?: boolean
  name: string; docType: string; docNumber: string; docDate: string; hoursTaken: number; nonSpecHoursTaken: number; kt: string; amount: number; insurance: number
}

// rate — ставката на час във файла, pct — осигуровки от работодателя, cap — таванът с осигуровките
// статус на декларацията за ВСЕКИ месец, в който са дните на реда (декември не покрива януари)
function rowCheck(ch: Record<string, 'ok' | 'issue' | 'none'>, r: { staffId: string; days: { iso: string }[] }): 'ok' | 'issue' | 'none' {
  const months = Array.from(new Set(r.days.map(d => d.iso.slice(0, 7))))
  if (!months.length) return 'none'
  const st = months.map(m => ch[`${r.staffId}|${m}`] || 'none')
  return st.includes('issue') ? 'issue' : st.every(x => x === 'ok') ? 'ok' : 'none'
}

export default function MonExportClient({ rate, cap, pct }: { rate: number; cap: number; pct: number }) {
  const { toast } = useToast()
  const SM = schoolMonths()
  const now = new Date()
  const curIdx = Math.max(0, SM.findIndex(x => x.m === (now.getMonth() + 1)))
  const [fromIdx, setFromIdx] = useState(curIdx)
  const [toIdx, setToIdx] = useState(curIdx)
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [checks, setChecks] = useState<Record<string, 'ok' | 'issue' | 'none'>>({})
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [st, setSt] = useState<MonNpState | null>(null)
  const [lim, setLim] = useState(''); const [pFrom, setPFrom] = useState(''); const [pTo, setPTo] = useState('')
  const [editLim, setEditLim] = useState(false)

  async function loadState() {
    const s: any = await getMonNpState()
    if (s.error) { toast(s.error, 'error'); return }
    setSt(s); setLim(s.limit != null ? String(s.limit).replace('.', ',') : ''); setPFrom(s.from || ''); setPTo(s.to || '')
  }
  useEffect(() => { loadState() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const cost = (r: Row) => r2(r.amount + r.insurance)
  const free = st?.limit != null ? r2(st.limit - st.used) : null
  const selTotal = useMemo(() => r2((rows || []).filter(r => sel.has(r.key)).reduce((a, r) => a + cost(r), 0)), [rows, sel])
  const selHours = useMemo(() => (rows || []).filter(r => sel.has(r.key)).reduce((a, r) => a + r.hoursTaken, 0), [rows, sel])

  async function load() {
    setBusy(true); setRows(null); setSel(new Set())
    const first = mFirst(SM[fromIdx].m, SM[fromIdx].y), last = mLast(SM[toIdx].m, SM[toIdx].y)
    const res: any = await getMonExport(first, last)
    if (res.error) { toast(res.error, 'error'); setBusy(false); setRows([]); return }
    const list = (res.data.rows as Row[]).sort((a, b) => (a.docDate || '').localeCompare(b.docDate || '') || a.name.localeCompare(b.name, 'bg'))
    const ch = await getNpCheckStatus(first, last, Array.from(new Set(list.map(r => r.staffId))))
    setChecks(ch); setRows(list)
    // по подразбиране: проверените без корекции, по ред на заповедите, докато се побират в лимита
    const pick = new Set<string>()
    let left = free ?? Number.POSITIVE_INFINITY
    list.forEach(r => {
      if (r.hoursTaken <= 0 || r.corrected || r.noOrder || rowCheck(ch, r) !== 'ok') return
      const c = cost(r)
      if (c <= left) { pick.add(r.key); left -= c }
    })
    setSel(pick)
    setBusy(false)
  }

  function genFile() {
    const chosen = (rows || []).filter(r => sel.has(r.key) && r.hoursTaken > 0)
    if (!chosen.length) { toast('Няма избрани записи', 'error'); return }
    try { generateMonImport(chosen); toast(`Файлът е готов (${chosen.length} реда). След като го качите в МОН, натиснете „Отбележи като подадени“.`) }
    catch { toast('Грешка при генериране', 'error') }
  }
  async function markDone() {
    const chosen = (rows || []).filter(r => sel.has(r.key) && r.hoursTaken > 0)
    if (!chosen.length) { toast('Няма избрани записи', 'error'); return }
    const over = free != null && selTotal > free ? r2(selTotal - free) : 0
    if (!await confirmDialog(`Отбележи ${chosen.length} записа (${selHours} ч., ${eurStr(selTotal)} €) като подадени в МОН?\nТе няма да се предлагат отново и се броят в лимита.` +
      (over > 0 ? `\n\nВНИМАНИЕ: това е с ${eurStr(over)} € НАД лимита.` : ''))) return
    const r: any = await markMonSubmitted(chosen.map(x => ({ subId: x.subId, staffId: x.staffId, days: x.days })))
    if (r.error) { toast(r.error, 'error'); return }
    toast('Отбелязани като подадени в МОН')
    await loadState(); await load()
  }
  async function undo(at: string) {
    if (!await confirmDialog('Отмени това подаване? Дните пак ще се предлагат за МОН и ще излязат от лимита.')) return
    const r: any = await undoMonBatch(at)
    if (r.error) { toast(r.error, 'error'); return }
    toast('Подаването е отменено'); await loadState(); if (rows) await load()
  }
  async function saveLimit() {
    const v = lim.trim() ? Number(lim.replace(/\s/g, '').replace(',', '.')) : null
    const r: any = await saveMonNpSettings({ limit: v, from: pFrom || null, to: pTo || null })
    if (r.error) { toast(r.error, 'error'); return }
    toast('Лимитът е записан'); setEditLim(false); loadState()
  }
  const toggle = (k: string) => setSel(p => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n })

  const inp = 'px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-slate-400'
  const after = free !== null ? r2(free - selTotal) : null
  return (
    <div className="space-y-4">
      {/* Лимит за периода на подаване */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
        {st && !st.ready ? (
          <p className="text-sm text-amber-800">Лимитът и подадените записи още не се пазят — пуснете SQL файла 2026-12-11_mon_np_limit.sql.</p>
        ) : !editLim ? (
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <div className="text-xs text-slate-500">Лимит по НП{st?.from ? ` за ${dmy(st.from)} – ${dmy(st.to)}` : ''}</div>
              <div className="text-lg font-semibold tabular-nums text-slate-800">{st?.limit != null ? `${eurStr(st.limit)} €` : '—'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Подадено в МОН</div>
              <div className="text-lg font-semibold tabular-nums text-slate-800">{eurStr(st?.used || 0)} €</div>
            </div>
            {free !== null && <div>
              <div className="text-xs text-slate-500">Остават</div>
              <div className={`text-lg font-semibold tabular-nums ${free < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{eurStr(free)} €</div>
            </div>}
            <button type="button" onClick={() => setEditLim(true)} className="ml-auto text-xs text-slate-500 hover:text-[#0f2240] underline">промени лимита</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <label className="block"><span className="block text-xs text-slate-500 mb-1">Лимит (€, с осигуровките)</span>
              <input value={lim} onChange={e => setLim(e.target.value)} placeholder="напр. 3500" className={`${inp} w-36`} /></label>
            <label className="block"><span className="block text-xs text-slate-500 mb-1">Период от</span>
              <input type="date" value={pFrom} onChange={e => setPFrom(e.target.value)} className={inp} /></label>
            <label className="block"><span className="block text-xs text-slate-500 mb-1">до</span>
              <input type="date" value={pTo} onChange={e => setPTo(e.target.value)} className={inp} /></label>
            <button type="button" onClick={saveLimit} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium text-white bg-[#0f2240]"><Save size={14} /> Запази</button>
            <button type="button" onClick={() => setEditLim(false)} className="px-3 py-2 rounded-xl text-sm text-slate-600 bg-slate-100">Отказ</button>
            <p className="w-full text-[11px] text-slate-400">0,2% от бюджета за заплати и осигуровки — по условията на програмата за годината. Може да се смени по всяко време.</p>
          </div>
        )}
        {st?.batches?.length ? (
          <div className="pt-2 border-t border-slate-100 space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Подавания</div>
            {st.batches.map(b => (
              <div key={b.at} className="flex items-center gap-3 text-[13px] text-slate-600">
                <span className="tabular-nums">{new Date(b.at).toLocaleDateString('bg-BG')}</span>
                <span className="tabular-nums">{eurStr(b.total)} €</span>
                <button type="button" onClick={() => undo(b.at)} className="ml-auto inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-600"><Undo2 size={12} /> отмени</button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Период и зареждане */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs text-slate-500 mb-1">От месец</label>
            <select value={fromIdx} onChange={e => { const i = Number(e.target.value); setFromIdx(i); if (i > toIdx) setToIdx(i) }} className={`${inp} cursor-pointer`}>
              {SM.map((x, i) => <option key={i} value={i}>{x.label} г.</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">До месец</label>
            <select value={toIdx} onChange={e => setToIdx(Number(e.target.value))} className={`${inp} cursor-pointer`}>
              {SM.map((x, i) => <option key={i} value={i} disabled={i < fromIdx}>{x.label} г.</option>)}
            </select>
          </div>
          <button onClick={load} disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border-2 border-[#0f2240] text-[#0f2240] bg-white hover:bg-[#0f2240] hover:text-white disabled:opacity-60">
            {busy && <Loader2 size={15} className="animate-spin" />} Покажи записите по НП
          </button>
          <div className="text-[11px] text-slate-400 basis-full">
            Ставка във файла {eurStr(rate)} € / час + {eurStr(pct)}% осигуровки = {eurStr(rate * (1 + pct / 100))} € ≤ {eurStr(cap)} € (таванът на програмата). Ставките — в „Проверка лекторски“ → Ставки.
          </div>
        </div>

        {rows && rows.length > 0 && (
          <>
            <div className="overflow-x-auto -mx-1">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="w-8 py-2" />
                    <th className="text-left py-2 font-medium">Колега</th>
                    <th className="text-left py-2 font-medium">Заповед</th>
                    <th className="text-left py-2 font-medium">чл.</th>
                    <th className="text-right py-2 font-medium">Часове</th>
                    <th className="text-right py-2 font-medium">€ с осиг.</th>
                    <th className="text-left py-2 pl-3 font-medium">Декларация</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => {
                    const done = r.hoursTaken <= 0
                    const ch = rowCheck(checks, r)
                    return (
                      <tr key={r.key} className={`border-b border-slate-100 ${done ? 'opacity-50' : ''}`}>
                        <td className="py-2 text-center">
                          {done ? <Check size={14} className="inline text-emerald-600" /> : r.noOrder ? <span title="Няма заповед — в МОН се подава само по заповед" className="text-[11px] text-slate-400">—</span> :
                            <input type="checkbox" checked={sel.has(r.key)} onChange={() => toggle(r.key)} className="rounded cursor-pointer" />}
                        </td>
                        <td className="py-2 text-slate-800">{r.name}</td>
                        <td className="py-2 text-slate-600 tabular-nums">{r.noOrder ? <span className="text-amber-700">без заповед</span> : <>№ {r.docNumber}{r.docDate ? ` / ${dmy(r.docDate)}` : ''}</>}</td>
                        <td className="py-2 text-slate-600">{r.kt}</td>
                        <td className="py-2 text-right tabular-nums">{done ? `подадени ${r.already}` : r.hoursTaken}{!done && r.already > 0 && <span className="text-[11px] text-slate-400"> (+{r.already} подадени)</span>}</td>
                        <td className="py-2 text-right tabular-nums">{done ? '—' : eurStr(cost(r))}</td>
                        <td className="py-2 pl-3 text-[12px]">
                          {ch === 'ok' ? <span className="text-emerald-700">получена</span> : ch === 'issue' ? <span className="text-pink-700">несъответствие</span> : <span className="text-slate-400">не е получена</span>}
                          {r.corrected && <span className="text-amber-700"> · с корекции</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="text-sm text-slate-700 tabular-nums">
                Избрани: <b className="font-medium">{selHours} ч. · {eurStr(selTotal)} €</b>
                {after !== null && <span className={after < 0 ? 'text-rose-600' : 'text-slate-500'}> · след тях остават {eurStr(after)} €{after < 0 ? ' — над лимита!' : ''}</span>}
              </div>
              <div className="ml-auto flex gap-2">
                <button onClick={genFile} disabled={!sel.size}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-white text-sm font-medium hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: '#059669' }}>
                  <FileSpreadsheet size={16} /> Генерирай МОН файл
                </button>
                <button onClick={markDone} disabled={!sel.size || (st ? !st.ready : true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border border-slate-300 text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50">
                  <Check size={16} /> Отбележи като подадени
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              По подразбиране са отметнати записите с получена декларация и без корекции, по реда на заповедите, докато се побират в лимита. Неотметнатите просто не се подават в МОН — изплащането на лекторските не се променя.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
