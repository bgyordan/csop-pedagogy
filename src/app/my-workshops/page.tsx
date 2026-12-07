import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { BackButton } from '@/components/ui/BackButton'
import { HeartHandshake } from 'lucide-react'
import { WORKSHOP_DEFAULT_RATE } from '@/lib/parent-workshops'
import { orderText } from '@/lib/lecturer-orders'
import WorkshopsClient from './WorkshopsClient'
export const dynamic = 'force-dynamic'

// „Работилници за родители“ — водещият записва проведените работилници и тегли месечната декларация + отчет-протокол.
// Водещите и заповедта се определят в „Отчитане лекторски“ → „Работилници“.
export default async function MyWorkshopsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: me } = await supabase.from('staff_profiles').select('id, first_name, last_name, position').eq('user_id', user.id).single()
  if (!me) redirect('/dashboard')
  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).maybeSingle()

  const { data: lead, error: lErr } = await supabase.from('parent_workshop_leaders').select('staff_id').eq('academic_year_id', cy?.id).eq('staff_id', me.id).maybeSingle()
  const { data: setup } = await supabase.from('parent_workshop_setup').select('rate, order:orders(id, number, title)').eq('academic_year_id', cy?.id).maybeSingle()
  const { data: ws } = await supabase.from('parent_workshops').select('id, staff_id, date, time_from, time_to, topic, parents')
    .eq('staff_id', me.id).eq('academic_year_id', cy?.id).order('date').order('time_from')
  const { data: ch } = await supabase.from('lecturer_checks').select('period_from, status, paid_at, received_at')
    .eq('staff_id', me.id).eq('kind', 'workshop')

  const order: any = (setup as any)?.order
  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto animate-in fade-in duration-500">
      <BackButton />
      <header className="flex items-center gap-4 mt-2 mb-7 pb-5 border-b border-slate-100">
        <div className="flex items-center justify-center shrink-0 w-12 h-12 rounded-xl bg-rose-50 border border-rose-100 shadow-sm text-rose-500">
          <HeartHandshake size={22} strokeWidth={2} />
        </div>
        <div>
          <h1 className="text-xl md:text-2xl font-semibold text-slate-800 tracking-tight">Работилници за родители</h1>
          <p className="text-sm text-slate-500 mt-0.5 font-light">Проведените работилници · месечна декларация и отчет-протокол</p>
        </div>
      </header>
      <WorkshopsClient
        ready={!lErr}
        isLeader={!!lead}
        name={`${me.first_name} ${me.last_name}`}
        position={me.position || ''}
        yearName={cy?.name || ''}
        orderRef={order ? orderText({ id: order.id, number: order.number || '', title: order.title || '' }) : 'Заповед № …………………'}
        hasOrder={!!order}
        rate={Number((setup as any)?.rate) || WORKSHOP_DEFAULT_RATE}
        workshops={(ws || []).map((w: any) => ({ id: w.id, staffId: w.staff_id, date: w.date, timeFrom: w.time_from, timeTo: w.time_to, topic: w.topic, parents: w.parents || 0 }))}
        checks={(ch || []).map((c: any) => ({ from: c.period_from, locked: c.status === 'ok' || !!c.paid_at, paid: !!c.paid_at, received: !!c.received_at }))}
      />
    </div>
  )
}
