import Link from 'next/link'
import { Cake, ArrowRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getUpcomingBirthdays, whenLabel } from '@/lib/birthdays'

// Рождени дни през следващата седмица — само за ръководството и деловодството (дискретно, един ред).
// Няма какво да се покаже → нищо. bare — ред в „Днес накратко“ на админа.
export default async function BirthdayStrip({ bare = false }: { bare?: boolean }) {
  const supabase = await createClient()
  const list = await getUpcomingBirthdays(supabase, 7)
  if (!list.length) return null
  return (
    <div className={`${bare ? '' : 'rounded-2xl border border-slate-200/70 bg-white shadow-sm '}px-5 py-3 flex flex-wrap items-center gap-x-3 gap-y-1`}>
      <Cake size={15} className="text-rose-400" />
      <span className="text-sm text-slate-600">
        {list.map((b, i) => (
          <span key={b.staffId}>
            {i ? <span className="text-slate-300"> · </span> : null}
            <span className={b.inDays === 0 ? 'text-rose-600' : 'text-slate-500'}>{whenLabel(b)}: </span>
            <span className="text-slate-800">{b.name}</span>
          </span>
        ))}
      </span>
      <Link href="/birthdays" className="ml-auto inline-flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-[#0f2240] whitespace-nowrap">
        Рождени дни <ArrowRight size={12} />
      </Link>
    </div>
  )
}
