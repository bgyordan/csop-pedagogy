import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { HeartPulse } from 'lucide-react'
import { ROLE_LABELS } from '@/types'
import MyActivitiesClient from './MyActivitiesClient'
import { actingFor } from '@/lib/acting'

export const dynamic = 'force-dynamic'

const ROLE_FIELD: Record<string, string> = {
  psychologist: 'therapist_psychologist_id',
  speech_therapist: 'therapist_speech_id',
  rehabilitator: 'therapist_rehab_id',
}

export default async function MyActivitiesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')

  const { data: profile } = await supabase
    .from('staff_profiles').select('id, role, therapy_role, first_name, last_name').eq('user_id', user.id).single()
  if (!profile) redirect('/dashboard')
  // терапевтичната роля: основната, ако е терапевтична, иначе втората (напр. ЗДУД + логопед)
  const tRole: string = ROLE_FIELD[profile.role] ? profile.role : ((profile as any).therapy_role || profile.role)

  const field = ROLE_FIELD[tRole]

  // Само за терапевтичните роли
  if (!field) {
    return (
      <div className="p-4 md:p-8 max-w-3xl mx-auto">
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
          <HeartPulse size={28} className="mx-auto mb-3 text-slate-300" />
          <p className="text-slate-500 text-sm">
            Тази страница е за психолози, логопеди и рехабилитатори.
          </p>
        </div>
      </div>
    )
  }

  const { data: currentYear } = await supabase
    .from('academic_years').select('id, name').eq('is_current', true).single()

  // Всички активни ученици + кой ги води за моя вид терапия
  const { data: students } = await supabase
    .from('students')
    .select(`id, first_name, middle_name, last_name, external_class,
      psych:staff_profiles!students_therapist_psychologist_id_fkey(id, first_name, last_name),
      speech:staff_profiles!students_therapist_speech_id_fkey(id, first_name, last_name),
      rehab:staff_profiles!students_therapist_rehab_id_fkey(id, first_name, last_name),
      rehab2:staff_profiles!students_therapist_rehab2_id_fkey(id, first_name, last_name)`)
    .eq('status', 'active')
    .order('first_name')

  // Класовете (за подредба/филтър)
  const { data: enrollments } = await supabase
    .from('student_enrollments')
    .select('student_id, class:classes(name)')
    .eq('academic_year_id', currentYear?.id)

  const classByStudent: Record<string, string> = {}
  ;(enrollments || []).forEach((e: any) => {
    if (e.class?.name) classByStudent[e.student_id] = e.class.name
  })

  // Кое поле да гледам според моята роля
  const myKey = tRole === 'psychologist' ? 'psych'
    : tRole === 'speech_therapist' ? 'speech' : 'rehab'

  const nameOf = (p: any) => `${p.first_name} ${p.last_name}`
  // „по образец“: децата на титуляря са мои за периода (заключени — не се махат оттук)
  const acting = await actingFor(profile.id)
  const titularIds = acting.titulars.map(t => t.id)
  const titularName = (id: string) => acting.titulars.find(t => t.id === id)?.name || ''
  const rows = (students || []).map((s: any) => {
    const base = {
      id: s.id,
      name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(' '),
      className: classByStudent[s.id] || '',
      externalClass: s.external_class || '',
    }
    // Рехабилитатор: две места — детето е „заето“ само ако и двете са при колеги
    if (myKey === 'rehab') {
      const holders = [s.rehab, s.rehab2].filter(Boolean)
      const own = holders.some((h: any) => h.id === profile.id)
      const tit = holders.find((h: any) => titularIds.includes(h.id))
      const others = holders.filter((h: any) => h.id !== profile.id && !titularIds.includes(h.id)).map(nameOf)
      return {
        ...base,
        mine: own || !!tit,
        obrazec: !own && tit ? titularName(tit.id) : null,
        takenBy: !own && !tit && others.length >= 2 ? others.join(', ') : null,
        coHolder: others.length === 1 ? others[0] : null,
      }
    }
    const holder = s[myKey]
    const tit = holder && titularIds.includes(holder.id)
    return {
      ...base,
      mine: holder?.id === profile.id || !!tit,
      obrazec: tit ? titularName(holder.id) : null,
      takenBy: holder && holder.id !== profile.id && !tit ? nameOf(holder) : null,
      coHolder: null,
    }
  })

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl md:text-2xl font-semibold text-slate-800">Списък за терапия</h1>
        <p className="text-slate-500 text-sm mt-1">
          {ROLE_LABELS[tRole as keyof typeof ROLE_LABELS]} · {currentYear?.name}
        </p>
      </div>

      <MyActivitiesClient rows={rows} roleLabel={ROLE_LABELS[tRole as keyof typeof ROLE_LABELS] || ''} yearName={currentYear?.name || ''} term={1} teacherName={`${profile.first_name} ${profile.last_name}`} />
    </div>
  )
}
