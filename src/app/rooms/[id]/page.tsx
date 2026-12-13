// Стаята на една паралелка (за учителите). Публикациите, въпросите и посещенията се зареждат в клиента;
// тук: стаята, децата с личните им линкове и родителите (име, телефон), предметите от разписанието (подсказки)
// и правата — кой може да пише (всички педагогически), кой управлява линковете (класният и ръководството).

import { redirect, notFound } from 'next/navigation'
import { actingFor } from '@/lib/acting'
import { createClient } from '@/lib/supabase/server'
import { BackButton } from '@/components/ui/BackButton'
import { isClassRoomActive, isManagerRole, myClassIds } from '@/lib/class-rooms'
import { todaySofia } from '@/lib/ores'
import ClassRoomClient from './ClassRoomClient'
import { getStudentLinks } from '@/lib/ores-links'
import { classProgram, kidsWithForm, schoolDaysFrom, type Lesson } from '@/lib/ores-day'
export const dynamic = 'force-dynamic'

export default async function ClassRoomPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ l?: string }> }) {
  const { id } = await params
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: profile } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!profile || ['secretary', 'support'].includes(profile.role)) redirect('/dashboard')

  const { data: room } = await supabase.from('class_rooms')
    .select('id, class_id, academic_year_id, from_date, to_date, reason, closed_at, to_date_before_close, class:classes(name)').eq('id', id).maybeSingle()
  if (!room) notFound()
  const isManager = isManagerRole(profile.role)
  const yearId = (room as any).academic_year_id || ''
  if (!isManager) {
    const mine = await myClassIds(supabase, profile.id, yearId, (await actingFor(profile.id)).ids)
    if (!mine.has(room.class_id)) redirect('/rooms')
  }
  const { data: ct } = await supabase.from('class_teacher_assignments').select('staff_id').eq('class_id', room.class_id).in('staff_id', (await actingFor(profile.id)).ids).limit(1)
  const canManage = isManager || (ct || []).length > 0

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
  const members = (mem || []).map((m: any) => ({
    id: m.id as string, studentId: m.student_id as string, token: m.token as string, revokedAt: m.revoked_at as string | null,
    link: links?.[m.student_id]?.token || null, linkRevoked: !!links?.[m.student_id]?.revoked,
    firstName: m.student?.first_name || '', name: `${m.student?.first_name || ''} ${m.student?.last_name || ''}`.trim(),
    active: m.student?.status === 'active', guardians: gBy[m.student_id] || [],
  })).sort((a, b) => a.name.localeCompare(b.name, 'bg'))

  // деца, записани в паралелката след отварянето (за бутона „Добави новите деца“)
  let missing = 0
  if (canManage) {
    let q = supabase.from('student_enrollments').select('student_id, student:students(status)').eq('class_id', room.class_id)
    if (yearId) q = q.eq('academic_year_id', yearId)
    const { data: enr } = await q
    const have = new Set(studentIds)
    missing = (enr || []).filter((e: any) => e.student?.status === 'active' && !have.has(e.student_id)).length
  }

  // предметите от разписанието на паралелката — подсказки за полето „Предмет/дейност“
  const { data: scheds } = await supabase.from('class_schedules').select('id').eq('class_id', room.class_id).eq('academic_year_id', yearId)
  const subjects = new Set<string>()
  if ((scheds || []).length) {
    const { data: sl } = await supabase.from('schedule_slots').select('subject:subjects(name)').in('schedule_id', (scheds || []).map((s: any) => s.id))
    ;(sl || []).forEach((r: any) => { if (r.subject?.name) subjects.add(r.subject.name) })
  }

  // постоянният линк за Meet на паралелката (без SQL файла 2026-12-13_class_meet.sql — няма)
  const { data: cm, error: cmErr } = await supabase.from('classes').select('meet_url').eq('id', room.class_id).maybeSingle()
  const classMeet = cmErr ? null : ((cm as any)?.meet_url as string | null) || ''

  // дневната програма по разписанието: днес (или от първия ден, ако стаята предстои) и следващите учебни дни
  const today = todaySofia()
  const live = isClassRoomActive(room as any, today)
  const upcoming = !room.closed_at && room.from_date > today
  let days: { date: string; lessons: Lesson[] }[] = []
  if ((live || upcoming) && yearId) {
    const kids = await kidsWithForm(supabase, yearId, members.filter(m => m.active && !m.revokedAt).map(m => m.studentId))
    const dates = await schoolDaysFrom(supabase, upcoming ? room.from_date : today, room.to_date, 4)
    days = await Promise.all(dates.map(async date => ({ date, lessons: await classProgram(supabase, { classId: room.class_id, yearId, date, kids }) })))
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl">
      <BackButton fallback="/rooms" />
      <ClassRoomClient
        room={{
          id: room.id, classId: room.class_id, yearId, className: (room as any).class?.name || '—', from: room.from_date, to: room.to_date,
          reason: room.reason, closedAt: room.closed_at, toBeforeClose: (room as any).to_date_before_close || null,
        }}
        live={live}
        upcoming={upcoming}
        today={today} days={days} initialLesson={sp.l || ''} classMeet={classMeet}
        meId={profile.id} isManager={isManager} canManage={canManage}
        members={members} missing={missing}
        subjects={Array.from(subjects).sort((a, b) => a.localeCompare(b, 'bg'))}
      />
    </div>
  )
}
