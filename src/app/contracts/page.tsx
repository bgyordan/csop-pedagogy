import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { BackButton } from '@/components/ui/BackButton'
import { fetchAll } from '@/lib/supabase/fetch-all'
import ContractsClient from './ContractsClient'

export default async function ContractsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: profile } = await supabase.from('staff_profiles').select('role, id').eq('user_id', user.id).single()
  const canAccess = ['admin', 'zdud', 'director', 'secretary'].includes(profile?.role || '')
  if (!canAccess) redirect('/dashboard')

  // Целият регистър (десетки–стотици) — търсенето, филтрите и анексите се правят в браузъра, докато се пише
  const [{ data: contracts }, { data: staff }] = await Promise.all([
    fetchAll(() => supabase.from('contracts').select('*').order('date', { ascending: false }).order('id')),
    supabase.from('staff_profiles').select('id, first_name, last_name').eq('is_active', true).order('first_name'),
  ])

  return (
    <div className="p-4 md:p-8">
      <BackButton />
      <div className="mb-5 flex items-end justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[11px] text-slate-500 uppercase tracking-widest">Деловодство</div>
          <h1 className="text-2xl font-light text-[#0f2240] leading-tight mt-0.5">Договори</h1>
        </div>
        <div className="text-sm text-slate-500 tabular-nums">{(contracts || []).length} записа</div>
      </div>
      <ContractsClient contracts={contracts || []} canEdit={canAccess} currentUserId={profile?.id || ''} staff={staff || []} />
    </div>
  )
}
