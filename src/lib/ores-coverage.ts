// ОРЕС — покритието на часовете по разписанието за период (за отчета): всеки планиран час и с какво е покрит.
// Работи и в клиента (RLS позволява четене на разписанията). Неучебните дни дават празен списък.
import type { SupabaseClient } from '@supabase/supabase-js'
import { classProgram, childProgram, coverLessons, type Lesson, type PostLike } from './ores-day'

export type PlannedRow = { date: string; lesson: Lesson; covered: boolean; live: boolean; wholeDay: boolean }

export function weekdaysBetween(from: string, to: string, max = 120) {
  const out: string[] = []
  for (let d = from; d <= to && out.length < max; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
    const dow = new Date(`${d}T12:00:00Z`).getUTCDay()
    if (dow >= 1 && dow <= 5) out.push(d)
  }
  return out
}

export async function plannedCoverage(db: SupabaseClient, p: {
  roomKind: 'class' | 'ores'; yearId: string; dates: string[]; posts: PostLike[]
  classId?: string; kids?: { studentId: string; ifo: boolean }[]; studentId?: string
}): Promise<PlannedRow[]> {
  const out: PlannedRow[] = []
  // по 5 дни наведнъж — да не се пускат десетки заявки едновременно
  for (let i = 0; i < p.dates.length; i += 5) {
    const chunk = p.dates.slice(i, i + 5)
    const lists = await Promise.all(chunk.map(date => p.roomKind === 'class'
      ? classProgram(db, { classId: p.classId!, yearId: p.yearId, date, kids: p.kids || [] })
      : childProgram(db, { studentId: p.studentId!, yearId: p.yearId, date })))
    lists.forEach((lessons, j) => {
      const cov = coverLessons(lessons, p.posts, p.roomKind)
      lessons.forEach(l => { const c = cov.get(l)!; out.push({ date: chunk[j], lesson: l, covered: c.covered, live: c.live, wholeDay: !c.own.length && c.day.length > 0 }) })
    })
  }
  return out
}
