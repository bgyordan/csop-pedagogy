import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Eye } from 'lucide-react'
import { ROLE_LABELS } from '@/types'
import { TherapistScheduleGrid } from './TherapistScheduleGrid'
import { PERIOD_DEFS } from '@/lib/periods'
import { actingFor, scheduleOwners, actingNote } from '@/lib/acting'
export const dynamic = 'force-dynamic'
const ROLE_FIELD: Record<string, string> = {
  psychologist: 'therapist_psychologist_id',
  speech_therapist: 'therapist_speech_id',
  rehabilitator: 'therapist_rehab_id',
}

const THERAPIST_PERIOD_RANGE: Record<number, [number, number]> = {
  1: [8 * 60 + 30, 9 * 60 + 5], 2: [9 * 60 + 15, 9 * 60 + 50], 0: [9 * 60 + 50, 10 * 60 + 20],
  3: [10 * 60 + 20, 10 * 60 + 55], 4: [11 * 60 + 5, 11 * 60 + 40], 5: [11 * 60 + 50, 12 * 60 + 25],
  6: [12 * 60 + 35, 13 * 60 + 5], 7: [13 * 60 + 15, 13 * 60 + 50], 8: [13 * 60 + 50, 14 * 60 + 25],
}
// ИФО часовете по ЕДИННАТА номерация (1–7 сутрин, 8–12 следобед) — вж. @/lib/periods
const IFO_PERIOD_RANGE: Record<number, [number, number]> = Object.fromEntries(PERIOD_DEFS.map(p => [p.n, [p.start, p.end]]))
function overlaps(a: [number, number], b: [number, number]): boolean { return a[0] < b[1] && b[0] < a[1] }

export default async function TherapistSchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ term?: string; staff?: string }>
}) {
  const { term: termParam, staff: staffParam } = await searchParams
  const term = termParam === '2' ? 2 : 1
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: me } = await supabase
    .from('staff_profiles').select('id, role, therapy_role, first_name, last_name').eq('user_id', user.id).single()
  if (!me) redirect('/dashboard')

  // Целеви терапевт: ако е подаден staff и аз съм admin/zdud/director → онзи; иначе аз.
  const isManager = ['admin', 'zdud', 'director'].includes(me.role)
  let target = me
  let viewingOther = false
  // ?staff= на титуляря, на чието място съм по образец — това е моят график
  if (staffParam && staffParam !== me.id && !(await actingFor(me.id)).ids.includes(staffParam)) {
    if (!isManager) redirect('/dashboard')
    const { data: other } = await supabase
      .from('staff_profiles').select('id, role, therapy_role, first_name, last_name').eq('id', staffParam).single()
    if (!other) redirect('/schedules?tab=therapists')
    target = other
    viewingOther = true
  }

  // терапевтичната роля: основната, ако е терапевтична, иначе втората (напр. ЗДУД + логопед)
  const tRole: string = ROLE_FIELD[target.role] ? target.role : ((target as any).therapy_role || target.role)
  const field = ROLE_FIELD[tRole]
  if (!field) {
    // целевият не е терапевт
    if (viewingOther) redirect('/schedules?tab=therapists')
    redirect('/dashboard')
  }
  const { data: currentYear } = await supabase
    .from('academic_years').select('id, name').eq('is_current', true).single()
  // „по образец“: за периода графикът и децата на титуляря са на назначения — той ги вижда и редактира
  const acting = await actingFor(target.id)
  const graphOwner = scheduleOwners(acting, target.id)[0]
  const note = actingNote(acting)
  const isMine = (id: string | null | undefined) => !!id && acting.ids.includes(id)

  const { data: allActive } = await supabase
    .from('students')
    .select('id, first_name, middle_name, last_name, external_class, therapist_psychologist_id, therapist_speech_id, therapist_rehab_id, therapist_rehab2_id')
    .eq('status', 'active').order('first_name')
  // рехабилитатор: детето може да е на първото или второто място
  const myStudents = (allActive || []).filter((s: any) =>
    isMine(s[field]) || (field === 'therapist_rehab_id' && isMine(s.therapist_rehab2_id)))
  const studentIds = (myStudents || []).map(s => s.id)

  const { data: enrollments } = studentIds.length > 0
    ? await supabase.from('student_enrollments')
        .select('student_id, class_id, education_form, class:classes(name)')
        .in('student_id', studentIds).eq('academic_year_id', currentYear?.id)
    : { data: [] }
  const classByStudent: Record<string, { classId: string | null; className: string; form: string }> = {}
  ;(enrollments || []).forEach((e: any) => {
    classByStudent[e.student_id] = { classId: e.class_id, className: e.class?.name || '', form: e.education_form || 'daily' }
  })
  const classIds = [...new Set((enrollments || []).map((e: any) => e.class_id).filter(Boolean))]
  const { data: classSchedules } = classIds.length > 0
    ? await supabase.from('class_schedules').select('id, class_id')
        .in('class_id', classIds).eq('academic_year_id', currentYear?.id).eq('term', term)
    : { data: [] }
  const classScheduleIds = (classSchedules || []).map((s: any) => s.id)
  const { data: classSlotsRaw } = classScheduleIds.length > 0
    ? await supabase.from('schedule_slots')
        .select('schedule_id, day, period, subject:subjects(name, allows_pullout)')
        .in('schedule_id', classScheduleIds)
    : { data: [] }
  const slotsBySchedule: Record<string, Record<string, { name: string; allowsPullout: boolean }>> = {}
  ;(classSlotsRaw || []).forEach((s: any) => {
    if (!slotsBySchedule[s.schedule_id]) slotsBySchedule[s.schedule_id] = {}
    slotsBySchedule[s.schedule_id][`${s.day}-${s.period}`] = { name: s.subject?.name || '', allowsPullout: s.subject?.allows_pullout || false }
  })
  const classSchedById: Record<string, string> = {}
  ;(classSchedules || []).forEach((s: any) => { classSchedById[s.class_id] = s.id })

  const { data: ifoSlotsRaw } = studentIds.length > 0
    ? await supabase.from('teacher_ifo_slots')
        .select('student_id, day, period, subject:subjects(name, allows_pullout)')
        .in('student_id', studentIds).eq('academic_year_id', currentYear?.id).eq('term', term)
    : { data: [] }
  const ifoByStudent: Record<string, { day: number; period: number; name: string; allowsPullout: boolean }[]> = {}
  ;(ifoSlotsRaw || []).forEach((s: any) => {
    if (!ifoByStudent[s.student_id]) ifoByStudent[s.student_id] = []
    ifoByStudent[s.student_id].push({ day: s.day, period: s.period, name: s.subject?.name || '', allowsPullout: s.subject?.allows_pullout || false })
  })

  const studentSchedule: Record<string, Record<string, { name: string; allowsPullout: boolean }> | null> = {}
  ;(myStudents || []).forEach(s => {
    const info = classByStudent[s.id]
    if (info?.form === 'ifo') {
      const ifo = ifoByStudent[s.id]
      if (!ifo || ifo.length === 0) { studentSchedule[s.id] = null; return }
      const grid: Record<string, { name: string; allowsPullout: boolean }> = {}
      ifo.forEach(h => {
        const ifoRange = IFO_PERIOD_RANGE[h.period]
        if (!ifoRange) return
        Object.entries(THERAPIST_PERIOD_RANGE).forEach(([per, range]) => {
          if (overlaps(ifoRange, range)) grid[`${h.day}-${per}`] = { name: h.name, allowsPullout: h.allowsPullout }
        })
      })
      studentSchedule[s.id] = grid
    } else if (info?.classId) {
      const schedId = classSchedById[info.classId]
      studentSchedule[s.id] = schedId ? (slotsBySchedule[schedId] || {}) : null
    } else studentSchedule[s.id] = null
  })

  const { data: otherSlots } = studentIds.length > 0
    ? await supabase.from('therapist_slots')
        .select('student_id, day, period, schedule:therapist_schedules!inner(staff_id, term, academic_year_id, staff:staff_profiles(first_name, last_name))')
        .in('student_id', studentIds)
    : { data: [] }
  const takenByOthers: Record<string, string> = {}
  ;(otherSlots || []).forEach((s: any) => {
    const sch = s.schedule
    if (!sch) return
    if (sch.term !== term || sch.academic_year_id !== currentYear?.id) return
    if (sch.staff_id === target.id || sch.staff_id === graphOwner) return
    takenByOthers[`${s.student_id}-${s.day}-${s.period}`] = sch.staff ? `${sch.staff.first_name} ${sch.staff.last_name}` : 'друг терапевт'
  })

  const { data: mySchedule } = await supabase
    .from('therapist_schedules').select('id')
    .eq('staff_id', graphOwner).eq('academic_year_id', currentYear?.id).eq('term', term).maybeSingle()
  let mySlots: any[] = []
  if (mySchedule) {
    const { data } = await supabase.from('therapist_slots').select('day, period, student_id').eq('schedule_id', mySchedule.id)
    mySlots = data || []
  }
  const students = (myStudents || []).map(s => ({
    id: s.id,
    name: [s.first_name, s.middle_name ? s.middle_name.charAt(0) + '.' : '', s.last_name].filter(Boolean).join(' '),
    className: classByStudent[s.id]?.className || '',
    form: classByStudent[s.id]?.form || 'daily',
  }))

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto">
      <Link href={viewingOther ? '/schedules?tab=therapists' : '/my-activities'} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 mb-6">
        <ArrowLeft size={15} /> {viewingOther ? 'Назад към Разписания' : 'Назад към моите дейности'}
      </Link>
      {viewingOther && (
        <div className="mb-4 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          <Eye size={15} /> Преглед и редакция на чужд график (като управляващ)
        </div>
      )}
      {note && (
        <div className="mb-4 px-4 py-2.5 rounded-xl bg-violet-50 border border-violet-200 text-violet-800 text-sm">{note}</div>
      )}
      <div className="mb-6">
        <h1 className="text-xl md:text-2xl font-semibold text-slate-800">Седмичен график</h1>
        <p className="text-slate-500 text-sm mt-1">
          {target.first_name} {target.last_name} · {ROLE_LABELS[tRole as keyof typeof ROLE_LABELS]} · {currentYear?.name}
        </p>
      </div>
      <TherapistScheduleGrid
        academicYearId={currentYear?.id || ''}
        term={term}
        specialistName={`${target.first_name} ${target.last_name}`}
        roleLabel={ROLE_LABELS[tRole as keyof typeof ROLE_LABELS] || ''}
        students={students}
        studentSchedule={studentSchedule}
        takenByOthers={takenByOthers}
        existingSlots={mySlots}
        targetStaffId={graphOwner !== me.id ? graphOwner : undefined}
      />
    </div>
  )
}
