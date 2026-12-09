import Link from 'next/link'
import { Cake, Flower2, ArrowRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getUpcomingBirthdays, whenLabel } from '@/lib/birthdays'
import { getUpcomingNameDays, type UpcomingNameDay } from '@/lib/namedays'

// Рождени и имени дни през следващата седмица — само за ръководството и деловодството (дискретно, един ред).
// Няма какво да се покаже → нищо. bare — ред в „Днес накратко“ на админа.
export default async function BirthdayStrip({ bare = false }: { bare?: boolean }) {
  const supabase = await createClient()
  const [list, names] = await Promise.all([getUpcomingBirthdays(supabase, 7), getUpcomingNameDays(supabase, 7)])
  if (!list.length && !names.length) return null

  // имените дни — по ден: „в четвъртък 17.12 (Св. Даниил): Даниела, Данаил“
  const byDay: { first: UpcomingNameDay; who: string[] }[] = []
  names.forEach(n => {
    const g = byDay.find(x => x.first.inDays === n.inDays && x.first.title === n.title)
    if (g) g.who.push(n.name); else byDay.push({ first: n, who: [n.name] })
  })

  return (
    <div className={`${bare ? '' : 'rounded-2xl border border-slate-200/70 bg-white shadow-sm '}px-5 py-3 flex flex-wrap items-center gap-x-3 gap-y-1`}>
      {list.length > 0 && (
        <span className="inline-flex items-center gap-2 text-sm text-slate-600">
          <Cake size={15} className="text-rose-400 shrink-0" />
          <span>
            {list.map((b, i) => (
              <span key={b.staffId}>
                {i ? <span className="text-slate-300"> · </span> : null}
                <span className={b.inDays === 0 ? 'text-rose-600' : 'text-slate-500'}>{whenLabel(b)}: </span>
                <span className="text-slate-800">{b.name}</span>
              </span>
            ))}
          </span>
        </span>
      )}
      {byDay.length > 0 && (
        <span className="inline-flex items-center gap-2 text-sm text-slate-600">
          <Flower2 size={15} className="text-emerald-500 shrink-0" />
          <span>
            {byDay.map((g, i) => (
              <span key={g.first.inDays + g.first.title}>
                {i ? <span className="text-slate-300"> · </span> : null}
                <span className={g.first.inDays === 0 ? 'text-emerald-700' : 'text-slate-500'}>
                  имен ден {whenLabel(g.first)}{g.first.title !== 'своя дата' ? ` (${g.first.title})` : ''}:{' '}
                </span>
                <span className="text-slate-800">{g.who.join(', ')}</span>
              </span>
            ))}
          </span>
        </span>
      )}
      <Link href="/birthdays" className="ml-auto inline-flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-[#0f2240] whitespace-nowrap">
        Рождени и имени дни <ArrowRight size={12} />
      </Link>
    </div>
  )
}
