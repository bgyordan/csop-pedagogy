import { canBeSubstituted } from '@/lib/pedagogues'
import { teachingStaffIds } from '@/lib/teaching-staff'
import { sofiaToday } from '@/lib/today-absences'
import { isOpenEnd } from '@/lib/open-end'

// „Замествания — за действие“ (таблото на деловодството и на управата):
// само това, по което има работа — същите правила като таба „За действие“ в „Отсъствия и замествания“.
//  • чакат заместник — учител/възпитател или с часове, без заместник, отсъствието не е минало;
//  • готови за заповед — има заместник, няма заповед (нито ръчна, нито „без заповед“, нито обща с период 1);
//  • заповед без файл — издадената заповед (РД-08) още няма качен сканиран файл.
export type SubAction = { id: string; absent: string; by: string; from: string; to: string }
export type OrderNoFile = { id: string; number: string; absent: string }
export type SubActions = { waiting: SubAction[]; noOrder: SubAction[]; noFile: OrderNoFile[] }

const short = (p: any) => (p ? `${p.first_name} ${p.last_name}` : '')

export async function getSubActions(supabase: any): Promise<SubActions> {
  const today = sofiaToday()
  const { data: cy } = await supabase.from('academic_years').select('start_date').eq('is_current', true).maybeSingle()
  const since = cy?.start_date || today

  const sel = (grp: boolean) => supabase.from('substitutions')
    .select(`id, date_from, date_to, absent_staff_id, substitute_staff_id, substitution_order_id, manual_order_number, no_order_needed${grp ? ', leave_group' : ''},
      absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name, role),
      sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name)`)
    .gte('date_to', since).order('date_from')
  const [subsRes, teaching, ctRes] = await Promise.all([sel(true), teachingStaffIds(supabase),
    // „по споразумение“ е покрито, дори заместникът да не е в ЕИС — преди SQL файла 2026-12-10 — празно
    supabase.from('substitutions').select('id').eq('cover_type', 'contract').gte('date_to', since)])
  const contract = new Set<string>(((ctRes as any)?.error ? [] : (ctRes as any)?.data || []).map((c: any) => c.id))
  // преди SQL файла за отпуск в няколко периода — без leave_group
  const { data: subs } = subsRes.error ? await sel(false) : subsRes
  const list = (subs || []).filter((s: any) => s.absent)
  if (!list.length) return { waiting: [], noOrder: [], noFile: [] }

  const { data: assigns } = await supabase.from('substitution_assignments')
    .select('substitution_id, sub:staff_profiles!substitution_assignments_substitute_staff_id_fkey(first_name, last_name)')
    .in('substitution_id', list.map((s: any) => s.id))
  const many: Record<string, string[]> = {}
  ;(assigns || []).forEach((a: any) => { (many[a.substitution_id] ||= []).push(short(a.sub)) })
  const subsOf = (s: any) => many[s.id]?.length ? Array.from(new Set(many[s.id])).join(', ') : short(s.sub)
  const hasSub = (s: any) => !!s.substitute_staff_id || !!many[s.id]?.length || contract.has(s.id)

  // отпуск в няколко периода: заповедта е обща с период 1 (същият заместник, без разпределение по дни)
  const groups: Record<string, any[]> = {}
  list.forEach((s: any) => { if (s.leave_group) (groups[s.leave_group] ||= []).push(s) })
  const sharedWithFirst = (s: any) => {
    if (!s.leave_group || !s.substitute_staff_id || many[s.id]?.length) return false
    const first = groups[s.leave_group][0]
    return first.id !== s.id && !first.substitution_order_id && first.substitute_staff_id === s.substitute_staff_id && !many[first.id]?.length
  }

  const row = (s: any): SubAction => ({ id: s.id, absent: short(s.absent), by: hasSub(s) ? (subsOf(s) || 'по споразумение') : '', from: s.date_from, to: s.date_to })
  let waitingRaw = list
    .filter((s: any) => s.date_to >= today && !hasSub(s)
      && canBeSubstituted({ role: s.absent?.role, teaching: teaching.has(s.absent_staff_id) }))
  // изцяло в неучебни дни по календара (ваканция, празници) → не чака заместник
  const finite = waitingRaw.filter((s: any) => !isOpenEnd(s.date_to))
  if (finite.length) {
    const lo = finite.reduce((m: string, s: any) => s.date_from < m ? s.date_from : m, finite[0].date_from)
    const hi = finite.reduce((m: string, s: any) => s.date_to > m ? s.date_to : m, finite[0].date_to)
    const { data: cal } = await supabase.from('academic_calendar_days').select('date, is_school_day').gte('date', lo).lte('date', hi)
    const days = (cal || []) as { date: string; is_school_day: boolean }[]
    waitingRaw = waitingRaw.filter((s: any) => {
      if (isOpenEnd(s.date_to)) return true
      const inR = days.filter(d => d.date >= s.date_from && d.date <= s.date_to)
      return !(inR.length > 0 && !inR.some(d => d.is_school_day))
    })
  }
  const waiting = waitingRaw.map(row)
  const noOrderRaw = list
    .filter((s: any) => hasSub(s) && !s.substitution_order_id && !s.manual_order_number && s.no_order_needed !== true && !sharedWithFirst(s))
  // заместник за неучебни дни (ваканция) → заповед не трябва
  const fin = noOrderRaw.filter((s: any) => !isOpenEnd(s.date_to))
  let noOrderList = noOrderRaw
  if (fin.length) {
    const lo = fin.reduce((m: string, s: any) => s.date_from < m ? s.date_from : m, fin[0].date_from)
    const hi = fin.reduce((m: string, s: any) => s.date_to > m ? s.date_to : m, fin[0].date_to)
    const { data: cal2 } = await supabase.from('academic_calendar_days').select('date, is_school_day').gte('date', lo).lte('date', hi)
    const days2 = (cal2 || []) as { date: string; is_school_day: boolean }[]
    noOrderList = noOrderRaw.filter((s: any) => {
      if (isOpenEnd(s.date_to)) return true
      const inR = days2.filter(d => d.date >= s.date_from && d.date <= s.date_to)
      return !(inR.length > 0 && !inR.some(d => d.is_school_day))
    })
  }
  const noOrder = noOrderList.map(row)

  // издадени заповеди без качен файл
  const orderIds = Array.from(new Set(list.map((s: any) => s.substitution_order_id).filter(Boolean))) as string[]
  const absentByOrder: Record<string, string> = {}
  list.forEach((s: any) => { if (s.substitution_order_id && !absentByOrder[s.substitution_order_id]) absentByOrder[s.substitution_order_id] = short(s.absent) })
  const { data: orders } = orderIds.length
    ? await supabase.from('orders').select('id, number, file_url, is_reserved').in('id', orderIds).is('file_url', null)
    : { data: [] as any[] }
  const noFile = (orders || []).filter((o: any) => !o.is_reserved)
    .map((o: any) => ({ id: o.id, number: o.number, absent: absentByOrder[o.id] || '' }))
    .sort((a: OrderNoFile, b: OrderNoFile) => a.number.localeCompare(b.number, 'bg', { numeric: true }))

  return { waiting, noOrder, noFile }
}
