import { createClient } from '@/lib/supabase/server'
import { iupPeriod, inIup, iupDoneClasses, iupAccepted, IUP_ROWS_SELECT } from '@/lib/iup-period'
import OutreachBadge from '@/components/OutreachBadge'
import Link from 'next/link'
import { Users, Calendar, Bell, CalendarClock, ClipboardList, ArrowRight } from 'lucide-react'
import { getFullName, getMonthName, formatDate } from '@/lib/utils'
import SharedFiles from './SharedFiles'
import ClassTeacherTabs from './ClassTeacherTabs'
import ExpiringDocsCard from './ExpiringDocsCard'
import ClassTeacherSide, { NewsCard } from './ClassTeacherSide'
import { actingFor } from '@/lib/acting'
// "01" → "I паралелка"; нечислови имена остават както са
function paralelkaTitle(name: string) {
  const m = (name || '').trim().match(/^0*(\d+)$/)
  if (!m) return name || ''
  let n = parseInt(m[1]), r = ''
  for (const [v, t] of [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as [number, string][]) while (n >= v) { r += t; n -= v }
  return `${r} паралелка`
}
export default async function ClassTeacherDashboard({ profile, currentYearId }: any) {
  const supabase = await createClient()
  const now = new Date()
  const month = now.getMonth() + 1
  // едно правило за периода (lib/iup-period)
  const iup = iupPeriod()
  const isSummer = iup.offSeason
  const { data: assignments } = await supabase
    .from('class_teacher_assignments')
    .select('class:classes(*)')
    .in('staff_id', (await actingFor(profile.id)).ids)   // „по образец“ — и паралелката на титуляря
    .eq('academic_year_id', currentYearId)
  const myClasses = assignments?.map((a: any) => a.class).filter(Boolean) || []
  if (myClasses.length === 0) {
    // Учител без паралелка (преподава по паралелки, но не е класен) — общ изглед
    const [{ data: anns }] = await Promise.all([
      supabase.from('announcements').select('*').eq('is_active', true).order('created_at', { ascending: false }).limit(3),
    ])
    return (
      <div className="animate-in fade-in duration-500 space-y-4">
        <div className="flex flex-wrap gap-3">
          <Link href="/my-schedule" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white border border-slate-200 shadow-sm text-sm text-slate-700 hover:border-slate-300 transition-colors">
            <CalendarClock size={16} className="text-slate-400" /> Разписание
          </Link>
          <Link href="/students" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white border border-slate-200 shadow-sm text-sm text-slate-700 hover:border-slate-300 transition-colors">
            <Users size={16} className="text-slate-400" /> Моите ученици
          </Link>
        </div>
        {/* същите карти като при класните: Съобщения · Срокове · Файлове */}
        <ClassTeacherSide announcements={anns || []} files={<SharedFiles bare />} layout="row" />
      </div>
    )
  }
  const classIds = myClasses.map((c: any) => c.id)
  const [{ data: allEnrollments }, { data: iupSubmissions }, { data: announcements }] = await Promise.all([
    supabase.from('student_enrollments')
      .select(`student_id, class_id, education_form,
        student:students(id, first_name, middle_name, last_name, status, external_class,
          therapist_psychologist_id, therapist_speech_id, therapist_rehab_id,
          sending_school:sending_schools(name),
          psy:staff_profiles!students_therapist_psychologist_id_fkey(first_name, last_name),
          spe:staff_profiles!students_therapist_speech_id_fkey(first_name, last_name),
          reh:staff_profiles!students_therapist_rehab_id_fkey(first_name, last_name))`)
      .in('class_id', classIds).eq('academic_year_id', currentYearId),
    supabase.from('monthly_absences').select(IUP_ROWS_SELECT).in('class_id', classIds).eq('year', iup.year).in('month', iup.months.map(x => x.month)),
    supabase.from('announcements').select('*').eq('is_active', true).order('created_at', { ascending: false }).limit(3),
  ])
  const activeEnrollments = (allEnrollments || []).filter((e: any) => e.student?.status === 'active')
  const submittedIds = iupDoneClasses(iupSubmissions as any, iup, new Map(myClasses.map((c: any) => [c.id, c.created_at])), await iupAccepted(supabase))   // ✓ = подадени всички отчети на прозореца
  const iupClasses = myClasses.filter((c: any) => inIup(c.name))
  const iupDue = !isSummer && iup.open && iupClasses.some((c: any) => !submittedIds.has(c.id))
  const studentIds = activeEnrollments.map((e: any) => e.student_id)

  // Родители (по едно име на дете) + ЦОУД записвания
  const [{ data: guardians }, { data: coudEnrolls }] = await Promise.all([
    studentIds.length > 0
      ? supabase.from('student_guardians').select('student_id, full_name, relation').in('student_id', studentIds)
      : Promise.resolve({ data: [] as any[] }),
    studentIds.length > 0
      ? supabase.from('coud_enrollments')
          .select('student_id, coud_group:coud_groups(name)')
          .in('student_id', studentIds).eq('academic_year_id', currentYearId)
      : Promise.resolve({ data: [] as any[] }),
  ])
  const guardianByStudent: Record<string, string> = {}
  ;(guardians || []).forEach((g: any) => {
    if (!guardianByStudent[g.student_id]) guardianByStudent[g.student_id] = g.full_name
  })
  const coudByStudent: Record<string, string> = {}
  ;(coudEnrolls || []).forEach((c: any) => {
    const nm = (c.coud_group as any)?.name
    if (nm) coudByStudent[c.student_id] = nm
  })

  // ЕПЛР екипите на моите деца
  const { data: eplrTeams } = studentIds.length > 0
    ? await supabase.from('eplr_teams')
        .select(`student_id,
          psychologist:staff_profiles!eplr_teams_psychologist_id_fkey(id, first_name, last_name),
          speech_therapist:staff_profiles!eplr_teams_speech_therapist_id_fkey(id, first_name, last_name),
          rehabilitator:staff_profiles!eplr_teams_rehabilitator_id_fkey(id, first_name, last_name)`)
        .in('student_id', studentIds).eq('academic_year_id', currentYearId)
    : { data: [] }
  const eplrByStudent: Record<string, any> = {}
  ;(eplrTeams || []).forEach((e: any) => { eplrByStudent[e.student_id] = e })


  // ── Терапии на моите деца ──
  const { data: therSlots } = studentIds.length > 0
    ? await supabase.from('therapist_slots')
        .select(`day, period, student_id,
          schedule:therapist_schedules!inner(term, academic_year_id,
            staff:staff_profiles(first_name, last_name, role))`)
        .in('student_id', studentIds)
        .eq('schedule.term', 1)
        .eq('schedule.academic_year_id', currentYearId)
    : { data: [] }
  const ROLE_BG: Record<string, string> = {
    psychologist: 'Психолог', speech_therapist: 'Логопед', rehabilitator: 'Рехабилитатор',
  }
  const PERIOD_TIME: Record<number, string> = {
    1: '8:30', 2: '9:15', 3: '10:20', 4: '11:05', 5: '11:50', 6: '12:35', 7: '13:15',
  }
  const studentNameById: Record<string, string> = {}
  activeEnrollments.forEach((e: any) => { studentNameById[e.student_id] = getFullName(e.student) })
  const therapyRows = (therSlots || []).map((slot: any) => {
    const st = slot.schedule?.staff
    return {
      studentId: slot.student_id,
      studentName: studentNameById[slot.student_id] || '',
      day: slot.day,
      period: slot.period,
      time: PERIOD_TIME[slot.period] || '',
      specialist: st ? `${st.first_name} ${st.last_name}` : '',
      role: ROLE_BG[st?.role] || '',
    }
  }).sort((a: any, b: any) =>
    a.day - b.day || a.period - b.period || a.studentName.localeCompare(b.studentName, 'bg')
  )

  // Данни за таб "Моята паралелка" — форма · ЦОУД · родител · училище
  const paralelkaRows = activeEnrollments.map((e: any) => {
    const s = e.student
    return {
      id: s.id,
      name: getFullName(s),
      className: myClasses.find((c: any) => c.id === e.class_id)?.name || '',
      educationForm: e.education_form || 'daily',
      coud: coudByStudent[e.student_id] || '',
      guardian: guardianByStudent[e.student_id] || '',
      sendingSchool: (s.sending_school as any)?.name || '',
      externalClass: (s.external_class || '').toString(),
    }
  }).sort((a: any, b: any) => a.name.localeCompare(b.name, 'bg'))

  // Данни за таб "ЕПЛР"
  const eplrRows = activeEnrollments.map((e: any) => {
    const s = e.student
    const team = eplrByStudent[e.student_id]
    const members: { role: string; name: string; isReal: boolean }[] = []
    if (team?.psychologist) {
      members.push({
        role: 'психолог', name: `${team.psychologist.first_name} ${team.psychologist.last_name}`,
        isReal: s.therapist_psychologist_id === team.psychologist.id,
      })
    }
    if (team?.speech_therapist) {
      members.push({
        role: 'логопед', name: `${team.speech_therapist.first_name} ${team.speech_therapist.last_name}`,
        isReal: s.therapist_speech_id === team.speech_therapist.id,
      })
    }
    if (team?.rehabilitator) {
      members.push({
        role: 'рехаб.', name: `${team.rehabilitator.first_name} ${team.rehabilitator.last_name}`,
        isReal: s.therapist_rehab_id === team.rehabilitator.id,
      })
    }
    return {
      id: s.id,
      name: getFullName(s),
      className: myClasses.find((c: any) => c.id === e.class_id)?.name || '',
      members,
    }
  }).sort((a: any, b: any) => a.name.localeCompare(b.name, 'bg'))
  return (
    <div className="animate-in fade-in duration-500 space-y-4">
      {/* Кампания ИУП: докато въвеждането е отворено и има неподадена паралелка */}
      {iupDue && (
        <Link href="/absences"
          className="group flex flex-wrap items-center gap-4 px-5 py-4 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 ring-4 ring-amber-100 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition">
          <span className="relative flex w-11 h-11 items-center justify-center rounded-xl bg-white border border-amber-200">
            <ClipboardList size={22} className="text-amber-600" />
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75 animate-ping" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-amber-500" />
            </span>
          </span>
          <div className="mr-auto">
            <div className="text-lg font-medium text-[#0f2240]">Отчети реализацията на ИУП — {iup.label}</div>
            <div className="text-sm text-slate-600 font-light">Въвеждането е отворено · срок до {iup.window.split('– ')[1]}</div>
          </div>
          <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 text-white text-sm font-medium group-hover:bg-amber-600 transition">
            Въведи <ArrowRight size={15} />
          </span>
        </Link>
      )}

      {/* Изтичащи документи (по срок, от student_documents) */}
      <div>
        <ExpiringDocsCard studentIds={studentIds} />
      </div>
      {/* Лента на паралелката: коя е, колко деца + разписание и реализация на ИУП */}
      <div className="flex flex-wrap items-center gap-3 px-5 py-3.5 rounded-2xl border border-slate-200/70 bg-white shadow-sm">
        <div className="flex items-center gap-2.5 mr-auto">
          <Users size={18} className="text-sky-500" />
          <span className="text-base font-medium text-[#0f2240]">{myClasses.map((c: any) => paralelkaTitle(c.name)).join(', ')}</span>
          {myClasses.map((c: any) => c.outreach_location && <OutreachBadge key={c.id} location={c.outreach_location} />)}
          <span className="text-sm text-slate-400 font-light">· {activeEnrollments.length} деца</span>
        </div>
        <Link href={`/my-schedule/class?c=${myClasses[0].id}`}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50/50 text-sm text-slate-700 hover:bg-teal-50 hover:shadow-sm transition">
          <CalendarClock size={15} className="text-teal-600" /> Разписание
        </Link>
        <Link href="/absences"
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-sm text-slate-700 hover:shadow-sm transition ${
            isSummer ? 'border-slate-200 bg-slate-50/50 hover:bg-slate-50' : 'border-amber-200 bg-amber-50/40 hover:bg-amber-50'
          }`}>
          <ClipboardList size={15} className={isSummer ? 'text-slate-400' : 'text-amber-600'} />
          Реализация на ИУП
          <span className="text-xs text-slate-500 font-light">
            {isSummer ? `· първи отчет ${iup.window}` : `· ${iup.label} ${iupClasses.map((c: any) => submittedIds.has(c.id) ? '✓' : '—').join(' ')}`}
          </span>
        </Link>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* лявата част: децата (учебните планове са до календара най-горе) */}
        <div className="lg:col-span-2 space-y-4">
          <ClassTeacherTabs paralelkaRows={paralelkaRows} eplrRows={eplrRows} therapyRows={therapyRows} className={myClasses[0].name} classId={myClasses[0].id} />
        </div>
        {/* дясната колона: съобщенията и споделеното от колегите */}
        <div className="space-y-4">
          <NewsCard announcements={announcements || []} />
          <SharedFiles bare />
        </div>
      </div>
    </div>
  )
}
