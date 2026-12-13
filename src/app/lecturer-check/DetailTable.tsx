'use client'
// Подробностите по дни — същите редове като в декларацията на колегата.
// Поправка при проверката: „−“ маха час, който не се плаща (по хартията / личния състав / дневника), „+“ го връща.
// Махнатото при проверката е в лилаво; махнатото от колегата (жълто) и дните в отсъствие не се пипат оттук.
import { Loader2, Minus, Plus } from 'lucide-react'
import type { CheckKind, DetailLine } from './actions'

export default function DetailTable({ kind, lines, onCut, busyKey }: {
  kind: CheckKind; lines: DetailLine[]
  /** −1 / +1 час на реда; без onCut — само преглед */
  onCut?: (line: DetailLine, delta: -1 | 1) => void
  busyKey?: string | null
}) {
  if (!lines.length) return <div className="text-sm text-slate-400 font-light py-2">Няма редове.</div>
  const th = 'px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400 text-left'
  const td = 'px-3 py-1.5 text-sm text-slate-700 tabular-nums'
  const sub = kind !== 'over'
  const total = lines.filter(l => !l.mark || l.mark === 'declared').reduce((a, l) => a + l.hours, 0)
  const MARK: Record<string, string> = { missing: 'не е деклариран', absent: 'в отсъствие', removed: 'махнат от колегата', cut: 'махнат при проверката' }
  const idOf = (l: DetailLine) => l.key || (l.keys || []).join(',')
  const stepBtn = 'w-6 h-6 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:border-[#0f2240] disabled:opacity-25 disabled:hover:border-slate-200'
  // какво може да се пипне: заместване — между 0 и часовете след корекцията на колегата; над норматив — декларираните (−) и махнатите при проверката (+)
  const canMinus = (l: DetailLine) => sub ? !!l.key && l.mark !== 'removed' && l.hours > 0 : l.mark === 'declared' && (l.keys || []).length > 0
  const canPlus = (l: DetailLine) => sub ? !!l.key && l.mark !== 'removed' && l.hours < (l.selfHours ?? l.hours) : l.mark === 'cut'
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full">
        <thead className="bg-slate-50 border-b border-slate-200">
          <tr>
            <th className={th}>Дата</th>
            {sub && <th className={th}>Заповед</th>}
            <th className={th}>{sub ? 'Клас' : 'Група'}</th>
            <th className={th}>Предмет</th>
            <th className={`${th} text-right`}>Часове</th>
            <th className={th}>{sub ? 'Отсъстващ' : ''}</th>
            {onCut && <th className={`${th} text-center w-24`}>Проверка</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lines.map((l, i) => {
            const off = (l.mark && l.mark !== 'declared') || (sub && l.hours === 0)
            const isCut = l.mark === 'cut' || (l.cut || 0) > 0
            const selfCut = sub && l.orig !== undefined && (l.selfHours ?? l.hours) < l.orig
            const busy = busyKey === idOf(l)
            return (
              <tr key={i} className={l.mark === 'cut' ? 'bg-violet-50/40' : off ? 'text-slate-300' : i % 2 ? 'bg-slate-50/50' : ''}>
                <td className={`${td} ${off ? 'text-slate-400 line-through' : ''}`}>{l.date}</td>
                {sub && <td className={td}>{l.orderRef}</td>}
                <td className={`${td} ${off ? 'text-slate-400' : ''}`}>{l.cls}</td>
                <td className={`${td} ${off ? 'text-slate-400' : ''}`}>{l.subject}</td>
                <td className={`${td} text-right whitespace-nowrap ${off ? 'text-slate-400' : ''}`}>
                  {sub && l.hours === 0 ? <span className="line-through">{l.orig}</span> : <span className={!sub && l.mark === 'cut' ? 'line-through' : ''}>{l.hours}</span>}
                  {selfCut && l.hours > 0 && <span className="ml-1 text-[10px] text-amber-700" title="колегата е махнал часове">(от {l.orig})</span>}
                  {sub && (l.cut || 0) > 0 && <span className="ml-1 text-[10px] text-violet-700" title="махнати при проверката">−{l.cut} при проверката</span>}
                </td>
                <td className={`${td} ${off ? 'text-slate-400 text-xs' : ''}`}>
                  {sub ? <>{l.absent}{(l.mark === 'removed' || l.mark === 'cut') && <span className={`ml-1 ${l.mark === 'cut' ? 'text-violet-700' : 'text-amber-700'}`}>· {MARK[l.mark]}</span>}</>
                    : off ? <span className={l.mark === 'cut' ? 'text-violet-700' : ''}>{MARK[l.mark!]}</span> : ''}
                </td>
                {onCut && (
                  <td className="px-2 py-1 text-center">
                    {(canMinus(l) || canPlus(l) || isCut) && (
                      <div className="inline-flex items-center gap-1">
                        {busy ? <Loader2 size={14} className="animate-spin text-slate-400" /> : <>
                          <button type="button" className={stepBtn} disabled={!canMinus(l)} onClick={() => onCut(l, -1)} title="Махни час — не се плаща"><Minus size={12} /></button>
                          <button type="button" className={stepBtn} disabled={!canPlus(l)} onClick={() => onCut(l, 1)} title="Върни махнатия при проверката час"><Plus size={12} /></button>
                        </>}
                      </div>
                    )}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50">
          <tr><td colSpan={sub ? 4 : 3} className="px-3 py-1.5 text-xs text-slate-500 text-right">За плащане:</td><td className="px-3 py-1.5 text-sm font-medium text-right tabular-nums">{total}</td><td />{onCut && <td />}</tr>
        </tfoot>
      </table>
    </div>
  )
}
