'use client'

// Списъкът с анкетите на новите деца:
//  • отгоре — колко са без анкета / в процес / завършени (натискат се като филтри) и търсене по име или паралелка;
//  • редовете — дете (възраст), паралелка, от кога е записано (и колко дни чака, ако анкетата не е завършена),
//    докъде е стигнала анкетата (лента + %), последна промяна и кой я пише;
//  • подредба: по състояние (първо без анкета, най-дълго чакащите горе), по дата на записване, по име, по паралелка.
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, ChevronRight, Check, CircleDashed, PenLine, Users } from 'lucide-react'
import { smartMatch } from '@/lib/search'

export type SurveyRow = {
  id: string; name: string; birth: string | null; className: string; enrolled: string | null
  status: 'empty' | 'in_progress' | 'completed'; progress: number; updated: string | null; by: string | null
}
type Filter = 'all' | 'open' | 'empty' | 'in_progress' | 'completed'
type Sort = 'status' | 'enrolled_new' | 'enrolled_old' | 'name' | 'class'

const fmt = (d: string) => d.slice(0, 10).split('-').reverse().join('.')
const daysSince = (d: string | null) => d ? Math.max(0, Math.floor((Date.now() - Date.parse(`${d.slice(0, 10)}T12:00:00Z`)) / 86400000)) : null
const ageOf = (b: string | null) => {
  if (!b) return ''
  const n = new Date(), d = new Date(b)
  let y = n.getFullYear() - d.getFullYear()
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) y--
  return y >= 0 ? `${y} г.` : ''
}
const waitLabel = (n: number) => n === 1 ? '1 ден' : n < 14 ? `${n} дни` : n < 60 ? `${Math.round(n / 7)} седм.` : `${Math.round(n / 30)} мес.`
const RANK = { empty: 0, in_progress: 1, completed: 2 } as const

const STATUS = {
  empty: { label: 'няма анкета', chip: 'bg-white text-slate-600 border-slate-300', icon: <CircleDashed size={15} />, dot: 'text-slate-400' },
  in_progress: { label: 'в процес', chip: 'bg-amber-50 text-amber-800 border-amber-200', icon: <PenLine size={14} />, dot: 'text-amber-600' },
  completed: { label: 'завършена', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: <Check size={15} />, dot: 'text-emerald-600' },
} as const

export default function SurveysClient({ rows, initialFilter }: { rows: SurveyRow[]; initialFilter: Filter }) {
  const [filter, setFilter] = useState<Filter>(initialFilter)
  const [sort, setSort] = useState<Sort>('status')
  const [q, setQ] = useState('')

  const count = {
    all: rows.length,
    empty: rows.filter(r => r.status === 'empty').length,
    in_progress: rows.filter(r => r.status === 'in_progress').length,
    completed: rows.filter(r => r.status === 'completed').length,
  }

  const list = useMemo(() => {
    const byFilter = rows.filter(r => filter === 'all' || (filter === 'open' ? r.status !== 'completed' : r.status === filter))
    const found = q.trim() ? byFilter.filter(r => smartMatch(`${r.name} ${r.className}`, q)) : byFilter
    const enr = (r: SurveyRow) => r.enrolled || '9999'
    const cmp: Record<Sort, (a: SurveyRow, b: SurveyRow) => number> = {
      status: (a, b) => RANK[a.status] - RANK[b.status] || enr(a).localeCompare(enr(b)) || a.name.localeCompare(b.name, 'bg'),
      enrolled_new: (a, b) => enr(b).localeCompare(enr(a)) || a.name.localeCompare(b.name, 'bg'),
      enrolled_old: (a, b) => enr(a).localeCompare(enr(b)) || a.name.localeCompare(b.name, 'bg'),
      name: (a, b) => a.name.localeCompare(b.name, 'bg'),
      class: (a, b) => (a.className || 'яя').localeCompare(b.className || 'яя', 'bg', { numeric: true }) || a.name.localeCompare(b.name, 'bg'),
    }
    return [...found].sort(cmp[sort])
  }, [rows, filter, q, sort])

  if (!rows.length) {
    return (
      <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-14 text-center">
        <Users size={32} className="mx-auto mb-2 text-slate-300" />
        <p className="text-sm text-slate-500">Няма нови деца.</p>
      </div>
    )
  }

  const Chip = ({ f, label, n, tone }: { f: Filter; label: string; n: number; tone: string }) => (
    <button type="button" onClick={() => setFilter(filter === f ? 'all' : f)} aria-pressed={filter === f}
      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-[13.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${filter === f ? 'border-[#0f2240] bg-[#0f2240] text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}>
      <span className={`text-[17px] font-semibold tabular-nums ${filter === f ? 'text-white' : tone}`}>{n}</span> {label}
    </button>
  )

  return (
    <>
      {/* обобщение и филтри */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Chip f="empty" label="без анкета" n={count.empty} tone="text-rose-600" />
        <Chip f="in_progress" label="в процес" n={count.in_progress} tone="text-amber-600" />
        <Chip f="completed" label="завършени" n={count.completed} tone="text-emerald-600" />
        <span className="text-[13px] text-slate-500 ml-1">от {count.all} нови деца</span>
        {count.all > 0 && (
          <div className="hidden sm:flex h-2 w-40 rounded-full overflow-hidden bg-slate-100 ml-1" aria-hidden title={`${count.completed} от ${count.all} завършени`}>
            <span className="bg-emerald-500" style={{ width: `${(count.completed / count.all) * 100}%` }} />
            <span className="bg-amber-400" style={{ width: `${(count.in_progress / count.all) * 100}%` }} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Търси дете или паралелка…" aria-label="Търси дете или паралелка"
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-sm bg-white focus:outline-none focus:border-[#0f2240]" />
        </div>
        <label className="inline-flex items-center gap-2 text-[13px] text-slate-500">
          Подреди
          <select value={sort} onChange={e => setSort(e.target.value as Sort)} className="px-2.5 py-2 border border-slate-200 rounded-xl text-[13px] text-slate-700 bg-white focus:outline-none focus:border-[#0f2240]">
            <option value="status">първо без анкета</option>
            <option value="enrolled_new">най-скоро записани</option>
            <option value="enrolled_old">най-отдавна записани</option>
            <option value="name">по име</option>
            <option value="class">по паралелка</option>
          </select>
        </label>
        {filter !== 'all' && (
          <span className="text-[13px] text-slate-500">
            {filter === 'open' && 'само незавършените · '}
            <button type="button" onClick={() => setFilter('all')} className="underline underline-offset-2 hover:text-slate-800">покажи всички</button>
          </span>
        )}
      </div>

      {list.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center">Няма деца по този избор.</p>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* заглавия — само на широк екран */}
          <div className="hidden md:grid grid-cols-[minmax(0,2.2fr)_minmax(0,0.8fr)_minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1.5fr)_20px] gap-4 px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 text-[12px] text-slate-500">
            <span>Дете</span><span>Паралелка</span><span>Записано</span><span>Анкета</span><span>Последна промяна</span><span />
          </div>
          <ul className="divide-y divide-slate-100">
            {list.map(r => {
              const st = STATUS[r.status]
              const wait = r.status !== 'completed' ? daysSince(r.enrolled) : null
              return (
                <li key={r.id}>
                  <Link href={`/students/${r.id}/survey`}
                    className="group grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,2.2fr)_minmax(0,0.8fr)_minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1.5fr)_20px] items-center gap-x-4 gap-y-1.5 px-4 py-3 hover:bg-sky-50/40 focus:outline-none focus-visible:bg-sky-50">
                    {/* дете */}
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`shrink-0 ${st.dot}`} aria-hidden>{st.icon}</span>
                      <div className="min-w-0">
                        <div className="text-[14px] text-slate-800 truncate">{r.name}</div>
                        <div className="text-[12px] text-slate-500 md:hidden">
                          {r.className ? (/^\d+$/.test(r.className) ? `Паралелка ${r.className}` : r.className) : 'без паралелка'}{r.enrolled ? ` · записано ${fmt(r.enrolled)}` : ''}{wait != null && wait >= 30 && r.status === 'empty' ? <span className="text-rose-600"> · чака {waitLabel(wait)}</span> : null}
                        </div>
                        {r.birth && <div className="hidden md:block text-[12px] text-slate-400">{ageOf(r.birth)}</div>}
                      </div>
                    </div>
                    {/* паралелка */}
                    <div className="hidden md:block text-[13.5px] text-slate-700">{r.className || <span className="text-slate-400">—</span>}</div>
                    {/* записано */}
                    <div className="hidden md:block">
                      <div className="text-[13.5px] text-slate-700 tabular-nums">{r.enrolled ? fmt(r.enrolled) : '—'}</div>
                      {wait != null && wait > 0 && (
                        <div className={`text-[12px] ${r.status === 'empty' && wait >= 30 ? 'text-rose-600' : 'text-slate-400'}`}>чака {waitLabel(wait)}</div>
                      )}
                    </div>
                    {/* анкета */}
                    <div className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto flex items-center gap-2.5 justify-end md:justify-start">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[12px] whitespace-nowrap ${st.chip}`}>{st.label}</span>
                      {r.status === 'in_progress' && (
                        <span className="hidden md:flex items-center gap-1.5 text-[12px] text-slate-500 tabular-nums" title="Попълнени полета">
                          <span className="w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full bg-amber-400" style={{ width: `${Math.max(4, r.progress)}%` }} /></span>
                          {r.progress}%
                        </span>
                      )}
                    </div>
                    {/* последна промяна */}
                    <div className="hidden md:block min-w-0">
                      {r.updated ? (<>
                        <div className="text-[13px] text-slate-700 tabular-nums">{fmt(r.updated)}</div>
                        {r.by && <div className="text-[12px] text-slate-500 truncate">{r.by}</div>}
                      </>) : <span className="text-[13px] text-slate-400">—</span>}
                    </div>
                    <ChevronRight size={16} className="hidden md:block text-slate-300 group-hover:text-slate-500" />
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </>
  )
}
