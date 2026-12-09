// Рождени дни на колегите (staff_birthdays: ден + месец). Вижда ги само ръководството и деловодството —
// RLS не връща нищо на останалите, така че и тук, и на таблото колегите не виждат нищо.
import { sofiaToday } from '@/lib/today-absences'

export type UpcomingBirthday = { staffId: string; name: string; day: number; month: number; inDays: number }
export const BIRTHDAY_ROLES = ['admin', 'zdud', 'director', 'secretary']

// следващите `days` дни (днес = 0); 29.02 в невисокосна година → 28.02
export async function getUpcomingBirthdays(supabase: any, days = 7): Promise<UpcomingBirthday[]> {
  const { data, error } = await supabase.from('staff_birthdays')
    .select('staff_id, day, month, p:staff_profiles!inner(first_name, last_name, is_active)')
    .eq('hidden', false).eq('p.is_active', true)
  if (error || !data) return []   // таблицата още я няма (SQL файлът не е пуснат) — просто нищо
  const today = new Date(sofiaToday() + 'T00:00:00Z')
  const y = today.getUTCFullYear()
  const leap = (yr: number) => (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0
  const next = (d: number, m: number) => {
    const at = (yr: number) => Date.UTC(yr, m - 1, m === 2 && d === 29 && !leap(yr) ? 28 : d)
    let t = at(y)
    if (t < today.getTime()) t = at(y + 1)
    return Math.round((t - today.getTime()) / 864e5)
  }
  return (data as any[])
    .map(r => ({ staffId: r.staff_id, name: `${r.p.first_name} ${r.p.last_name}`, day: r.day, month: r.month, inDays: next(r.day, r.month) }))
    .filter(r => r.inDays <= days)
    .sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name, 'bg'))
}

const WD = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота']
export function whenLabel(b: { inDays: number; day: number; month: number }): string {
  if (b.inDays === 0) return 'днес'
  if (b.inDays === 1) return 'утре'
  const d = new Date(sofiaToday() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + b.inDays)
  return `${b.inDays < 7 ? 'в ' + WD[d.getUTCDay()] : ''} ${String(b.day).padStart(2, '0')}.${String(b.month).padStart(2, '0')}`.trim()
}
