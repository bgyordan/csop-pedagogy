'use client'
// Подробностите по дни — същите редове като в декларацията на колегата
import type { CheckKind, DetailLine } from './actions'

export default function DetailTable({ kind, lines }: { kind: CheckKind; lines: DetailLine[] }) {
  if (!lines.length) return <div className="text-sm text-slate-400 font-light py-2">Няма редове.</div>
  const th = 'px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400 text-left'
  const td = 'px-3 py-1.5 text-sm text-slate-700 tabular-nums'
  const sub = kind !== 'over'
  const total = lines.filter(l => !l.mark || l.mark === 'declared').reduce((a, l) => a + l.hours, 0)
  const MARK: Record<string, string> = { missing: 'не е деклариран', absent: 'в отсъствие', removed: 'махнат от колегата' }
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
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lines.map((l, i) => {
            const off = l.mark && l.mark !== 'declared'
            return (
              <tr key={i} className={off ? 'text-slate-300' : i % 2 ? 'bg-slate-50/50' : ''}>
                <td className={`${td} ${off ? 'text-slate-400 line-through' : ''}`}>{l.date}</td>
                {sub && <td className={td}>{l.orderRef}</td>}
                <td className={`${td} ${off ? 'text-slate-400' : ''}`}>{l.cls}</td>
                <td className={`${td} ${off ? 'text-slate-400' : ''}`}>{l.subject}</td>
                <td className={`${td} text-right ${off ? 'text-slate-400' : ''}`}>
                  {l.mark === 'removed' ? <span className="line-through">{l.orig}</span> : l.hours}
                  {l.orig !== undefined && l.mark !== 'removed' && <span className="ml-1 text-[10px] text-amber-700" title="колегата е махнал часове">(от {l.orig})</span>}
                </td>
                <td className={`${td} ${off ? 'text-slate-400 text-xs' : ''}`}>{sub ? <>{l.absent}{l.mark === 'removed' && <span className="ml-1 text-amber-700">· {MARK.removed}</span>}</> : off ? MARK[l.mark!] : ''}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50">
          <tr><td colSpan={sub ? 4 : 3} className="px-3 py-1.5 text-xs text-slate-500 text-right">Общо:</td><td className="px-3 py-1.5 text-sm font-medium text-right tabular-nums">{total}</td><td /></tr>
        </tfoot>
      </table>
    </div>
  )
}
