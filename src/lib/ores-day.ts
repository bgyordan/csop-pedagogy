// ОРЕС — дневната програма по разписанието: кои часове има в даден ден за паралелка или за едно дете.
//  • дневна форма: разписанието на паралелката (сглобено от учителите) за срока на датата;
//  • ИФО: ИФО часовете на детето;
//  • терапии: графикът на терапевтите за децата (сесия само за конкретното дете).
// Ползва се и от сървъра със service-role (страницата за родителя), и с клиента на колегата (RLS позволява четене).
// Без сървърни импорти — клиентът на Supabase се подава отвън.
import type { SupabaseClient } from '@supabase/supabase-js'
import { PERIOD_BY_N, byStartTime } from './periods'

export type Lesson = {
  date: string; period: number; time: string; start: number; label: string
  subject: string; staffId: string | null; staffName: string
  studentId: string | null          // null = за цялата паралелка
  kind: 'class' | 'ifo' | 'therapy'
}
export type LessonPostRef = { lesson_date: string | null; period: number | null; student_id?: string | null }

const nm = (p: any) => (p ? `${p.first_name} ${p.last_name}` : '')
const NONE = '00000000-0000-0000-0000-000000000000'
// Ключ на час: дата|час|дете|учител (учителят — за часове, разделени на групи между двама). Стари ключове без учител също се четат.
// Час 0 = „Целият ден“ — една публикация за всичките часове на учителя в този ден.
// Час -1 = „Целият ден“ (само в ключа; в базата публикацията е без час). Не 0: 0 е ГМ (голямото междучасие) при терапевтите.
export const WHOLE_DAY = -1
export const lessonKey = (l: { date: string; period: number; studentId: string | null; staffId?: string | null }) => `${l.date}|${l.period}|${l.studentId || ''}|${l.staffId || ''}`
export const wholeDayKey = (date: string, staffId: string, studentId: string | null = null) => `${date}|${WHOLE_DAY}|${studentId || ''}|${staffId}`
export const parseLessonKey = (k: string) => {
  const [date, p, s, t] = (k || '').split('|')
  return date && p !== undefined && p !== '' && !Number.isNaN(Number(p)) ? { date, period: Number(p), studentId: s || null, staffId: t || null } : null
}
export function findLesson(lessons: Lesson[], key: string) {
  const k = parseLessonKey(key)
  if (!k || k.period === WHOLE_DAY) return null
  return lessons.find(l => l.date === k.date && l.period === k.period && (l.studentId || null) === k.studentId && (!k.staffId || l.staffId === k.staffId)) || null
}

const dowOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay()
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

// Учебен ли е денят и кой срок е: календарът на годината; без запис — делник е учебен, срокът по месеца
export async function dayInfo(db: SupabaseClient, date: string): Promise<{ schoolDay: boolean; term: number }> {
  const { data } = await db.from('academic_calendar_days').select('term, is_school_day').eq('date', date).maybeSingle()
  const dow = dowOf(date)
  const mo = Number(date.slice(5, 7))
  const weekday = dow >= 1 && dow <= 5
  return { schoolDay: weekday && (data ? !!data.is_school_day : true), term: data?.term ?? (mo >= 2 && mo <= 8 ? 2 : 1) }
}

// Следващите учебни дни от датата (вкл.), до „до“ — за подготовка на материали напред
export async function schoolDaysFrom(db: SupabaseClient, from: string, to: string, max = 3): Promise<string[]> {
  const out: string[] = []
  const { data } = await db.from('academic_calendar_days').select('date, is_school_day').gte('date', from).lte('date', addDays(from, 21))
  const cal: Record<string, boolean> = {}
  ;(data || []).forEach((r: any) => { cal[r.date] = !!r.is_school_day })
  for (let d = from, i = 0; d <= to && out.length < max && i < 22; d = addDays(d, 1), i++) {
    const dow = dowOf(d)
    if (dow >= 1 && dow <= 5 && (cal[d] ?? true)) out.push(d)
  }
  return out
}

// Час 0 = ГМ (голямото междучасие, 9:50–10:20) — терапевтите имат часове и тогава
export const GM_PERIOD = 0
const GM_DEF = { n: 0, label: 'ГМ', time: '9:50–10:20', start: 9 * 60 + 50, end: 10 * 60 + 20, afternoon: false }
export const periodDef = (n: number | null | undefined) => (n === GM_PERIOD ? GM_DEF : n == null ? undefined : PERIOD_BY_N[n])
// „3 час“, „ИФО 2“, „ГМ“
export const periodLabel = (n: number | null | undefined) => { const p = periodDef(n); return p ? (p.afternoon || p.n === GM_PERIOD ? p.label : `${p.label} час`) : '' }

function mk(date: string, period: number, subject: string, staffId: string | null, staffName: string, studentId: string | null, kind: Lesson['kind']): Lesson {
  const p = periodDef(period)
  return { date, period, time: p?.time || '', start: p?.start ?? period * 60, label: p ? periodLabel(period) : `${period}`, subject, staffId, staffName, studentId, kind }
}

type Kid = { studentId: string; ifo: boolean }

// Часовете на паралелката за деня: общите (дневна форма) + ИФО и терапиите на изброените деца
export async function classProgram(db: SupabaseClient, p: { classId: string; yearId: string; date: string; kids: Kid[] }): Promise<Lesson[]> {
  const { schoolDay, term } = await dayInfo(db, p.date)
  if (!schoolDay) return []
  const dow = dowOf(p.date)
  const dayKids = p.kids.filter(k => !k.ifo)
  const ifoKids = p.kids.filter(k => k.ifo).map(k => k.studentId)
  const allKids = p.kids.map(k => k.studentId)

  const [{ data: scheds }, { data: ifo }, { data: ther }] = await Promise.all([
    dayKids.length || !p.kids.length
      ? db.from('class_schedules').select('id').eq('class_id', p.classId).eq('academic_year_id', p.yearId).eq('term', term)
      : Promise.resolve({ data: [] as any[] }),
    ifoKids.length
      ? db.from('teacher_ifo_slots').select('student_id, period, teacher_id, subject:subjects(name), teacher:staff_profiles(first_name, last_name)')
          .eq('academic_year_id', p.yearId).eq('term', term).eq('day', dow).in('student_id', ifoKids)
      : Promise.resolve({ data: [] as any[] }),
    allKids.length
      ? db.from('therapist_slots')
          .select('student_id, period, schedule:therapist_schedules!inner(staff_id, term, academic_year_id, staff:staff_profiles(first_name, last_name))')
          .eq('day', dow).eq('schedule.term', term).eq('schedule.academic_year_id', p.yearId).in('student_id', allKids)
      : Promise.resolve({ data: [] as any[] }),
  ])
  const out: Lesson[] = []
  const sids = (scheds || []).map((s: any) => s.id)
  if (sids.length) {
    const { data: slots } = await db.from('schedule_slots')
      .select('period, staff_id, subject:subjects(name), staff:staff_profiles(first_name, last_name)').in('schedule_id', sids).eq('day', dow)
    // един час може да е разделен между двама (групи) — всеки учител има свой ред
    const seen = new Set<string>()
    ;(slots || []).forEach((s: any) => {
      const k = `${s.period}|${s.staff_id}`
      if (seen.has(k)) return
      seen.add(k)
      out.push(mk(p.date, s.period, s.subject?.name || 'Час', s.staff_id, nm(s.staff), null, 'class'))
    })
  }
  ;(ifo || []).forEach((s: any) => out.push(mk(p.date, s.period, s.subject?.name || 'ИФО', s.teacher_id, nm(s.teacher), s.student_id, 'ifo')))
  ;(ther || []).forEach((s: any) => out.push(mk(p.date, s.period, 'Терапия', s.schedule?.staff_id || null, nm(s.schedule?.staff), s.student_id, 'therapy')))
  return out.sort((a, b) => a.start - b.start || byStartTime(a.period, b.period) || a.subject.localeCompare(b.subject, 'bg'))
}

// Децата на паралелката с формата им (ИФО или дневна) — за изброените ученици
export async function kidsWithForm(db: SupabaseClient, yearId: string, studentIds: string[]): Promise<Kid[]> {
  if (!studentIds.length) return []
  const { data } = await db.from('student_enrollments').select('student_id, education_form').eq('academic_year_id', yearId).in('student_id', studentIds)
  const ifo = new Set((data || []).filter((e: any) => e.education_form === 'ifo').map((e: any) => e.student_id))
  return studentIds.map(id => ({ studentId: id, ifo: ifo.has(id) }))
}

// Часовете на едно дете (лична ОРЕС стая или страницата за родителя): общите часове на паралелката му
// (ако е в дневна форма) + неговите ИФО часове и терапии
export async function childProgram(db: SupabaseClient, p: { studentId: string; yearId: string; date: string }): Promise<Lesson[]> {
  const { data: e } = await db.from('student_enrollments').select('class_id, education_form').eq('academic_year_id', p.yearId).eq('student_id', p.studentId).maybeSingle()
  if (!e?.class_id) return []
  const list = await classProgram(db, { classId: e.class_id, yearId: p.yearId, date: p.date, kids: [{ studentId: p.studentId, ifo: e.education_form === 'ifo' }] })
  return list.filter(l => !l.studentId || l.studentId === p.studentId)
}

// Публикацията към този час ли е (за цялата паралелка — само общ час; за дете — неговия час). Без „Целият ден“.
export function postMatchesLesson(post: LessonPostRef, l: Lesson, roomKind: 'class' | 'ores' = 'class') {
  if (post.lesson_date !== l.date || post.period !== l.period) return false
  if (roomKind === 'ores') return true
  return l.studentId ? post.student_id === l.studentId : !post.student_id
}

// ── Покритие: кои публикации покриват всеки час ──
//  • към часа: същата дата и час (и същото дете); ако часът е разделен между двама учители (групи) — само публикацията
//    на този учител (или на трети колега, напр. заместник);
//  • „Целият ден“ (дата без час): покрива всичките часове на автора в този ден (в стаята на паралелката — общите му часове,
//    а ако е за едно дете — часовете на автора с това дете).
export type PostLike = LessonPostRef & { author_id?: string | null; live_url?: string | null; hidden_at?: string | null }
export type Cover<P> = { own: P[]; day: P[]; covered: boolean; live: boolean }

const kidOk = (p: PostLike, l: Lesson, roomKind: 'class' | 'ores') => roomKind === 'ores' || (l.studentId ? p.student_id === l.studentId : !p.student_id)

export function coverLessons<P extends PostLike>(lessons: Lesson[], posts: P[], roomKind: 'class' | 'ores' = 'class'): Map<Lesson, Cover<P>> {
  const visible = posts.filter(p => !p.hidden_at && p.lesson_date)
  const slot = (l: Lesson) => `${l.date}|${l.period}|${l.studentId || ''}`
  const staffBySlot: Record<string, Set<string>> = {}
  lessons.forEach(l => { (staffBySlot[slot(l)] ||= new Set()).add(l.staffId || '') })
  const out = new Map<Lesson, Cover<P>>()
  lessons.forEach(l => {
    const split = staffBySlot[slot(l)]
    const own = visible.filter(p => p.period === l.period && p.lesson_date === l.date && kidOk(p, l, roomKind)
      && (split.size < 2 || !p.author_id || p.author_id === l.staffId || !split.has(p.author_id)))
    const day = visible.filter(p => p.period == null && p.lesson_date === l.date && !!p.author_id && p.author_id === l.staffId && kidOk(p, l, roomKind))
    out.set(l, { own, day, covered: own.length + day.length > 0, live: [...own, ...day].some(p => !!p.live_url) })
  })
  return out
}

export const lessonText = (l: Pick<Lesson, 'label' | 'time' | 'subject'>) => `${l.label}${l.time ? ` (${l.time})` : ''} · ${l.subject}`
export const NO_ID = NONE

// „Днес“, „Утре“, „Сряда 16.12“
export const dayLabel = (d: string, today: string) => {
  const diff = Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000)
  const wd = new Date(`${d}T12:00:00Z`).toLocaleDateString('bg-BG', { timeZone: 'UTC', weekday: 'long' })
  return diff === 0 ? 'Днес' : diff === 1 ? 'Утре' : `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${d.slice(8)}.${d.slice(5, 7)}`
}

// Часовете на учителя в деня, които „Целият ден“ би покрил (в стаята на паралелката — общите; в личната — всички)
export const myDayLessons = (lessons: Lesson[], meId: string, roomKind: 'class' | 'ores') =>
  lessons.filter(l => l.staffId === meId && (roomKind === 'ores' || !l.studentId))

// ── Режим на деня при ОРЕС ──
// При ОРЕС дневният режим се сменя: часовете стават по-кратки (напр. 30 мин) и започват в друг час.
// Стаята пази началото на 1. час, продължителността и междучасието; сутрешните часове (1.–7.) се преизчисляват.
// Празно (dayStart = null) = обичайното разписание. ИФО и ЦОУД остават както са.
export type Regime = { dayStart: string | null; lessonMin: number | null; breakMin: number | null }
export const NO_REGIME: Regime = { dayStart: null, lessonMin: null, breakMin: null }
export const DEFAULT_PUBLISH_TIME = '08:30'
export const regimeOf = (r: any): Regime => ({
  dayStart: r?.day_start ? String(r.day_start).slice(0, 5) : null,
  lessonMin: r?.lesson_min ?? null,
  breakMin: r?.break_min ?? null,
})
const hm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`
const toMin = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + (m || 0) }

// часът на сутрешен час по режима (или null — обичайният)
export function regimeSlot(r: Regime | null | undefined, period: number): { time: string; start: number } | null {
  if (r?.dayStart && period === GM_PERIOD) {
    // ГМ — както в обичайния ден: след 2-ри час, преди 3-ти (при 8:30 / 20 / 10 → 9:20–9:30)
    const len = r.lessonMin || 30, gap = r.breakMin ?? 10
    const start = toMin(r.dayStart) + 2 * len + gap
    return { time: `${hm(start)}–${hm(start + (gap || 10))}`, start }
  }
  const p = PERIOD_BY_N[period]
  if (!r?.dayStart || !p || p.afternoon) return null
  const len = r.lessonMin || 30
  const gap = r.breakMin ?? 10
  const start = toMin(r.dayStart) + (period - 1) * (len + gap)
  return { time: `${hm(start)}–${hm(start + len)}`, start }
}
export const applyRegime = <L extends { period: number; time: string; start: number }>(lessons: L[], r: Regime | null | undefined): L[] =>
  r?.dayStart ? lessons.map(l => { const s = regimeSlot(r, l.period); return s ? { ...l, ...s } : l }) : lessons

// кога по подразбиране излиза насрочената публикация: в деня на часа, в началото на деня по режима (иначе 8:30)
export const defaultPublishTime = (r: Regime | null | undefined) => r?.dayStart || DEFAULT_PUBLISH_TIME
// ЦОУД (следобед) — насроченото „в деня“ излиза, когато започва ЦОУД
export const COUD_PUBLISH_TIME = '12:30'
export const regimeText = (r: Regime | null | undefined) =>
  r?.dayStart ? `от ${r.dayStart.replace(/^0/, '')}, часове по ${r.lessonMin || 30} мин, междучасие ${r.breakMin ?? 10} мин` : 'по обичайното разписание'

// дата + час (София) → ISO момент; и обратно
export function sofiaToISO(date: string, time: string): string {
  // часовата разлика на София за тази дата (EET/EEST)
  const probe = new Date(`${date}T12:00:00Z`)
  const off = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', hour: '2-digit', hour12: false }).format(probe)) - 12
  const [h, m] = time.split(':').map(Number)
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h - off, m || 0)).toISOString()
}
export function isoToSofia(iso: string): { date: string; time: string } {
  const d = new Date(iso)
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d)
  const g = (t: string) => f.find(x => x.type === t)?.value || '00'
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}` }
}
// „днес 8:30“ / „утре 8:30“ / „пон 22.12 · 8:30“
export function whenText(iso: string, today: string): string {
  const { date, time } = isoToSofia(iso)
  const t = time.replace(/^0/, '')
  if (date === today) return `днес ${t}`
  const tm = new Date(`${today}T12:00:00Z`); tm.setUTCDate(tm.getUTCDate() + 1)
  if (date === tm.toISOString().slice(0, 10)) return `утре ${t}`
  const dn = ['нед', 'пон', 'вт', 'ср', 'чет', 'пет', 'съб'][new Date(`${date}T12:00:00Z`).getUTCDay()]
  return `${dn} ${date.slice(8, 10)}.${date.slice(5, 7)} · ${t}`
}
