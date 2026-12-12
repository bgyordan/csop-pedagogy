import Link from 'next/link'
import { FileClock, ArrowRight, Check } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { declarationPeriods, sofiaTodayIso, deadlineOf } from '@/lib/declaration-periods'

// Лекторски — срокът за декларациите на таблото, само за колегите, които имат лекторски за изминалия период
// (заместване, над норматив или работилници с родители). Генерират се от 5-то до 11-то, хартията — до 10-то.
// Показва се от 1-во число след периода до 20-то; изчезва, щом деловодството отбележи „Получена“ (и седмицата мине).
const dm = (s: string) => s.split('-').reverse().slice(0, 2).join('.')
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000)

export default async function LecturerDeadlineStrip({ profile }: { profile: any }) {
  if (['admin', 'zdud', 'director', 'secretary', 'support'].includes(profile.role)) return null
  const today = sofiaTodayIso()
  const p = declarationPeriods('sub', today).filter(x => x.to < today).pop()
  if (!p) return null
  const due = deadlineOf(p.to)                         // до 10-то
  const hideAfter = `${due.slice(0, 8)}20`
  if (today > hideAfter) return null
  const supabase = await createClient()
  const me = profile.id as string
  const from = p.from

  const [subs, asg, slots, ws, checks] = await Promise.all([
    supabase.from('substitutions').select('id, cover_type').eq('substitute_staff_id', me).lte('date_from', p.to).gte('date_to', from).limit(20),
    supabase.from('substitution_assignments').select('id').eq('substitute_staff_id', me).lte('date_from', p.to).gte('date_to', from).limit(1),
    supabase.from('lecturer_slots').select('id').eq('staff_id', me).lte('date_from', p.to).gte('date_to', from).limit(1),
    supabase.from('parent_workshops').select('id').eq('staff_id', me).gte('date', from).lte('date', p.to).limit(1),
    supabase.from('lecturer_checks').select('kind, period_from, period_to, received_at').eq('staff_id', me).gte('period_from', p.from).lte('period_to', p.to),
  ])
  const hasSub = (subs.data || []).some((s: any) => s.cover_type !== 'contract') || !!asg.data?.length
  const hasOver = !!slots.data?.length
  const hasWs = !!ws.data?.length
  if (!hasSub && !hasOver && !hasWs) return null

  const got = (kinds: string[]) => (checks.data || []).some((c: any) => kinds.includes(c.kind) && c.received_at)
  const need: { label: string; ok: boolean }[] = [
    ...(hasSub ? [{ label: 'заместване', ok: got(['sub_np', 'sub_budget']) }] : []),
    ...(hasOver ? [{ label: 'над норматив', ok: got(['over']) }] : []),
    ...(hasWs ? [{ label: 'работилници', ok: got(['workshop']) }] : []),
  ]
  const allOk = need.every(n => n.ok)
  if (allOk && today > p.closesOn) return null

  const left = daysBetween(today, due)
  const late = !allOk && today > due
  const before = today < p.opensOn
  const tone = allOk ? 'bg-emerald-50/70 border-emerald-200' : late ? 'bg-rose-50/70 border-rose-200' : before ? 'bg-white border-slate-200/70' : 'bg-amber-50/70 border-amber-200'
  const icon = allOk ? 'bg-emerald-600 text-white' : late ? 'bg-rose-600 text-white' : before ? 'bg-slate-100 text-slate-600' : 'bg-amber-500 text-white'
  const line = allOk
    ? 'Декларацията е получена от деловодството — благодарим!'
    : late
      ? `Срокът (${dm(due)}) мина — предайте подписаната декларация в деловодството`
      : before
        ? `Генерират се от ${dm(p.opensOn)} · предават се до ${dm(due)}`
        : `Генерирайте и предайте подписана до ${dm(due)}${left === 0 ? ' — днес е последният ден' : left === 1 ? ' — остава 1 ден' : ` — остават ${left} дни`}`

  return (
    <Link href="/my-lecturer"
      className={`flex items-center gap-3 rounded-2xl border px-5 py-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md ${tone}`}>
      <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${icon}`}>{allOk ? <Check size={17} /> : <FileClock size={17} />}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-slate-800">Лекторски за {p.label}</span>
        <span className="block text-[12.5px] text-slate-600 truncate">{line}</span>
        {need.length > 1 && !allOk && (
          <span className="block text-[11.5px] text-slate-500">{need.map(n => `${n.label} ${n.ok ? '✓' : '—'}`).join(' · ')}</span>
        )}
      </span>
      <ArrowRight size={15} className="text-slate-400 shrink-0" />
    </Link>
  )
}
