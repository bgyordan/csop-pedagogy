// Онлайн стая — страницата за РОДИТЕЛЯ. Без вход: достъпът е ЕДИНСТВЕНИЯТ личен линк на детето (/room/<token>).
// Каквото и да е отворено за детето (лична ОРЕС стая, стая на паралелката, ЦОУД) — всичко е тук, ден по ден:
//  • отгоре — детето и дните (вчера · днес · утре…) — всеки ден на отделна страница (?d=), без трупане отдолу;
//  • „Направени 2 от 4“ — напредъкът за деня;
//  • „Сега“ — часът, който тече или следва; ако е на живо — голям бутон „Влез в часа“ (15 мин. преди началото);
//  • по една карта за задача (час, „за целия ден“ или друг материал): тема, указания, снимки, файлове, линкове —
//    и един бутон „Направихме го“ + „Попитай учителя“ (лист отдолу, с разговора); направеното се свива;
//  • празните часове — един ред „още 2 часа без материал“; ЦОУД — отделно, „Следобед“.
// Страницата се опреснява сама на 2 минути. Линкът не изтича към външни сайтове (no-referrer).
// Всяко отваряне се записва (най-много веднъж на 10 минути). Данните се четат на сървъра със service-role.
// „Добави на началния екран“ отваря точно тази стая (собствен manifest за линка).

import type { Metadata } from 'next'
import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'
import { ExternalLink, FileText, Video, Sun, PlayCircle, CircleCheck, Moon, ChevronDown, Clock } from 'lucide-react'
import { parentState, recordLinkOpen, todaySofia, type ParentCtx } from './lib'
import CardActions, { type ThreadMsg } from './CardActions'
import AutoRefresh from './AutoRefresh'
import InstallHint from './InstallHint'
import { Shell, Closed, Upcoming, Ended, Idle } from './Shell'
import { applyRegime, childProgram, dayInfo, NO_REGIME, regimeSlot, schoolDaysFrom, type Lesson } from '@/lib/ores-day'
import { PERIOD_BY_N } from '@/lib/periods'
import { periodDef } from '@/lib/ores-day'
export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params
  return {
    title: 'Онлайн стая — ЦСОП Варна', robots: { index: false, follow: false }, referrer: 'no-referrer',
    // „Добави на началния екран“ — иконата отваря тази стая, не системата за учителите
    manifest: `/room/${encodeURIComponent(token)}/manifest.webmanifest`,
  }
}

type P = {
  ref: string; src: 'o' | 'c'; pending?: boolean; room_id?: string | null; topic?: string | null; publish_at?: string | null; batch_id?: string | null
  author_id: string | null; subject: string | null; body: string | null; link_url: string | null
  file_path: string | null; file_name: string | null; material_id: string | null; created_at: string
  lesson_date: string | null; period: number | null; live_url: string | null; student_id: string | null
}
type M = { id: string; ref: string; from_parent: boolean; author_id: string | null; kind: string; body: string | null; created_at: string }
type Card = { id: string; sort: number; time: string | null; subject: string | null; teacher: string; posts: P[]; lesson?: Lesson; whole?: boolean }

const fmt = (d: string) => d.split('-').reverse().join('.')
const sofiaDate = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('bg-BG', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
const when = (d: string) => new Date(d).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const startOf = (l: Lesson) => l.time.split('–')[0]
const IMG = /\.(jpe?g|png|webp|gif)$/i
const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"»“”])/g
const DOW = ['нед', 'пон', 'вт', 'ср', 'чет', 'пет', 'съб']
const chipLabel = (d: string, today: string) => {
  const diff = Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000)
  return diff === 0 ? 'днес' : diff === -1 ? 'вчера' : diff === 1 ? 'утре' : DOW[new Date(`${d}T12:00:00Z`).getUTCDay()]
}

// линковете в указанията стават натискаеми
function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_RE)
  return <>{parts.map((t, i) => i % 2 ? <a key={i} href={t} target="_blank" rel="noopener noreferrer" className="text-[#1E6FB8] underline underline-offset-2 break-all">{t}</a> : t)}</>
}
// „Гледай в YouTube“, „Отвори в Google Drive“ — какво ще се отвори
function linkLabel(url: string) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '')
    if (/youtube\.com$|youtu\.be$/.test(h)) return { t: 'Гледай в YouTube', play: true }
    if (/drive\.google\.com$|docs\.google\.com$/.test(h)) return { t: 'Отвори в Google Drive', play: false }
    if (/wordwall\.net$/.test(h)) return { t: 'Игра в Wordwall', play: true }
    if (/learningapps\.org$/.test(h)) return { t: 'Игра в LearningApps', play: true }
    return { t: `Отвори ${h}`, play: false }
  } catch { return { t: 'Отвори линка', play: false } }
}

async function recordVisits(db: ReturnType<typeof createAdminClient>, ctx: ParentCtx) {
  const tenMin = new Date(Date.now() - 10 * 60 * 1000).toISOString()
  if (ctx.ores) {
    const { count } = await db.from('online_room_visits').select('id', { count: 'exact', head: true }).eq('ores_id', ctx.ores.id).gte('visited_at', tenMin)
    if (!count) await db.from('online_room_visits').insert({ ores_id: ctx.ores.id })
  }
  for (const r of ctx.classRooms) {
    const { count } = await db.from('class_room_visits').select('id', { count: 'exact', head: true }).eq('member_id', r.memberId).gte('visited_at', tenMin)
    if (count) continue
    await db.from('class_room_visits').insert({ room_id: r.roomId, member_id: r.memberId })
    const now = new Date().toISOString()
    const { data: m } = await db.from('class_room_members').select('first_visit_at, visit_count').eq('id', r.memberId).maybeSingle()
    await db.from('class_room_members').update({ first_visit_at: m?.first_visit_at || now, last_visit_at: now, visit_count: (m?.visit_count || 0) + 1 }).eq('id', r.memberId)
  }
}

export default async function RoomPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ d?: string; preview?: string }> }) {
  const { token } = await params
  const { d: askedDay, preview: pv } = await searchParams
  // „Виж като родител“ от стаята — същата страница, но нищо не се записва и бутоните не изпращат
  const preview = pv === '1'
  const db = createAdminClient()
  const state = await parentState(db, token, { preview })
  if (!state) return <Closed />
  if (!preview) await recordLinkOpen(db, token)
  if (state.kind === 'idle') return <Idle firstName={state.firstName} />
  if (state.kind === 'upcoming') return <Upcoming firstName={state.firstName} from={state.from} />
  if (state.kind === 'ended') return <Ended firstName={state.firstName} to={state.to} />
  const ctx = state.ctx
  if (!preview) await recordVisits(db, ctx)

  const today = todaySofia()
  const to = [ctx.ores?.to_date, ...ctx.classRooms.map(r => r.to_date)].filter(Boolean).sort().pop() as string | undefined
  const reason = ctx.classRooms.find(r => r.reason)?.reason
  const { data: year } = await db.from('academic_years').select('id').eq('is_current', true).maybeSingle()
  const roomIds = ctx.classRooms.map(r => r.roomId)
  const memberIds = ctx.classRooms.map(r => r.memberId)
  // новите колони (час, на живо) идват със SQL файла 2026-12-13_ores_v2.sql — без него се четат старите
  const NEW = ', lesson_date, period, live_url'
  const base = 'id, author_id, body, link_url, file_path, file_name, material_id, created_at'
  const loadO = async () => {
    if (!ctx.ores) return { data: [] as any[] }
    const r = await db.from('online_room_posts').select(base + ', subject' + NEW).eq('ores_id', ctx.ores.id).is('hidden_at', null)
    return r.error ? await db.from('online_room_posts').select(base).eq('ores_id', ctx.ores.id).is('hidden_at', null) : r
  }
  const loadC = async () => {
    if (!roomIds.length) return { data: [] as any[] }
    const q = (cols: string) => db.from('class_room_posts').select(cols).in('room_id', roomIds).is('hidden_at', null).or(`student_id.is.null,student_id.eq.${ctx.studentId}`)
    // тема, насрочване и партида идват със SQL файла 2026-12-15_ores_plan.sql
    const r0 = await q(base + ', room_id, subject, student_id' + NEW + ', publish_at, topic, batch_id')
    if (!r0.error) return r0
    const r = await q(base + ', room_id, subject, student_id' + NEW)
    return r.error ? await q(base + ', room_id, subject, student_id') : r
  }
  const [oPosts, cPosts, oMsgs, cMsgs, todayInfo] = await Promise.all([
    loadO(),
    loadC(),
    ctx.ores ? db.from('online_room_messages').select('id, post_id, from_parent, author_id, kind, body, created_at').eq('ores_id', ctx.ores.id).order('created_at') : Promise.resolve({ data: [] as any[] }),
    memberIds.length ? db.from('class_room_messages').select('id, post_id, from_parent, author_id, kind, body, created_at').in('member_id', memberIds).order('created_at') : Promise.resolve({ data: [] as any[] }),
    dayInfo(db, today),
  ])

  // формата на детето (ИФО или дневна) за годината
  const { data: enrF } = year?.id
    ? await db.from('student_enrollments').select('education_form').eq('academic_year_id', year.id).eq('student_id', ctx.studentId).maybeSingle()
    : { data: null }
  const isIfo = (enrF as any)?.education_form === 'ifo'
  const coudRooms = new Set(ctx.classRooms.filter(r => r.coud).map(r => r.roomId))
  const allPosts: P[] = [
    ...((oPosts as any).data || []).map((p: any) => ({ ...p, ref: `o:${p.id}`, src: 'o' as const, student_id: null })),
    // насроченото родителят не вижда до часа; излязлото се подрежда по часа на излизане.
    // ИФО дете: от стаята на паралелката — само публикациите за него (общите за паралелката не са за него); ЦОУД — както е
    // в прегледа — и насроченото (с бележка кога излиза), за да види учителят подготвеното
    ...((cPosts as any).data || []).filter((p: any) => preview || !p.publish_at || Date.parse(p.publish_at) <= Date.now())
      .filter((p: any) => !isIfo || !!p.student_id || coudRooms.has(p.room_id))
      .map((p: any) => ({ ...p, pending: !!p.publish_at && Date.parse(p.publish_at) > Date.now(), created_at: p.publish_at && p.publish_at > p.created_at ? p.publish_at : p.created_at, ref: `c:${p.id}`, src: 'c' as const })),
  ]
  const isCoud = (p: P) => p.src === 'c' && !!p.room_id && coudRooms.has(p.room_id)
  const coudGroup = ctx.classRooms.find(r => r.coud)?.className || ''
  const dayOf = (p: P) => p.lesson_date || sofiaDate(p.created_at)

  const msgs: M[] = [
    ...((oMsgs as any).data || []).map((m: any) => ({ ...m, ref: `o:${m.post_id}` })),
    ...((cMsgs as any).data || []).map((m: any) => ({ ...m, ref: `c:${m.post_id}` })),
  ]
  const thread: Record<string, M[]> = {}
  msgs.forEach(m => { (thread[m.ref] ||= []).push(m) })
  const doneRef = (ref: string) => (thread[ref] || []).some(m => m.from_parent && m.kind === 'done')

  // ── дните: с материали + днес (учебен) + следващият учебен ден ──
  const nextSchool = (await schoolDaysFrom(db, addDays(today, 1), to || addDays(today, 14), 1))[0]
  const daySet = new Set(allPosts.map(dayOf))
  if (todayInfo.schoolDay) daySet.add(today)
  if (nextSchool && (!to || nextSchool <= to)) daySet.add(nextSchool)
  const dayList = Array.from(daySet).sort()
  const showDate = askedDay && daySet.has(askedDay) ? askedDay
    : daySet.has(today) ? today
    : dayList.find(d => d > today) || dayList[dayList.length - 1] || today
  const isToday = showDate === today

  // програмата на детето за показания ден, по режима при ОРЕС
  const regime = ctx.classRooms.find(r => !r.coud)?.regime || NO_REGIME
  const lessons = year?.id ? applyRegime(await childProgram(db, { studentId: ctx.studentId, yearId: year.id, date: showDate }), regime) : []

  // авторите и файловете (временни линкове — качени в стаята или от библиотеката) — само за показания ден
  const dayPostsAll = allPosts.filter(p => dayOf(p) === showDate)
  const authorIds = Array.from(new Set([...allPosts, ...msgs].map(p => p.author_id).filter(Boolean))) as string[]
  const { data: authors } = authorIds.length ? await db.from('staff_profiles').select('id, first_name, last_name').in('id', authorIds) : { data: [] as any[] }
  const who: Record<string, string> = {}
  ;(authors || []).forEach((a: any) => { who[a.id] = `${a.first_name} ${a.last_name}` })
  const urls: Record<string, string> = {}
  const paths = dayPostsAll.map(p => p.file_path).filter(Boolean) as string[]
  if (paths.length) {
    const { data } = await db.storage.from('online-room').createSignedUrls(paths, 60 * 60 * 6)
    ;(data || []).forEach((d: any) => { if (d.signedUrl && d.path) urls[d.path] = d.signedUrl })
  }
  const matIds = dayPostsAll.map(p => p.material_id).filter(Boolean) as string[]
  if (matIds.length) {
    const { data: ms } = await db.from('materials').select('id, file_path').in('id', matIds)
    const byPath: Record<string, string> = {}
    ;(ms || []).forEach((m: any) => { if (m.file_path) byPath[m.file_path] = m.id })
    if (Object.keys(byPath).length) {
      const { data } = await db.storage.from('materials').createSignedUrls(Object.keys(byPath), 60 * 60 * 6)
      ;(data || []).forEach((d: any) => { if (d.signedUrl && d.path && byPath[d.path]) urls['m:' + byPath[d.path]] = d.signedUrl })
    }
  }
  const fileUrl = (p: P) => (p.material_id ? urls['m:' + p.material_id] : p.file_path ? urls[p.file_path] : undefined)
  const authorOf = (p: P) => (p.author_id && who[p.author_id]) || 'Учител'

  // ── картите на деня ──
  // към час: същият час; общ час — публикация за цялата паралелка (или от личната стая); час с детето (ИФО, терапия) —
  // публикация за детето; часове по едно и също време — по учителя.
  const posts = dayPostsAll.filter(p => !isCoud(p))
  const attach = (l: Lesson) => {
    const sibs = lessons.filter(x => x.date === l.date && x.period === l.period)
    const staff = new Set(sibs.map(x => x.staffId || ''))
    return posts.filter(p => p.lesson_date === l.date && p.period === l.period
      && (p.src === 'o' || (l.studentId ? p.student_id === l.studentId : !p.student_id))
      && (sibs.length < 2 || !p.author_id || p.author_id === l.staffId || !staff.has(p.author_id)))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
  }
  const used = new Set<string>()
  const lessonRows = lessons.map((l, i) => { const list = attach(l); list.forEach(p => used.add(p.ref)); return { l, list, id: `l${i}` } })
  const wholeDay = posts.filter(p => p.lesson_date === showDate && p.period == null)
  wholeDay.forEach(p => used.add(p.ref))
  const dayAuthors = new Set(wholeDay.map(p => p.author_id).filter(Boolean))
  // свързаните публикации (указания + файловете под тях) — една карта
  const groupOf = (list: P[]) => {
    const g = new Map<string, P[]>()
    list.sort((a, b) => a.created_at.localeCompare(b.created_at)).forEach(p => {
      const k = p.batch_id || `${p.author_id}|${p.lesson_date}|${p.period}|${p.student_id}|${p.created_at.slice(0, 16)}`
      ;(g.get(k) || g.set(k, []).get(k)!).push(p)
    })
    return Array.from(g.values())
  }
  const perOf = (n: number | null) => {
    const d = periodDef(n)   // и ГМ (час 0) при терапевтите
    if (n == null || !d) return null
    const s = regimeSlot(regime, n)
    return s ? { ...d, time: s.time, start: s.start, end: s.start + (regime.lessonMin || 30) } : d
  }
  const cards: Card[] = [
    ...groupOf(wholeDay).map((g, i) => ({ id: `d${i}`, sort: -1, time: null, subject: 'За целия ден', teacher: authorOf(g[0]), posts: g, whole: true })),
    ...lessonRows.filter(r => r.list.length).map(r => ({ id: r.id, sort: r.l.start, time: startOf(r.l), subject: r.l.subject, teacher: r.l.staffName, posts: r.list, lesson: r.l })),
    ...groupOf(posts.filter(p => !used.has(p.ref))).map((g, i) => {
      const per = perOf(g[0].period)
      return { id: `m${i}`, sort: per?.start ?? 2000, time: per ? per.time.split('–')[0] : null, subject: g[0].subject, teacher: authorOf(g[0]), posts: g }
    }),
  ].sort((a, b) => a.sort - b.sort)
  const coudCards: Card[] = groupOf(dayPostsAll.filter(isCoud)).map((g, i) => ({ id: `c${i}`, sort: 0, time: null, subject: g[0].subject, teacher: authorOf(g[0]), posts: g }))
  const empty = lessonRows.filter(r => !r.list.length && !dayAuthors.has(r.l.staffId))
  const cardDone = (c: Card) => c.posts.some(p => doneRef(p.ref))
  const allCards = [...cards, ...coudCards]
  const doneN = allCards.filter(cardDone).length

  // ── сега / на живо ──
  const nowMin = (() => { const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Sofia' })); return n.getHours() * 60 + n.getMinutes() })()
  const liveWindow = (p: P) => {
    if (!p.live_url || (p.lesson_date || '') !== today) return false
    const per = perOf(p.period)
    if (per) return nowMin >= per.start - 15 && nowMin <= per.end + 10
    // „Целият ден“ на живо — през учебните часове
    const first = lessons[0] && perOf(lessons[0].period), last = lessons.length && perOf(lessons[lessons.length - 1].period)
    return !!first && !!last && nowMin >= first.start - 15 && nowMin <= last.end + 10
  }
  let hero: React.ReactNode = null
  if (isToday && lessonRows.length) {
    const liveNow = cards.flatMap(c => c.posts).find(liveWindow)
    const cur = lessonRows.find(r => { const p = perOf(r.l.period); return p && nowMin >= p.start && nowMin <= p.end })
    const next = lessonRows.find(r => { const p = perOf(r.l.period); return p && p.start > nowMin })
    if (liveNow) {
      const per = perOf(liveNow.period)
      const card = cards.find(c => c.posts.includes(liveNow))
      const started = per ? nowMin >= per.start : true
      hero = (
        <section aria-label="Час на живо" className="rounded-[26px] bg-[#0E7A55] text-white px-5 py-5 shadow-[0_12px_32px_rgba(14,122,85,0.30)]">
          <div className="flex items-center gap-2 text-[14px] text-emerald-50"><span className="relative flex w-2.5 h-2.5"><span className="absolute inset-0 rounded-full bg-emerald-200 animate-ping" /><span className="relative w-2.5 h-2.5 rounded-full bg-emerald-100" /></span> {started ? 'На живо сега' : `На живо в ${per ? per.time.split('–')[0] : ''}`}</div>
          <div className="text-[24px] leading-tight mt-1.5">{card?.subject || liveNow.subject || 'Час на живо'}</div>
          <div className="text-[14.5px] text-emerald-50/90">{authorOf(liveNow)}</div>
          <a href={`/room/${token}/go/${encodeURIComponent(liveNow.ref)}`} rel="noreferrer"
            className="mt-4 flex items-center justify-center gap-2.5 w-full rounded-2xl bg-white text-[#0E7A55] text-[18px] font-medium py-3.5 active:scale-[0.99] transition focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200">
            <Video size={21} /> Влез в часа
          </a>
        </section>
      )
    } else if (cur || next) {
      const r = (cur || next)!
      const target = r.list.length ? `#${r.id}` : dayAuthors.has(r.l.staffId) ? '#d0' : null
      hero = (
        <section aria-label={cur ? 'Сега' : 'Следва'} className="rounded-[26px] bg-[#0F2240] text-white px-5 py-4 flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] text-sky-100/80">{cur ? `Сега · ${r.l.time}` : `Следва в ${startOf(r.l)}`}</div>
            <div className="text-[20px] leading-tight mt-0.5 truncate">{r.l.subject}</div>
            <div className="text-[13.5px] text-sky-100/75 truncate">{r.l.staffName}</div>
          </div>
          {target
            ? <a href={target} className="shrink-0 rounded-2xl bg-white text-[#0F2240] px-4 py-2.5 text-[15px] focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-200/40">Към задачата</a>
            : <span className="shrink-0 text-[12.5px] text-sky-100/70 max-w-[110px] text-right">още няма материал</span>}
        </section>
      )
    }
  }

  // ── една карта ──
  const CardView = ({ c }: { c: Card }) => {
    const head = c.posts.find(p => p.topic || p.body) || c.posts[0]
    const title = c.posts.find(p => p.topic)?.topic || null
    const imgs = c.posts.filter(p => p.file_name && IMG.test(p.file_name) && fileUrl(p))
    const files = c.posts.filter(p => fileUrl(p) && !(p.file_name && IMG.test(p.file_name)))
    const links = c.posts.filter(p => p.link_url)
    const lives = c.posts.filter(p => p.live_url)
    const talk: ThreadMsg[] = c.posts.flatMap(p => thread[p.ref] || []).filter(m => m.kind !== 'joined' && m.kind !== 'done')
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(m => ({ id: m.id, fromParent: m.from_parent, who: m.from_parent ? 'Вие' : (m.author_id && who[m.author_id]) || 'Учител', when: when(m.created_at), kind: m.kind, text: m.body }))
    const replies = talk.filter(m => !m.fromParent).length
    const per = c.lesson ? perOf(c.lesson.period) : null
    const now = isToday && per ? nowMin >= per.start && nowMin <= per.end : false
    const done = cardDone(c)
    const meta = [c.time, c.whole ? null : c.subject, c.teacher].filter(Boolean).join(' · ')

    const body = (
      <>
        {title && <h3 className="text-[19px] font-medium text-[#14233D] leading-snug">{title}</h3>}
        {c.posts.filter(p => p.body).map(p => (
          <p key={p.ref} className="mt-1.5 text-[16.5px] text-[#14233D]/90 whitespace-pre-line leading-[1.6]"><Linkified text={p.body!} /></p>
        ))}
        {lives.map(p => {
          const lp = perOf(p.period)
          const over = (p.lesson_date || '') < today || (p.lesson_date === today && lp && nowMin > lp.end + 10)
          return over
            ? <p key={p.ref} className="mt-3 inline-flex items-center gap-1.5 text-[14px] text-slate-400"><Video size={15} /> Часът на живо приключи</p>
            : (
              <a key={p.ref} href={`/room/${token}/go/${encodeURIComponent(p.ref)}`} rel="noreferrer"
                className={`mt-3 flex items-center justify-center gap-2 w-full px-5 py-3 rounded-2xl text-[16px] text-white bg-[#0E7A55] hover:bg-[#0B6A49] focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 ${liveWindow(p) ? 'shadow-[0_6px_18px_rgba(14,122,85,0.3)]' : ''}`}>
                <Video size={18} /> {liveWindow(p) ? 'Влез в часа — сега' : `Влез в часа${lp && (p.lesson_date || '') >= today ? ` в ${lp.time.split('–')[0]}` : ''}`}
              </a>
            )
        })}
        {imgs.length > 0 && (
          <div className={`mt-3 grid gap-2 ${imgs.length === 1 ? 'grid-cols-1' : imgs.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {imgs.map(p => (
              <a key={p.ref} href={fileUrl(p)} target="_blank" rel="noopener noreferrer" className="block rounded-2xl overflow-hidden bg-[#F3F6F9] ring-1 ring-black/5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(p)} alt={p.file_name || ''} loading="lazy" className={`w-full object-cover ${imgs.length === 1 ? 'max-h-[420px] object-contain' : 'aspect-square'}`} />
              </a>
            ))}
          </div>
        )}
        {(links.length > 0 || files.length > 0) && (
          <div className="flex flex-col gap-2 mt-3">
            {links.map(p => { const lb = linkLabel(p.link_url!); return (
              <a key={p.ref} href={p.link_url!} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#E9F1FB] text-[#174F86] text-[15.5px] hover:bg-[#DCE9F8] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
                {lb.play ? <PlayCircle size={20} className="shrink-0" /> : <ExternalLink size={18} className="shrink-0" />} <span className="truncate">{lb.t}</span>
              </a>
            ) })}
            {files.map(p => (
              <a key={p.ref} href={fileUrl(p)} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#F3F6F9] text-[#14233D] text-[15.5px] hover:bg-[#EAF0F5] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
                <FileText size={18} className="shrink-0 text-slate-500" /> <span className="truncate">{p.file_name || 'Файл'}</span>
              </a>
            ))}
          </div>
        )}
        <CardActions token={token} postRef={head.ref} done={done} thread={talk} teacher={c.teacher} title={title || c.subject || ''} soft={lives.length > 0} preview={preview} />
      </>
    )

    if (done) {
      // направеното — свито в зелен ред; отваря се отново с едно натискане
      return (
        <details id={c.id} className="group scroll-mt-4 rounded-[22px] bg-[#E3F4EC] text-[#0B5E42] open:bg-white open:text-inherit open:ring-1 open:ring-[#CDEBDD] transition-colors">
          <summary className="list-none cursor-pointer flex items-center gap-3 px-4 py-3.5 select-none [&::-webkit-details-marker]:hidden">
            <CircleCheck size={22} className="shrink-0 text-[#0E7A55]" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15.5px] truncate">{title || c.subject || 'Задача'}</span>
              <span className="block text-[12.5px] text-[#0E7A55]/80 truncate">{meta} · направено</span>
            </span>
            <ChevronDown size={18} className="shrink-0 text-[#0E7A55]/70 group-open:rotate-180 transition-transform" />
          </summary>
          <div className="px-5 pb-5">{body}</div>
        </details>
      )
    }
    return (
      <article id={c.id} className={`scroll-mt-4 bg-white rounded-[22px] px-5 py-5 shadow-[0_1px_2px_rgba(15,34,64,0.04),0_8px_24px_rgba(15,34,64,0.05)] ring-1 ${now ? 'ring-2 ring-emerald-300' : 'ring-[#D5DEE8]'}`}>
        <div className="flex items-center gap-2 mb-2 text-[13px] text-slate-500">
          {c.whole ? <Sun size={14} className="text-[#174F86]" /> : c.time ? <Clock size={13} /> : null}
          <span className="truncate">{c.whole ? <><span className="text-[#174F86]">За целия ден</span> · {c.teacher}</> : meta}</span>
          {now && <span className="ml-auto shrink-0 text-[12px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800">сега</span>}
        </div>
        {c.posts.some(p => p.pending) && (
          <div className="mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-violet-300 bg-violet-50 text-[12.5px] text-violet-800">
            <Clock size={13} /> Насрочено — родителят ще го види {when(c.posts.find(p => p.pending)!.publish_at!)}
          </div>
        )}
        {!title && c.subject && !c.whole && <h3 className="text-[19px] font-medium text-[#14233D] leading-snug">{c.subject}</h3>}
        {body}
      </article>
    )
  }

  const dayHref = (d: string) => { const q = [d === today ? '' : `d=${d}`, preview ? 'preview=1' : ''].filter(Boolean).join('&'); return `/room/${token}${q ? `?${q}` : ''}` }
  const initial = (ctx.firstName || '?').trim().charAt(0).toUpperCase()
  const pct = allCards.length ? doneN / allCards.length : 0
  const R = 20, C = 2 * Math.PI * R

  return (
    <Shell>
      <AutoRefresh />
      {preview && (
        <div className="mb-4 -mt-1 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900">
          Преглед като родител — така вижда страницата родителят на {ctx.firstName}. Нищо не се записва, бутоните не изпращат.
          {(() => { const f = [...ctx.classRooms.map(r => r.from_date), ctx.ores?.from_date].filter(Boolean).sort()[0] as string | undefined; return f && f > today ? ` Стаята още не е отворена — родителят ще вижда това от ${fmt(f)}.` : '' })()}
          {allPosts.some(p => p.pending) ? ' Насроченото е показано с бележка — родителят го вижда чак тогава.' : ''}
        </div>
      )}
      {/* детето */}
      <div className="flex items-center gap-3.5">
        <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#EEEDFE] to-[#DCE9F8] text-[#3C3489] flex items-center justify-center text-[24px] font-light ring-4 ring-white shadow-sm" aria-hidden>{initial}</div>
        <div className="min-w-0">
          <h1 className="text-[28px] font-light leading-tight truncate">{ctx.firstName}</h1>
          <p className="text-[13.5px] text-slate-500 truncate">Обучение от разстояние{to ? ` до ${fmt(to)}` : ''}{reason ? ` · ${reason}` : ''}</p>
        </div>
      </div>

      {!preview && <InstallHint token={token} firstName={ctx.firstName} />}

      {/* дните */}
      {dayList.length > 1 && (
        <nav aria-label="Дни" className="mt-5 -mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar">
          {dayList.map(d => {
            const sel = d === showDate
            return (
              <Link key={d} href={dayHref(d)} scroll={false} aria-current={sel ? 'date' : undefined}
                className={`shrink-0 px-4 py-2 rounded-2xl text-[14.5px] transition-colors ${sel ? 'bg-[#0F2240] text-white shadow-md' : 'bg-white text-slate-600 ring-1 ring-[#D5DEE8] hover:ring-slate-300'}`}>
                {chipLabel(d, today)} <span className={`tabular-nums ${sel ? 'text-white/70' : 'text-slate-400'}`}>{d.slice(8)}.{d.slice(5, 7)}</span>
              </Link>
            )
          })}
        </nav>
      )}

      <h2 className="mt-5 text-[15px] text-slate-500 first-letter:uppercase">{isToday ? `Днес, ${longDay(today)}` : longDay(showDate)}</h2>

      {/* напредъкът */}
      {allCards.length > 0 && (
        <div className="mt-3 flex items-center gap-3.5 bg-white rounded-[22px] ring-1 ring-[#D5DEE8] px-4 py-3">
          <svg width="48" height="48" viewBox="0 0 48 48" className="shrink-0 -rotate-90" aria-hidden>
            <circle cx="24" cy="24" r={R} fill="none" stroke="#EEEDFE" strokeWidth="6" />
            <circle cx="24" cy="24" r={R} fill="none" stroke={pct === 1 ? '#0E7A55' : '#534AB7'} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${C * pct} ${C}`} />
          </svg>
          <div className="min-w-0">
            <div className="text-[16px] text-[#14233D]">{doneN === allCards.length ? 'Всичко е направено' : `${doneN} от ${allCards.length} направени`}</div>
            <div className="text-[13px] text-slate-500">
              {doneN === allCards.length ? 'Браво! Учителите виждат, че сте готови.' : doneN ? `Браво! ${allCards.length - doneN === 1 ? 'Остава 1 задача' : `Остават ${allCards.length - doneN} задачи`}.` : 'След всяка задача натиснете „Направихме го“.'}
            </div>
          </div>
        </div>
      )}

      {hero && <div className="mt-4">{hero}</div>}

      {/* задачите */}
      {cards.length > 0 && <div className="mt-4 space-y-3">{cards.map(c => <CardView key={c.id} c={c} />)}</div>}

      {/* празните часове — един ред */}
      {empty.length > 0 && (
        <details className="mt-3 group">
          <summary className="list-none cursor-pointer text-center text-[13.5px] text-slate-500 py-2 select-none [&::-webkit-details-marker]:hidden">
            {cards.length ? 'Още' : 'Днес'} {empty.length === 1 ? '1 час' : `${empty.length} часа`} без материал{showDate > today ? ' — материалите излизат в деня на часа' : ''} <ChevronDown size={14} className="inline -mt-0.5 group-open:rotate-180 transition-transform" />
          </summary>
          <ul className="mt-1 bg-white/70 rounded-[18px] ring-1 ring-[#D5DEE8] divide-y divide-[#EEF2F6]">
            {empty.map(({ l, id }) => (
              <li key={id} className="flex items-center gap-3 px-4 py-2.5 text-[14px]">
                <span className="w-11 tabular-nums text-slate-500">{startOf(l)}</span>
                <span className="flex-1 min-w-0 truncate text-[#14233D]">{l.subject}</span>
                <span className="text-[12.5px] text-slate-400 truncate max-w-[40%]">{l.staffName}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* ЦОУД — следобед */}
      {coudCards.length > 0 && (
        <section className="mt-8" aria-labelledby="coud-h">
          <h2 id="coud-h" className="flex items-center gap-2 text-[16px] text-[#14233D] mb-3"><Moon size={17} className="text-[#534AB7]" /> Следобед · ЦОУД{coudGroup && !/цоуд/i.test(coudGroup) ? ` · ${coudGroup}` : ''}</h2>
          <div className="space-y-3">{coudCards.map(c => <CardView key={c.id} c={c} />)}</div>
        </section>
      )}

      {!allCards.length && (
        <div className="mt-6 bg-white rounded-[22px] ring-1 ring-[#D5DEE8] px-6 py-8 text-center">
          <p className="text-[16px] text-[#14233D]">{showDate > today ? 'Материалите излизат в деня на часа' : 'Още няма материали за този ден'}</p>
          <p className="text-[14px] text-slate-500 mt-1">{showDate > today ? 'Отворете линка сутринта — всичко ще е тук.' : 'Страницата се опреснява сама.'}</p>
        </div>
      )}
      <p className="text-[12.5px] text-slate-400 mt-10 leading-relaxed text-center">Линкът е личен — не го препращайте. Работи, докато трае обучението от разстояние.</p>
    </Shell>
  )
}
