'use client'

// „План“ — седмица по седмица за целия период на стаята (като календара на Classroom/Seesaw, но по разписанието).
//  • Колоните са дните (пон–пет), в тях — вашите часове (или всички за ръководството); ЦОУД — по една клетка „за деня“.
//  • Всяка клетка: празна („+ подготви“), насрочена (лилава — кога излиза при родителя) или публикувана (зелена).
//  • „Целият ден“ най-горе, когато имате 2+ общи часа в деня — една подготовка за всичките.
//  • Клик → формата се отваря точно за този час, с готова „Тема“ и „Покажи на родителя: в деня на часа“.

import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2, Plus, Clock, CircleCheck, Sun, Video, CalendarRange } from 'lucide-react'
import { coverLessons, isoToSofia, lessonKey, myDayLessons, wholeDayKey, type Lesson, type PostLike } from '@/lib/ores-day'
import { getRoomWeek } from '@/app/rooms/actions'

export type WeekDay = { date: string; school: boolean; lessons: Lesson[] }
type P = PostLike & { id: string; publish_at?: string | null; topic?: string | null; subject?: string | null }

const DOW = ['пон', 'вт', 'ср', 'чет', 'пет']
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mondayOf = (iso: string) => { const dow = new Date(`${iso}T12:00:00Z`).getUTCDay() || 7; return addDays(iso, 1 - dow) }
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`

export default function PlanBoard<T extends P>({ roomId, from, to, today, meId, isManager, coud, posts, onPick, kidName, staffName }: {
  roomId: string; from: string; to: string; today: string; meId: string; isManager: boolean; coud: boolean; posts: T[]
  onPick: (key: string, days: WeekDay[]) => void
  kidName?: (studentId: string) => string | null
  staffName?: (id: string) => string
}) {
  const first = mondayOf(from > today ? from : today <= to ? today : from)
  const [monday, setMonday] = useState(first)
  const [weeks, setWeeks] = useState<Record<string, WeekDay[]>>({})
  const [err, setErr] = useState('')
  const [all, setAll] = useState<boolean | null>(null)   // null = автоматично (мои, ако имам)
  const days = weeks[monday]

  useEffect(() => {
    if (weeks[monday]) return
    let off = false
    getRoomWeek(roomId, monday).then((r: any) => {
      if (off) return
      if (r?.error) { setErr(r.error); return }
      setWeeks(w => ({ ...w, [monday]: r.days }))
    })
    return () => { off = true }
  }, [monday, roomId]) // eslint-disable-line react-hooks/exhaustive-deps

  const now = Date.now()
  const visible = useMemo(() => posts.filter(p => !p.hidden_at), [posts])
  const isSched = (p: P) => !!p.publish_at && Date.parse(p.publish_at) > now
  const hasMine = !!days?.some(d => d.lessons.some(l => l.staffId === meId))
  const showAll = all ?? (isManager && !hasMine) ?? false
  const prevOk = monday > mondayOf(from)
  const nextOk = addDays(monday, 7) <= to

  // клетките на деня: „Целият ден“ (по желание) + часовете
  type Cell = { key: string; title: string; sub: string; who?: string; posts: P[]; whole?: boolean }
  const cellsOf = (d: WeekDay): Cell[] => {
    const dayPosts = (author: boolean) => visible.filter(p => p.lesson_date === d.date && p.period == null && (!author || p.author_id === meId))
    if (coud) return [{ key: wholeDayKey(d.date, meId), title: 'За деня', sub: 'ЦОУД', posts: dayPosts(false), whole: true }]
    const shown = showAll ? d.lessons : d.lessons.filter(l => l.staffId === meId)
    const cov = coverLessons(d.lessons, visible)
    const out: Cell[] = []
    if (!showAll && myDayLessons(d.lessons, meId, 'class').length > 1) out.push({ key: wholeDayKey(d.date, meId), title: 'Целият ден', sub: 'една подготовка за всичките ви часове', posts: dayPosts(true), whole: true })
    shown.forEach(l => {
      const c = cov.get(l)!
      out.push({
        key: lessonKey(l), title: `${l.label} · ${l.subject}`, sub: l.time,
        who: [l.studentId ? kidName?.(l.studentId) : null, showAll && l.staffId ? staffName?.(l.staffId) : null].filter(Boolean).join(' · ') || undefined,
        posts: [...c.own, ...c.day],
      })
    })
    return out
  }
  const allCells = (days || []).filter(d => d.school).flatMap(cellsOf).filter(c => !c.whole || c.posts.length)
  const ready = allCells.filter(c => c.posts.length).length

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm" aria-label="План по седмици">
      <div className="flex flex-wrap items-center gap-2 px-5 pt-4 pb-3 border-b border-slate-100">
        <CalendarRange size={17} className="text-violet-600" />
        <h2 className="text-[15px] text-[#0f2240]">План</h2>
        <span className="text-[12.5px] text-slate-500">{days ? `подготвени ${ready} от ${allCells.length}` : ''}</span>
        <div className="ml-auto flex items-center gap-1">
          {!coud && (hasMine || isManager) && (
            <div role="radiogroup" aria-label="Кои часове" className="inline-flex p-0.5 rounded-lg bg-slate-100 text-[12px] mr-2">
              {[{ v: false, l: 'Моите' }, { v: true, l: 'Всички' }].map(o => (
                <button key={String(o.v)} type="button" role="radio" aria-checked={showAll === o.v} onClick={() => setAll(o.v)}
                  className={`px-2.5 py-1 rounded-md ${showAll === o.v ? 'bg-white shadow-sm text-[#0f2240]' : 'text-slate-500'}`}>{o.l}</button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => prevOk && setMonday(addDays(monday, -7))} disabled={!prevOk} aria-label="Предишна седмица"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronLeft size={16} /></button>
          <span className="text-[12.5px] text-slate-600 tabular-nums min-w-[96px] text-center">{dm(monday)} – {dm(addDays(monday, 4))}</span>
          <button type="button" onClick={() => nextOk && setMonday(addDays(monday, 7))} disabled={!nextOk} aria-label="Следваща седмица"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronRight size={16} /></button>
        </div>
      </div>

      {err ? <p className="px-5 py-4 text-[13px] text-rose-700">{err}</p>
        : !days ? <div className="flex justify-center py-10 text-slate-400"><Loader2 className="animate-spin" size={20} /></div>
        : (
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-3">
            {[0, 1, 2, 3, 4].map(i => {
              const date = addDays(monday, i)
              const d = days.find(x => x.date === date)
              const isToday = date === today
              const past = date < today
              return (
                <div key={date} className={`rounded-xl p-1.5 min-h-[110px] ${isToday ? 'bg-sky-50/60 ring-1 ring-sky-200' : 'bg-slate-50/60'}`}>
                  <div className={`px-1.5 pb-1.5 text-[12px] ${isToday ? 'text-sky-800' : 'text-slate-500'}`}>
                    {isToday ? 'днес' : DOW[i]} <span className="tabular-nums">{dm(date)}</span>
                  </div>
                  {!d ? <p className="px-1.5 text-[11.5px] text-slate-400">извън периода</p>
                    : !d.school ? <p className="px-1.5 text-[11.5px] text-slate-400">неучебен ден</p>
                    : (() => {
                      const cells = cellsOf(d)
                      if (!cells.length) return <p className="px-1.5 text-[11.5px] text-slate-400">{showAll ? 'няма часове' : 'нямате часове'}</p>
                      return (
                        <div className="space-y-1.5">
                          {cells.map(c => {
                            const sched = c.posts.length > 0 && c.posts.every(isSched)
                            const live = c.posts.some(p => !!p.live_url)
                            const at = sched ? c.posts.map(p => p.publish_at!).sort()[0] : null
                            const tone = !c.posts.length
                              ? (past ? 'border border-dashed border-slate-200 text-slate-400' : 'border border-dashed border-slate-300 text-slate-500 hover:border-violet-300 hover:text-violet-800 hover:bg-white')
                              : sched ? 'bg-violet-50 text-violet-900 ring-1 ring-violet-200 hover:ring-violet-300'
                              : 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200 hover:ring-emerald-300'
                            const topic = c.posts.find(p => p.topic)?.topic
                            return (
                              <button key={c.key} type="button" onClick={() => onPick(c.key, days)}
                                title={c.posts.length ? 'Подготви още нещо за този час' : 'Подготви за този час'}
                                className={`w-full text-left rounded-lg px-2 py-1.5 transition-colors ${tone}`}>
                                <div className="flex items-center gap-1 text-[12px] leading-tight">
                                  {c.whole && <Sun size={11} className="shrink-0" />}
                                  <span className="truncate">{c.title}</span>
                                  {live && <Video size={11} className="shrink-0 ml-auto" />}
                                </div>
                                {c.who && <div className="text-[11px] opacity-75 truncate">{c.who}</div>}
                                {topic && <div className="text-[11.5px] truncate mt-0.5">{topic}</div>}
                                <div className="flex items-center gap-1 text-[11px] mt-0.5 opacity-80">
                                  {!c.posts.length ? <><Plus size={11} /> {past ? 'няма' : 'подготви'}</>
                                    : sched ? <><Clock size={11} /> излиза {isoToSofia(at!).date === date ? '' : `${dm(isoToSofia(at!).date)} `}{isoToSofia(at!).time.replace(/^0/, '')}</>
                                    : <><CircleCheck size={11} /> публикувано</>}
                                  {!c.posts.length && c.sub && !c.whole && <span className="ml-auto tabular-nums">{c.sub.split('–')[0]}</span>}
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      )
                    })()}
                </div>
              )
            })}
          </div>
        )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-5 pb-3 text-[11.5px] text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-emerald-100 ring-1 ring-emerald-200" /> публикувано</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-violet-100 ring-1 ring-violet-200" /> насрочено — родителят още не го вижда</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded border border-dashed border-slate-300" /> празно</span>
      </div>
    </section>
  )
}
