import { redirect } from 'next/navigation'
import { Cake } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { BIRTHDAY_ROLES } from '@/lib/birthdays'
import { ROLE_LABELS } from '@/types'
import BirthdaysClient, { type BdStaff } from './BirthdaysClient'

// Рождени дни на колегите — само ръководството и деловодството (колегите не виждат кой кога е роден).
export default async function BirthdaysPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: me } = await supabase.from('staff_profiles').select('role').eq('user_id', user.id).single()
  if (!BIRTHDAY_ROLES.includes(me?.role || '')) redirect('/dashboard')

  const [{ data: staff }, bdRes] = await Promise.all([
    supabase.from('staff_profiles').select('id, first_name, middle_name, last_name, role, position').eq('is_active', true).order('first_name'),
    supabase.from('staff_birthdays').select('staff_id, day, month, hidden'),
  ])
  const needSql = !!bdRes.error
  const bd: Record<string, any> = {}
  ;(bdRes.data || []).forEach((b: any) => { bd[b.staff_id] = b })
  const rows: BdStaff[] = (staff || []).map((s: any) => ({
    id: s.id,
    first: s.first_name || '', middle: s.middle_name || '', last: s.last_name || '',
    label: s.position || ROLE_LABELS[s.role as keyof typeof ROLE_LABELS] || s.role,
    day: bd[s.id]?.day ?? null, month: bd[s.id]?.month ?? null, hidden: bd[s.id]?.hidden === true,
  }))

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex items-center justify-center shrink-0 w-11 h-11 rounded-xl bg-rose-50 border border-rose-100 text-rose-500">
          <Cake size={20} />
        </div>
        <div>
          <h1 className="text-xl md:text-2xl font-semibold text-slate-800 tracking-tight">Рождени дни</h1>
          <p className="text-slate-500 text-sm mt-0.5">Вижда се само от ръководството и деловодството · пази се само ден и месец</p>
        </div>
      </div>
      {needSql ? (
        <div className="px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-800">
          Пуснете SQL файла 2026-12-01_staff_birthdays.sql — дотогава рождените дни не се запазват.
        </div>
      ) : <BirthdaysClient staff={rows} />}
    </div>
  )
}
