// Онлайн стая — страницата за РОДИТЕЛЯ. Без вход: достъпът е ЕДИНСТВЕНИЯТ личен линк на детето (/room/<token>).
// Каквото и да е отворено за детето (лична ОРЕС стая, стая на паралелката) — всичко е тук, подредено по деня:
//  • „Сега“ — часът, който тече или следва; ако е на живо — голям бутон „Влез в часа“ (15 мин. преди началото);
//  • „За целия ден“ — задачите, които учителят е дал наведнъж за всичките си часове;
//  • „Днес“ — часовете по разписание като линия на деня (минали / сега / следват), към всеки — материалите му;
//    в неучебен ден — програмата за следващия учебен ден (с подготвените материали);
//  • „Други материали“ — останалото по дни (подготвеното напред — най-отгоре).
// Под всеки материал: „Направихме го“, „Не разбирам“, „Пратете отново“, въпрос — и разговорът с учителя.
// Страницата се опреснява сама на 2 минути. Линкът не изтича към външни сайтове (no-referrer).
// Всяко отваряне се записва (най-много веднъж на 10 минути). Данните се четат на сървъра със service-role.

import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { ExternalLink, FileText, Video, Sun, ArrowDown, Image as ImageIcon, PlayCircle } from 'lucide-react'
import { parentState, recordLinkOpen, MSG_LABEL, todaySofia, type ParentCtx } from './lib'
import ParentReply from './ParentReply'
import AutoRefresh from './AutoRefresh'
import { Shell, Closed, Upcoming, Ended, Idle } from './Shell'
import { applyRegime, childProgram, NO_REGIME, regimeSlot, schoolDaysFrom, dayLabel, type Lesson } from '@/lib/ores-day'
import { PERIOD_BY_N } from '@/lib/periods'
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Онлайн стая — ЦСОП Варна', robots: { index: false, follow: false }, referrer: 'no-referrer' }

type P = {
  ref: string; src: 'o' | 'c'; room_id?: string | null; topic?: string | null; publish_at?: string | null; author_id: string | null; subject: string | null; body: string | null; link_url: string | null
  file_path: string | null; file_name: string | null; material_id: string | null; created_at: string
  lesson_date: string | null; period: number | null; live_url: string | null; student_id: string | null
}
type M = { id: string; ref: string; from_parent: boolean; author_id: string | null; kind: string; body: string | null; created_at: string }

const fmt = (d: string) => d.split('-').reverse().join('.')
const sofiaDate = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('bg-BG', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
const when = (d: string) => new Date(d).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const startOf = (l: Lesson) => l.time.split('–')[0]
const IMG = /\.(jpe?g|png|webp|gif)$/i
const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"»“”])/g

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

export default async function RoomPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const db = createAdminClient()
  const state = await parentState(db, token)
  if (!state) return <Closed />
  await recordLinkOpen(db, token)
  if (state.kind === 'idle') return <Idle firstName={state.firstName} />
  if (state.kind === 'upcoming') return <Upcoming firstName={state.firstName} from={state.from} />
  if (state.kind === 'ended') return <Ended firstName={state.firstName} to={state.to} />
  const ctx = state.ctx
  await recordVisits(db, ctx)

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
    // тема и насрочване идват със SQL файла 2026-12-15_ores_plan.sql
    const r0 = await q(base + ', room_id, subject, student_id' + NEW + ', publish_at, topic')
    if (!r0.error) return r0
    const r = await q(base + ', room_id, subject, student_id' + NEW)
    return r.error ? await q(base + ', room_id, subject, student_id') : r
  }
  const [program, oPosts, cPosts, oMsgs, cMsgs] = await Promise.all([
    year?.id ? childProgram(db, { studentId: ctx.studentId, yearId: year.id, date: today }) : Promise.resolve([] as Lesson[]),
    loadO(),
    loadC(),
    ctx.ores ? db.from('online_room_messages').select('id, post_id, from_parent, author_id, kind, body, created_at').eq('ores_id', ctx.ores.id).order('created_at') : Promise.resolve({ data: [] as any[] }),
    memberIds.length ? db.from('class_room_messages').select('id, post_id, from_parent, author_id, kind, body, created_at').in('member_id', memberIds).order('created_at') : Promise.resolve({ data: [] as any[] }),
  ])
  // в неучебен ден — програмата за следващия учебен ден от периода
  // режимът на деня при ОРЕС (стаята на паралелката) — часовете по него
  const regime = ctx.classRooms.find(r => !r.coud)?.regime || NO_REGIME
  let showDate = today
  let lessons = applyRegime(program, regime)
  if (!program.length && year?.id) {
    const next = (await schoolDaysFrom(db, addDays(today, 1), to || addDays(today, 14), 1))[0]
    if (next) { showDate = next; lessons = applyRegime(await childProgram(db, { studentId: ctx.studentId, yearId: year.id, date: next }), regime) }
  }
  const isToday = showDate === today

  // формата на детето (ИФО или дневна) за годината
  const { data: enrF } = year?.id
    ? await db.from('student_enrollments').select('education_form').eq('academic_year_id', year.id).eq('student_id', ctx.studentId).maybeSingle()
    : { data: null }
  const isIfo = (enrF as any)?.education_form === 'ifo'
  const coudRoomIds = new Set(ctx.classRooms.filter(r => r.coud).map(r => r.roomId))
  const allPosts: P[] = [
    ...((oPosts as any).data || []).map((p: any) => ({ ...p, ref: `o:${p.id}`, src: 'o' as const, student_id: null })),
    // насроченото родителят не вижда до часа; излязлото се подрежда по часа на излизане.
    // ИФО дете: от стаята на паралелката — само публикациите за него (общите за паралелката не са за него); ЦОУД — както е
    ...((cPosts as any).data || []).filter((p: any) => !p.publish_at || Date.parse(p.publish_at) <= Date.now())
      .filter((p: any) => !isIfo || !!p.student_id || coudRoomIds.has(p.room_id))
      .map((p: any) => ({ ...p, created_at: p.publish_at && p.publish_at > p.created_at ? p.publish_at : p.created_at, ref: `c:${p.id}`, src: 'c' as const })),
  ]
  // ЦОУД (следобед) — отделно от сутрешните часове
  const coudRooms = new Set(ctx.classRooms.filter(r => r.coud).map(r => r.roomId))
  const coudGroup = ctx.classRooms.find(r => r.coud)?.className || ''
  const isCoud = (p: P) => p.src === 'c' && !!p.room_id && coudRooms.has(p.room_id)
  const posts = allPosts.filter(p => !isCoud(p))
  const coudPosts = allPosts.filter(isCoud)
  const msgs: M[] = [
    ...((oMsgs as any).data || []).map((m: any) => ({ ...m, ref: `o:${m.post_id}` })),
    ...((cMsgs as any).data || []).map((m: any) => ({ ...m, ref: `c:${m.post_id}` })),
  ]
  const thread: Record<string, M[]> = {}
  msgs.forEach(m => { (thread[m.ref] ||= []).push(m) })
  const done = (ref: string) => (thread[ref] || []).some(m => m.from_parent && m.kind === 'done')

  // авторите и файловете (временни линкове — качени в стаята или от библиотеката)
  const authorIds = Array.from(new Set([...allPosts, ...msgs].map(p => p.author_id).filter(Boolean))) as string[]
  const { data: authors } = authorIds.length ? await db.from('staff_profiles').select('id, first_name, last_name').in('id', authorIds) : { data: [] as any[] }
  const who: Record<string, string> = {}
  ;(authors || []).forEach((a: any) => { who[a.id] = `${a.first_name} ${a.last_name}` })
  const urls: Record<string, string> = {}
  const paths = allPosts.map(p => p.file_path).filter(Boolean) as string[]
  if (paths.length) {
    const { data } = await db.storage.from('online-room').createSignedUrls(paths, 60 * 60 * 6)
    ;(data || []).forEach((d: any) => { if (d.signedUrl && d.path) urls[d.path] = d.signedUrl })
  }
  const matIds = allPosts.map(p => p.material_id).filter(Boolean) as string[]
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

  // ── материалите към часовете на показания ден ──
  // към час: същият час; общ час — публикация за цялата паралелка (или от личната стая); час с детето (ИФО, терапия) —
  // публикация за детето; часове по едно и също време — по учителя.
  const attach = (l: Lesson) => {
    const sibs = lessons.filter(x => x.date === l.date && x.period === l.period)
    const staff = new Set(sibs.map(x => x.staffId || ''))
    return posts.filter(p => p.lesson_date === l.date && p.period === l.period
      && (p.src === 'o' || (l.studentId ? p.student_id === l.studentId : !p.student_id))
      && (sibs.length < 2 || !p.author_id || p.author_id === l.staffId || !staff.has(p.author_id)))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
  }
  const used = new Set<string>()
  const rows = lessons.map((l, i) => { const list = attach(l); list.forEach(p => used.add(p.ref)); return { l, list, id: `l${i}` } })
  const dayPosts = posts.filter(p => p.lesson_date === showDate && p.period == null).sort((a, b) => a.created_at.localeCompare(b.created_at))
  dayPosts.forEach(p => used.add(p.ref))
  const dayAuthors = new Set(dayPosts.map(p => p.author_id).filter(Boolean))
  const rest = posts.filter(p => !used.has(p.ref))
  const dayOf = (p: P) => p.lesson_date || sofiaDate(p.created_at)
  const days = Array.from(new Set(rest.map(dayOf))).sort().reverse()

  const nowMin = (() => { const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Sofia' })); return n.getHours() * 60 + n.getMinutes() })()
  const perOf = (n: number | null) => {
    if (!n || !PERIOD_BY_N[n]) return null
    const s = regimeSlot(regime, n)
    return s ? { ...PERIOD_BY_N[n], time: s.time, start: s.start, end: s.start + (regime.lessonMin || 30) } : PERIOD_BY_N[n]
  }
  const liveWindow = (p: P) => {
    if (!p.live_url || (p.lesson_date || '') !== today) return false
    const per = perOf(p.period)
    if (per) return nowMin >= per.start - 15 && nowMin <= per.end + 10
    // „Целият ден“ на живо — през учебните часове
    const first = lessons[0] && perOf(lessons[0].period), last = lessons.length && perOf(lessons[lessons.length - 1].period)
    return !!first && !!last && nowMin >= first.start - 15 && nowMin <= last.end + 10
  }

  // ── „Сега“: часът, който тече или следва ──
  let hero: React.ReactNode = null
  if (isToday && rows.length) {
    const liveNow = [...rows.flatMap(r => r.list), ...dayPosts].find(liveWindow)
    const cur = rows.find(r => { const p = perOf(r.l.period); return p && nowMin >= p.start && nowMin <= p.end })
    const next = rows.find(r => { const p = perOf(r.l.period); return p && p.start > nowMin })
    if (liveNow) {
      const per = perOf(liveNow.period)
      const row = rows.find(r => r.list.includes(liveNow))
      const started = per ? nowMin >= per.start : true
      hero = (
        <section aria-label="Час на живо" className="rounded-[24px] bg-[#0E7A55] text-white px-5 py-5 shadow-[0_10px_30px_rgba(14,122,85,0.28)]">
          <div className="flex items-center gap-2 text-[14px] text-emerald-50"><span className="w-2 h-2 rounded-full bg-emerald-200" aria-hidden /> {started ? 'На живо сега' : `На живо в ${per ? per.time.split('–')[0] : ''}`}</div>
          <div className="text-[24px] leading-tight mt-1.5">{row?.l.subject || liveNow.subject || 'Час на живо'}</div>
          <div className="text-[14.5px] text-emerald-50/90">{(liveNow.author_id && who[liveNow.author_id]) || row?.l.staffName}</div>
          <a href={`/room/${token}/go/${encodeURIComponent(liveNow.ref)}`} rel="noreferrer"
            className="mt-4 flex items-center justify-center gap-2.5 w-full rounded-2xl bg-white text-[#0E7A55] text-[18px] font-medium py-3.5 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200">
            <Video size={21} /> Влез в часа
          </a>
          {liveNow.body && <p className="text-[14.5px] text-emerald-50 mt-3 whitespace-pre-line">{liveNow.body}</p>}
        </section>
      )
    } else if (cur || next) {
      const r = (cur || next)!
      const target = r.list.length ? `#${r.id}` : dayAuthors.has(r.l.staffId) ? '#day' : null
      hero = (
        <section aria-label={cur ? 'Сега' : 'Следва'} className="rounded-[24px] bg-[#0F2240] text-white px-5 py-5">
          <div className="text-[14px] text-sky-100/80">{cur ? `Сега · ${r.l.time}` : `Следва в ${startOf(r.l)}`}</div>
          <div className="text-[24px] leading-tight mt-1">{r.l.subject}</div>
          <div className="text-[14.5px] text-sky-100/80">{r.l.staffName}</div>
          {target
            ? <a href={target} className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-white/10 hover:bg-white/15 px-4 py-2.5 text-[15.5px] focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-200/40"><ArrowDown size={17} /> {target === '#day' ? 'Към задачите за деня' : 'Към задачата'}</a>
            : <p className="mt-3 text-[14.5px] text-sky-100/80">Учителят още не е публикувал материал за този час.</p>}
        </section>
      )
    }
  }

  // ── една публикация (указания, на живо, линк, файл, разговор, отговор) ──
  const Post = ({ p, l, inDay }: { p: P; l?: Lesson; inDay?: boolean }) => {
    const author = p.author_id && who[p.author_id] ? who[p.author_id] : 'Учител'
    const showAuthor = !l || author !== l.staffName
    const per = perOf(p.period)
    const over = p.live_url && ((p.lesson_date || '') < today || (p.lesson_date === today && per && nowMin > per.end + 10))
    const url = fileUrl(p)
    const talk = (thread[p.ref] || []).filter(m => m.kind !== 'joined' && m.kind !== 'done')
    return (
      <div className="pt-4 first:pt-0">
        {(showAuthor || (!l && !inDay && (p.subject || per))) && (
          <div className="text-[13px] text-slate-500 mb-1.5">
            {showAuthor && author}
            {!l && !inDay && p.subject ? <>{showAuthor ? ' · ' : ''}{p.subject}</> : null}
            {!l && !inDay && per ? <> · {per.afternoon ? per.label : per.time.split('–')[0]}</> : null}
            {!l && !inDay && p.lesson_date && p.period == null ? <> · за целия ден</> : null}
          </div>
        )}
        {p.topic && <p className="text-[18px] font-medium text-[#14233D] leading-snug mb-1">{p.topic}</p>}
        {p.body && <p className="text-[16.5px] text-[#14233D] whitespace-pre-line leading-[1.6]"><Linkified text={p.body} /></p>}
        {p.live_url && (over
          ? <p className="mt-2 inline-flex items-center gap-1.5 text-[14px] text-slate-400"><Video size={15} /> Часът на живо приключи</p>
          : !liveWindow(p) && (
            <a href={`/room/${token}/go/${encodeURIComponent(p.ref)}`} rel="noreferrer"
              className="mt-3 inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-[16px] text-white bg-[#0E7A55] hover:bg-[#0B6A49] focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200">
              <Video size={18} /> Влез в часа{per && (p.lesson_date || '') >= today ? ` в ${per.time.split('–')[0]}` : ''}
            </a>
          ))}
        {p.live_url && !over && liveWindow(p) && (
          <a href={`/room/${token}/go/${encodeURIComponent(p.ref)}`} rel="noreferrer"
            className="mt-3 inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-[16px] text-white bg-[#0E7A55] shadow-[0_6px_18px_rgba(14,122,85,0.3)] focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200">
            <Video size={18} /> Влез в часа — сега
          </a>
        )}
        {url && p.file_name && IMG.test(p.file_name) && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="mt-3 block rounded-2xl overflow-hidden border border-[#E3E9F0] bg-[#F3F6F9]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={p.file_name} loading="lazy" className="w-full max-h-[420px] object-contain" />
          </a>
        )}
        {(p.link_url || (url && !(p.file_name && IMG.test(p.file_name)))) && (
          <div className="flex flex-col gap-2 mt-3">
            {p.link_url && (() => { const lb = linkLabel(p.link_url); return (
              <a href={p.link_url} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#E9F1FB] text-[#174F86] text-[15.5px] hover:bg-[#DCE9F8] w-fit max-w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
                {lb.play ? <PlayCircle size={18} className="shrink-0" /> : <ExternalLink size={17} className="shrink-0" />} <span className="truncate">{lb.t}</span>
              </a>
            ) })()}
            {url && !(p.file_name && IMG.test(p.file_name)) && (
              <a href={url} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#F3F6F9] border border-[#E3E9F0] text-[#14233D] text-[15.5px] hover:bg-[#EAF0F5] w-fit max-w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
                <FileText size={17} className="shrink-0 text-slate-500" /> <span className="truncate">{p.file_name || 'Файл'}</span>
              </a>
            )}
          </div>
        )}
        {url && p.file_name && IMG.test(p.file_name) && <p className="mt-1.5 inline-flex items-center gap-1 text-[12.5px] text-slate-400"><ImageIcon size={12} /> Натиснете снимката, за да я отворите голяма</p>}
        {talk.length > 0 && (
          <div className="mt-3 space-y-1.5">
            {talk.map(m => (
              <div key={m.id} className={`text-[14.5px] px-3.5 py-2.5 rounded-2xl ${m.from_parent ? 'bg-[#F3F6F9] text-slate-700 ml-6' : 'bg-[#E9F1FB] text-[#14233D] mr-6'}`}>
                <span className="block text-[12px] text-slate-500 mb-0.5">{m.from_parent ? 'Вие' : (m.author_id && who[m.author_id]) || 'Учител'} · {when(m.created_at)}</span>
                <span className="whitespace-pre-line">{[MSG_LABEL[m.kind], m.body].filter(Boolean).join(' — ')}</span>
              </div>
            ))}
          </div>
        )}
        <ParentReply token={token} postRef={p.ref} done={done(p.ref)} />
      </div>
    )
  }

  const anything = rows.some(r => r.list.length) || dayPosts.length || rest.length || coudPosts.length
  const coudDays = Array.from(new Set(coudPosts.map(dayOf))).sort().reverse()

  return (
    <Shell>
      <AutoRefresh />
      <h1 className="text-[30px] font-light leading-tight">{ctx.firstName}</h1>
      <p className="text-[15px] text-slate-600 mt-1">Обучение от разстояние{to ? ` до ${fmt(to)}` : ''}{reason ? ` · ${reason}` : ''}</p>

      {hero && <div className="mt-5">{hero}</div>}

      {/* За целия ден */}
      {dayPosts.length > 0 && (
        <section id="day" className="mt-6 scroll-mt-4 bg-white rounded-[22px] border border-[#CFE0F3] px-5 py-5" aria-labelledby="day-h">
          <h2 id="day-h" className="flex items-center gap-2 text-[17px] font-medium text-[#174F86]"><Sun size={18} /> {isToday ? 'Задачи за целия ден' : `Задачи за ${dayLabel(showDate, today).toLowerCase()}`}</h2>
          <div className="mt-3 divide-y divide-[#EEF2F6]">{dayPosts.map(p => <Post key={p.ref} p={p} inDay />)}</div>
        </section>
      )}

      {/* Линията на деня */}
      <section className="mt-7" aria-labelledby="today">
        <h2 id="today" className="text-[17px] font-medium first-letter:uppercase">
          {isToday || !rows.length ? `Днес, ${longDay(today)}` : longDay(showDate)}
        </h2>
        {!isToday && rows.length > 0 && <p className="text-[14px] text-slate-500 mt-0.5">Днес няма учебни часове — това е програмата за следващия учебен ден.</p>}
        {rows.length === 0 ? (
          <p className="text-[15px] text-slate-500 mt-2">Няма часове по разписание{rest.length ? ' — материалите са по-долу.' : '.'}</p>
        ) : (
          <ol className="mt-4 relative">
            <span aria-hidden className="absolute left-[52px] top-3 bottom-3 w-px bg-[#D9E2EC]" />
            {rows.map(({ l, list, id }) => {
              const per = perOf(l.period)
              const past = isToday && per ? nowMin > per.end : false
              const now = isToday && per ? nowMin >= per.start && nowMin <= per.end : false
              const viaDay = !list.length && dayAuthors.has(l.staffId)
              const hasLive = list.some(p => p.live_url)
              return (
                <li key={id} id={id} className="relative flex gap-4 pb-3 scroll-mt-4">
                  <div className="w-[40px] shrink-0 pt-3 text-right">
                    <div className={`text-[15px] tabular-nums ${now ? 'text-[#0E7A55] font-medium' : past ? 'text-slate-400' : 'text-[#14233D]'}`}>{startOf(l)}</div>
                  </div>
                  <span aria-hidden className={`relative z-[1] mt-[17px] w-[11px] h-[11px] shrink-0 rounded-full border-2 ${now ? 'bg-[#0E7A55] border-[#0E7A55] ring-4 ring-emerald-100' : past ? 'bg-[#D9E2EC] border-[#D9E2EC]' : 'bg-white border-[#0F2240]/40'}`} />
                  <div className={`min-w-0 flex-1 rounded-[20px] ${list.length ? `bg-white border px-4 py-4 ${now ? 'border-emerald-300' : 'border-[#E3E9F0]'}` : 'px-1 py-2.5'}`}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className={`${list.length ? 'text-[17px]' : 'text-[15.5px]'} ${past && !list.length ? 'text-slate-500' : 'text-[#14233D]'}`}>{l.subject}</h3>
                      {now && <span className="text-[12px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800">сега</span>}
                      {hasLive && <span className="inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800"><Video size={12} /> на живо</span>}
                    </div>
                    <div className="text-[13.5px] text-slate-500">
                      {l.staffName}{l.label && PERIOD_BY_N[l.period]?.afternoon ? ` · ${l.label}` : ''}
                      {!list.length && (viaDay ? <> · <a href="#day" className="text-[#1E6FB8] underline underline-offset-2">виж задачите за деня</a></> : ' · още няма материал')}
                    </div>
                    {list.length > 0 && <div className="mt-3 divide-y divide-[#EEF2F6]">{list.map(p => <Post key={p.ref} p={p} l={l} />)}</div>}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </section>

      {/* ЦОУД — следобед */}
      {coudPosts.length > 0 && (
        <section className="mt-8 bg-white rounded-[22px] border border-[#E3E9F0] px-5 py-5" aria-labelledby="coud-h">
          <h2 id="coud-h" className="text-[17px] font-medium">Следобед · ЦОУД{coudGroup && !/цоуд/i.test(coudGroup) ? ` · ${coudGroup}` : ''}</h2>
          {coudDays.map(d => (
            <div key={d} className="mt-3">
              <h3 className="text-[14px] text-slate-500 mb-1 first-letter:uppercase">
                {d > today ? `Подготвено за ${dayLabel(d, today).toLowerCase()}` : d === today ? 'днес' : longDay(d)}
              </h3>
              <div className="divide-y divide-[#EEF2F6]">
                {coudPosts.filter(p => dayOf(p) === d).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(p => <Post key={p.ref} p={p} />)}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Другите дни */}
      {days.length > 0 && (
        <section className="mt-8" aria-labelledby="other">
          <h2 id="other" className="text-[17px] font-medium">{rows.length ? 'Други материали' : 'Материали'}</h2>
          {days.map(d => (
            <div key={d} className="mt-4">
              <h3 className="text-[14px] text-slate-500 mb-2 first-letter:uppercase">
                {d > today ? `Подготвено за ${dayLabel(d, today).toLowerCase()}` : d === today ? 'днес' : longDay(d)}
              </h3>
              <div className="space-y-3">
                {rest.filter(p => dayOf(p) === d).sort((a, b) => (a.period ?? 0) - (b.period ?? 0) || b.created_at.localeCompare(a.created_at)).map(p => (
                  <article key={p.ref} className="bg-white rounded-[20px] border border-[#E3E9F0] px-4 py-4"><Post p={p} /></article>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
      {!anything && (
        <div className="mt-6 bg-white rounded-[20px] border border-dashed border-[#CBD5E1] p-8 text-center text-[15px] text-slate-500">Учителите още не са публикували материали. Страницата се опреснява сама.</div>
      )}
      <p className="text-[12.5px] text-slate-400 mt-10 leading-relaxed">Линкът е личен — не го препращайте. Работи, докато трае обучението от разстояние.</p>
    </Shell>
  )
}
