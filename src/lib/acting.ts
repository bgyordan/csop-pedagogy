// „По образец“ — с кои служители „работи като“ даден колега днес.
// Назначен на мястото на титуляр (запис в „Отсъствия и замествания“ с cover_type = 'contract') за периода има
// децата, графиците и паралелките на титуляря. Верига: ако титулярят сам е на чуждо място — и неговото.
// Връща [аз, ...титулярите]. Без записи „по образец“ (или преди SQL файла) — само [аз].
// В базата същото прави public.my_staff_ids() (за достъпа до досиетата, ЕПЛР и т.н.).
import { createAdminClient } from '@/lib/supabase/admin'

export type Acting = {
  ids: string[]
  /** титулярите, на чието място е днес — за надписа „по образец на мястото на …“ */
  titulars: { id: string; name: string; from: string; to: string }[]
}

const sofiaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

const cache = new Map<string, { at: number; v: Promise<Acting> }>()

export function actingFor(staffId: string | null | undefined, onIso?: string): Promise<Acting> {
  if (!staffId) return Promise.resolve({ ids: [], titulars: [] })
  const day = onIso || sofiaToday()
  const k = `${staffId}|${day}`
  const hit = cache.get(k)
  if (hit && Date.now() - hit.at < 30_000) return hit.v
  const v = load(staffId, day)
  cache.set(k, { at: Date.now(), v })
  return v
}

async function load(staffId: string, day: string): Promise<Acting> {
  const db = createAdminClient()
  const ids = [staffId]
  const titulars: Acting['titulars'] = []
  let frontier = [staffId]
  for (let depth = 0; depth < 5 && frontier.length; depth++) {
    const { data, error } = await db.from('substitutions').select('absent_staff_id, date_from, date_to')
      .in('substitute_staff_id', frontier).eq('cover_type', 'contract').lte('date_from', day).gte('date_to', day)
    if (error || !data?.length) break
    const next: string[] = []
    for (const r of data as any[]) {
      if (ids.includes(r.absent_staff_id)) continue
      ids.push(r.absent_staff_id); next.push(r.absent_staff_id)
      titulars.push({ id: r.absent_staff_id, name: '', from: r.date_from, to: r.date_to })
    }
    frontier = next
  }
  if (titulars.length) {
    const { data: ppl } = await db.from('staff_profiles').select('id, first_name, last_name').in('id', titulars.map(t => t.id))
    const nm: Record<string, string> = Object.fromEntries((ppl || []).map((p: any) => [p.id, `${p.first_name} ${p.last_name}`]))
    titulars.forEach(t => { t.name = nm[t.id] || '' })
  }
  return { ids, titulars }
}

/** PostgREST .or() — детето е на някого от ids като терапевт */
export const therapistOr = (ids: string[]) => {
  const l = ids.join(',')
  return `therapist_psychologist_id.in.(${l}),therapist_speech_id.in.(${l}),therapist_rehab_id.in.(${l}),therapist_rehab2_id.in.(${l})`
}
/** PostgREST .or() — член на ЕПЛР екипа (всички роли) */
export const eplrOr = (ids: string[]) => {
  const l = ids.join(',')
  return `psychologist_id.in.(${l}),speech_therapist_id.in.(${l}),rehabilitator_id.in.(${l}),class_teacher_id.in.(${l})`
}

/** Чий седмичен график важи днес: по образец — графикът на титуляря (той става „моят“), иначе собственият. */
export const scheduleOwners = (a: Acting, me: string) => a.titulars.length ? a.titulars.map(t => t.id) : [me]

const dm = (iso: string) => { const [, m, d] = iso.split('-'); return `${d}.${m}` }
const span = (from: string, to: string) => to >= '2099-01-01' ? `от ${dm(from)}, до завръщане` : `${dm(from)}–${dm(to)}`
/** Надпис за графика: „По образец на мястото на Мария Пиперкова (14.12–31.12)“ */
export const actingNote = (a: Acting) => a.titulars.length
  ? `По образец на мястото на ${a.titulars.map(t => `${t.name} (${span(t.from, t.to)})`).join(', ')}: за периода графикът и децата на титуляря са ваши.`
  : ''

// ── Обикновени замествания (cover_type = null) на колегата за периода — за онлайн стаите ──
// „По образец“ (contract) вече е в actingFor; тук — заместването на отделни дни / часове.
export async function coversFor(staffIds: string[], from: string, to: string): Promise<import('./covers').Cover[]> {
  if (!staffIds.length) return []
  const db = createAdminClient()
  const [single, multi] = await Promise.all([
    db.from('substitutions').select('absent_staff_id, date_from, date_to, cover_type')
      .in('substitute_staff_id', staffIds).lte('date_from', to).gte('date_to', from),
    db.from('substitution_assignments').select('date_from, date_to, periods, sub:substitutions(absent_staff_id, cover_type)')
      .in('substitute_staff_id', staffIds).lte('date_from', to).gte('date_to', from),
  ])
  const out: import('./covers').Cover[] = []
  ;((single.data || []) as any[]).filter(r => r.cover_type !== 'contract' && r.absent_staff_id)
    .forEach(r => out.push({ absentId: r.absent_staff_id, absentName: '', from: r.date_from, to: r.date_to, periods: null }))
  ;((multi.data || []) as any[]).filter(r => r.sub?.absent_staff_id && r.sub.cover_type !== 'contract')
    .forEach(r => out.push({ absentId: r.sub.absent_staff_id, absentName: '', from: r.date_from, to: r.date_to, periods: r.periods?.length ? r.periods : null }))
  const mine = out.filter(c => !staffIds.includes(c.absentId))
  if (mine.length) {
    const { data: ppl } = await db.from('staff_profiles').select('id, first_name, last_name').in('id', Array.from(new Set(mine.map(c => c.absentId))))
    const nm: Record<string, string> = Object.fromEntries((ppl || []).map((p: any) => [p.id, `${p.first_name} ${p.last_name}`]))
    mine.forEach(c => { c.absentName = nm[c.absentId] || 'колега' })
  }
  return mine
}
