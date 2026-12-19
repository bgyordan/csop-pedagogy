// Стаята на една паралелка (за учителите). Публикациите, въпросите и посещенията се зареждат в клиента;
// тук: стаята, децата с личните им линкове и родителите (име, телефон), предметите от разписанието (подсказки)
// и правата — кой може да пише (всички педагогически), кой управлява линковете (класният и ръководството).

import { redirect, notFound } from 'next/navigation'
import { actingFor, coversFor } from '@/lib/acting'
import { asMine } from '@/lib/covers'
import { createClient } from '@/lib/supabase/server'
import { BackButton } from '@/components/ui/BackButton'
import { isClassRoomActive, isManagerRole, myClassIds, myCoudGroupIds } from '@/lib/class-rooms'
import { todaySofia } from '@/lib/ores'
import ClassRoomClient from './ClassRoomClient'
import { getStudentLinks } from '@/lib/ores-links'
import { applyRegime, classProgram, kidsWithForm, regimeOf, schoolDaysFrom, type Lesson } from '@/lib/ores-day'
export const dynamic = 'force-dynamic'

export default async function ClassRoomPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ l?: string }> }) {
  const { id } = await params
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: profile } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!profile || ['secretary', 'support'].includes(profile.role)) redirect('/dashboard')

  // „*“ — за да работи и преди SQL файла за ЦОУД стаите (колоната coud_group_id)
  const { data: room } = await supabase.from('class_rooms').select('*, class:classes(name)').eq('id', id).maybeSingle()
  if (!room) notFound()
  const coudId: string | null = (room as any).coud_group_id || null
  const isManager = isManagerRole(profile.role)
  const yearId = (room as any).academic_year_id || ''
  const act = (await actingFor(profile.id)).ids
  // обикновените ми замествания в периода на стаята — часовете на отсъстващия стават мои за тези дни
  const covers = await coversFor(act, (room as any).from_date, (room as any).to_date)
  let coudName = ''
  let teacher = ''   // класният ръководител / учителят ЦОУД — в шапката на стаята
  let canManage = isManager
  if (coudId) {
    // стаята на ЦОУД група: учителят ЦОУД на групата (и ръководството)
    const { data: g } = await supabase.from('coud_groups').select('name, teacher_id').eq('id', coudId).maybeSingle()
    coudName = (g as any)?.name || ''
    if ((g as any)?.teacher_id) {
      const { data: t } = await supabase.from('staff_profiles').select('first_name, last_name').eq('id', (g as any).teacher_id).maybeSingle()
      teacher = t ? `${(t as any).first_name || ''} ${(t as any).last_name || ''}`.trim() : ''
    }
    const mineG = !!g && act.includes((g as any).teacher_id)
    if (!isManager && !mineG) redirect('/rooms')
    canManage = isManager || mineG
  } else {
    if (!isManager) {
      const mine = await myClassIds(supabase, profile.id, yearId, [...act, ...covers.map(c => c.absentId)])
      if (!mine.has(room.class_id)) redirect('/rooms')
    }
    const { data: ct } = await supabase.from('class_teacher_assignments').select('staff_id').eq('class_id', room.class_id).in('staff_id', act).limit(1)
    canManage = isManager || (ct || []).length > 0
    const { data: cts } = await supabase.from('class_teacher_assignments').select('staff_id').eq('class_id', room.class_id).eq('academic_year_id', yearId)
    const ctIds = ((cts || []) as any[]).map(c => c.staff_id).filter(Boolean)
    const { data: ctNames } = ctIds.length ? await supabase.from('staff_profiles').select('first_name, last_name').in('id', ctIds) : { data: [] as any[] }
    teacher = ((ctNames || []) as any[]).map(t => `${t.first_name || ''} ${t.last_name || ''}`.trim()).filter(Boolean).join(', ')
  }

  const { data: mem } = await supabase.from('class_room_members')
    .select('id, student_id, token, revoked_at, student:students(first_name, last_name, status)').eq('room_id', id)
  const studentIds = (mem || []).map((m: any) => m.student_id)
  const { data: guardians } = studentIds.length
    ? await supabase.from('student_guardians').select('student_id, full_name, relation, phone').in('student_id', studentIds)
    : { data: [] as any[] }
  const gBy: Record<string, any[]> = {}
  ;(guardians || []).forEach((g: any) => { (gBy[g.student_id] = gBy[g.student_id] || []).push({ name: g.full_name, relation: g.relation, phone: g.phone }) })
  // единственият линк на всяко дете (null = SQL-ът за ОРЕС v2 още не е пуснат → старите линкове по стая)
  const links = await getStudentLinks(supabase, studentIds)
  // изпратен ли е линкът на родителя (без SQL файла 2026-12-14_parent_links_sent.sql — няма данни)
  const { data: sentRows } = studentIds.length ? await supabase.from('student_links').select('student_id, sent_at').in('student_id', studentIds) : { data: [] as any[] }
  const sentBy: Record<string, string | null> = {}
  ;((sentRows || []) as any[]).forEach(r => { sentBy[r.student_id] = r.sent_at || null })
  // ИФО децата (в стаята на паралелката): общите публикации за паралелката не са за тях — не се броят във „видели“
  const ifoSet = new Set<string>()
  if (!coudId && yearId && studentIds.length) {
    const { data: ef } = await supabase.from('student_enrollments').select('student_id, education_form').eq('academic_year_id', yearId).in('student_id', studentIds)
    ;(ef || []).forEach((e: any) => { if (e.education_form === 'ifo') ifoSet.add(e.student_id) })
  }
  const members = (mem || []).map((m: any) => ({
    ifo: ifoSet.has(m.student_id),
    id: m.id as string, studentId: m.student_id as string, token: m.token as string, revokedAt: m.revoked_at as string | null,
    link: links?.[m.student_id]?.token || null, linkRevoked: !!links?.[m.student_id]?.revoked,
    firstName: m.student?.first_name || '', name: `${m.student?.first_name || ''} ${m.student?.last_name || ''}`.trim(),
    active: m.student?.status === 'active', guardians: gBy[m.student_id] || [], sentAt: sentBy[m.student_id] || null,
  })).sort((a, b) => a.name.localeCompare(b.name, 'bg'))

  // деца, записани в паралелката след отварянето (за бутона „Добави новите деца“)
  let missing = 0
  if (canManage) {
    const have = new Set(studentIds)
    if (coudId) {
      const { data: ce } = await supabase.from('coud_enrollments').select('student_id, student:students(status)').eq('coud_group_id', coudId)
      missing = new Set((ce || []).filter((e: any) => e.student?.status === 'active' && !have.has(e.student_id)).map((e: any) => e.student_id)).size
    } else {
      let q = supabase.from('student_enrollments').select('student_id, student:students(status)').eq('class_id', room.class_id)
      if (yearId) q = q.eq('academic_year_id', yearId)
      const { data: enr } = await q
      missing = (enr || []).filter((e: any) => e.student?.status === 'active' && !have.has(e.student_id)).length
    }
  }

  // предметите от разписанието на паралелката — подсказки за полето „Предмет/дейност“
  const { data: scheds } = coudId ? { data: [] as any[] } : await supabase.from('class_schedules').select('id').eq('class_id', room.class_id).eq('academic_year_id', yearId)
  const subjects = new Set<string>()
  if ((scheds || []).length) {
    const { data: sl } = await supabase.from('schedule_slots').select('subject:subjects(name)').in('schedule_id', (scheds || []).map((s: any) => s.id))
    ;(sl || []).forEach((r: any) => { if (r.subject?.name) subjects.add(r.subject.name) })
  }

  // постоянният линк за Meet на паралелката (без SQL файла 2026-12-13_class_meet.sql — няма)
  const { data: cm, error: cmErr } = coudId ? { data: null, error: true } : await supabase.from('classes').select('meet_url').eq('id', room.class_id).maybeSingle()
  const classMeet = cmErr ? null : ((cm as any)?.meet_url as string | null) || ''

  // дневната програма по разписанието: днес (или от първия ден, ако стаята предстои) и следващите учебни дни
  const today = todaySofia()
  const live = isClassRoomActive(room as any, today)
  const upcoming = !room.closed_at && room.from_date > today
  let days: { date: string; lessons: Lesson[] }[] = []
  if ((live || upcoming) && yearId && !coudId) {   // ЦОУД — без разписание
    const kids = await kidsWithForm(supabase, yearId, members.filter(m => m.active && !m.revokedAt).map(m => m.studentId))
    const dates = await schoolDaysFrom(supabase, upcoming ? room.from_date : today, room.to_date, 4)
    // дошли от „Моят план“ / „План“ за по-далечен ден — и този ден, за да се намери часът (дете, предмет)
    const want = (sp.l || '').split('|')[0]
    if (/^\d{4}-\d{2}-\d{2}$/.test(want) && !dates.includes(want) && want >= room.from_date && want <= room.to_date) dates.push(want)
    days = await Promise.all(dates.map(async date => ({ date, lessons: asMine(applyRegime(await classProgram(supabase, { classId: room.class_id, yearId, date, kids }), regimeOf(room)), covers, profile.id) })))
  }

  return (
    <div className="p-4 md:p-8 max-w-6xl">
      <BackButton fallback="/rooms" />
      <ClassRoomClient
        room={{
          id: room.id, classId: room.class_id, coud: !!coudId, regime: regimeOf(room), regimeReady: 'day_start' in (room as any), yearId, className: coudId ? coudName : (room as any).class?.name || '—', from: room.from_date, to: room.to_date,
          reason: room.reason, closedAt: room.closed_at, toBeforeClose: (room as any).to_date_before_close || null, teacher,
        }}
        live={live}
        upcoming={upcoming}
        today={today} days={days} initialLesson={sp.l || ''} classMeet={classMeet}
        meId={profile.id} isManager={isManager} canManage={canManage} canLinks={coudId ? isManager : canManage}
        isTherapist={['psychologist', 'speech_therapist', 'rehabilitator'].includes(profile.role)}
        members={members} missing={missing}
        subjects={Array.from(subjects).sort((a, b) => a.localeCompare(b, 'bg'))}
      />
    </div>
  )
}
