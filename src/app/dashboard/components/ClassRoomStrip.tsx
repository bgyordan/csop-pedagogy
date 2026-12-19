import Link from 'next/link'
import { actingFor, coversFor } from '@/lib/acting'
import { Users, ArrowRight, CalendarRange } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { classLabel, coudLabel, isClassRoomActive, isManagerRole, myClassIds, myCoudGroupIds, sofiaDayStartISO } from '@/lib/class-rooms'
import { todaySofia } from '@/lib/ores'
import { oresLessonsToday } from '@/lib/ores-today'
import { dayInfo } from '@/lib/ores-day'

// Стаи на паралелките на таблото (грипна ваканция):
//  • колегата — отворените стаи на неговите паралелки и новите въпроси от родители към НЕГОВИТЕ публикации;
//  • ръководството — всички отворени стаи, коя е без публикация днес (в делничен ден) и въпросите без прочит.
// Ако няма отворени стаи (или таблицата още я няма) — нищо.
export default async function ClassRoomStrip({ profile, currentYearId }: { profile: { id: string; role: string }; currentYearId: string }) {
  if (['secretary', 'support'].includes(profile.role)) return null
  const supabase = await createClient()
  const today = todaySofia()
  // „*“ — и стаите на ЦОУД групите (coud_group_id), ако SQL-ът за тях е пуснат
  const { data: rooms, error } = await supabase.from('class_rooms')
    .select('*, class:classes(name)').lte('from_date', today).gte('to_date', today).is('closed_at', null)
  const manager = isManagerRole(profile.role)
  // днес няма отворени стаи — но може да предстоят (до 14 дни): подкана да се подготви предварително
  if (error || !rooms?.length) return error ? null : <UpcomingInvite profile={profile} currentYearId={currentYearId} today={today} manager={manager} />
  let list = (rooms as any[]).filter(r => isClassRoomActive(r, today))
  if (!manager) {
    const act = (await actingFor(profile.id)).ids
    const covers = await coversFor(act, today, today)   // днешните ми обикновени замествания — и стаите на отсъстващия
    const [mine, myCoud] = await Promise.all([myClassIds(supabase, profile.id, currentYearId, [...act, ...covers.map(c => c.absentId)]), myCoudGroupIds(supabase, currentYearId, act)])
    list = list.filter(r => (r.class_id ? mine.has(r.class_id) : myCoud.has(r.coud_group_id)))
  }
  if (!list.length) return null
  const gIds = list.map(r => r.coud_group_id).filter(Boolean)
  const { data: groups } = gIds.length ? await supabase.from('coud_groups').select('id, name').in('id', gIds) : { data: [] as any[] }
  const gName: Record<string, string> = {}
  ;(groups || []).forEach((g: any) => { gName[g.id] = g.name })
  const nameOf = (r: any) => (r.coud_group_id ? coudLabel(gName[r.coud_group_id]) : classLabel(r.class?.name))
  list.sort((a, b) => (Number(!!a.coud_group_id) - Number(!!b.coud_group_id)) || nameOf(a).localeCompare(nameOf(b), 'bg', { numeric: true }))

  const ids = list.map(r => r.id)
  const [{ data: posts }, { data: msgs }] = await Promise.all([
    // „за днес“ = към днешен час (вкл. подготвени предварително) или публикувани днес без час
    supabase.from('class_room_posts').select('room_id, lesson_date, created_at').in('room_id', ids).is('hidden_at', null).or(`lesson_date.eq.${today},created_at.gte.${sofiaDayStartISO(today)}`),
    supabase.from('class_room_messages').select('room_id, post_id').in('room_id', ids).eq('from_parent', true).is('read_at', null).in('kind', ['unclear', 'resend', 'text']),
  ])
  const todayPosts: Record<string, number> = {}
  const dayStart = Date.parse(sofiaDayStartISO(today))
  ;(posts || []).forEach((p: any) => { if (p.lesson_date === today || (!p.lesson_date && Date.parse(p.created_at) >= dayStart)) todayPosts[p.room_id] = (todayPosts[p.room_id] || 0) + 1 })
  // колегата вижда въпросите към СВОИТЕ публикации; ръководството — всички
  let mineOnly: Set<string> | null = null
  if (!manager && (msgs || []).length) {
    const pids = Array.from(new Set((msgs || []).map((m: any) => m.post_id)))
    const { data: own } = await supabase.from('class_room_posts').select('id').in('id', pids).eq('author_id', profile.id)
    mineOnly = new Set((own || []).map((p: any) => p.id))
  }
  const unread: Record<string, number> = {}
  ;(msgs || []).forEach((m: any) => { if (manager || mineOnly?.has(m.post_id)) unread[m.room_id] = (unread[m.room_id] || 0) + 1 })
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0)
  const { schoolDay: weekday } = await dayInfo(supabase, today)
  // моите часове днес по разписанието в тези стаи — колко са публикувани (първият непубликуван — линк направо към него)
  let my: { n: number; done: number; next: string | null } | null = null
  if (weekday) {
    const act = (await actingFor(profile.id)).ids
    const day = await oresLessonsToday(supabase, { yearId: currentYearId, today, classFilter: new Set(list.map(r => r.class_id).filter(Boolean)), studentFilter: new Set() })
    const mineL = day.lessons.filter(l => l.staffId && act.includes(l.staffId))
    if (mineL.length) my = { n: mineL.length, done: mineL.filter(l => l.posted).length, next: mineL.find(l => !l.posted)?.href || null }
  }

  return (
    <div className={`px-5 py-3 rounded-2xl border shadow-sm ${totalUnread ? 'border-amber-300 bg-amber-50/60' : 'border-sky-200 bg-sky-50/60'}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-800">
        <Users size={16} className="text-sky-700" /> Онлайн стаи ({list.length})
        {totalUnread > 0 && <span className="text-[12px] px-2 py-0.5 rounded-full bg-amber-500 text-white">{totalUnread} {totalUnread === 1 ? 'нов въпрос' : 'нови въпроса'} от родители</span>}
        <Link href="/rooms" className="ml-auto text-[12px] text-sky-800 hover:underline">всички стаи</Link>
      </div>
      {my && (
        <div className="mt-1.5 text-[13px] text-slate-700">
          Вашите часове днес: публикувани <b className="font-medium tabular-nums">{my.done} от {my.n}</b>
          {my.next && <Link href={my.next} className="ml-2 text-sky-800 hover:underline">публикувай следващия</Link>}
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
        {list.map(r => {
          const quiet = weekday && !todayPosts[r.id]
          return (
            <Link key={r.id} href={`/rooms/${r.id}`} className="inline-flex items-center gap-1 text-[13px] text-slate-700 hover:text-[#0f2240] hover:underline">
              {nameOf(r)}
              {manager && <span className={quiet ? 'text-amber-700' : 'text-slate-500'}> · {quiet ? 'нищо за днес' : `за днес ${todayPosts[r.id]}`}</span>}
              {unread[r.id] > 0 && <span className="text-amber-700"> · {unread[r.id]} въпрос{unread[r.id] > 1 ? 'а' : ''}</span>}
              <ArrowRight size={12} />
            </Link>
          )
        })}
      </div>
    </div>
  )
}

// ── Предстоящо онлайн обучение: подкана към „Моят план“ (и към линковете за класните) ──
const DAYS = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота']
const dmy = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
const dayWord = (iso: string, today: string) => {
  const t = new Date(`${today}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1)
  if (iso === t.toISOString().slice(0, 10)) return `утре, ${dmy(iso)}`
  return `${DAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${dmy(iso)}`
}

async function UpcomingInvite({ profile, currentYearId, today, manager }: { profile: { id: string; role: string }; currentYearId: string; today: string; manager: boolean }) {
  const supabase = await createClient()
  const horizon = (() => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 14); return d.toISOString().slice(0, 10) })()
  const { data: up, error } = await supabase.from('class_rooms').select('*').gt('from_date', today).lte('from_date', horizon).is('closed_at', null)
  if (error || !up?.length) return null
  let list = up as any[]
  let isClassTeacher = false
  if (!manager) {
    const act = (await actingFor(profile.id)).ids
    const from = list.map(r => r.from_date).sort()[0]
    const to = list.map(r => r.to_date).sort().pop()
    const covers = await coversFor(act, from, to)
    const [mine, myCoud, { data: ct }] = await Promise.all([
      myClassIds(supabase, profile.id, currentYearId, [...act, ...covers.map(c => c.absentId)]),
      myCoudGroupIds(supabase, currentYearId, act),
      supabase.from('class_teacher_assignments').select('class_id').in('staff_id', act).eq('academic_year_id', currentYearId),
    ])
    list = list.filter(r => (r.class_id ? mine.has(r.class_id) : myCoud.has(r.coud_group_id)))
    const myCt = new Set(((ct || []) as any[]).map(x => x.class_id))
    isClassTeacher = list.some(r => r.class_id && myCt.has(r.class_id)) || list.some(r => r.coud_group_id && myCoud.has(r.coud_group_id))
  }
  if (!list.length) return null
  const from = list.map(r => r.from_date).sort()[0]
  const to = list.map(r => r.to_date).sort().pop() as string
  return (
    <section aria-label="Предстоящо онлайн обучение"
      className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-sky-50 px-5 py-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="w-11 h-11 rounded-2xl bg-white ring-1 ring-violet-200 flex items-center justify-center shrink-0">
          <CalendarRange size={20} className="text-violet-600" />
        </div>
        <div className="flex-1 min-w-[240px]">
          <div className="text-[15.5px] text-[#0f2240]">
            Онлайн обучение от <span className="text-violet-800">{dayWord(from, today)}</span>{to !== from ? <> до {dayWord(to, today)}</> : null}
          </div>
          <p className="text-[13px] text-slate-600 mt-0.5">
            {manager
              ? `Стаите са отворени (${list.length}). Колегите вече могат да подготвят и насрочват материали — родителите ги виждат в деня на часа.`
              : 'Подгответе материалите предварително — с „Насрочи“ родителите ги виждат в деня на часа. Всеки час се подготвя от „Моят ден“ — терапевти и ИФО за всяко дете поотделно.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isClassTeacher && (
            <Link href="/rooms/links" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white ring-1 ring-violet-200 text-[13px] text-violet-800 hover:ring-violet-400">
              <Users size={14} /> Линкове за родителите
            </Link>
          )}
          <Link href="/rooms#my-day" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-[13.5px] hover:opacity-90" style={{ backgroundColor: '#5b4bd1' }}>
            {manager ? 'Към онлайн стаите' : 'Подготви в „Моят ден“'} <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </section>
  )
}
