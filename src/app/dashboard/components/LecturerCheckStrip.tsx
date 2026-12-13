import Link from 'next/link'
import { ListChecks, ArrowRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { declarationPeriods, sofiaTodayIso } from '@/lib/declaration-periods'

// Деловодство: „Лекторски — отчитане“ за изминалия месец — срокът, колко колеги са изтеглили декларацията си
// и колко са приети (отметката в „Отчитане лекторски“). Само бройки от два леки списъка — без смятане на часове,
// за да не бави таблото. Скрива се от „Подреди таблото“.
const dm = (s: string) => s.split('-').reverse().slice(0, 2).join('.')

export default async function LecturerCheckStrip() {
  const today = sofiaTodayIso()
  const p = declarationPeriods('sub', today).filter(x => x.to < today).pop()
  if (!p) return null
  const supabase = await createClient()
  const [logs, checks] = await Promise.all([
    supabase.from('lecturer_decl_log').select('staff_id').gte('period_from', p.from).lte('period_to', p.to),
    supabase.from('lecturer_checks').select('staff_id, kind, received_at, status, paid_at').neq('kind', 'workshop').eq('period_from', p.from).eq('period_to', p.to),
  ])
  const generated = new Set((logs.data || []).map((r: any) => r.staff_id)).size
  const accepted = new Set((checks.data || []).filter((c: any) => c.received_at || c.status === 'ok' || c.paid_at).map((c: any) => c.staff_id)).size
  const inWindow = today <= p.closesOn

  return (
    <Link href="/lecturer-check"
      className="flex items-center gap-3 rounded-2xl border border-slate-200/70 bg-white px-5 py-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
      <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-teal-50 text-teal-600"><ListChecks size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-slate-800">Лекторски за {p.label}</span>
        <span className="block text-[12.5px] text-slate-500 truncate">
          {inWindow ? <>Срок: {dm(p.opensOn)} – {dm(p.closesOn)} · </> : null}
          Изтеглили: <b className="font-medium text-slate-700">{generated}</b> · Приети: <b className="font-medium text-slate-700">{accepted}</b>
        </span>
      </span>
      <ArrowRight size={15} className="text-slate-400 shrink-0" />
    </Link>
  )
}
