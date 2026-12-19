// Онлайн стаи на паралелките — списък.
//  • Ръководството: „Отвори стаи“ (една, няколко или всички паралелки, период, повод) + всички стаи с отчет за днес.
//  • Колегите: стаите на паралелките, с които работят (класен, часове, терапия, ЕПЛР, ИФО, ЦОУД).
// Отворена стая = материали за цялата паралелка + личен линк за родителя на всяко дете (виж /rooms/[id]).

import Link from 'next/link'
import { actingFor, coversFor } from '@/lib/acting'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { MonitorSmartphone, ArrowRight, CircleAlert, MessageCircle, Eye, FileText, Video, Clock, Sun, Link2 } from 'lucide-react'
import { classLabel, coudLabel, isClassRoomActive, isManagerRole, myClassIds, myCoudGroupIds, sofiaDayStartISO } from '@/lib/class-rooms'
import { todaySofia } from '@/lib/ores'
import OpenRoomsPanel from './OpenRoomsPanel'
import { oresLessonsToday, type RoomCoverage, type TodayLesson } from '@/lib/ores-today'
import { lessonKey, wholeDayKey } from '@/lib/ores-day'
import { coverMatch } from '@/lib/covers'
import MyDay from '@/components/ores/MyDay'
import CampaignBoard from './CampaignBoard'
import { loadCampaign } from './campaign'
export const dynamic = 'force-dynamic'

const fmt = (d: string) => d.split('-').reverse().join('.')

export default async function RoomsPage({ searchParams }: { searchParams: Promise<{ view?: string; day?: string }> }) {
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: profile } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!profile || ['secretary', 'support'].includes(profile.role)) redirect('/dashboard')
  const isManager = isManagerRole(profile.role)
  // ръководството: „Кампания“ (всички стаи) или „Моят ден“ (своите часове)
  const view: 'campaign' | 'mine' = isManager && sp.view !== 'mine' ? 'campaign' : 'mine'
  const { data: year } = await supabase.from('academic_years').select('id, name').eq('is_current', true).single()

  const { data: classes } = await supabase.from('classes').select('id, name, outreach_location').eq('academic_year_id', year?.id).order('name')
  const className: Record<string, string> = {}
  ;(classes || []).forEach((c: any) => { className[c.id] = c.name })

  // стаите на паралелките и на ЦОУД групите (без SQL файла 2026-12-14_coud_rooms.sql — само на паралелките)
  let { data: roomsRaw, error } = await supabase.from('class_rooms')
    .select('id, class_id, coud_group_id, from_date, to_date, reason, closed_at').order('from_date', { ascending: false })
  const coudReady = !error
  if (error) {
    ;({ data: roomsRaw, error } = await supabase.from('class_rooms')
      .select('id, class_id, from_date, to_date, reason, closed_at').order('from_date', { ascending: false }) as any)
  }
  if (error) {
    return (
      <div className="p-4 md:p-8 max-w-5xl">
        <h1 className="text-xl md:text-2xl font-light text-[#0f2240] mb-4">Онлайн стаи на паралелките</h1>
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-2xl px-4 py-3">Стаите още не са подготвени в базата — пуснете SQL файла 2026-10-17_class_rooms.sql.</div>
      </div>
    )
  }

  let rooms = (roomsRaw || []) as any[]
  // паралелки от минали години (стари стаи) — само за имената
  const missing = Array.from(new Set(rooms.map(r => r.class_id).filter(id => id && !className[id])))
  if (missing.length) {
    const { data: old } = await supabase.from('classes').select('id, name').in('id', missing)
    ;(old || []).forEach((c: any) => { className[c.id] = c.name })
  }
  // ЦОУД групите (имената — и на стари стаи)
  const { data: coudGroups } = await supabase.from('coud_groups').select('id, name, teacher_id').eq('academic_year_id', year?.id || '').order('name')
  const coudName: Record<string, string> = {}
  ;(coudGroups || []).forEach((g: any) => { coudName[g.id] = g.name })
  const missingG = Array.from(new Set(rooms.map(r => r.coud_group_id).filter(id => id && !coudName[id])))
  if (missingG.length) {
    const { data: old } = await supabase.from('coud_groups').select('id, name').in('id', missingG)
    ;(old || []).forEach((g: any) => { coudName[g.id] = g.name })
  }
  const nameOf = (r: any) => (r.coud_group_id ? coudLabel(coudName[r.coud_group_id]) : classLabel(className[r.class_id]))
  const act = (await actingFor(profile.id)).ids
  // „Линкове за родителите“ — за ръководството и класните ръководители
  const { data: ctRows } = isManager ? { data: [] as any[] } : await supabase.from('class_teacher_assignments').select('class_id').in('staff_id', act).eq('academic_year_id', year?.id || '').limit(1)
  const myCoud = isManager ? new Set<string>() : await myCoudGroupIds(supabase, year?.id || '', act)
  const showLinks = isManager || (ctRows || []).length > 0 || myCoud.size > 0
  // обикновени замествания (днес и следващия месец): паралелките и часовете на отсъстващия — за дните на заместването
  const today0 = todaySofia()
  const plus30 = (() => { const d = new Date(`${today0}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 30); return d.toISOString().slice(0, 10) })()
  const covers = await coversFor(act, today0, plus30)
  let mine: Set<string> | null = null
  if (!isManager) {
    mine = await myClassIds(supabase, profile.id, year?.id || '', [...act, ...covers.map(c => c.absentId)])
    rooms = rooms.filter(r => (r.class_id ? mine!.has(r.class_id) : myCoud.has(r.coud_group_id)))
  }
  const today = todaySofia()
  // часовете днес по разписанието във всички отворени стаи (за колегата — само в неговите паралелки + личните ОРЕС стаи)
  const day = await oresLessonsToday(supabase, { yearId: year?.id || '', today, classFilter: mine })
  // моите часове днес — и тези на отсъстващия, когото замествам днес (като мои, с „заместване за …“)
  const myLessons = day.lessons.flatMap(l => {
    if (l.staffId && act.includes(l.staffId)) return [{ ...l, coverFor: '' }]
    const c = l.room.kind === 'class' ? coverMatch(covers, l.staffId, l.date, l.period) : null
    if (!c) return []
    const m = { ...l, staffId: profile.id }
    return [{ ...m, coverFor: c.absentName, href: `/rooms/${l.room.id}?l=${encodeURIComponent(lessonKey(m))}` }]
  })
  // стаи, в които колегата има поне 2 общи часа днес и още нищо не е публикувал — предложение „за целия ден“
  const wholeDayRooms = Array.from(new Map(myLessons.filter(l => l.room.kind === 'class' && !l.studentId).map(l => [l.room.id, l])).values())
    .map(l => ({ l, list: myLessons.filter(x => x.room.id === l.room.id && !x.studentId) }))
    .filter(x => x.list.length > 1 && x.list.every(y => !y.posted))
  const dotsOf = (roomId: string) => day.lessons.filter(l => l.room.id === roomId && (l.room.kind === 'ores' || l.kind !== 'therapy'))
  const cover: Record<string, RoomCoverage> = {}
  day.coverage.forEach(c => { cover[c.room.id] = c })
  const oresCover = day.coverage.filter(c => c.room.kind === 'ores')
  // ЦОУД стаите — след паралелките
  // подредба: паралелките по номер → изнесените → ЦОУД групите по номер
  const outreachOf: Record<string, string | null> = {}
  ;(classes || []).forEach((c: any) => { outreachOf[c.id] = c.outreach_location || null })
  const rankOf = (r: any) => (r.coud_group_id ? 2 : outreachOf[r.class_id] ? 1 : 0)
  const rawName = (r: any) => (r.coud_group_id ? coudName[r.coud_group_id] : className[r.class_id]) || ''
  const byRoom = (a: any, b: any) => rankOf(a) - rankOf(b) || rawName(a).localeCompare(rawName(b), 'bg', { numeric: true })
  const active = rooms.filter(r => isClassRoomActive(r, today)).sort(byRoom)
  const upcoming = rooms.filter(r => !r.closed_at && r.from_date > today).sort(byRoom)
  const past = rooms.filter(r => !active.includes(r) && !upcoming.includes(r))

  // отчет за днес по активните стаи
  const ids = active.map(r => r.id)
  // „за днес“ = към днешен час (вкл. подготвени предварително) или публикувани днес без час
  const stats: Record<string, { kids: number; postsToday: number; posts: number; seenToday: number; seenEver: number; unread: number }> = {}
  ids.forEach(id => { stats[id] = { kids: 0, postsToday: 0, posts: 0, seenToday: 0, seenEver: 0, unread: 0 } })
  if (ids.length) {
    const dayStart = sofiaDayStartISO(today)
    const [{ data: mem }, { data: postsToday }, { data: msgs }, totals] = await Promise.all([
      supabase.from('class_room_members').select('room_id, first_visit_at, last_visit_at').in('room_id', ids).is('revoked_at', null),
      supabase.from('class_room_posts').select('room_id, lesson_date, created_at').in('room_id', ids).is('hidden_at', null).or(`lesson_date.eq.${today},created_at.gte.${dayStart}`),
      supabase.from('class_room_messages').select('room_id').in('room_id', ids).eq('from_parent', true).is('read_at', null).in('kind', ['unclear', 'resend', 'text']),
      // общият брой публикации — по стая (броене, без да се теглят редовете)
      Promise.all(ids.map(id => supabase.from('class_room_posts').select('id', { count: 'exact', head: true }).eq('room_id', id).is('hidden_at', null))),
    ])
    ;(mem || []).forEach((m: any) => {
      const s = stats[m.room_id]
      s.kids++
      if (m.first_visit_at) s.seenEver++
      if (m.last_visit_at && Date.parse(m.last_visit_at) >= Date.parse(dayStart)) s.seenToday++
    })
    ;(postsToday || []).forEach((p: any) => { if (p.lesson_date === today || (!p.lesson_date && Date.parse(p.created_at) >= Date.parse(dayStart))) stats[p.room_id].postsToday++ })
    totals.forEach((r: any, i: number) => { stats[ids[i]].posts = r.count || 0 })
    ;(msgs || []).forEach((m: any) => { stats[m.room_id].unread++ })
  }
  const weekday = day.schoolDay
  // „Моят ден“ — за всеки с часове в отворени (или предстоящи) стаи на паралелките
  const planRooms = rooms.filter(r => r.class_id && !r.closed_at && r.to_date >= today)
  const showMyDay = view === 'mine' && planRooms.length > 0
  const questions = active.filter(r => stats[r.id].unread > 0).map(r => ({ roomId: r.id, name: nameOf(r), unread: stats[r.id].unread }))
  // „Моят ден“ покрива часовете в стаите на паралелките; отделно остават само личните ОРЕС стаи
  const listLessons = view === 'campaign' ? [] : showMyDay ? myLessons.filter(l => l.room.kind !== 'class') : myLessons
  // кампанията — текущите и предстоящите стаи на всички паралелки и ЦОУД групи
  const campaign = view === 'campaign' && year?.id
    ? await loadCampaign(supabase, {
        yearId: year.id, today, askedDay: sp.day, rooms: rooms.filter(r => !r.closed_at && r.to_date >= today),
        className, outreach: outreachOf, coudGroups: ((coudGroups || []) as any[]).map(g => ({ id: g.id, name: g.name, teacher_id: g.teacher_id || null })),
        todayCoverage: day.coverage,
      })
    : null

  // за „Отвори стаи“: стаите, които още важат (за застъпване по период), и броят деца по паралелка
  const openRooms = (roomsRaw || []).filter((r: any) => !r.closed_at && r.to_date >= today).map((r: any) => ({ class_id: r.class_id, coud_group_id: r.coud_group_id || null, from_date: r.from_date, to_date: r.to_date }))
  const kidsByClass: Record<string, number> = {}
  if (isManager && year?.id) {
    const { data: enr } = await supabase.from('student_enrollments').select('class_id, student:students(status)').eq('academic_year_id', year.id)
    ;(enr || []).forEach((e: any) => { if (e.class_id && e.student?.status === 'active') kidsByClass[e.class_id] = (kidsByClass[e.class_id] || 0) + 1 })
  }
  const kidsByCoud: Record<string, number> = {}
  if (isManager && (coudGroups || []).length) {
    const { data: ce } = await supabase.from('coud_enrollments').select('coud_group_id, student:students(status)').in('coud_group_id', (coudGroups || []).map((g: any) => g.id))
    ;(ce || []).forEach((e: any) => { if (e.coud_group_id && e.student?.status === 'active') kidsByCoud[e.coud_group_id] = (kidsByCoud[e.coud_group_id] || 0) + 1 })
  }


  const Dots = ({ list }: { list: TodayLesson[] }) => (
    <span className="flex gap-[3px]" aria-hidden>
      {list.map((l, i) => <span key={i} title={`${l.time.split('–')[0]} ${l.subject}`} className={`w-1.5 h-3.5 rounded-full ${l.live ? 'bg-emerald-500' : l.posted ? 'bg-sky-500' : 'bg-slate-200'}`} />)}
    </span>
  )

  return (
    <div className="p-4 md:p-8 pb-28 md:pb-10 max-w-6xl">
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${showMyDay || campaign ? 'mb-4' : 'mb-6'}`}>
        <h1 className="text-[13px] md:text-sm text-slate-500 flex items-center gap-1.5"><MonitorSmartphone size={16} className="text-sky-600" /> Онлайн стаи</h1>
        {isManager && (
          <nav aria-label="Изглед" className="inline-flex p-1 rounded-xl border border-slate-300 bg-white">
            {([['campaign', 'Кампания', '/rooms'], ['mine', 'Моят ден', '/rooms?view=mine']] as const).map(([v, l, href]) => (
              <Link key={v} href={href} aria-current={view === v ? 'page' : undefined}
                className={`px-3.5 py-1.5 rounded-lg text-[13px] transition-colors ${view === v ? 'bg-[#0f2240] text-white' : 'text-slate-600 hover:text-slate-900'}`}>{l}</Link>
            ))}
          </nav>
        )}
        {!showMyDay && !campaign && (
          <p className="text-sm text-slate-500 mt-1 max-w-3xl font-light">
            Една стая за паралелката за целия период. Часовете идват от седмичното разписание. Родителят има един личен линк за всичко.
          </p>
        )}
      </div>

      {campaign && <CampaignBoard c={campaign} today={today} />}

      {showMyDay && <MyDay today={today} start={planRooms.map(r => r.from_date).sort()[0]} meId={profile.id} questions={questions} showLinks={showLinks} />}

      {wholeDayRooms.length > 0 && (
        <div className="mt-4">
            {wholeDayRooms.map(({ l, list }) => (
              <Link key={l.room.id} href={`/rooms/${l.room.id}?l=${encodeURIComponent(wholeDayKey(l.date, l.staffId!))}`}
                className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 rounded-2xl border border-sky-200 bg-sky-50/60 text-[13.5px] text-slate-700 hover:border-sky-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
                <Sun size={16} className="text-sky-700" />
                <span className="flex-1 min-w-[220px]">Цял ден сте с {classLabel(l.room.name).toLowerCase()} — {list.length} часа. Една публикация за целия ден ги покрива всичките.</span>
                <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-white text-[12.5px]" style={{ backgroundColor: '#0f2240' }}>Публикувай за целия ден <ArrowRight size={12} /></span>
              </Link>
            ))}
        </div>
      )}

      {showLinks && !showMyDay && !campaign && (
        <Link href="/rooms/links"
          className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 rounded-2xl border border-violet-200 bg-violet-50/50 text-[13.5px] text-slate-700 hover:border-violet-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300">
          <Link2 size={16} className="text-violet-700" />
          <span className="flex-1 min-w-[220px]"><span className="text-[#0f2240]">Линкове за родителите</span> — личният линк на всяко дете, предварително, без отворена стая. Пратете го и отметнете „Изпратен“.</span>
          <ArrowRight size={14} className="text-violet-700" />
        </Link>
      )}

      {isManager && view === 'campaign' && <div className={campaign ? 'mt-6' : ''}><OpenRoomsPanel classes={(classes || []) as any} rooms={openRooms} kids={kidsByClass}
        coud={coudReady ? ((coudGroups || []) as any[]).map(g => ({ id: g.id, name: coudLabel(g.name) })) : []} coudKids={kidsByCoud} /></div>}

      {listLessons.length > 0 && (
        <section className="mt-6" aria-labelledby="my-today">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3">
            <h2 id="my-today" className="text-[15px] text-slate-800">{showMyDay ? 'Лични стаи — днес' : 'Моите часове днес'}</h2>
            <span className="text-[12.5px] text-slate-500">покрити {listLessons.filter(l => l.posted).length} от {listLessons.length}</span>
          </div>
          <ul className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-sm">
            {listLessons.map(l => (
              <li key={`${l.room.id}-${l.period}-${l.studentId || ''}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                <div className="w-24 shrink-0">
                  <div className="text-[13.5px] text-slate-800 tabular-nums">{l.time.split('–')[0]}</div>
                  <div className="text-[11.5px] text-slate-400">{l.label}</div>
                </div>
                <div className="min-w-[180px] flex-1">
                  <div className="text-[14px] text-slate-800">{l.subject}</div>
                  <div className="text-[12.5px] text-slate-500">{l.room.kind === 'class' ? classLabel(l.room.name) : `Лична стая · ${l.room.name}`}{l.room.kind === 'class' && l.childName ? ` · ${l.childName}` : ''}{l.coverFor ? <span className="text-violet-700"> · заместване за {l.coverFor}</span> : null}</div>
                </div>
                {l.posted
                  ? <span className={`inline-flex items-center gap-1 text-[12.5px] px-2 py-0.5 rounded-full ${l.live ? 'bg-emerald-50 text-emerald-800' : 'bg-sky-50 text-sky-800'}`}>{l.live ? <><Video size={12} /> на живо</> : l.wholeDay ? <><Sun size={12} /> за целия ден</> : <><FileText size={12} /> публикувано</>}</span>
                  : <span className="inline-flex items-center gap-1 text-[12.5px] text-amber-700"><Clock size={12} /> чака публикация</span>}
                <Link href={l.href} className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12.5px] ${l.posted ? 'text-slate-500 hover:bg-slate-100' : 'text-white hover:opacity-90'}`} style={l.posted ? undefined : { backgroundColor: '#0f2240' }}>
                  {l.posted ? 'Отвори' : 'Публикувай'} <ArrowRight size={12} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!isManager && active.length > 0 && (
        <details id="rooms" open={!showMyDay || active.length <= 6} className="group mt-10 scroll-mt-20">
          {/* при много стаи (терапевти — по една за всяко дете) — свити; часовете са в „Моят ден“ */}
          <summary className="list-none cursor-pointer select-none flex flex-wrap items-center gap-2 mb-3 [&::-webkit-details-marker]:hidden">
            <h2 className="text-[15px] text-slate-800">Моите стаи <span className="text-slate-400 tabular-nums">{active.length}</span></h2>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[12px] text-slate-600 group-open:hidden">покажи</span>
            <span className="hidden group-open:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[12px] text-slate-600">скрий</span>
          </summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {active.map(r => {
              const s = stats[r.id]
              const noPost = weekday && s.postsToday === 0 && !cover[r.id]?.covered
              const c = cover[r.id]
              const dots = dotsOf(r.id)
              return (
                <Link key={r.id} href={`/rooms/${r.id}`}
                  className={`group block bg-white rounded-2xl border px-5 py-4 shadow-[0_1px_4px_rgba(15,34,64,0.06)] hover:shadow-md hover:-translate-y-0.5 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${s.unread ? 'border-amber-300' : 'border-slate-200'}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-light text-[#0f2240]">{nameOf(r)}</span>
                    {s.unread > 0 && <span className="inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-full bg-amber-500 text-white"><MessageCircle size={12} /> {s.unread}</span>}
                    <ArrowRight size={15} className="ml-auto text-slate-300 group-hover:text-[#0f2240] transition-colors" />
                  </div>
                  <div className="text-[12.5px] text-slate-500 mt-0.5">{fmt(r.from_date)} – {fmt(r.to_date)}{r.reason ? ` · ${r.reason}` : ''}</div>
                  {c && c.planned > 0 && (() => {
                    const ther = day.lessons.filter(l => l.room.id === r.id && l.kind === 'therapy')
                    return (
                      <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-slate-600">
                        {dots.length > 0 && <Dots list={dots} />}
                        {dots.length > 0 && <span>часове днес: {dots.filter(l => l.posted).length} от {dots.length}{c.live ? ` · на живо ${c.live}` : ''}</span>}
                        {ther.length > 0 && <span className="text-slate-400">терапии {ther.filter(l => l.posted).length}/{ther.length}</span>}
                      </div>
                    )
                  })()}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[12.5px]">
                    <span className={`inline-flex items-center gap-1 ${noPost ? 'text-amber-700' : 'text-slate-600'}`} title="публикации за днешните часове или публикувани днес / общо"><FileText size={13} /> за днес {s.postsToday} · общо {s.posts}</span>
                    <span className="inline-flex items-center gap-1 text-slate-600" title="родители, отворили линка днес / някога"><Eye size={13} /> отворили днес {s.seenToday} от {s.kids}</span>
                  </div>
                </Link>
              )
            })}
          </div>
        </details>
      )}

      {isManager && view === 'campaign' && oresCover.length > 0 && (
        <section className="mt-8">
          <h2 className="text-[15px] text-slate-800 mb-3">Лични стаи (индивидуален ОРЕС)</h2>
          <div className="flex flex-wrap gap-2">
            {oresCover.map(c => c.room.kind === 'ores' && (
              <Link key={c.room.id} href={`/students/${c.room.studentId}?tab=room`} className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-[13px] text-slate-700 hover:border-[#0f2240]">
                {c.room.name}
                {c.planned > 0 ? <><Dots list={dotsOf(c.room.id)} /><span className="text-slate-400 tabular-nums">{c.covered}/{c.planned}{c.live ? ` · на живо ${c.live}` : ''}</span></> : <span className="text-slate-400">днес няма часове</span>}
              </Link>
            ))}
          </div>
        </section>
      )}

      {!isManager && upcoming.length > 0 && (() => {
        // всички от един и същи ден → датата веднъж, в заглавието
        const sameFrom = upcoming.every(r => r.from_date === upcoming[0].from_date)
        return (
          <details open={!showMyDay || upcoming.length <= 6} className="group mt-8">
            <summary className="list-none cursor-pointer select-none flex flex-wrap items-center gap-2 mb-3 [&::-webkit-details-marker]:hidden">
              <h2 className="text-[15px] text-slate-800">Моите стаи{sameFrom ? ` · от ${fmt(upcoming[0].from_date)}` : ' — предстоят'} <span className="text-slate-400 tabular-nums">{upcoming.length}</span></h2>
              <span className="inline-flex items-center px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[12px] text-slate-600 group-open:hidden">покажи</span>
              <span className="hidden group-open:inline-flex items-center px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-[12px] text-slate-600">скрий</span>
            </summary>
            <div className="flex flex-wrap gap-2">
              {upcoming.map(r => (
                <Link key={r.id} href={`/rooms/${r.id}`} className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240]">
                  {nameOf(r)}{sameFrom ? '' : ` · от ${fmt(r.from_date)}`}
                </Link>
              ))}
            </div>
          </details>
        )
      })()}

      {active.length === 0 && upcoming.length === 0 && (view === 'campaign' || !isManager) && (
        <div className="mt-6 bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center text-sm text-slate-500 font-light">
          {isManager ? 'Няма отворени стаи. Отворете от „Отвори стаи“ — например при грипна ваканция.' : 'Няма отворени стаи за вашите паралелки. Отварят се от ръководството — например при грипна ваканция.'}
        </div>
      )}

      {/* Приключилите — само за ръководството (хронология, отчет), свити; колегите виждат само текущите и предстоящите */}
      {isManager && view === 'campaign' && past.length > 0 && (
        <details className="mt-8 group">
          <summary className="list-none cursor-pointer text-[15px] text-slate-800 mb-3 select-none">
            <span className="inline-block w-4 text-slate-400 group-open:rotate-90 transition-transform">›</span>
            Приключили <span className="text-slate-400 tabular-nums">{past.length}</span> <span className="text-[12.5px] text-slate-400 font-light">— преглед, хронология и отчет</span>
          </summary>
          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {past.map((r, i) => (
              <Link key={r.id} href={`/rooms/${r.id}`} className={`flex items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-sky-50/50 ${i % 2 ? 'bg-slate-50/40' : ''}`}>
                <span className="w-32 text-slate-800">{nameOf(r)}</span>
                <span className="text-slate-500 tabular-nums">{fmt(r.from_date)} – {fmt(r.to_date)}</span>
                {r.reason && <span className="text-slate-500 truncate">· {r.reason}</span>}
                {r.closed_at && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">затворена</span>}
                <ArrowRight size={13} className="ml-auto text-slate-300" />
              </Link>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
