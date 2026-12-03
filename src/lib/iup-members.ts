// Реализация на ИУП — КОИ деца влизат в отчета на паралелката за даден месец.
// ЕДНО правило за редактора, списъка и Excel-а.
//
// Отчетът е ПО ДЕТЕ. Детето влиза в отчета на всяка паралелка, в която е било поне един ден от месеца:
//  • преместено през месеца (student_class_moves) → в СТАРАТА паралелка до деня преди преместването,
//    в НОВАТА от деня на преместването — и в двата отчета, всеки с часовете за своята част;
//  • преместено СЛЕД края на месеца → само в старата (новата не дължи за него този месец);
//  • отписано (архивирано) през месеца → остава в паралелката си до датата на отписване.
// Без запис за преместване (записването е сменено на ръка) — детето е в сегашната си паралелка цялата година.

import { getFullName } from './utils'
import { iupMonthStart } from './iup-period'

export type IupMember = {
  id: string
  name: string
  ifo: boolean
  inOn: string | null       // дошло в паралелката през месеца (дата на преместването/записването)
  inFrom: string | null     // от коя паралелка (null + inOn → новозаписано)
  outOn: string | null      // преместено от паралелката през месеца (дата на преместването)
  outTo: string | null      // в коя паралелка
  leftOn: string | null     // отписано през месеца (дата)
}

type Seg = { cls: string; start: string; end: string | null; prev: string | null; next: string | null; nextOn: string | null; left: boolean }

const dayBefore = (iso: string) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
const monthEnd = (m: number, y: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
const iso = (v: any) => (v ? String(v).slice(0, 10) : null)

/** Ключ в резултата: `${classId}-${month}` */
export const iupKey = (classId: string, month: number) => `${classId}-${month}`

/**
 * Децата в отчетите на паралелките за месеците.
 * db — Supabase клиент, който вижда всички деца (сървърен admin клиент, за да не губи класният
 * преместеното от неговата паралелка дете заради правата за четене).
 */
export async function computeIupMembers(
  db: any,
  o: { classIds: string[]; months: { month: number; year: number }[]; yearId: string; yearStart?: string | null },
): Promise<Map<string, IupMember[]>> {
  const out = new Map<string, IupMember[]>()
  if (!o.classIds.length || !o.months.length || !o.yearId) return out
  const yStart = iso(o.yearStart) || '0000-01-01'
  const ranges = o.months.map(m => ({ month: m.month, start: iupMonthStart(m.month, m.year, o.yearStart), end: monthEnd(m.month, m.year) }))
  const firstStart = ranges.reduce((a, r) => (r.start < a ? r.start : a), ranges[0].start)
  const mine = new Set(o.classIds)

  const [{ data: enr }, { data: arch }, movesRes] = await Promise.all([
    db.from('student_enrollments').select('student_id').eq('academic_year_id', o.yearId).in('class_id', o.classIds),
    db.from('students').select('id').eq('status', 'archived').in('archived_class_id', o.classIds).gte('archived_at', firstStart),
    db.from('student_class_moves').select('student_id, from_class_id, to_class_id, moved_on, created_at')
      .eq('academic_year_id', o.yearId).order('moved_on').order('created_at'),
  ])
  const moves: any[] = movesRes?.error ? [] : (movesRes?.data || [])   // без таблицата — като преди

  const ids = new Set<string>()
  ;(enr || []).forEach((e: any) => ids.add(e.student_id))
  ;(arch || []).forEach((s: any) => ids.add(s.id))
  moves.forEach(m => { if (mine.has(m.from_class_id) || mine.has(m.to_class_id)) ids.add(m.student_id) })
  if (!ids.size) return out
  const idList = Array.from(ids)

  const [{ data: students }, { data: enrAll }] = await Promise.all([
    db.from('students').select('id, first_name, middle_name, last_name, status, archived_at, archived_class_id').in('id', idList),
    db.from('student_enrollments').select('student_id, class_id, education_form, left_at').eq('academic_year_id', o.yearId).in('student_id', idList),
  ])

  // имената на паралелките, към/от които е местено
  const clsIds = new Set<string>()
  moves.forEach(m => { if (ids.has(m.student_id)) { if (m.from_class_id) clsIds.add(m.from_class_id); if (m.to_class_id) clsIds.add(m.to_class_id) } })
  const { data: clsRows } = clsIds.size ? await db.from('classes').select('id, name').in('id', Array.from(clsIds)) : { data: [] }
  const clsName = new Map<string, string>((clsRows || []).map((c: any) => [c.id, c.name]))

  const enrOf = new Map<string, any>()
  ;(enrAll || []).forEach((e: any) => { if (!enrOf.has(e.student_id) || !e.left_at) enrOf.set(e.student_id, e) })

  for (const s of (students || []) as any[]) {
    if (s.status !== 'active' && s.status !== 'archived') continue
    const e = enrOf.get(s.id)
    const finalCls: string | null = e?.class_id || (s.status === 'archived' ? s.archived_class_id : null)
    const finalEnd = s.status === 'archived' ? iso(s.archived_at) : null

    // периодите на детето по паралелки през годината
    const sm = moves.filter(m => m.student_id === s.id)
    const segs: Seg[] = []
    let start = yStart
    let cur: string | null = sm.length ? sm[0].from_class_id : finalCls
    let prev: string | null = null
    for (const mv of sm) {
      const on = iso(mv.moved_on)!
      if (cur) segs.push({ cls: cur, start, end: dayBefore(on), prev, next: mv.to_class_id, nextOn: on, left: false })
      prev = cur; start = on; cur = mv.to_class_id
    }
    const last = finalCls || cur
    if (last) segs.push({ cls: last, start, end: finalEnd, prev, next: null, nextOn: null, left: !!finalEnd })

    const name = getFullName(s)
    const ifo = e?.education_form === 'ifo'
    for (const g of segs) {
      if (!mine.has(g.cls) || (g.end && g.end < g.start)) continue
      for (const r of ranges) {
        if (g.start > r.end || (g.end && g.end < r.start)) continue
        const key = iupKey(g.cls, r.month)
        const list = out.get(key) || []
        if (list.some(x => x.id === s.id)) continue   // върнато в същата паралелка в същия месец — един ред
        const cameIn = g.start > yStart && g.start >= r.start
        list.push({
          id: s.id, name, ifo,
          inOn: cameIn ? g.start : null,
          inFrom: cameIn && g.prev ? clsName.get(g.prev) || '—' : null,
          outOn: g.nextOn && g.nextOn <= r.end ? g.nextOn : null,
          outTo: g.nextOn && g.nextOn <= r.end ? (g.next ? clsName.get(g.next) || '—' : null) : null,
          leftOn: g.left && g.end && g.end <= r.end ? g.end : null,
        })
        out.set(key, list)
      }
    }
  }
  out.forEach(list => list.sort((a, b) => a.name.localeCompare(b.name, 'bg')))
  return out
}

const dm = (d: string) => d.split('-').reverse().join('.')

/** Кратък текст за движението на детето през месеца (за бележки и Excel); '' ако няма. */
export function iupMoveNote(m: IupMember) {
  const parts: string[] = []
  if (m.inOn) parts.push(m.inFrom ? `Преместено от паралелка ${m.inFrom} на ${dm(m.inOn)}` : `Записано на ${dm(m.inOn)}`)
  if (m.outOn) parts.push(m.outTo ? `Преместено в паралелка ${m.outTo} на ${dm(m.outOn)}` : `Излязло от паралелката на ${dm(m.outOn)}`)
  if (m.leftOn) parts.push(`Отписано на ${dm(m.leftOn)}`)
  return parts.join('; ')
}
