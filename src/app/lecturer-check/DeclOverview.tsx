'use client'
// „Отчитане лекторски“ → „Декларации“: обратната връзка за периода — кой има лекторски, кой е генерирал
// декларациите си (кога, с колко часа), чия хартия е получена / проверена / изплатена.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, Copy, AlertTriangle, CheckCircle2, Clock, FileDown, Inbox, Banknote } from 'lucide-react'
import { useToast } from '@/components/ui/Toast'
import { SkeletonRows } from '@/components/ui/Skeleton'
import { sofiaTodayIso as todayIso } from '@/lib/declaration-periods'
import { smartMatch } from '@/lib/search'
import type { DeclPeriod } from '@/lib/declaration-periods'
import { getDeclOverview, type DeclOverviewRow, type DeclKindKey, type DeclState } from './actions'

type Filter = 'all' | 'nogen' | 'stale' | 'nopaper' | 'paper' | 'ok'
const KIND: Record<DeclKindKey, string> = { np: 'НП', budget: 'Бюджет', over: 'Над норматив', ifo: 'ИФО', workshop: 'Работилници' }
const KIND_TAB: Record<DeclKindKey, 'sub' | 'over' | 'ws'> = { np: 'sub', budget: 'sub', over: 'over', ifo: 'over', workshop: 'ws' }
const ST: Record<DeclState, { label: string; cls: string }> = {
  none:     { label: 'няма хартия',    cls: 'bg-white text-slate-600 border-slate-200' },
  received: { label: 'получена',       cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  issue:    { label: 'несъответствие', cls: 'bg-pink-50 text-pink-700 border-pink-200' },
  ok:       { label: 'проверена',      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  paid:     { label: 'изплатена',      cls: 'bg-slate-100 text-slate-500 border-slate-200' },
}
const RANK: Record<DeclState, number> = { none: 0, received: 1, issue: 1, ok: 2, paid: 3 }
const h = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
const dm = (iso: string) => iso.slice(0, 10).split('-').reverse().slice(0, 2).join('.')
const when = (ts: string) => new Intl.DateTimeFormat('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ts)).replace(',', '')

/** Остаряла декларация: часовете в системата сега ≠ генерираните (напр. Ванина е добавила заместване след това) */
const staleOf = (r: DeclOverviewRow): string[] => {
  if (!r.gen) return []
  const g = r.genKinds, out: string[] = []
  const eq = (a: number, b: number) => Math.abs(a - b) < 0.01
  if (g.overAll !== undefined) {
    const now = (r.hours.over || 0) + (r.hours.ifo || 0)
    if (!eq(now, g.overAll)) out.push(`над норматив ${h(g.overAll)} → ${h(now)}`)
  }
  ;(['np', 'budget', 'over', 'ifo', 'workshop'] as DeclKindKey[]).forEach(k => {
    if (g.overAll !== undefined && (k === 'over' || k === 'ifo')) return
    const now = r.hours[k] || 0, was = g[k]
    if (was === undefined) { if (now > 0) out.push(`${KIND[k]}: ново ${h(now)} ч.`) }
    else if (!eq(now, was)) out.push(`${KIND[k]} ${h(was)} → ${h(now)}`)
  })
  return out
}

/** най-слабото състояние на хартията от видовете с часове */
const paperOf = (r: DeclOverviewRow): DeclState => {
  const ks = Object.keys(r.hours) as DeclKindKey[]
  if (!ks.length) return 'none'
  return ks.map(k => r.state[k] || 'none').reduce((a, s) => RANK[s] < RANK[a] ? s : a, 'paid' as DeclState)
}

export default function DeclOverview({ period, onOpen }: { period: DeclPeriod; onOpen: (tab: 'sub' | 'over' | 'ws', name: string) => void }) {
  const { toast } = useToast()
  const [rows, setRows] = useState<DeclOverviewRow[] | null>(null)
  const [logReady, setLogReady] = useState(true)
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setRows(null); setErr('')
    const r = await getDeclOverview(period.from, period.to)
    if (r.error) { setErr(r.error); setRows([]); return }
    setRows(r.rows || []); setLogReady(r.logReady !== false)
  }, [period.from, period.to])
  useEffect(() => { load() }, [load])

  const all = rows || []
  const match = (r: DeclOverviewRow, f: Filter) => {
    const p = paperOf(r)
    if (f === 'nogen') return !r.gen
    if (f === 'stale') return staleOf(r).length > 0
    if (f === 'nopaper') return !!r.gen && p === 'none'
    if (f === 'paper') return p !== 'none'
    if (f === 'ok') return p === 'ok' || p === 'paid'
    return true
  }
  const count = (f: Filter) => all.filter(r => match(r, f)).length
  const visible = useMemo(() => all.filter(r => match(r, filter) && (!search.trim() || smartMatch(r.name + ' ' + r.position, search))), [all, filter, search]) // eslint-disable-line react-hooks/exhaustive-deps

  const stats = {
    total: all.length,
    gen: all.filter(r => r.gen).length,
    paper: all.filter(r => paperOf(r) !== 'none').length,
    ok: all.filter(r => ['ok', 'paid'].includes(paperOf(r))).length,
    paid: all.filter(r => paperOf(r) === 'paid').length,
  }
  const genWin = period.genOpen ? `сега: ${dm(period.opensOn)} – ${dm(period.closesOn)}` : period.open ? `мина (${dm(period.opensOn)} – ${dm(period.closesOn)})` : `от ${dm(period.opensOn)} до ${dm(period.closesOn)}`

  async function copyNames() {
    const list = visible.map(r => r.name)
    if (!list.length) return
    try { await navigator.clipboard.writeText(list.join('\n')); toast(`Копирани ${list.length} имена`) }
    catch { toast('Не се копира — браузърът не позволи', 'error') }
  }

  const stat = (icon: React.ReactNode, label: string, n: number, of?: number, tone = 'text-slate-800') => (
    <div className="flex-1 min-w-[130px] bg-white rounded-2xl border border-slate-100 shadow-sm px-4 py-3">
      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">{icon}{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{n}{of !== undefined && <span className="text-sm font-normal text-slate-400"> / {of}</span>}</div>
    </div>
  )
  const pill = (k: Filter, label: string) => (
    <button key={k} onClick={() => setFilter(k)}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition ${filter === k ? 'bg-white shadow-sm border border-slate-200 text-[#0f2240] font-medium' : 'text-slate-500 hover:text-slate-700'}`}>
      {label} <span className="px-1.5 rounded-full text-[10px] bg-slate-100 text-slate-500">{count(k)}</span>
    </button>
  )

  return (
    <div className="space-y-4">
      {!logReady && (
        <div className="flex items-start gap-2 px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-800">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" /> Дневникът на генерираните декларации още не е включен — пуснете SQL файла 2026-12-10_lecturer_decl_log.sql. Дотогава се виждат само подадените над норматив.
        </div>
      )}
      <div className="flex flex-wrap gap-2 anim-list">
        {stat(<Clock size={12} />, 'С лекторски', stats.total)}
        {stat(<FileDown size={12} />, 'Генерирали', stats.gen, stats.total, stats.gen < stats.total ? 'text-amber-700' : 'text-emerald-700')}
        {stat(<Inbox size={12} />, 'Хартия при нас', stats.paper, stats.total)}
        {stat(<CheckCircle2 size={12} />, 'Проверени', stats.ok, stats.total)}
        {stat(<Banknote size={12} />, 'Изплатени', stats.paid, stats.total)}
      </div>
      <div className="text-xs text-slate-500 font-light px-1">Генериране от колегите — {genWin}. Броят се всички видове: заместване (НП и бюджет), над норматив, ИФО, работилници; и отпечатаните от деловодството „вместо колегата“.</div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap p-0.5 rounded-xl bg-slate-50 border border-slate-100">
          {pill('all', 'Всички')}{pill('nogen', 'Не са генерирали')}{count('stale') > 0 && pill('stale', 'Остарели')}{pill('nopaper', 'Генерирали — без хартия')}{pill('paper', 'Хартията е при нас')}{pill('ok', 'Проверени')}
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Търси служител…"
            className="pl-8 pr-3 py-1.5 w-52 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-100" />
        </div>
        <button onClick={copyNames} disabled={!visible.length} title="Имената по текущия филтър — напр. за съобщение във Viber"
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-40">
          <Copy size={14} /> Копирай имената
        </button>
      </div>

      {err && <div className="px-4 py-3 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-700">{err}</div>}
      {!rows ? (
        <SkeletonRows n={6} />
      ) : visible.length === 0 ? (
        <div className="text-sm text-slate-400 font-light py-10 text-center">{all.length ? 'Няма служители по този филтър.' : 'Никой няма лекторски часове за този период.'}</div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-100 overflow-hidden anim-list">
          {visible.map((r, i) => (
            <div key={r.staffId} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${i % 2 ? 'bg-slate-50/40' : ''}`}>
              <div className="min-w-[180px] flex-1">
                <div className="text-sm text-slate-800">{r.name}</div>
                <div className="text-[11px] text-slate-400 font-light">{r.position}</div>
                {r.clashes > 0 && <div className={`text-[11px] inline-flex items-center gap-1 ${period.closesOn < todayIso() ? 'text-slate-400' : 'text-rose-700'}`}><AlertTriangle size={11} /> застъпване: {r.clashes} ч.</div>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(KIND) as DeclKindKey[]).filter(k => r.hours[k]).map(k => {
                  const s = r.state[k] || 'none'
                  return (
                    <button key={k} onClick={() => onOpen(KIND_TAB[k], r.name)} title={`${KIND[k]}: ${ST[s].label} — отвори`}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] hover:shadow-sm ${ST[s].cls}`}>
                      {KIND[k]} <b className="font-semibold tabular-nums">{h(r.hours[k]!)}</b> ч.
                      {s !== 'none' && <span className="opacity-70">· {ST[s].label}</span>}
                    </button>
                  )
                })}
              </div>
              <div className="w-full sm:w-[260px] text-right text-xs">
                {r.gen ? (
                  <span className="text-emerald-700" title={Object.entries(r.gen.hours).map(([k, v]) => `${KIND[k as DeclKindKey] || (k === 'ifo' ? 'ИФО' : k)} ${h(v)}`).join(' · ')}>
                    <CheckCircle2 size={12} className="inline -mt-0.5 mr-1" />
                    {r.gen.by ? `${r.gen.by} отпечата` : 'генерирал'} {when(r.gen.at)} · {h(r.gen.total)} ч.{r.genCount > 1 && <span className="text-slate-400"> ({r.genCount}×)</span>}
                  </span>
                ) : null}
                {r.gen && staleOf(r).length > 0 && (
                  <div className="text-amber-700 mt-0.5" title="Системата показва друго след генерирането — декларацията трябва да се изтегли пак">
                    <AlertTriangle size={11} className="inline -mt-0.5 mr-1" />остаряла: {staleOf(r).join(' · ')}
                  </div>
                )}
                {r.gen ? null : (
                  <span className={period.open && !period.genOpen ? 'text-rose-600' : 'text-amber-700'}>не е генерирал</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
