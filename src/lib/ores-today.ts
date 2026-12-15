// ОРЕС — часовете ДНЕС във всички отворени стаи (на паралелките и личните) с това какво е публикувано за тях.
//  • за колегата: неговите часове днес — кое е публикувано, кое чака („Публикувай“ отваря формата точно за този час);
//  • за ръководството: покритието по стаи (планирани часове / с публикация / на живо).
// Клиентът на Supabase се подава отвън (сървърни страници и таблото).
import type { SupabaseClient } from '@supabase/supabase-js'
import { applyRegime, classProgram, childProgram, coverLessons, dayInfo, kidsWithForm, lessonKey, regimeOf, type Lesson } from './ores-day'
import { isClassRoomActive } from './class-rooms'
import { isOresActive } from './ores'

export type RoomRef = { kind: 'class'; id: string; name: string } | { kind: 'ores'; id: string; studentId: string; name: string }
export type TodayLesson = Lesson & { room: RoomRef; posted: number; wholeDay: boolean; live: boolean; href: string; childName: string | null }
export type RoomCoverage = { room: RoomRef; planned: number; covered: number; live: number }

export async function oresLessonsToday(supabase: SupabaseClient, p: { yearId: string; today: string; classFilter?: Set<string> | null; studentFilter?: Set<string> | null }) {
  const { schoolDay } = await dayInfo(supabase, p.today)
  const out = { schoolDay, lessons: [] as TodayLesson[], coverage: [] as RoomCoverage[] }
  if (!schoolDay || !p.yearId) return out

  const [{ data: rooms }, { data: ores }] = await Promise.all([
    supabase.from('class_rooms').select('*, class:classes(name)').lte('from_date', p.today).gte('to_date', p.today).is('closed_at', null),
    supabase.from('student_ores').select('id, student_id, from_date, to_date, room_closed_at, student:students(first_name, last_name, status)').lte('from_date', p.today),
  ])
  // стаите на ЦОУД групите (без паралелка) нямат часове по разписание — не влизат тук
  const activeRooms = ((rooms || []) as any[]).filter(r => r.class_id && isClassRoomActive(r, p.today) && (!p.classFilter || p.classFilter.has(r.class_id)))
  const activeOres = ((ores || []) as any[]).filter(o => o.student?.status === 'active' && isOresActive(o, p.today) && (!p.studentFilter || p.studentFilter.has(o.student_id)))
  if (!activeRooms.length && !activeOres.length) return out

  // децата в стаите (без спрените) и имената им
  const roomIds = activeRooms.map(r => r.id)
  const { data: mem } = roomIds.length
    ? await supabase.from('class_room_members').select('room_id, student_id, student:students(first_name, last_name, status)').in('room_id', roomIds).is('revoked_at', null)
    : { data: [] as any[] }
  const kidName: Record<string, string> = {}
  const kidsByRoom: Record<string, string[]> = {}
  ;((mem || []) as any[]).forEach(m => {
    if (m.student?.status !== 'active') return
    ;(kidsByRoom[m.room_id] ||= []).push(m.student_id)
    kidName[m.student_id] = `${m.student.first_name} ${m.student.last_name}`
  })
  activeOres.forEach(o => { kidName[o.student_id] = `${o.student.first_name} ${o.student.last_name}` })

  const allKids = Array.from(new Set(Object.values(kidsByRoom).flat()))
  const forms = await kidsWithForm(supabase, p.yearId, allKids)
  const formOf: Record<string, boolean> = {}
  forms.forEach(k => { formOf[k.studentId] = k.ifo })

  const [classPrograms, oresPrograms, cPosts, oPosts] = await Promise.all([
    Promise.all(activeRooms.map(async r => applyRegime(await classProgram(supabase, { classId: r.class_id, yearId: p.yearId, date: p.today, kids: (kidsByRoom[r.id] || []).map(id => ({ studentId: id, ifo: !!formOf[id] })) }), regimeOf(r)))),
    Promise.all(activeOres.map(o => childProgram(supabase, { studentId: o.student_id, yearId: p.yearId, date: p.today }))),
    roomIds.length ? supabase.from('class_room_posts').select('room_id, student_id, author_id, lesson_date, period, live_url').in('room_id', roomIds).eq('lesson_date', p.today).is('hidden_at', null) : Promise.resolve({ data: [] as any[] }),
    activeOres.length ? supabase.from('online_room_posts').select('ores_id, author_id, lesson_date, period, live_url').in('ores_id', activeOres.map(o => o.id)).eq('lesson_date', p.today).is('hidden_at', null) : Promise.resolve({ data: [] as any[] }),
  ])

  activeRooms.forEach((r, i) => {
    const ref: RoomRef = { kind: 'class', id: r.id, name: r.class?.name || '' }
    const posts = ((cPosts as any).data || []).filter((x: any) => x.room_id === r.id)
    let covered = 0, live = 0
    const cov = coverLessons(classPrograms[i], posts, 'class')
    classPrograms[i].forEach(l => {
      const c = cov.get(l)!
      if (c.covered) covered++
      if (c.live) live++
      out.lessons.push({ ...l, room: ref, posted: c.own.length + c.day.length, wholeDay: !c.own.length && c.day.length > 0, live: c.live, childName: l.studentId ? kidName[l.studentId] || null : null, href: `/rooms/${r.id}?l=${encodeURIComponent(lessonKey(l))}` })
    })
    out.coverage.push({ room: ref, planned: classPrograms[i].length, covered, live })
  })
  activeOres.forEach((o, i) => {
    const ref: RoomRef = { kind: 'ores', id: o.id, studentId: o.student_id, name: kidName[o.student_id] || '' }
    const posts = ((oPosts as any).data || []).filter((x: any) => x.ores_id === o.id)
    let covered = 0, live = 0
    const cov = coverLessons(oresPrograms[i], posts, 'ores')
    oresPrograms[i].forEach(l => {
      const c = cov.get(l)!
      if (c.covered) covered++
      if (c.live) live++
      out.lessons.push({ ...l, room: ref, posted: c.own.length + c.day.length, wholeDay: !c.own.length && c.day.length > 0, live: c.live, childName: kidName[o.student_id] || null, href: `/students/${o.student_id}?tab=room&l=${encodeURIComponent(lessonKey(l))}` })
    })
    out.coverage.push({ room: ref, planned: oresPrograms[i].length, covered, live })
  })
  out.lessons.sort((a, b) => a.start - b.start || a.room.name.localeCompare(b.room.name, 'bg', { numeric: true }))
  return out
}
