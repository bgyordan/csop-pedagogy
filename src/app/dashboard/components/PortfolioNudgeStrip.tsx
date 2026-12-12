import Link from 'next/link'
import { BookUser, ArrowRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { PP_ROLES } from '@/lib/pro-portfolio'

// Леко напомняне за професионалното портфолио — само за колегите, които го водят в ЕИС (имат поне един запис),
// от 20-то число до края на месеца, ако този месец не са добавили нищо. Не е задължително — може да се скрие (×).
export default async function PortfolioNudgeStrip({ profile }: { profile: any }) {
  if (!PP_ROLES.includes(profile.role) || profile.role === 'admin') return null
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
  if (Number(today.slice(8, 10)) < 20) return null
  const supabase = await createClient()
  const [{ count: total, error }, { count: thisMonth }] = await Promise.all([
    supabase.from('pp_items').select('id', { count: 'exact', head: true }).eq('staff_id', profile.id),
    supabase.from('pp_items').select('id', { count: 'exact', head: true }).eq('staff_id', profile.id).gte('created_at', `${today.slice(0, 7)}-01`),
  ])
  if (error || !total || thisMonth) return null
  const month = new Date(`${today}T12:00:00`).toLocaleDateString('bg-BG', { month: 'long' })
  return (
    <Link href="/pro-portfolio?tab=sections"
      className="flex items-center gap-3 rounded-2xl border border-slate-200/70 bg-white px-5 py-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
      <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-indigo-50 text-indigo-600"><BookUser size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-slate-800">Портфолио — нещо от {month}?</span>
        <span className="block text-[12.5px] text-slate-500 truncate">Обучение, открит урок, грамота, проект — заглавие, дата и снимка стигат</span>
      </span>
      <ArrowRight size={15} className="text-slate-400 shrink-0" />
    </Link>
  )
}
