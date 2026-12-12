// Добавяне, архивиране и преместване на дете — само ръководството (admin, ЗДУД), както и правата в базата.
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'

export default async function ManagersOnly({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: me } = await supabase.from('staff_profiles').select('role').eq('user_id', user.id).single()
  if (!['admin', 'zdud'].includes(me?.role || '')) redirect('/students')
  return <>{children}</>
}
