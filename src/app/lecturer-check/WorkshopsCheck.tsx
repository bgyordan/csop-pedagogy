'use client'
// „Отчитане лекторски“ → таб „Работилници“ („Работилници за родители“):
// горе — заповедта, ставката и водещите за годината; отдолу — водещите с работилниците за месеца,
// отметките по хартиената декларация (получена → проверена / несъответствие → изплатена) и заповедта за изплащане.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, FileDown, Check, X, Inbox, Banknote, RotateCcw, AlertTriangle, Settings2, Search, Printer, ChevronDown } from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { PersonPicker } from '../orders/generator/parts'
import { searchSubstitutionOrders, type RegistryOrder } from '../substitutions/actions'
import { workshopHours, hoursText, eurText, sumOf, dmy } from '@/lib/parent-workshops'
import { setCheck } from './actions'
import { logDeclGenerated } from '@/lib/decl-log-actions'
import { getWorkshopsMonth, saveWorkshopSetup, type WsSetup, type WsLeaderRow, type WsCheck } from './workshop-actions'
import { inst } from '@/lib/institution'

type Month = { from: string; to: string; label: string }
type StateKey = 'current' | 'empty' | 'waiting' | 'received' | 'ok' | 'issue' | 'changed' | 'paid'
const STATE: Record<StateKey, { label: string; cls: string }> = {
  current:  { label: 'текущ месец',               cls: 'bg-slate-50 text-slate-400 border-slate-200' },
  empty:    { label: 'няма работилници',          cls: 'bg-white text-slate-300 border-slate-100' },
  waiting:  { label: 'очаква се',                 cls: 'bg-white text-slate-500 border-slate-200' },
  received: { label: 'получена',                  cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  ok:       { label: 'проверена',                 cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  issue:    { label: 'несъответствие',            cls: 'bg-pink-50 text-pink-700 border-pink-200' },
  changed:  { label: 'променено след проверката', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  paid:     { label: 'изплатена',                 cls: 'bg-slate-100 text-slate-500 border-slate-200' },
}

const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември']
/** Календарните месеци в периода (общият период септември – октомври → два месеца): работилниците се отчитат по месеци */
function calMonths(from: string, to: string): Month[] {
  const out: Month[] = []
  let [y, m] = from.split('-').map(Number)
  while (`${y}-${String(m).padStart(2, '0')}-01` <= to) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    out.push({ from: `${y}-${String(m).padStart(2, '0')}-01`, to: `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`, label: `${MONTHS[m - 1]} ${y}` })
    if (++m > 12) { m = 1; y++ }
  }
  return out
}

export default function WorkshopsCheck({ period, today }: { period: Month; today: string }) {
  const subs = useMemo(() => calMonths(period.from, period.to), [period.from, period.to])
  const [subKey, setSubKey] = useState(subs[subs.length - 1].from)
  useEffect(() => { setSubKey(subs[subs.length - 1].from) }, [subs])
  const month = subs.find(x => x.from === subKey) || subs[subs.length - 1]
  return (
    <div className="space-y-4">
      {subs.length > 1 && (
        <div className="flex gap-1 p-1 rounded-xl bg-slate-100 w-fit">
          {subs.map(x => (
            <button key={x.from} onClick={() => setSubKey(x.from)}
              className={`px-4 py-1.5 rounded-lg text-xs transition ${x.from === month.from ? 'bg-white shadow-sm text-[#0f2240] font-medium' : 'text-slate-500 hover:text-slate-700'}`}>{x.label}</button>
          ))}
        </div>
      )}
      <WorkshopsMonth key={month.from} month={month} today={today} />
    </div>
  )
}

function WorkshopsMonth({ month, today }: { month: Month; today: string }) {
  const { toast } = useToast()
  const [data, setData] = useState<{ setup: WsSetup; rows: WsLeaderRow[]; checks: WsCheck[]; staff: { id: string; name: string; position: string }[] } | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [setupOpen, setSetupOpen] = useState(false)

  const load = useCallback(async () => {
    setData(null); setError(''); setOpen(null)
    const res = await getWorkshopsMonth(month.from, month.to)
    if (res.error) { setError(res.error); return }
    setData({ setup: res.setup!, rows: res.rows!, checks: res.checks!, staff: res.staff! })
    if (!res.setup!.leaderIds.length || !res.setup!.orderId) setSetupOpen(true)
  }, [month.from, month.to])
  useEffect(() => { load() }, [load])

  const rate = data?.setup.rate || 0
  const hoursOf = (r: WsLeaderRow) => Math.round(r.items.reduce((a, w) => a + workshopHours(w.timeFrom, w.timeTo), 0) * 100) / 100
  const checkOf = (id: string) => data?.checks.find(c => c.staffId === id)
  const stateOf = (r: WsLeaderRow): StateKey => {
    const c = checkOf(r.staffId), h = hoursOf(r)
    if (c?.paidAt) return 'paid'
    if (c?.status === 'ok') return c.hoursAtCheck !== null && c.hoursAtCheck !== h ? 'changed' : 'ok'
    if (c?.status === 'issue') return 'issue'
    if (c?.receivedAt) return 'received'
    if (!r.items.length) return 'empty'
    return today <= month.to ? 'current' : 'waiting'
  }

  async function act(r: WsLeaderRow, action: 'received' | 'ok' | 'issue' | 'paid' | 'unpaid' | 'reset') {
    if (action === 'issue' && !note.trim()) { toast('Напиши какво не съвпада', 'error'); return }
    if (action === 'reset' && !await confirmDialog('Да се изчистят всички отметки по тази декларация?')) return
    setBusy(r.staffId)
    const h = hoursOf(r)
    const res: any = await setCheck({ staffId: r.staffId, kind: 'workshop', from: month.from, to: month.to, action, note, hours: h })
    setBusy('')
    if (res?.error) { toast(/check constraint|lecturer_checks_kind/.test(res.error) ? 'Пуснете SQL файла 2026-12-07_parent_workshops.sql' : res.error, 'error'); return }
    const now = new Date().toISOString()
    setData(d => {
      if (!d) return d
      const rest = d.checks.filter(c => c.staffId !== r.staffId)
      if (action === 'reset') return { ...d, checks: rest }
      const cur = d.checks.find(c => c.staffId === r.staffId) || { staffId: r.staffId, receivedAt: null, status: null, note: null, hoursAtCheck: null, paidAt: null }
      const next: WsCheck = { ...cur, receivedAt: cur.receivedAt || now }
      if (action === 'ok' || action === 'issue') Object.assign(next, { status: action, note: action === 'issue' ? note.trim() : null, hoursAtCheck: h })
      if (action === 'paid') next.paidAt = now
      if (action === 'unpaid') next.paidAt = null
      return { ...d, checks: [...rest, next] }
    })
  }

  async function decl(list: WsLeaderRow[]) {
    const withItems = list.filter(r => r.items.length)
    if (!withItems.length) { toast('Няма записани работилници', 'error'); return }
    setBusy(list.length === 1 ? `d${list[0].staffId}` : 'all')
    try {
      const { generateWorkshopDeclarations } = await import('@/lib/docx-workshops')
      await generateWorkshopDeclarations(withItems.map(r => ({ name: r.name, position: r.position, monthLabel: month.label, orderRef: data!.setup.orderRef, rate, items: r.items })), list.length === 1 ? '_ПРЕГЛЕД' : '')
      // „за всички“ = за печат и подпис (не преглед) → в дневника, като генерирана от деловодството
      if (list.length > 1) withItems.forEach(r => logDeclGenerated({ staffId: r.staffId, from: month.from, to: month.to, hours: { workshop: r.items.reduce((a, w) => a + workshopHours(w.timeFrom, w.timeTo), 0) } }).catch(() => {}))
      if (!data!.setup.orderId) toast('Заповедта не е вързана — в декларацията е „Заповед № …“', 'error')
    } catch { toast('Грешка при генериране', 'error') }
    setBusy('')
  }

  async function payment() {
    if (!data) return
    const okRows = data.rows.filter(r => ['ok', 'paid'].includes(stateOf(r)) && r.items.length)
    if (!okRows.length) { toast('Няма проверени декларации за заповед', 'error'); return }
    const notOk = data.rows.filter(r => r.items.length).length - okRows.length
    if (notOk > 0 && !await confirmDialog(`${notOk} водещи още нямат проверена декларация и няма да влязат в заповедта. Продължаваме ли?`)) return
    setBusy('pay')
    try {
      const { generateWorkshopPaymentOrder } = await import('@/lib/docx-workshops')
      await generateWorkshopPaymentOrder({ monthLabel: month.label, orgOrderRef: data.setup.orderRef, rate, director: inst().director, accountant: inst().accountant,
        rows: okRows.map(r => ({ name: r.name, position: r.position, hours: hoursOf(r) })) })
    } catch { toast('Грешка при генериране', 'error') }
    setBusy('')
  }

  if (error) return <div className="px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-800">{error}</div>
  if (!data) return <div className="flex items-center gap-2 text-sm text-slate-400 py-10 justify-center"><Loader2 size={16} className="animate-spin" /> Зареждане…</div>

  const totalH = Math.round(data.rows.reduce((a, r) => a + hoursOf(r), 0) * 100) / 100

  return (
    <div className="space-y-4">
      {/* заповед, ставка, водещи */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm">
        <button onClick={() => setSetupOpen(o => !o)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
          <Settings2 size={16} className="text-slate-400 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-sm text-slate-800">Заповед, ставка и водещи</div>
            <div className="text-[12px] text-slate-500 font-light truncate">
              {data.setup.orderId ? data.setup.orderRef : <span className="text-amber-700">няма вързана заповед</span>}
              {' · '}{eurText(rate)} € / астр. час · {data.setup.leaderIds.length} водещи
            </div>
          </div>
          <ChevronDown size={16} className={`text-slate-400 transition ${setupOpen ? 'rotate-180' : ''}`} />
        </button>
        {setupOpen && <SetupForm setup={data.setup} staff={data.staff} onSaved={() => { setSetupOpen(false); load() }} />}
      </div>

      {/* лента */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm text-slate-500 font-light">
          {data.rows.filter(r => r.items.length).length} водещи с работилници · {hoursText(totalH)} астр. ч. · {eurText(sumOf(totalH, rate))} €
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => decl(data.rows)} disabled={busy === 'all'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {busy === 'all' ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />} Декларации за печат
          </button>
          <button onClick={payment} disabled={busy === 'pay'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-sm text-teal-800 hover:bg-teal-100 disabled:opacity-50">
            {busy === 'pay' ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />} Заповед за изплащане
          </button>
        </div>
      </div>

      {/* водещите */}
      {data.rows.length === 0 ? (
        <div className="text-sm text-slate-400 font-light py-10 text-center">Още няма определени водещи — отвори „Заповед, ставка и водещи“.</div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-100 overflow-hidden">
          {data.rows.map((r, i) => {
            const st = stateOf(r), h = hoursOf(r), c = checkOf(r.staffId), isOpen = open === r.staffId
            return (
              <Fragment key={r.staffId}>
                <div className={`flex flex-wrap items-center gap-3 px-4 py-3 ${i % 2 ? 'bg-slate-50/40' : ''}`}>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-slate-800 truncate">{r.name}</div>
                    <div className="text-[11px] text-slate-400 font-light truncate">{r.position}</div>
                  </div>
                  <button onClick={() => { setOpen(isOpen ? null : r.staffId); setNote(c?.note || '') }} disabled={!r.items.length}
                    className="text-right px-2 py-1 rounded-lg hover:bg-slate-100 disabled:hover:bg-transparent">
                    <div className="text-sm text-slate-700 tabular-nums">{r.items.length} · {hoursText(h)} ч.</div>
                    <div className="text-[11px] text-slate-400 font-light tabular-nums">{eurText(sumOf(h, rate))} €</div>
                  </button>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full border whitespace-nowrap ${STATE[st].cls}`}>{STATE[st].label}</span>
                </div>
                {isOpen && (
                  <div className="px-4 py-3 bg-slate-50/70 space-y-3">
                    <table className="w-full text-[13px]">
                      <thead><tr className="text-[11px] text-slate-400 font-light text-left">
                        <th className="py-1 font-normal w-28">Дата / час</th><th className="py-1 font-normal">Тема</th><th className="py-1 font-normal text-right w-20">Астр. ч.</th><th className="py-1 font-normal text-right w-20">Родители</th>
                      </tr></thead>
                      <tbody>{r.items.map(w => (
                        <tr key={w.id} className="border-t border-slate-100">
                          <td className="py-1.5 text-slate-700 tabular-nums">{dmy(w.date).slice(0, 5)} <span className="text-slate-400 font-light">{w.timeFrom}–{w.timeTo}</span></td>
                          <td className="py-1.5 text-slate-700">{w.topic}</td>
                          <td className="py-1.5 text-right tabular-nums">{hoursText(workshopHours(w.timeFrom, w.timeTo))}</td>
                          <td className="py-1.5 text-right tabular-nums text-slate-500">{w.parents}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                    {st === 'changed' && <div className="flex items-center gap-1.5 text-[12px] text-amber-700"><AlertTriangle size={13} /> При проверката бяха {hoursText(c?.hoursAtCheck || 0)} ч., сега са {hoursText(h)} ч.</div>}
                    <input value={note} onChange={e => setNote(e.target.value)} placeholder="Бележка при несъответствие…"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-100" />
                    <div className="flex flex-wrap gap-1.5">
                      <Btn onClick={() => decl([r])} busy={busy === `d${r.staffId}`} icon={<FileDown size={13} />}>Декларация</Btn>
                      {!c?.receivedAt && <Btn onClick={() => act(r, 'received')} busy={busy === r.staffId} icon={<Inbox size={13} />}>Получена</Btn>}
                      <Btn onClick={() => act(r, 'ok')} busy={busy === r.staffId} icon={<Check size={13} />} tone="ok">ОК</Btn>
                      <Btn onClick={() => act(r, 'issue')} busy={busy === r.staffId} icon={<X size={13} />} tone="bad">Несъответствие</Btn>
                      {c?.status === 'ok' && !c.paidAt && <Btn onClick={() => act(r, 'paid')} busy={busy === r.staffId} icon={<Banknote size={13} />}>Изплатена</Btn>}
                      {c?.paidAt && <Btn onClick={() => act(r, 'unpaid')} busy={busy === r.staffId} icon={<Banknote size={13} />}>Не е изплатена</Btn>}
                      {c && <Btn onClick={() => act(r, 'reset')} busy={busy === r.staffId} icon={<RotateCcw size={13} />}>Изчисти</Btn>}
                    </div>
                    {c?.status === 'issue' && c.note && <div className="text-[12px] text-pink-700">Несъответствие: {c.note}</div>}
                  </div>
                )}
              </Fragment>
            )
          })}
        </div>
      )}
      <p className="text-[12px] text-slate-400 font-light">Водещите записват работилниците си сами („Работилници за родители“ в менюто). След проверката (ОК) месецът им се заключва.</p>
    </div>
  )
}

function Btn({ children, onClick, busy, icon, tone }: { children: React.ReactNode; onClick: () => void; busy?: boolean; icon: React.ReactNode; tone?: 'ok' | 'bad' }) {
  const cls = tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
    : tone === 'bad' ? 'border-pink-200 bg-pink-50 text-pink-700 hover:bg-pink-100'
    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
  return <button onClick={onClick} disabled={busy} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs disabled:opacity-50 ${cls}`}>{busy ? <Loader2 size={13} className="animate-spin" /> : icon}{children}</button>
}

function SetupForm({ setup, staff, onSaved }: { setup: WsSetup; staff: { id: string; name: string; position: string }[]; onSaved: () => void }) {
  const { toast } = useToast()
  const [order, setOrder] = useState<RegistryOrder | null>(setup.orderId ? { id: setup.orderId, number: setup.orderNumber, date: '', title: setup.orderTitle } : null)
  const [q, setQ] = useState('работилници')
  const [found, setFound] = useState<RegistryOrder[]>([])
  const [rate, setRate] = useState(String(setup.rate).replace('.', ','))
  const [leaders, setLeaders] = useState<string[]>(setup.leaderIds)
  const [saving, setSaving] = useState(false)
  const opts = useMemo(() => staff.map(s => ({ id: s.id, name: s.name, sub: s.position })), [staff])

  useEffect(() => {
    const h = setTimeout(async () => { const r = await searchSubstitutionOrders(q); setFound(r.list || []) }, 300)
    return () => clearTimeout(h)
  }, [q])

  async function save() {
    setSaving(true)
    const res: any = await saveWorkshopSetup({ orderId: order?.id || null, rate: Number(rate.replace(',', '.')), leaderIds: leaders })
    setSaving(false)
    if (res?.error) { toast(res.error, 'error'); return }
    toast('Записано')
    onSaved()
  }

  return (
    <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-4">
      <div>
        <div className="text-[11px] text-slate-500 mb-1.5 mt-3">Заповед за организиране (от регистъра)</div>
        {order ? (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-900">
            <Check size={14} /> <span className="truncate">№ {order.number} · {order.title}</span>
            <button onClick={() => setOrder(null)} className="ml-auto text-[12px] underline text-emerald-800">смени</button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Търси по номер или заглавие…"
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-100" />
            </div>
            <div className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-slate-100 divide-y divide-slate-50">
              {found.length === 0 ? <div className="px-3 py-2 text-[12px] text-slate-400 font-light">Няма намерени заповеди</div>
                : found.map(o => (
                  <button key={o.id} onClick={() => setOrder(o)} className="w-full text-left px-3 py-2 hover:bg-slate-50">
                    <div className="text-sm text-slate-700 tabular-nums">№ {o.number}</div>
                    <div className="text-[11px] text-slate-400 font-light truncate">{o.title}</div>
                  </button>
                ))}
            </div>
            <div className="text-[11px] text-slate-400 font-light mt-1">Първо впишете заповедта в регистъра (може в резервиран номер), после я изберете тук.</div>
          </>
        )}
      </div>
      <div className="grid sm:grid-cols-[160px_1fr] gap-4">
        <label className="block">
          <span className="block text-[11px] text-slate-500 mb-1.5">Ставка, € / астр. час</span>
          <input value={rate} onChange={e => setRate(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" />
        </label>
        <div>
          <span className="block text-[11px] text-slate-500 mb-1.5">Водещи (по заповедта)</span>
          <PersonPicker options={opts} value={leaders} multi onChange={(v: any) => setLeaders(Array.isArray(v) ? v : v ? [v] : [])} placeholder="Търсене на служител…" />
        </div>
      </div>
      <div className="flex justify-end">
        <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-white bg-[#0f2240] hover:bg-[#1a3358] disabled:opacity-50">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Запази
        </button>
      </div>
    </div>
  )
}
