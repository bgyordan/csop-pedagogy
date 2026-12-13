'use client'

// „По разписание“ — часовете за деня и какво е публикувано за всеки. Общо за стаята на паралелката и личната ОРЕС стая.
//  • по ред на час: материал / на живо / покрит от „Целият ден“ / чака; колко родители са отбелязали „Направихме го“;
//  • „Целият ден“ (ако има) стои най-горе — една публикация за всичките часове на учителя;
//  • терапиите на другите колеги са свити в един ред (много са — по една на дете);
//  • „Публикувай“ отваря формата точно за този час.

import { useState } from 'react'
import { Send, Video, Clock, CircleCheck, Sun } from 'lucide-react'
import { coverLessons, dayLabel, lessonKey, myDayLessons, wholeDayKey, type Lesson, type PostLike } from '@/lib/ores-day'

type P = PostLike & { id: string; body?: string | null; subject?: string | null }
export type BoardStats = { done: number; joined: number; of: number }

export default function DayBoard<T extends P>({ days, today, posts, meId, roomKind, stats, kidName, staffName, onPick }: {
  days: { date: string; lessons: Lesson[] }[]; today: string; posts: T[]; meId: string; roomKind: 'class' | 'ores'
  stats: (list: T[]) => BoardStats
  kidName?: (studentId: string) => string | null
  staffName?: (id: string) => string
  onPick: (k: string) => void
}) {
  const [di, setDi] = useState(0)
  const [onlyMine, setOnlyMine] = useState(false)
  const [showTher, setShowTher] = useState(false)
  if (!days.length) return null
  const day = days[Math.min(di, days.length - 1)]
  const cov = coverLessons(day.lessons, posts, roomKind)
  const dayPosts = posts.filter(p => !p.hidden_at && p.lesson_date === day.date && p.period == null)
  // терапиите на другите колеги са много (по една за дете) — свити в един ред, докато не се отворят
  const otherTher = roomKind === 'class' ? day.lessons.filter(l => l.kind === 'therapy' && l.staffId !== meId) : []
  const rows = day.lessons.filter(l => (!onlyMine || l.staffId === meId) && (showTher || !otherTher.includes(l)))
  const covered = day.lessons.filter(l => cov.get(l)!.covered).length
  const therDone = otherTher.filter(l => cov.get(l)!.covered).length
  const mineCount = day.lessons.filter(l => l.staffId === meId).length
  const myAll = myDayLessons(day.lessons, meId, roomKind)
  const myDayPost = dayPosts.some(p => p.author_id === meId)

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm" aria-label="Часовете по разписание">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-4 pb-3">
        <h2 className="text-[15px] text-slate-800">По разписание</h2>
        {days.length > 1 && (
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl" role="tablist" aria-label="Ден">
            {days.map((d, i) => (
              <button key={d.date} type="button" role="tab" aria-selected={i === di} onClick={() => setDi(i)}
                className={`px-3 py-1 rounded-lg text-[12.5px] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${i === di ? 'bg-white text-[#0f2240] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{dayLabel(d.date, today)}</button>
            ))}
          </div>
        )}
        {day.lessons.length > 0 && (
          <span className="inline-flex items-center gap-2 text-[12.5px] text-slate-500">
            <span className="flex gap-[3px]" aria-hidden>
              {day.lessons.map((l, i) => {
                const c = cov.get(l)!
                return <span key={i} className={`w-1.5 h-3.5 rounded-full ${c.live ? 'bg-emerald-500' : c.covered ? 'bg-sky-500' : 'bg-slate-200'}`} />
              })}
            </span>
            покрити {covered} от {day.lessons.length}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {myAll.length > 1 && !myDayPost && (
            <button type="button" onClick={() => onPick(wholeDayKey(day.date, meId))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] border border-sky-300 text-sky-800 hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
              <Sun size={12} /> Публикувай за целия ден
            </button>
          )}
          {mineCount > 0 && mineCount < day.lessons.length && (
            <button type="button" onClick={() => setOnlyMine(v => !v)} aria-pressed={onlyMine}
              className={`px-2.5 py-1 rounded-full text-[12px] border ${onlyMine ? 'border-[#0f2240] bg-[#0f2240] text-white' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
              Само моите ({mineCount})
            </button>
          )}
        </div>
      </div>

      {dayPosts.length > 0 && (
        <ul className="border-t border-slate-100">
          {dayPosts.map(p => {
            const s = stats([p])
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5 bg-sky-50/50">
                <div className="w-24 shrink-0 flex items-center gap-1.5 text-[13px] text-sky-800"><Sun size={14} /> Целият ден</div>
                <div className="min-w-[180px] flex-1">
                  <div className="text-[14px] text-slate-800 truncate">{p.subject || (p.body || '').split('\n')[0].slice(0, 80) || 'Материал за деня'}{p.student_id && kidName ? <span className="text-violet-700"> · {kidName(p.student_id)}</span> : null}</div>
                  <div className="text-[12px] text-slate-500">{(p.author_id && staffName?.(p.author_id)) || ''}{p.author_id === meId ? <span className="text-sky-700"> · вие</span> : null} · покрива часовете на автора</div>
                </div>
                <div className="flex items-center gap-2 text-[12.5px]">
                  {p.live_url && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800"><Video size={12} /> на живо</span>}
                  <span className="text-slate-500 tabular-nums" title="Родители, отбелязали „Направихме го“">✓ {s.done}/{s.of}</span>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {rows.length === 0 && !otherTher.length ? (
        <p className="px-5 pb-4 text-[13px] text-slate-400">{day.lessons.length ? 'Нямате часове в този ден.' : 'В разписанието няма часове за този ден.'}</p>
      ) : (<>
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {rows.map(l => {
            const k = lessonKey(l)
            const c = cov.get(l)!
            const s = c.own.length ? stats(c.own) : null
            const mine = l.staffId === meId
            const kid = l.studentId && kidName && roomKind === 'class' ? kidName(l.studentId) : null
            return (
              <li key={k} className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5 ${mine ? 'bg-sky-50/30' : ''}`}>
                <div className="w-24 shrink-0">
                  <div className="text-[13px] text-slate-800 tabular-nums">{l.time.split('–')[0]}</div>
                  <div className="text-[11.5px] text-slate-400">{l.label}</div>
                </div>
                <div className="min-w-[180px] flex-1">
                  <div className="text-[14px] text-slate-800">{l.subject}{kid && <span className="text-violet-700"> · {kid}</span>}</div>
                  <div className="text-[12px] text-slate-500">{l.staffName || '—'}{mine && <span className="text-sky-700"> · вие</span>}</div>
                </div>
                <div className="flex items-center gap-2 text-[12.5px]">
                  {c.own.length ? <>
                    {c.own.some(p => p.live_url)
                      ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800"><Video size={12} /> на живо</span>
                      : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-800"><CircleCheck size={12} /> материал</span>}
                    {s && <span className="text-slate-500 tabular-nums" title="Родители, отбелязали „Направихме го“">✓ {s.done}/{s.of}</span>}
                    {s && c.own.some(p => p.live_url) && <span className="text-slate-500 tabular-nums" title="Влезли в часа на живо">● {s.joined}</span>}
                  </> : c.day.length ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50/70 text-sky-800"><Sun size={12} /> за целия ден</span>
                  ) : <span className="inline-flex items-center gap-1 text-slate-400"><Clock size={12} /> няма публикация</span>}
                </div>
                <button type="button" onClick={() => onPick(k)} aria-label={`${c.covered ? 'Добави към' : 'Публикувай за'} ${l.time.split('–')[0]} ${l.subject}`}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12.5px] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${c.covered ? 'text-slate-500 hover:bg-slate-100' : 'border border-[#0f2240]/30 text-[#0f2240] hover:bg-slate-50'}`}>
                  <Send size={12} /> {c.covered ? 'Добави' : 'Публикувай'}
                </button>
              </li>
            )
          })}
        </ul>
        {otherTher.length > 0 && !onlyMine && (
          <button type="button" onClick={() => setShowTher(v => !v)} aria-expanded={showTher}
            className="w-full flex items-center gap-2 px-5 py-2.5 border-t border-slate-100 text-left text-[12.5px] text-slate-500 hover:bg-slate-50 rounded-b-2xl">
            <span className="flex-1">{showTher ? 'Скрий терапиите на колегите' : `Терапии на колегите с децата: ${otherTher.length} · с публикация ${therDone}`}</span>
            <span aria-hidden>{showTher ? '▴' : '▾'}</span>
          </button>
        )}
      </>)}
    </section>
  )
}
