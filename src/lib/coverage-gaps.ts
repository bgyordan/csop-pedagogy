// Непокрити часове и деца „от дата“ — карта за администратора в „Отсъствия и замествания“.
// Само четене (service-role, както справките за часовете). Три случая:
//  1. „По образец“: назначеният минава на чуждо място, а неговите собствени часове/деца остават без човек
//     (напр. Станоева отива на мястото на Пиперкова → групата, която води досега, е без възпитател);
//  2. неактивен в ЕИС служител, на чието име още има часове или деца, и никой не е на мястото му;
//  3. дълго отсъствие (над 14 дни) на човек с часове или деца — без заместник и без „по образец“.
import { createAdminClient } from '@/lib/supabase/admin'
import { isOpenEnd } from '@/lib/open-end'

export type CoverageGap = {
  key: string
  from: string
  to: string
  staffId: string
  name: string
  what: string     // „група ЦОУД“, „паралелка 5А, ИФО (3 ч.)“, „14 деца (терапии)“
  why: string      // защо е непокрито („без човек — …“)
  ack?: { note: string | null; by: string; at: string }   // „Знам“ — потвърдено като известно (coverage_acks)
}

const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const covers = (r: { date_from: string; date_to: string }, iso: string) => r.date_from <= iso && r.date_to >= iso

export async function getUncoveredFromDate(today: string): Promise<CoverageGap[]> {
  const db = createAdminClient()
  const { data: cy } = await db.from('academic_years').select('id').eq('is_current', true).maybeSingle()
  const yearId = cy?.id
  if (!yearId) return []

  const [staffRes, schedRes, ifoRes, eduRes, kidsRes, subsRes, ctrRes] = await Promise.all([
    db.from('staff_profiles').select('id, first_name, last_name, is_active'),
    db.from('class_schedules').select('id, class:classes(name)').eq('academic_year_id', yearId),
    db.from('teacher_ifo_slots').select('teacher_id').eq('academic_year_id', yearId),
    db.from('educator_slots').select('educator_id').eq('academic_year_id', yearId),
    db.from('students').select('therapist_psychologist_id, therapist_speech_id, therapist_rehab_id, therapist_rehab2_id').eq('status', 'active'),
    db.from('substitutions').select('id, absent_staff_id, substitute_staff_id, date_from, date_to').gte('date_to', today),
    db.from('substitutions').select('id').eq('cover_type', 'contract').gte('date_to', today),
  ])
  const staff = new Map<string, { name: string; active: boolean }>()
  ;(staffRes.data || []).forEach((p: any) => staff.set(p.id, { name: `${p.first_name} ${p.last_name}`, active: p.is_active !== false }))

  // собствените часове / деца по служител
  const classesOf = new Map<string, Set<string>>()
  const schedName: Record<string, string> = {}
  ;(schedRes.data || []).forEach((s: any) => { schedName[s.id] = s.class?.name || '' })
  const schedIds = Object.keys(schedName)
  if (schedIds.length) {
    const { data: slots } = await db.from('schedule_slots').select('staff_id, schedule_id').in('schedule_id', schedIds).not('staff_id', 'is', null)
    ;(slots || []).forEach((s: any) => { const n = schedName[s.schedule_id]; if (n) (classesOf.get(s.staff_id) || classesOf.set(s.staff_id, new Set()).get(s.staff_id)!).add(n) })
  }
  const ifo = new Map<string, number>(), coud = new Map<string, number>(), kids = new Map<string, number>()
  ;(ifoRes.data || []).forEach((s: any) => ifo.set(s.teacher_id, (ifo.get(s.teacher_id) || 0) + 1))
  ;(eduRes.data || []).forEach((s: any) => coud.set(s.educator_id, (coud.get(s.educator_id) || 0) + 1))
  ;(kidsRes.data || []).forEach((st: any) => {
    new Set([st.therapist_psychologist_id, st.therapist_speech_id, st.therapist_rehab_id, st.therapist_rehab2_id].filter(Boolean))
      .forEach((id: any) => kids.set(id, (kids.get(id) || 0) + 1))
  })
  const what = (id: string) => {
    const parts: string[] = []
    const cl = Array.from(classesOf.get(id) || []).sort((a, b) => a.localeCompare(b, 'bg'))
    if (cl.length) parts.push(cl.length > 3 ? `${cl.length} паралелки` : `${cl.length === 1 ? 'паралелка' : 'паралелки'} ${cl.join(', ')}`)
    if (ifo.get(id)) parts.push('ИФО')
    if (coud.get(id)) parts.push('група ЦОУД')
    if (kids.get(id)) parts.push(`${kids.get(id)} ${kids.get(id) === 1 ? 'дете' : 'деца'} (терапии)`)
    return parts.join(', ')
  }

  const subs = (subsRes.data || []) as { id: string; absent_staff_id: string; substitute_staff_id: string | null; date_from: string; date_to: string }[]
  const ctr = new Set(ctrRes.error ? [] : (ctrRes.data || []).map((x: any) => x.id))
  const obrazec = subs.filter(s => ctr.has(s.id))
  // някой е „по образец“ на мястото на този служител в дадения ден
  const replacedOn = (id: string, iso: string) => obrazec.some(s => s.absent_staff_id === id && !!s.substitute_staff_id && covers(s, iso))
  const ids = subs.map(s => s.id)
  const assigned = new Set<string>()
  if (ids.length) {
    const { data: asg } = await db.from('substitution_assignments').select('substitution_id').in('substitution_id', ids)
    ;(asg || []).forEach((a: any) => assigned.add(a.substitution_id))
  }

  const out: CoverageGap[] = []
  const nameOf = (id: string) => staff.get(id)?.name || '—'

  // 1. назначеният „по образец“ оставя своите часове/деца
  for (const s of obrazec) {
    const r = s.substitute_staff_id
    if (!r) continue
    const w = what(r)
    const from = s.date_from > today ? s.date_from : today
    if (!w || replacedOn(r, from)) continue
    out.push({ key: `obr|${s.id}`, from, to: s.date_to, staffId: r, name: nameOf(r), what: w,
      why: `без човек, защото е на мястото на ${nameOf(s.absent_staff_id)} (по образец)` })
  }
  // 2. неактивен служител с часове/деца на свое име
  staff.forEach((p, id) => {
    if (p.active) return
    const w = what(id)
    if (!w || replacedOn(id, today)) return
    out.push({ key: `inactive|${id}`, from: today, to: '', staffId: id, name: p.name, what: w, why: 'неактивен служител, а часовете/децата още са на негово име' })
  })
  // 3. дълго отсъствие без заместник и без „по образец“
  for (const s of subs) {
    if (ctr.has(s.id) || s.substitute_staff_id || assigned.has(s.id)) continue
    if (!isOpenEnd(s.date_to) && s.date_to < addDays(s.date_from, 14)) continue
    const id = s.absent_staff_id
    const w = what(id)
    const from = s.date_from > today ? s.date_from : today
    if (!w || replacedOn(id, from)) continue
    out.push({ key: `long|${s.id}`, from, to: s.date_to, staffId: id, name: nameOf(id), what: w, why: 'без човек — дълго отсъствие без заместник и без „по образец“' })
  }
  // „Знам“ — потвърдените остават в списъка, но картата ги свива в сив ред
  if (out.length) {
    const { data: acks, error } = await db.from('coverage_acks').select('key, note, acked_by, acked_at').in('key', out.map(g => g.key))
    if (!error) (acks || []).forEach((a: any) => {
      const g = out.find(x => x.key === a.key)
      if (g) g.ack = { note: a.note, by: nameOf(a.acked_by), at: String(a.acked_at).slice(0, 10) }
    })
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name, 'bg'))
}
