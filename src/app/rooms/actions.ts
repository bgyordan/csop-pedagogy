'use server'

// Стаи на паралелките — действията на управата и класния.
//  • openClassRooms: отваря стая за избраните паралелки и ЦОУД групи за период; всяко активно дете влиза с единствения си линк.
//  • closeClassRoom / reopenClassRoom: затваря днес (линковете спират веднага) / връща предишната крайна дата.
//  • deleteEmptyRoom: стая, отворена по грешка — само ако още няма публикации.
//  • syncMembers: добавя деца, записани в паралелката след отварянето.
//  • setStudentLink: ЕДИНСТВЕНИЯТ линк на детето — спри / пусни отново / нов (старият спира да работи).
//  • stopLink / newLink: старите линкове по стая (за стаи отпреди единния линк).
//  • setClassMeet: постоянният линк за Meet на паралелката (часове на живо).
// Правата пази базата (RLS) — тук само проверките, които правят съобщенията разбираеми.

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { isManagerRole, myClassIds } from '@/lib/class-rooms'
import { actingFor, coversFor } from '@/lib/acting'
import { asMine, coverMatch } from '@/lib/covers'
import { todaySofia } from '@/lib/ores'
import { applyRegime, classProgram, coverLessons, dayInfo, defaultPublishTime, kidsWithForm, lessonKey, regimeOf, sofiaToISO } from '@/lib/ores-day'

async function me() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { supabase, profile: null }
  const { data: profile } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  return { supabase, profile }
}

// активните деца, записани в паралелката за годината
async function classKids(supabase: any, classId: string, yearId: string | null) {
  let q = supabase.from('student_enrollments').select('student_id, student:students(status)').eq('class_id', classId)
  if (yearId) q = q.eq('academic_year_id', yearId)
  const { data } = await q
  return ((data || []) as any[]).filter(e => e.student?.status === 'active').map(e => e.student_id as string)
}

// активните деца в ЦОУД групата (за годината на групата)
async function coudKids(supabase: any, groupId: string) {
  const { data } = await supabase.from('coud_enrollments').select('student_id, student:students(status)').eq('coud_group_id', groupId)
  return Array.from(new Set(((data || []) as any[]).filter(e => e.student?.status === 'active').map(e => e.student_id as string)))
}

// Отваря стаи за паралелки и ЦОУД групи за един и същ период. Заетите (вече има стая, застъпваща периода) се прескачат.
export type RegimeIn = { dayStart: string; lessonMin: number; breakMin: number } | null

const regimeErr = (r: RegimeIn) => !r ? null
  : !/^\d{1,2}:\d{2}$/.test(r.dayStart) ? 'Невалиден начален час'
  : !(r.lessonMin >= 10 && r.lessonMin <= 60) ? 'Часът трябва да е между 10 и 60 минути'
  : !(r.breakMin >= 0 && r.breakMin <= 30) ? 'Междучасието трябва да е между 0 и 30 минути' : null
const regimeCols = (r: RegimeIn) => (r ? { day_start: r.dayStart, lesson_min: r.lessonMin, break_min: r.breakMin } : {})

export async function openClassRooms(classIds: string[], from: string, to: string, reason: string, coudIds: string[] = [], regime: RegimeIn = null) {
  const { supabase, profile } = await me()
  if (!profile || !isManagerRole(profile.role)) return { error: 'Стаи отваря само ръководството' }
  if (!classIds.length && !coudIds.length) return { error: 'Изберете поне една паралелка или ЦОУД група' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return { error: 'Изберете начална и крайна дата' }
  if (to < from) return { error: 'Крайната дата е преди началната' }
  const rErr = regimeErr(regime)
  if (rErr) return { error: rErr }

  const { data: year } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
  const [{ data: exC }, { data: exG }] = await Promise.all([
    classIds.length
      ? supabase.from('class_rooms').select('class_id').in('class_id', classIds).is('closed_at', null).lte('from_date', to).gte('to_date', from)
      : Promise.resolve({ data: [] as any[] }),
    coudIds.length
      ? supabase.from('class_rooms').select('coud_group_id').in('coud_group_id', coudIds).is('closed_at', null).lte('from_date', to).gte('to_date', from)
      : Promise.resolve({ data: [] as any[] }),
  ])
  const busyC = new Set((exC || []).map((r: any) => r.class_id))
  const busyG = new Set((exG || []).map((r: any) => r.coud_group_id))
  const todo = [
    ...classIds.filter(id => !busyC.has(id)).map(id => ({ class_id: id as string | null, coud_group_id: null as string | null })),
    ...coudIds.filter(id => !busyG.has(id)).map(id => ({ class_id: null as string | null, coud_group_id: id as string | null })),
  ]

  let opened = 0
  for (const t of todo) {
    const { data: room, error } = await supabase.from('class_rooms').insert({
      ...(t.class_id ? { class_id: t.class_id } : { coud_group_id: t.coud_group_id }),   // без SQL-а за ЦОУД колоната я няма
      ...regimeCols(regime),   // режим на деня при ОРЕС (без него — обичайното разписание)
      academic_year_id: year?.id || null, from_date: from, to_date: to,
      reason: reason.trim() || null, created_by: profile.id,
    }).select('id').single()
    if (error || !room) {
      const m = error?.message || ''
      return { error: 'Грешка при отваряне: ' + (/day_start|lesson_min|break_min/.test(m) ? 'пуснете SQL файла 2026-12-15_ores_plan.sql (режим на деня)'
        : /class_rooms_one_target|coud_group_id/.test(m) ? 'пуснете SQL файла 2026-12-14_coud_rooms.sql' : m), opened }
    }
    const kids = t.class_id ? await classKids(supabase, t.class_id, year?.id || null) : await coudKids(supabase, t.coud_group_id!)
    if (kids.length) {
      const { error: e2 } = await supabase.from('class_room_members').insert(kids.map(student_id => ({ room_id: room.id, student_id })))
      if (e2) return { error: 'Стаята е отворена, но децата не се добавиха: ' + e2.message, opened }
      // единственият линк на всяко дете (ако го няма — създава се; ако родителят вече го има — същият)
      await supabase.rpc('ensure_student_links', { p_students: kids })
    }
    opened++
  }
  revalidatePath('/rooms')
  revalidatePath('/dashboard')
  return { ok: true, opened, skipped: busyC.size + busyG.size }
}

export async function closeClassRoom(roomId: string) {
  const { supabase, profile } = await me()
  if (!profile || !isManagerRole(profile.role)) return { error: 'Стая затваря само ръководството' }
  const { data: r } = await supabase.from('class_rooms').select('to_date').eq('id', roomId).single()
  if (!r) return { error: 'Стаята не е намерена' }
  const today = todaySofia()
  const { error } = await supabase.from('class_rooms').update({
    closed_at: new Date().toISOString(), closed_by: profile.id,
    to_date_before_close: r.to_date, to_date: r.to_date > today ? today : r.to_date,
  }).eq('id', roomId)
  if (error) return { error: error.message }
  revalidatePath('/rooms'); revalidatePath(`/rooms/${roomId}`); revalidatePath('/dashboard')
  return { ok: true }
}

export async function reopenClassRoom(roomId: string) {
  const { supabase, profile } = await me()
  if (!profile || !isManagerRole(profile.role)) return { error: 'Стая отваря само ръководството' }
  const { data: r } = await supabase.from('class_rooms').select('to_date, to_date_before_close').eq('id', roomId).single()
  if (!r) return { error: 'Стаята не е намерена' }
  const { error } = await supabase.from('class_rooms').update({
    closed_at: null, closed_by: null, to_date: r.to_date_before_close || r.to_date, to_date_before_close: null,
  }).eq('id', roomId)
  if (error) return { error: error.message }
  revalidatePath('/rooms'); revalidatePath(`/rooms/${roomId}`); revalidatePath('/dashboard')
  return { ok: true }
}

// Промяна на крайната дата (напр. ваканцията е удължена)
// Режимът на деня в стаята (null = обичайното разписание) — ръководството
export async function setRoomRegime(roomId: string, regime: RegimeIn) {
  const { supabase, profile } = await me()
  if (!profile || !isManagerRole(profile.role)) return { error: 'Режима задава ръководството' }
  const rErr = regimeErr(regime)
  if (rErr) return { error: rErr }
  const { error } = await supabase.from('class_rooms')
    .update(regime ? regimeCols(regime) : { day_start: null, lesson_min: null, break_min: null }).eq('id', roomId)
  if (error) return { error: error.message.includes('day_start') ? 'Пуснете SQL файла 2026-12-15_ores_plan.sql' : error.message }
  revalidatePath(`/rooms/${roomId}`)
  return { ok: true }
}

export async function extendClassRoom(roomId: string, to: string) {
  const { supabase, profile } = await me()
  if (!profile || !isManagerRole(profile.role)) return { error: 'Само ръководството' }
  const { data: r } = await supabase.from('class_rooms').select('from_date').eq('id', roomId).single()
  if (!r) return { error: 'Стаята не е намерена' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to < r.from_date) return { error: 'Крайната дата е преди началната' }
  const { error } = await supabase.from('class_rooms').update({ to_date: to }).eq('id', roomId)
  if (error) return { error: error.message }
  revalidatePath('/rooms'); revalidatePath(`/rooms/${roomId}`)
  return { ok: true }
}

export async function deleteEmptyRoom(roomId: string) {
  const { supabase, profile } = await me()
  if (!profile || !isManagerRole(profile.role)) return { error: 'Само ръководството' }
  const { count } = await supabase.from('class_room_posts').select('id', { count: 'exact', head: true }).eq('room_id', roomId)
  if (count) return { error: 'В стаята има публикации — тя е доказателство и не се трие. Затворете я.' }
  const { error } = await supabase.from('class_rooms').delete().eq('id', roomId)
  if (error) return { error: error.message }
  revalidatePath('/rooms'); revalidatePath('/dashboard')
  return { ok: true }
}

export async function syncMembers(roomId: string) {
  const { supabase, profile } = await me()
  if (!profile) return { error: 'Не сте влезли' }
  const { data: r } = await supabase.from('class_rooms').select('*').eq('id', roomId).single()
  if (!r) return { error: 'Стаята не е намерена' }
  const kids = (r as any).coud_group_id ? await coudKids(supabase, (r as any).coud_group_id) : await classKids(supabase, r.class_id, r.academic_year_id)
  const { data: have } = await supabase.from('class_room_members').select('student_id').eq('room_id', roomId)
  const has = new Set((have || []).map((m: any) => m.student_id))
  const add = kids.filter(k => !has.has(k))
  if (!add.length) return { ok: true, added: 0 }
  const { error } = await supabase.from('class_room_members').insert(add.map(student_id => ({ room_id: roomId, student_id })))
  if (error) return { error: error.message.includes('row-level') ? 'Децата добавя класният, учителят ЦОУД или ръководството' : error.message }
  await supabase.rpc('ensure_student_links', { p_students: add })
  revalidatePath(`/rooms/${roomId}`)
  return { ok: true, added: add.length }
}

export async function stopLink(memberId: string, roomId: string) {
  const { supabase } = await me()
  const { data, error } = await supabase.from('class_room_members').update({ revoked_at: new Date().toISOString() }).eq('id', memberId).select('id')
  if (error || !data?.length) return { error: 'Линкове спира класният или ръководството' }
  revalidatePath(`/rooms/${roomId}`)
  return { ok: true }
}

export async function newLink(memberId: string, roomId: string) {
  const { supabase } = await me()
  const { data, error } = await supabase.from('class_room_members')
    .update({ token: crypto.randomUUID(), revoked_at: null }).eq('id', memberId).select('id')
  if (error || !data?.length) return { error: 'Нов линк дава класният или ръководството' }
  revalidatePath(`/rooms/${roomId}`)
  return { ok: true }
}

// Единственият линк на детето: 'stop' — спира; 'resume' — пуска отново същия; 'renew' — нов линк (старият и линковете
// от стаите отпреди спират). Важи за всички стаи на детето наведнъж.
export async function setStudentLink(studentId: string, action: 'stop' | 'resume' | 'renew', path?: string) {
  const { supabase } = await me()
  const { error } = await supabase.rpc('student_link_set', { p_student: studentId, p_action: action })
  if (error) return { error: error.message.includes('Само') ? 'Линка управлява класният ръководител или ръководството' : error.message }
  if (path) revalidatePath(path)
  return { ok: true }
}

// Постоянният линк за Meet на паралелката (часове на живо) — само ръководството; празно = маха го
export async function setClassMeet(classId: string, url: string, path?: string) {
  const { supabase, profile } = await me()
  if (!profile || !isManagerRole(profile.role)) return { error: 'Само ръководството' }
  const v = (url || '').trim()
  if (v && !/^https:\/\/\S+$/i.test(v)) return { error: 'Линкът трябва да започва с https://' }
  const { data, error } = await supabase.from('classes').update({ meet_url: v || null }).eq('id', classId).select('id')
  if (error) return { error: error.message.includes('meet_url') ? 'Пуснете SQL файла 2026-12-13_class_meet.sql' : error.message }
  if (!data?.length) return { error: 'Нямате права да променяте паралелката' }
  if (path) revalidatePath(path)
  return { ok: true }
}

// ── План: седмицата на стаята (пон–пет) с часовете по разписанието и режима на деня ──
// ЦОУД стая — дните без часове (публикацията е „за деня“). Неучебните дни идват със school=false.
export async function getRoomWeek(roomId: string, monday: string) {
  const { supabase, profile } = await me()
  if (!profile) return { error: 'Няма достъп' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(monday)) return { error: 'Невалидна дата' }
  const { data: room } = await supabase.from('class_rooms').select('*').eq('id', roomId).maybeSingle()
  if (!room) return { error: 'Стаята не е намерена' }
  const r: any = room
  const regime = regimeOf(r)
  const dates: string[] = []
  for (let i = 0; i < 5; i++) {
    const d = new Date(`${monday}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i)
    const iso = d.toISOString().slice(0, 10)
    if (iso >= r.from_date && iso <= r.to_date) dates.push(iso)
  }
  const { data: mem } = await supabase.from('class_room_members').select('student_id, revoked_at').eq('room_id', roomId)
  const ids = ((mem || []) as any[]).filter(m => !m.revoked_at).map(m => m.student_id as string)
  const kids = !r.coud_group_id && r.academic_year_id ? await kidsWithForm(supabase, r.academic_year_id, ids) : []
  // обикновените ми замествания през седмицата — часовете на отсъстващия като мои
  const covers = dates.length ? await coversFor((await actingFor(profile.id)).ids, dates[0], dates[dates.length - 1]) : []
  const days = await Promise.all(dates.map(async date => {
    const { schoolDay } = await dayInfo(supabase, date)
    const lessons = schoolDay && !r.coud_group_id && r.academic_year_id
      ? asMine(applyRegime(await classProgram(supabase, { classId: r.class_id, yearId: r.academic_year_id, date, kids }), regime), covers, profile.id)
      : []
    return { date, school: schoolDay, lessons }
  }))
  return { ok: true, days }
}

// ── „Моят план“: седмицата на колегата от ВСИЧКИ стаи наведнъж (терапевти, ИФО, учители в няколко паралелки) ──
// Само неговите часове; за всеки — стаята, детето (ако е лично) и състоянието: празно / насрочено / публикувано.
export type MyPlanCell = {
  roomId: string; roomName: string; date: string; key: string; label: string; time: string; start: number
  subject: string; childName: string | null; kind: string; status: 'none' | 'scheduled' | 'published'; at: string | null; topic: string | null
  coverFor?: string | null   // заместване за … (обикновено заместване)
  studentId?: string | null  // личен час (терапия / ИФО) — само за родителя на това дете
  dayAt?: string | null      // „в деня на часа“ — кога излиза насроченото (по режима на стаята)
}
export async function getMyWeek(monday: string) {
  const { supabase, profile } = await me()
  if (!profile) return { error: 'Няма достъп' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(monday)) return { error: 'Невалидна дата' }
  const friday = (() => { const d = new Date(`${monday}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 4); return d.toISOString().slice(0, 10) })()
  const act = (await actingFor(profile.id)).ids
  const { data: year } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
  const yearId = year?.id || ''
  const covers = await coversFor(act, monday, friday)
  const mine = await myClassIds(supabase, profile.id, yearId, [...act, ...covers.map(c => c.absentId)])
  // стаите на паралелките, отворени (или предстоящи) през седмицата
  const { data: rooms } = await supabase.from('class_rooms').select('*, class:classes(name)')
    .is('closed_at', null).lte('from_date', friday).gte('to_date', monday)
  const list = ((rooms || []) as any[]).filter(r => r.class_id && mine.has(r.class_id))
  if (!list.length) return { ok: true, cells: [] as MyPlanCell[] }

  const roomIds = list.map(r => r.id)
  const [{ data: mem }, postsR] = await Promise.all([
    supabase.from('class_room_members').select('room_id, student_id, revoked_at, student:students(first_name, last_name)').in('room_id', roomIds),
    supabase.from('class_room_posts').select('room_id, author_id, student_id, lesson_date, period, live_url, hidden_at, publish_at, topic')
      .in('room_id', roomIds).gte('lesson_date', monday).lte('lesson_date', friday),
  ])
  // без SQL файла за плана — без насрочване (всичко е „публикувано“)
  const posts = postsR.error
    ? ((await supabase.from('class_room_posts').select('room_id, author_id, student_id, lesson_date, period, live_url, hidden_at')
        .in('room_id', roomIds).gte('lesson_date', monday).lte('lesson_date', friday)).data || [])
    : (postsR.data || [])
  const kidName: Record<string, string> = {}
  const kidsByRoom: Record<string, string[]> = {}
  ;((mem || []) as any[]).forEach(m => {
    if (m.student) kidName[m.student_id] = `${m.student.first_name} ${m.student.last_name}`
    if (!m.revoked_at) (kidsByRoom[m.room_id] ||= []).push(m.student_id)
  })
  const allKids = Array.from(new Set(Object.values(kidsByRoom).flat()))
  const forms = yearId ? await kidsWithForm(supabase, yearId, allKids) : []
  const ifo = new Set(forms.filter(k => k.ifo).map(k => k.studentId))

  const dates: string[] = []
  for (let i = 0; i < 5; i++) { const d = new Date(`${monday}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i); dates.push(d.toISOString().slice(0, 10)) }
  const info = await Promise.all(dates.map(d => dayInfo(supabase, d)))
  const now = Date.now()
  const cells: MyPlanCell[] = []
  await Promise.all(list.map(async r => {
    const regime = regimeOf(r)
    const kids = (kidsByRoom[r.id] || []).map(id => ({ studentId: id, ifo: ifo.has(id) }))
    const roomPosts = (posts as any[]).filter(p => p.room_id === r.id)
    await Promise.all(dates.map(async (date, i) => {
      if (!info[i].schoolDay || date < r.from_date || date > r.to_date) return
      const raw = applyRegime(await classProgram(supabase, { classId: r.class_id, yearId: r.academic_year_id || yearId, date, kids }), regime)
      const lessons = asMine(raw, covers, profile.id)
      const cov = coverLessons(lessons, roomPosts)
      lessons.filter(l => l.staffId && (act.includes(l.staffId) || l.staffId === profile.id)).forEach(l => {
        const orig = raw[lessons.indexOf(l)]
        const coverFor = orig && orig.staffId !== l.staffId ? coverMatch(covers, orig.staffId, date, l.period)?.absentName || null : null
        const c = cov.get(l)!
        const ps = [...c.own, ...c.day] as any[]
        const sched = ps.length > 0 && ps.every(p => p.publish_at && Date.parse(p.publish_at) > now)
        cells.push({
          roomId: r.id, roomName: r.class?.name || '', date, key: lessonKey(l), label: l.label, time: l.time, start: l.start,
          subject: l.subject, childName: l.studentId ? kidName[l.studentId] || null : null, kind: l.kind,
          status: !ps.length ? 'none' : sched ? 'scheduled' : 'published',
          at: sched ? ps.map(p => p.publish_at).sort()[0] : null, topic: ps.find(p => p.topic)?.topic || null, coverFor,
          studentId: l.studentId || null, dayAt: sofiaToISO(date, defaultPublishTime(regime)),
        })
      })
    }))
  }))
  cells.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start || a.roomName.localeCompare(b.roomName, 'bg', { numeric: true }))
  return { ok: true, cells, from: list.map(r => r.from_date).sort()[0] as string, to: list.map(r => r.to_date).sort().pop() as string }
}
