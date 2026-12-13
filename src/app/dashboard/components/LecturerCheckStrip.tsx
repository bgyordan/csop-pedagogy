import Link from 'next/link'
import { ListChecks, ArrowRight } from 'lucide-react'
import { declarationPeriods, sofiaTodayIso } from '@/lib/declaration-periods'
import { getDeclOverview } from '@/app/lecturer-check/actions'

// Деловодство: „Лекторски — отчитане“ за изминалия месец — срокът и „Приети: X от Y“:
// Y — колегите с лекторски часове за месеца (както в „Отчитане лекторски“, „Всички“),
// X — тези, на които всички видове са отметнати „Приета“. Смята часовете, затова таблото я показва
// в <Suspense> — страницата не чака картата. Скрива се от „Подреди таблото“.
const dm = (s: string) => s.split('-').reverse().slice(0, 2).join('.')

export default async function LecturerCheckStrip() {
  const today = sofiaTodayIso()
  const p = declarationPeriods('sub', today).filter(x => x.to < today).pop()
  if (!p) return null
  const r = await getDeclOverview(p.from, p.to).catch(() => null)
  const rows = (r && !r.error && r.rows) || []
  if (!rows.length) return null
  const accepted = rows.filter(x => Object.entries(x.hours).every(([k, h]) => !(Number(h) > 0) || ((x.state as any)[k] || 'none') !== 'none')).length
  const done = accepted === rows.length
  const inWindow = today <= p.closesOn

  return (
    <Link href="/lecturer-check"
      className="flex items-center gap-3 rounded-2xl border border-slate-200/70 bg-white px-5 py-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
      <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${done ? 'bg-emerald-50 text-emerald-600' : 'bg-teal-50 text-teal-600'}`}><ListChecks size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-slate-800">Лекторски за {p.label}</span>
        <span className="block text-[12.5px] text-slate-500 truncate">
          Приети: <b className="font-medium text-slate-700">{accepted}</b> от {rows.length}
          {inWindow ? <> · срок {dm(p.opensOn)} – {dm(p.closesOn)}</> : null}
        </span>
      </span>
      <ArrowRight size={15} className="text-slate-400 shrink-0" />
    </Link>
  )
}
