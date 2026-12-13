// Онлайн стая — страницата за РОДИТЕЛЯ. Без вход: достъпът е ЕДИНСТВЕНИЯТ личен линк на детето (/room/<token>).
// Каквото и да е отворено за детето (лична ОРЕС стая, стая на паралелката) — всичко е тук:
//  • „Днес“ — часовете по разписанието (общи, ИФО, терапии), към всеки — материалите и „Влез в часа“ за часовете на живо;
//  • под тях — материалите от другите дни, най-новото отгоре.
// Под всеки материал: „Направихме го“, „Не разбирам“, „Пратете отново“, въпрос — и разговорът с учителя.
// Всяко отваряне се записва (най-много веднъж на 10 минути). Данните се четат на сървъра със service-role.

import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { ExternalLink, Paperclip, Video, Clock } from 'lucide-react'
import { resolveParent, MSG_LABEL, todaySofia, type ParentCtx } from './lib'
import ParentReply from './ParentReply'
import { Shell, Closed } from './Shell'
import { childProgram, postMatchesLesson, type Lesson } from '@/lib/ores-day'
import { PERIOD_BY_N } from '@/lib/periods'
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Онлайн стая — ЦСОП Варна', robots: { index: false, follow: false } }

type P = {
  ref: string; src: 'o' | 'c'; author_id: string | null; subject: string | null; body: string | null; link_url: string | null
  file_path: string | null; file_name: string | null; material_id: string | null; created_at: string
  lesson_date: string | null; period: number | null; live_url: string | null; student_id: string | null
}
type M = { id: string; ref: string; from_parent: boolean; author_id: string | null; kind: string; body: string | null; created_at: string }

const fmt = (d: string) => d.split('-').reverse().join('.')
const sofiaDate = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('bg-BG', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
const when = (d: string) => new Date(d).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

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
  const ctx = await resolveParent(db, token)
  if (!ctx) return <Closed />
  await recordVisits(db, ctx)

  const today = todaySofia()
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
    const r = await q(base + ', subject, student_id' + NEW)
    return r.error ? await q(base + ', subject, student_id') : r
  }
  const [program, oPosts, cPosts, oMsgs, cMsgs] = await Promise.all([
    year?.id ? childProgram(db, { studentId: ctx.studentId, yearId: year.id, date: today }) : Promise.resolve([] as Lesson[]),
    loadO(),
    loadC(),
    ctx.ores ? db.from('online_room_messages').select('id, post_id, from_parent, author_id, kind, body, created_at').eq('ores_id', ctx.ores.id).order('created_at') : Promise.resolve({ data: [] as any[] }),
    memberIds.length ? db.from('class_room_messages').select('id, post_id, from_parent, author_id, kind, body, created_at').in('member_id', memberIds).order('created_at') : Promise.resolve({ data: [] as any[] }),
  ])
  const posts: P[] = [
    ...((oPosts as any).data || []).map((p: any) => ({ ...p, ref: `o:${p.id}`, src: 'o' as const, student_id: null })),
    ...((cPosts as any).data || []).map((p: any) => ({ ...p, ref: `c:${p.id}`, src: 'c' as const })),
  ]
  const msgs: M[] = [
    ...((oMsgs as any).data || []).map((m: any) => ({ ...m, ref: `o:${m.post_id}` })),
    ...((cMsgs as any).data || []).map((m: any) => ({ ...m, ref: `c:${m.post_id}` })),
  ]
  const thread: Record<string, M[]> = {}
  msgs.forEach(m => { (thread[m.ref] ||= []).push(m) })
  const done = (ref: string) => (thread[ref] || []).some(m => m.from_parent && m.kind === 'done')

  // авторите и файловете (временни линкове — качени в стаята или от библиотеката)
  const authorIds = Array.from(new Set([...posts, ...msgs].map(p => p.author_id).filter(Boolean))) as string[]
  const { data: authors } = authorIds.length ? await db.from('staff_profiles').select('id, first_name, last_name').in('id', authorIds) : { data: [] as any[] }
  const who: Record<string, string> = {}
  ;(authors || []).forEach((a: any) => { who[a.id] = `${a.first_name} ${a.last_name}` })
  const urls: Record<string, string> = {}
  const paths = posts.map(p => p.file_path).filter(Boolean) as string[]
  if (paths.length) {
    const { data } = await db.storage.from('online-room').createSignedUrls(paths, 60 * 60 * 6)
    ;(data || []).forEach((d: any) => { if (d.signedUrl && d.path) urls[d.path] = d.signedUrl })
  }
  const matIds = posts.map(p => p.material_id).filter(Boolean) as string[]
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

  // днешните часове с материалите им; останалото — по дни
  const used = new Set<string>()
  const todayLessons = program.map(l => {
    const list = posts.filter(p => postMatchesLesson(p, l, p.src === 'o' ? 'ores' : 'class'))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
    list.forEach(p => used.add(p.ref))
    return { l, list }
  })
  const rest = posts.filter(p => !used.has(p.ref))
  const dayOf = (p: P) => p.lesson_date || sofiaDate(p.created_at)
  const days = Array.from(new Set(rest.map(dayOf))).sort().reverse()
  const nowMin = (() => { const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Sofia' })); return n.getHours() * 60 + n.getMinutes() })()

  const to = [ctx.ores?.to_date, ...ctx.classRooms.map(r => r.to_date)].filter(Boolean).sort().pop() as string | undefined
  const reason = ctx.classRooms.find(r => r.reason)?.reason

  const live = (p: P, l?: Lesson) => {
    if (!p.live_url) return null
    const per = l ? PERIOD_BY_N[l.period] : (p.period ? PERIOD_BY_N[p.period] : null)
    const isToday = (p.lesson_date || '') === today
    const now = isToday && per ? nowMin >= per.start - 15 && nowMin <= per.end + 10 : false
    const over = isToday && per ? nowMin > per.end + 10 : (p.lesson_date ? p.lesson_date < today : false)
    if (over) return <p className="mt-2 inline-flex items-center gap-1.5 text-[14px] text-slate-400"><Video size={15} /> Часът на живо приключи</p>
    return (
      <a href={`/room/${token}/go/${encodeURIComponent(p.ref)}`}
        className={`mt-2 inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-[16px] text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 ${now ? 'bg-emerald-600 shadow-[0_6px_18px_rgba(5,150,105,0.35)]' : 'bg-emerald-600/90'}`}>
        <Video size={18} /> Влез в часа{per && !now ? ` в ${per.time.split('–')[0]}` : ''}
      </a>
    )
  }

  const Post = ({ p, l }: { p: P; l?: Lesson }) => (
    <div className="pt-3 first:pt-0">
      <div className="text-[13px] text-slate-500 mb-1">
        {p.author_id && who[p.author_id] ? who[p.author_id] : 'Учител'}
        {!l && p.subject ? <> · {p.subject}</> : null}
        {!l && p.period && PERIOD_BY_N[p.period] ? <> · {PERIOD_BY_N[p.period].afternoon ? PERIOD_BY_N[p.period].label : `${PERIOD_BY_N[p.period].label} час`}</> : null}
      </div>
      {p.body && <p className="text-[16px] text-slate-800 whitespace-pre-line leading-relaxed">{p.body}</p>}
      {live(p, l)}
      <div className="flex flex-col gap-2 mt-2">
        {p.link_url && (
          <a href={p.link_url} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-[15px] hover:bg-sky-100 w-fit max-w-full">
            <ExternalLink size={16} className="shrink-0" /> <span className="truncate">Отвори линка</span>
          </a>
        )}
        {fileUrl(p) && (
          <a href={fileUrl(p)} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-[15px] hover:bg-slate-100 w-fit max-w-full">
            <Paperclip size={16} className="shrink-0" /> <span className="truncate">{p.file_name || 'Файл'}</span>
          </a>
        )}
      </div>
      {(thread[p.ref] || []).filter(m => m.kind !== 'joined' && m.kind !== 'done').length > 0 && (
        <div className="mt-3 space-y-1.5">
          {thread[p.ref].filter(m => m.kind !== 'joined' && m.kind !== 'done').map(m => (
            <div key={m.id} className={`text-[14px] px-3 py-2 rounded-xl ${m.from_parent ? 'bg-slate-50 text-slate-700' : 'bg-sky-50 text-slate-800 border border-sky-100'}`}>
              <span className="text-[12px] text-slate-500">{m.from_parent ? 'Вие' : (m.author_id && who[m.author_id]) || 'Учител'}, {when(m.created_at)}</span>
              <div className="whitespace-pre-line">{[MSG_LABEL[m.kind], m.body].filter(Boolean).join(' — ')}</div>
            </div>
          ))}
        </div>
      )}
      <ParentReply token={token} postRef={p.ref} done={done(p.ref)} />
    </div>
  )

  return (
    <Shell>
      <h1 className="text-[28px] font-light text-[#0f2240] leading-tight">{ctx.firstName}</h1>
      <p className="text-[15px] text-slate-600 mt-1">Обучение от разстояние{to ? ` до ${fmt(to)}` : ''}{reason ? ` — ${reason}` : ''}</p>
      <p className="text-[13.5px] text-sky-900 bg-sky-50 border border-sky-100 rounded-xl px-3 py-2 mt-3">Запазете този линк — с него влизате всеки път, без регистрация. Той е само за вашето дете.</p>

      {/* Днес */}
      <section className="mt-6" aria-labelledby="today">
        <h2 id="today" className="text-[19px] text-slate-800 first-letter:uppercase">Днес, {longDay(today)}</h2>
        {todayLessons.length === 0 ? (
          <p className="text-[15px] text-slate-500 mt-2">Днес няма часове по разписание{rest.length ? ' — материалите са по-долу.' : '.'}</p>
        ) : (
          <ol className="mt-3 space-y-3">
            {todayLessons.map(({ l, list }) => {
              const per = PERIOD_BY_N[l.period]
              const now = per ? nowMin >= per.start && nowMin <= per.end : false
              const hasLive = list.some(p => p.live_url)
              // час без материал — един ред, за да не се губят часовете с материали
              if (!list.length) return (
                <li key={`${l.period}-${l.staffId}-${l.studentId || ''}`}
                  className={`flex items-center gap-3 rounded-2xl border px-4 py-2.5 ${now ? 'border-emerald-300 bg-white' : 'border-slate-200 bg-white/60'}`}>
                  <span className="w-16 shrink-0 text-center text-[15px] text-slate-600 tabular-nums">{l.time.split('–')[0]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] text-slate-700">{l.subject}{now && <span className="ml-2 text-[12px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800">сега</span>}</span>
                    <span className="block text-[12.5px] text-slate-400">{l.staffName} · още няма материал</span>
                  </span>
                </li>
              )
              return (
                <li key={`${l.period}-${l.staffId}-${l.studentId || ''}`}
                  className={`bg-white rounded-2xl border px-4 py-4 ${now ? 'border-emerald-300 shadow-[0_6px_20px_rgba(5,150,105,0.12)]' : 'border-slate-200'}`}>
                  <div className="flex items-start gap-3">
                    <div className="w-16 shrink-0 text-center">
                      <div className="text-[17px] text-slate-800 tabular-nums leading-tight">{l.time.split('–')[0]}</div>
                      <div className="text-[12px] text-slate-400">{l.label}</div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-[17px] text-slate-900">{l.subject}</h3>
                        {now && <span className="text-[12px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800">сега</span>}
                        {hasLive && <span className="inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800"><Video size={12} /> на живо</span>}
                      </div>
                      <div className="text-[13.5px] text-slate-500">{l.staffName}</div>
                    </div>
                  </div>
                  {list.length ? (
                    <div className="mt-3 sm:pl-[76px] divide-y divide-slate-100">{list.map(p => <Post key={p.ref} p={p} l={l} />)}</div>
                  ) : (
                    <p className="mt-2 sm:pl-[76px] inline-flex items-center gap-1.5 text-[14px] text-slate-400"><Clock size={14} /> Още няма материал за този час</p>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </section>

      {/* Другите дни */}
      {days.length > 0 && (
        <section className="mt-8" aria-labelledby="other">
          <h2 id="other" className="text-[19px] text-slate-800">{todayLessons.length ? 'Други материали' : 'Материали'}</h2>
          {days.map(d => (
            <div key={d} className="mt-4">
              <h3 className="text-[14px] text-slate-500 mb-2 first-letter:uppercase">{d === today ? 'днес' : longDay(d)}</h3>
              <div className="space-y-3">
                {rest.filter(p => dayOf(p) === d).sort((a, b) => (a.period || 99) - (b.period || 99) || b.created_at.localeCompare(a.created_at)).map(p => (
                  <article key={p.ref} className="bg-white rounded-2xl border border-slate-200 px-4 py-4"><Post p={p} /></article>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
      {!todayLessons.some(t => t.list.length) && !rest.length && (
        <div className="mt-6 bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-[15px] text-slate-500">Учителите още не са публикували материали. Проверете отново по-късно.</div>
      )}
      <p className="text-[12.5px] text-slate-400 mt-10">Линкът е личен — не го споделяйте. Спира да работи, когато обучението от разстояние приключи.</p>
    </Shell>
  )
}
