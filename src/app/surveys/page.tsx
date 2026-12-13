// Анкети на новите деца („Карта за оценка на индивидуалните потребности“) — преглед за ръководството, координатора
// и специалистите: кой има анкета и кой няма, от кога е записано детето, докъде е стигнала анкетата и кой я пише.
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { BackButton } from '@/components/ui/BackButton'
import { getFullName } from '@/lib/utils'
import { SURVEY_SECTIONS } from '@/app/students/[id]/survey/survey-schema'
import SurveysClient, { type SurveyRow } from './SurveysClient'
export const dynamic = 'force-dynamic'

// полетата, които се попълват сами от досието — не се броят към напредъка
const AUTO = new Set(['child_data.full_name', 'child_data.age', 'child_data.group', 'child_data.parent_name', 'child_data.phone', 'child_data.email'])
const FIELDS = SURVEY_SECTIONS.flatMap(s => s.fields.map(f => `${s.key}.${f.key}`)).filter(k => !AUTO.has(k))

function progress(data: any) {
  if (!data || typeof data !== 'object') return 0
  const filled = FIELDS.filter(k => { const [s, f] = k.split('.'); return String(data?.[s]?.[f] ?? '').trim() !== '' }).length
  return Math.round((filled / FIELDS.length) * 100)
}

export default async function SurveysPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: me } = await supabase.from('staff_profiles').select('role, is_coordinator').eq('user_id', user.id).single()
  const allowed = ['admin', 'zdud', 'director'].includes(me?.role || '')
    || me?.is_coordinator === true
    || ['psychologist', 'speech_therapist', 'rehabilitator'].includes(me?.role || '')
  if (!allowed) redirect('/dashboard')
  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).single()

  const { data: newStudents } = await supabase
    .from('students')
    .select('id, first_name, middle_name, last_name, birth_date, created_at')
    .eq('is_new', true).eq('status', 'active')
  const ids = (newStudents || []).map((s: any) => s.id)

  const [{ data: surveys }, { data: enr }] = ids.length
    ? await Promise.all([
      supabase.from('student_surveys').select('student_id, status, data, filled_by, updated_at').in('student_id', ids),
      supabase.from('student_enrollments').select('student_id, enrolled_at, class:classes(name)').eq('academic_year_id', cy?.id).in('student_id', ids),
    ])
    : [{ data: [] as any[] }, { data: [] as any[] }]

  const survBy: Record<string, any> = {}
  ;(surveys || []).forEach((s: any) => { survBy[s.student_id] = s })
  const enrBy: Record<string, any> = {}
  ;(enr || []).forEach((e: any) => { enrBy[e.student_id] = e })
  const fillerIds = Array.from(new Set((surveys || []).map((s: any) => s.filled_by).filter(Boolean))) as string[]
  const { data: fillers } = fillerIds.length
    ? await supabase.from('staff_profiles').select('id, first_name, last_name').in('id', fillerIds)
    : { data: [] as any[] }
  const who: Record<string, string> = {}
  ;(fillers || []).forEach((f: any) => { who[f.id] = `${f.first_name} ${f.last_name}` })

  const rows: SurveyRow[] = (newStudents || []).map((s: any) => {
    const sv = survBy[s.id]
    const e = enrBy[s.id]
    const status = (sv?.status as SurveyRow['status']) || 'empty'
    return {
      id: s.id,
      name: getFullName(s),
      birth: s.birth_date || null,
      className: e?.class?.name || '',
      enrolled: (e?.enrolled_at || s.created_at || '').slice(0, 10) || null,
      status: status === 'completed' || status === 'in_progress' ? status : 'empty',
      progress: status === 'completed' ? 100 : progress(sv?.data),
      updated: sv?.updated_at && status !== 'empty' ? sv.updated_at : null,
      by: sv?.filled_by ? who[sv.filled_by] || null : null,
    }
  })

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto animate-in fade-in duration-500">
      <BackButton />
      <header className="mt-1 mb-5">
        <h1 className="text-xl md:text-2xl font-light text-[#0f2240]">Анкети на новите деца</h1>
        <p className="text-sm text-slate-500 mt-0.5 font-light">Карти за оценка на индивидуалните потребности · {cy?.name}</p>
      </header>
      <SurveysClient rows={rows} initialFilter={sp.f === 'open' ? 'open' : 'all'} />
    </div>
  )
}
