import { canBeSubstituted } from '@/lib/pedagogues'
import { teachingStaffIds } from '@/lib/teaching-staff'

// Кой отсъства ДНЕС и кой го замества — общо за картата на управата (OpsPanel)
// и за лентата „Днес отсъстват“ при всички останали колеги.
// Източник: регистърът „Замествания“ (substitutions + substitution_assignments).
// Специалистите (логопед, психолог, рехабилитатор) и др. не се заместват —
// те пак се показват, за да знаят колегите, че не са на работа.

export type TodayAbsence = {
  id: string
  absent: string          // „Мария Иванова“
  position: string        // длъжност (за неподлежащите на заместване)
  substitutable: boolean  // учител / възпитател или с часове (разписание / ИЧ / учебен план)
  by: string              // заместник(ци) за днес, „“ ако няма
  np: boolean
  acting?: string         // при директор — кой изпълнява функциите на директор
  contract?: boolean      // замества „по споразумение“ (доп. споразумение до завръщане)
  to: string              // ISO — до кога отсъства
  from?: string           // ISO — от кога (само при { all: true })
}

const full = (p: any) => (p ? `${p.first_name} ${p.last_name}` : '')

export function sofiaToday() {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Sofia' }))
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

// Учебен ли е денят — по учебния календар (academic_calendar_days); ако го няма там — пон–пет
const weekday = (iso: string) => { const d = new Date(iso + 'T00:00').getDay(); return d >= 1 && d <= 5 }
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00'); d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Кой се показва в „Днес отсъстват“ / картата на управата:
//  • в събота, неделя и неучебни дни — никой (денят не е работен);
//  • със заместник за днес — всеки учебен ден (колегите да знаят кой поема);
//  • без заместник (не се замества / дълъг отпуск) — само в ПЪРВИЯ учебен ден от отсъствието, после се скрива.
// { all: true } — всички отсъстващи днес (за листчето на колегите: то само помни кое е видяно).
// { hideMgmt: true } — за колегите: ръководството (директор, ЗДУД, ЗДАСД) се показва, но БЕЗ кой води часовете му
// (да не се чете „днес директор е еди-кой си“); при директора — кой изпълнява функциите на директор (acting_staff_id),
// при ЗДУД / ЗДАСД — без заместник. Управата си вижда всичко в своята карта.
const MGMT_ROLES = ['director', 'zdud', 'admin']
export async function getTodayAbsences(supabase: any, opts: { all?: boolean; hideMgmt?: boolean } = {}): Promise<TodayAbsence[]> {
  const today = sofiaToday()
  const subsQ = (acting: boolean) => supabase.from('substitutions')
    .select(`id, date_from, date_to, bsch_eligible, absent_staff_id, substitute_staff_id, absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name, role, position), sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name)${acting ? ', acting:staff_profiles!substitutions_acting_staff_id_fkey(first_name, last_name)' : ''}`)
    .lte('date_from', today).gte('date_to', today)
  const [subsRes, { data: assigns }, teaching, ncRes, ctRes] = await Promise.all([
    subsQ(true),
    supabase.from('substitution_assignments')
      .select('substitution_id, substitute_staff_id, sub:staff_profiles!substitution_assignments_substitute_staff_id_fkey(first_name, last_name)')
      .lte('date_from', today).gte('date_to', today),
    teachingStaffIds(supabase),
    // днес без заместник на заместника (поето по съвместяване) — преди SQL файла 2026-12-04 — празно
    supabase.from('substitution_no_cover').select('substitution_id, staff_id').lte('date_from', today).gte('date_to', today),
    // „по споразумение“ — преди SQL файла 2026-12-10_substitution_cover_contract.sql — празно
    supabase.from('substitutions').select('id, note').eq('cover_type', 'contract').lte('date_from', today).gte('date_to', today),
  ])
  const contractNote = new Map<string, string>(((ctRes as any)?.error ? [] : (ctRes as any)?.data || []).map((c: any) => [c.id, c.note || '']))
  const contractIds = new Set<string>(Array.from(contractNote.keys()))
  // заместник, който днес отсъства, а децата са поети по съвместяване — не се показва (без подробности кой поема)
  const noCover = new Set<string>(((ncRes as any)?.error ? [] : (ncRes as any)?.data || []).map((n: any) => `${n.substitution_id}|${n.staff_id}`))
  const coveredBy = new Set<string>(Array.from(noCover).map(k => k.split('|')[0]))
  // преди SQL файла 2026-11-05_substitutions_acting.sql — без „кой изпълнява функциите на директор“
  const { data: subs } = subsRes.error ? await subsQ(false) : subsRes
  // заместник, който днес сам отсъства (заместник на заместника още не е посочен) — отбелязваме го
  const absentToday = new Set((subs || []).map((s: any) => s.absent_staff_id))
  const nm = (id: string | null, p: any) => p ? `${full(p)}${id && absentToday.has(id) ? ' (отсъства!)' : ''}` : ''
  const extra: Record<string, string[]> = {}
  ;(assigns || []).forEach((a: any) => {
    const list = (extra[a.substitution_id] ||= [])
    if (!noCover.has(`${a.substitution_id}|${a.substitute_staff_id}`)) list.push(nm(a.substitute_staff_id, a.sub))
  })

  // учебен календар от най-ранното начало до днес
  const list = (subs || []).filter((s: any) => s.absent)
  const isMgmt = (s: any) => MGMT_ROLES.includes(s.absent?.role)
  if (list.length === 0) return []
  const minFrom = list.reduce((m: string, s: any) => (s.date_from < m ? s.date_from : m), today)
  const { data: cal } = await supabase.from('academic_calendar_days').select('date, is_school_day').gte('date', minFrom).lte('date', today)
  const school: Record<string, boolean> = {}
  ;(cal || []).forEach((c: any) => { school[c.date] = !!c.is_school_day })
  const isSchool = (iso: string) => (iso in school ? school[iso] : weekday(iso))
  if (!isSchool(today)) return []
  // първият учебен ден от отсъствието днес ли е?
  const firstSchoolDayIsToday = (from: string) => {
    for (let d = from; d < today; d = addDays(d, 1)) if (isSchool(d)) return false
    return true
  }

  return list
    .map((s: any) => ({
      id: s.id,
      absent: full(s.absent),
      position: s.absent?.position || '',
      substitutable: opts.hideMgmt && isMgmt(s) ? false : canBeSubstituted({ role: s.absent?.role, teaching: teaching.has(s.absent_staff_id) }),
      // директорът — навсякъде (и за управата) само кой изпълнява функциите ѝ; кой поема часовете не е важно тук
      by: s.absent?.role === 'director'
        ? (s.acting ? full(s.acting) : '')
        : opts.hideMgmt && isMgmt(s)
          ? ''   // ЗДУД / ЗДАСД — за колегите без кой води часовете
          : extra[s.id]?.length ? extra[s.id].join(', ')
          : extra[s.id] || noCover.has(`${s.id}|${s.substitute_staff_id}`) ? ''   // днес без заместник (съвместяване)
          : nm(s.substitute_staff_id, s.sub)
            // по споразумение, а заместникът още не е в ЕИС → бележката (име / №), иначе само „по споразумение“
            || (contractIds.has(s.id) ? (contractNote.get(s.id) || 'назначен по споразумение') : ''),
      np: !!s.bsch_eligible,
      ...(contractIds.has(s.id) ? { contract: true } : {}),
      acting: s.absent?.role === 'director' ? (s.acting ? full(s.acting) : '—') : '',
      to: s.date_to,
      from: s.date_from as string,
      keep: coveredBy.has(s.id),   // заместван е, днес по съвместяване — остава видим като отсъстващ
    }))
    .filter((r: TodayAbsence & { from: string; keep: boolean }) => opts.all || !!r.by || r.keep || firstSchoolDayIsToday(r.from))
    .map(({ keep, ...r }: TodayAbsence & { from: string; keep: boolean }) => r)
    .map(({ from, ...r }: TodayAbsence & { from: string }) => (opts.all ? { ...r, from } : r))
    .sort((a: TodayAbsence, b: TodayAbsence) => a.absent.localeCompare(b.absent, 'bg'))
}

// „Чакат заместник“ — само учители/възпитатели без заместник (специалистите не се заместват)
export async function countWaiting(supabase: any): Promise<number> {
  const [{ data }, teaching, ctRes] = await Promise.all([
    supabase.from('substitutions')
      .select('id, absent_staff_id, absent:staff_profiles!substitutions_absent_staff_id_fkey(role)')
      .is('substitute_staff_id', null).gte('date_to', sofiaToday()),
    teachingStaffIds(supabase),
    // „по споразумение“ без избран заместник (новоназначен, още не е в ЕИС) не чака заместник
    supabase.from('substitutions').select('id').eq('cover_type', 'contract').is('substitute_staff_id', null).gte('date_to', sofiaToday()),
  ])
  const contract = new Set<string>(((ctRes as any)?.error ? [] : (ctRes as any)?.data || []).map((c: any) => c.id))
  return (data || []).filter((s: any) => !contract.has(s.id) && canBeSubstituted({ role: s.absent?.role, teaching: teaching.has(s.absent_staff_id) })).length
}

// В дълъг отпуск, с дата на завръщане до 7 дни напред (или вече минала) → напомняне да се активира.
// Ако миграцията 2026-09-29_staff_status.sql още не е пусната — връща празно.
export async function getReturningSoon(supabase: any): Promise<{ id: string; name: string; until: string; overdue: boolean }[]> {
  const today = sofiaToday()
  const d = new Date(today + 'T00:00'); d.setDate(d.getDate() + 7)
  const week = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const { data, error } = await supabase.from('staff_profiles')
    .select('id, first_name, last_name, inactive_until')
    .eq('is_active', false).eq('inactive_reason', 'long_leave').lte('inactive_until', week)
    .order('inactive_until')
  if (error) return []
  return (data || []).map((p: any) => ({ id: p.id, name: full(p), until: p.inactive_until, overdue: p.inactive_until < today }))
}
