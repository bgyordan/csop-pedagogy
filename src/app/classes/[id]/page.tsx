import { createClient } from '@/lib/supabase/server'
import OutreachBadge from '@/components/OutreachBadge'
import StudentWorkDocs from '@/app/students/[id]/StudentWorkDocs'
import { DocCount } from '@/components/DocCounts'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { BackButton } from '@/components/ui/BackButton'
import { getFullName } from '@/lib/utils'
import { Users, Coffee, FolderOpen, IdCard, MonitorSmartphone, ArrowRight } from 'lucide-react'
import { isClassRoomActive } from '@/lib/class-rooms'
import ClassTeachersSection from './ClassTeachersSection'
import AddStudentsSection from './AddStudentsSection'
import ClassScheduleWord from './ClassScheduleWord'
import CurriculumPlan from '@/components/curriculum/CurriculumPlan'
import { loadCurriculum } from '@/lib/curriculum'
import { isOresActive, todaySofia, ORES_ACTIVE_COLS } from '@/lib/ores'
import { canOpenClass } from '@/lib/child-access'
export default async function ClassDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: currentYear } = await supabase
    .from('academic_years').select('*').eq('is_current', true).single()
  const { data: cls } = await supabase
    .from('classes').select('*').eq('id', id).single()
  if (!cls) notFound()
  const [{ data: enrollments }, { data: assignments }, { data: myProfile }, { data: allStaff }] = await Promise.all([
    supabase.from('student_enrollments').select('*, student:students(*, sending_school:sending_schools(name, city))').eq('class_id', id).eq('academic_year_id', currentYear?.id),
    supabase.from('class_teacher_assignments').select('id, staff_id, staff:staff_profiles(id, first_name, middle_name, last_name, is_active)').eq('class_id', id).eq('academic_year_id', currentYear?.id),
    supabase.from('staff_profiles').select('id, role, is_coordinator').eq('user_id', user.id).single(),
    supabase.from('staff_profiles').select('id, first_name, middle_name, last_name').eq('is_active', true).order('first_name'),
  ])
  if (!(await canOpenClass(supabase, myProfile as any, id, currentYear?.id))) redirect('/classes')
  const students = (enrollments?.map(e => e.student).filter((s: any) => s && s.status === 'active') || [])
    .sort((a: any, b: any) => getFullName(a).localeCompare(getFullName(b), 'bg'))
  const formByStudent = new Map<string, string>((enrollments || []).map((e: any) => [e.student_id, e.education_form || 'daily']))
  const canManageTeachers = ['admin', 'zdud'].includes(myProfile?.role || '')
  const canManageStudents = ['admin', 'zdud'].includes(myProfile?.role || '') || myProfile?.is_coordinator === true
  const teacherList = (assignments || [])
    .filter((a: any) => a.staff && a.staff.is_active !== false)
    .map((a: any) => ({
      assignmentId: a.id,
      id: a.staff?.id || a.staff_id,
      name: a.staff ? getFullName(a.staff) : '—',
    }))
  const teachers = teacherList.map(t => t.name)
  // Общите файлове на паралелката (Drive): класният + админ/директор/ЗДУД
  const canSeeClassDocs = ['admin', 'director', 'zdud'].includes(myProfile?.role || '') || teacherList.some(t => t.id === myProfile?.id)
  const staffOptions = (allStaff || []).map((s: any) => ({ id: s.id, name: getFullName(s) }))
  let unassignedList: { id: string; name: string; isNew: boolean }[] = []
  if (canManageStudents) {
    const { data: allEnrolled } = await supabase
      .from('student_enrollments').select('student_id').eq('academic_year_id', currentYear?.id)
    const enrolledIds = new Set((allEnrolled || []).map(e => e.student_id))
    const { data: allActive } = await supabase
      .from('students').select('id, first_name, middle_name, last_name, is_new').eq('status', 'active')
    unassignedList = (allActive || [])
      .filter((s: any) => !enrolledIds.has(s.id))
      .map((s: any) => ({ id: s.id, name: getFullName(s), isNew: !!s.is_new }))
      .sort((a, b) => a.name.localeCompare(b.name, 'bg'))
  }
  // ── ЦДО (ЦОУД) данни за учениците в тази паралелка ──
  const studentIds = students.map((s: any) => s.id)
  const coudMap = new Map<string, { group: string; teacher: string }>()
  // Терапевтите на децата (кратко име) и активни ОРЕС
  const staffName = new Map<string, string>((allStaff || []).map((s: any) => [s.id, `${s.first_name} ${s.last_name}`]))
  const todayStr = new Date().toISOString().slice(0, 10)
  const { data: oresRows } = studentIds.length
    ? await supabase.from('student_ores').select(ORES_ACTIVE_COLS).in('student_id', studentIds).lte('from_date', todaySofia())
    : { data: [] as any[] }
  const oresSet = new Set((oresRows || []).filter((o: any) => isOresActive(o)).map((o: any) => o.student_id))
  if (studentIds.length > 0) {
    const { data: coudEnr } = await supabase
      .from('coud_enrollments')
      .select('student_id, coud_group:coud_groups(name, teacher:staff_profiles(first_name, last_name))')
      .eq('academic_year_id', currentYear?.id)
      .in('student_id', studentIds)
    ;(coudEnr || []).forEach((e: any) => {
      const g = e.coud_group
      if (g) {
        const t = g.teacher ? `${g.teacher.first_name} ${g.teacher.last_name}` : ''
        coudMap.set(e.student_id, { group: g.name, teacher: t })
      }
    })
  }
  // ── Разписание на паралелката (I срок, всички учители) за Word ──
  const scheduleTerm = 1
  const { data: classSched } = await supabase
    .from('class_schedules').select('id')
    .eq('class_id', id).eq('academic_year_id', currentYear?.id).eq('term', scheduleTerm).maybeSingle()
  const scheduleSlots: Record<string, string> = {}
  let scheduleMaxPeriod = 6
  if (classSched) {
    const { data: slots } = await supabase
      .from('schedule_slots').select('day, period, subject:subjects(name)')
      .eq('schedule_id', classSched.id)
    ;(slots || []).forEach((sl: any) => {
      if (sl.subject?.name) scheduleSlots[`${sl.day}-${sl.period}`] = sl.subject.name
      if (sl.period === 7) scheduleMaxPeriod = 7
    })
  }
  // ── Онлайн стая на паралелката (грипна ваканция) — ако е отворена, бутон към нея ──
  const { data: roomRows } = await supabase.from('class_rooms').select('id, from_date, to_date, closed_at, reason').eq('class_id', id)
  const liveRoom = (roomRows || []).find((r: any) => isClassRoomActive(r)) as any
  // ── Учебен план от НЕИСПУО (справочно) ──
  const plan = await loadCurriculum(supabase, currentYear?.id, { classId: id })
  return (
    <div className="p-4 md:p-8">
      <BackButton href="/classes" label="Паралелки" />
      <div className="mb-6">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl md:text-2xl font-semibold text-slate-800 flex items-center gap-2 flex-wrap">Паралелка {cls.name}{cls.outreach_location && <OutreachBadge location={cls.outreach_location} />}{cls.eplr_class_teacher_only && <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-sky-100 text-sky-700" title="ЕПЛР екипът е само класният ръководител (отметка в Разпределение на ЕПЛР екипи)">ЕПЛР: само класен</span>}</h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1">
              <p className="text-slate-500 text-sm">{students.length} ученика · {currentYear?.name}</p>
              {teachers.length > 0 && (
                <p className="text-slate-500 text-sm">Класен: {teacherList.map((t, i) => <span key={t.id}>{i > 0 && ', '}<Link href={`/staff/${t.id}`} className="font-semibold text-slate-700 hover:text-[#0f2240] hover:underline">{t.name}</Link></span>)}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {!['secretary', 'support'].includes(myProfile?.role || '') && (
              <Link href={`/passports?class=${id}`} target="_blank"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-700 hover:border-[#0f2240]">
                <IdCard size={15} /> Паспорти на децата
              </Link>
            )}
            <ClassScheduleWord className={cls.name} yearName={currentYear?.name || ''} slots={scheduleSlots} maxPeriod={scheduleMaxPeriod} term={scheduleTerm} />
          </div>
        </div>
      </div>
      {liveRoom && !['secretary', 'support'].includes(myProfile?.role || '') && (
        <Link href={`/rooms/${liveRoom.id}`}
          className="group flex items-center gap-3 mb-5 px-5 py-3 rounded-2xl border border-sky-200 bg-sky-50/60 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all">
          <MonitorSmartphone size={18} className="text-sky-700" />
          <span className="text-sm text-slate-800">Онлайн стаята на паралелката е отворена до {liveRoom.to_date.split('-').reverse().join('.')}{liveRoom.reason ? ` · ${liveRoom.reason}` : ''}</span>
          <span className="ml-auto inline-flex items-center gap-1 text-[13px] text-sky-800">Влез <ArrowRight size={14} className="group-hover:translate-x-0.5 transition-transform" /></span>
        </Link>
      )}
      <ClassTeachersSection
        classId={id}
        academicYearId={currentYear?.id || ''}
        teachers={teacherList}
        options={staffOptions}
        canManage={canManageTeachers}
      />
      <AddStudentsSection
        classId={id}
        className={cls.name}
        academicYearId={currentYear?.id || ''}
        unassigned={unassignedList}
        canManage={canManageStudents}
      />
      {/* ДЕСКТОП: таблица — Име · Училище · Клас · ЦДО */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead className="bg-slate-50/70 border-b border-slate-200">
              <tr className="[&>th]:border-r [&>th]:border-slate-100 [&>th:last-child]:border-r-0">
                <th className="text-left px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest">Ученик</th>
                <th className="text-left px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest">Изпращащо училище · клас</th>
                <th className="text-left px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest">Терапевти</th>
                <th className="text-left px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest">ЦДО</th>
                <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest">Документи</th>
              </tr>
            </thead>
            <tbody>
              {students.map((student: any, idx: number) => {
                const school = student.sending_school
                const schoolName = school ? `${school.name} — ${school.city}` : (student.sending_school_other || '—')
                const coud = coudMap.get(student.id)
                return (
                  <tr key={student.id}
                      className={`border-b border-slate-100 hover:bg-blue-50/40 transition-colors [&>td]:border-r [&>td]:border-slate-100 [&>td:last-child]:border-r-0 ${idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}`}>
                    <td className="px-4 py-2.5">
                      <Link href={`/students/${student.id}`} className="font-medium text-slate-800 hover:text-blue-700 hover:underline transition-colors">
                        {getFullName(student)}
                      </Link>
                      <div className="flex flex-wrap gap-1 mt-0.5">
                        {formByStudent.get(student.id) === 'ifo' && <span className="text-[9px] font-bold px-1.5 py-px rounded bg-slate-100 text-slate-600">ИФО</span>}
                        {oresSet.has(student.id) && <span className="text-[9px] font-bold px-1.5 py-px rounded bg-amber-50 text-amber-700 border border-amber-200">ОРЕС</span>}
                        {student.is_new && <span className="text-[9px] font-bold px-1.5 py-px rounded bg-violet-50 text-violet-700 border border-violet-200">НОВ</span>}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">
                      <div className="truncate max-w-[260px]" title={schoolName}>{schoolName}</div>
                      {student.external_class && <div className="text-slate-600">{student.external_class}{student.external_class_letter ? ` ${student.external_class_letter}` : ''} клас</div>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 leading-relaxed">
                      {([['Псих.', student.therapist_psychologist_id], ['Лог.', student.therapist_speech_id], ['Рех.', student.therapist_rehab_id], ['Рех. 2', student.therapist_rehab2_id]] as [string, string | null][])
                        .filter(([, sid]) => sid && staffName.get(sid))
                        .map(([l, sid]) => <div key={l}><span className="text-slate-400">{l}</span> {staffName.get(sid!)}</div>)}
                      {!student.therapist_psychologist_id && !student.therapist_speech_id && !student.therapist_rehab_id && !student.therapist_rehab2_id && <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {coud ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Coffee size={13} className="text-orange-400 flex-shrink-0" />
                          <span className="text-slate-700 font-medium">{coud.group}</span>
                          {coud.teacher && <span className="text-slate-400">· {coud.teacher}</span>}
                        </span>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-2.5 text-center"><DocCount id={student.id} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!students.length && <div className="text-center py-12 text-slate-400 text-sm">Няма ученици</div>}
      </div>
      {/* МОБИЛЕН: карти */}
      <div className="md:hidden space-y-2">
        {!students.length && <div className="text-center py-12 text-slate-400 text-sm">Няма ученици</div>}
        {students.map((student: any) => {
          const school = student.sending_school
          const schoolName = school ? `${school.name} — ${school.city}` : (student.sending_school_other || '—')
          const coud = coudMap.get(student.id)
          return (
            <Link key={student.id} href={`/students/${student.id}`}
              className="block bg-white rounded-xl border border-slate-200 p-3.5 hover:shadow-sm transition-shadow">
              <div className="font-medium text-slate-800 text-sm">{getFullName(student)}</div>
              <div className="mt-1.5 space-y-1 text-xs text-slate-500">
                <div className="flex items-center gap-1.5"><Users size={12} className="text-slate-400" />{schoolName}{student.external_class ? ` · ${student.external_class} клас` : ''}</div>
                {coud && (
                  <div className="flex items-center gap-1.5">
                    <Coffee size={12} className="text-orange-400" />
                    <span className="text-slate-600 font-medium">{coud.group}</span>
                    {coud.teacher && <span className="text-slate-400">· {coud.teacher}</span>}
                  </div>
                )}
              </div>
            </Link>
          )
        })}
      </div>
      <div className="mt-8">
        <CurriculumPlan mode="class" lines={plan.lines} importedAt={plan.importedAt} title={`Учебен план на паралелка ${cls.name}`} compact />
      </div>
      {canSeeClassDocs && (
        <div className="mt-8">
          <h2 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2"><FolderOpen size={16} className="text-sky-500" /> Документи на паралелката</h2>
          <StudentWorkDocs classId={id} />
        </div>
      )}
    </div>
  )
}
