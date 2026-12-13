'use client'

// Към кой час е публикацията — общо за стаята на паралелката и личната ОРЕС стая.
// Всеки ден започва с „Целият ден — моите N часа“: една публикация покрива всичките часове на учителя в този ден
// (класният, който цял ден е с паралелката, не публикува по веднъж за всеки час).

import { dayLabel, lessonKey, myDayLessons, wholeDayKey, type Lesson } from '@/lib/ores-day'

export default function LessonSelect({ id, days, today, meId, roomKind, value, onChange, kidName }: {
  id: string; days: { date: string; lessons: Lesson[] }[]; today: string; meId: string; roomKind: 'class' | 'ores'
  value: string; onChange: (k: string) => void; kidName?: (studentId: string) => string | null
}) {
  const set = !!value
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-[12.5px] text-slate-500" htmlFor={id}>Към час</label>
      <select id={id} value={value} onChange={e => onChange(e.target.value)}
        className={`flex-1 min-w-[240px] px-3 py-1.5 border rounded-xl text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-200 ${set ? 'border-sky-300 bg-sky-50/50 text-sky-900' : 'border-slate-200 text-slate-600'}`}>
        <option value="">Без конкретен час — общ материал</option>
        {days.map(d => {
          const mine = myDayLessons(d.lessons, meId, roomKind)
          return (
            <optgroup key={d.date} label={dayLabel(d.date, today)}>
              {mine.length > 1 && (
                <option value={wholeDayKey(d.date, meId)}>Целият ден — всичките ми часове ({mine.length})</option>
              )}
              {d.lessons.map(l => {
                const kid = l.studentId && kidName ? kidName(l.studentId) : null
                return (
                  <option key={lessonKey(l)} value={lessonKey(l)}>
                    {l.time.split('–')[0]} · {l.label} · {l.subject}{kid ? ` (${kid})` : ''}{l.staffId === meId ? ' — вие' : l.staffName ? ` — ${l.staffName}` : ''}
                  </option>
                )
              })}
            </optgroup>
          )
        })}
      </select>
    </div>
  )
}
