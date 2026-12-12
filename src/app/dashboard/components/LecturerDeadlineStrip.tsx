import Link from 'next/link'
import { FileClock, ArrowRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { declarationPeriods, sofiaTodayIso, deadlineOf } from '@/lib/declaration-periods'

// Лекторски — само срокът за декларациите на таблото, за колегите с лекторски за изминалия месец
// (заместване, над норматив или работилници с родители). Показва се от 1-во число след месеца до срока
// (10-то, удължено при почивни дни — deadlineOf); след срока изчезва. Без статуси и напомняния.
const dm = (s: string) => s.split('-').reverse().slice(0, 2).join('.')

export default async function LecturerDeadlineStrip({ profile }: { profile: any }) {
  if (['admin', 'zdud', 'director', 'secretary', 'support'].includes(profile.role)) return null
  const today = sofiaTodayIso()
  const p = declarationPeriods('sub', today).filter(x => x.to < today).pop()
  if (!p) return null
  const due = deadlineOf(p.to)
  if (today > due) return null
  const supabase = await createClient()
  const me = profile.id as string

  const [subs, asg, slots, ws] = await Promise.all([
    supabase.from('substitutions').select('id, cover_type').eq('substitute_staff_id', me).lte('date_from', p.to).gte('date_to', p.from).limit(20),
    supabase.from('substitution_assignments').select('id').eq('substitute_staff_id', me).lte('date_from', p.to).gte('date_to', p.from).limit(1),
    supabase.from('lecturer_slots').select('id').eq('staff_id', me).lte('date_from', p.to).gte('date_to', p.from).limit(1),
    supabase.from('parent_workshops').select('id').eq('staff_id', me).gte('date', p.from).lte('date', p.to).limit(1),
  ])
  const has = (subs.data || []).some((s: any) => s.cover_type !== 'contract') || !!asg.data?.length || !!slots.data?.length || !!ws.data?.length
  if (!has) return null

  return (
    <Link href="/my-lecturer"
      className="flex items-center gap-3 rounded-2xl border border-slate-200/70 bg-white px-5 py-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
      <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-indigo-50 text-indigo-600"><FileClock size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-slate-800">Лекторски за {p.label}</span>
        <span className="block text-[12.5px] text-slate-500 truncate">Срок: {dm(p.opensOn)} – {dm(due)}</span>
      </span>
      <ArrowRight size={15} className="text-slate-400 shrink-0" />
    </Link>
  )
}
