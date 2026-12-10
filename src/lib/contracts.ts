// Договори — видове, срокове и състояние (общо за списъка, формата, прегледа и напомнянията).

export const CONTRACT_KINDS: { v: string; l: string }[] = [
  { v: 'supply', l: 'Доставка' },
  { v: 'service', l: 'Услуга' },
  { v: 'works', l: 'СМР / ремонт' },
  { v: 'lease', l: 'Наем' },
  { v: 'civil', l: 'Граждански договор' },
  { v: 'partnership', l: 'Партньорство / споразумение' },
  { v: 'donation', l: 'Дарение' },
  { v: 'other', l: 'Друго' },
]
export const kindLabel = (v?: string | null) => CONTRACT_KINDS.find(k => k.v === v)?.l || ''

export const CONTRACT_BASIS: { v: string; l: string }[] = [
  { v: 'zop_procedure', l: 'ЗОП — процедура' },
  { v: 'zop_offers', l: 'ЗОП — събиране на оферти / покана' },
  { v: 'direct', l: 'Директно възлагане (под праговете)' },
  { v: 'none', l: 'Не се прилага ЗОП' },
]
export const basisLabel = (v?: string | null) => CONTRACT_BASIS.find(k => k.v === v)?.l || ''

export type TermType = 'until_date' | 'months' | 'days' | 'indefinite' | 'until_done' | 'until_amount'
export const TERM_TYPES: { v: TermType; l: string }[] = [
  { v: 'months', l: 'Месеци' },
  { v: 'days', l: 'Дни' },
  { v: 'until_date', l: 'До дата' },
  { v: 'indefinite', l: 'Безсрочен' },
  { v: 'until_done', l: 'До изпълнение' },
  { v: 'until_amount', l: 'До изчерпване на сумата' },
]
export const termLabel = (v?: string | null) => TERM_TYPES.find(t => t.v === v)?.l || ''

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }

/** Краят по срока: N месеца от 01.01 → 31.12 (последният ден е включен); N дни от 01.01 → N-тият ден. */
export function computeEnd(start: string, type: TermType, value: number | null | undefined, untilDate?: string | null): string | null {
  if (type === 'until_date') return untilDate || null
  if (!start || !value || value < 1) return null
  const d = parse(start)
  if (type === 'months') {
    const day = d.getDate()
    const t = new Date(d.getFullYear(), d.getMonth() + value, 1)
    const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()
    if (day > last) { t.setDate(last); return iso(t) }   // 31.01 + 1 мес. → 28/29.02 (няма съответна дата)
    t.setDate(day - 1)                                    // 01.01 + 12 мес. → 31.12; 15.01 → 14.01 (последният ден е включен)
    return iso(t)
  }
  if (type === 'days') { d.setDate(d.getDate() + value - 1); return iso(d) }
  return null                                // безсрочен / до изпълнение / до изчерпване
}

export const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
export const daysBetween = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / 86400000)
export const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d) }

export type ContractStatus = 'active' | 'expiring' | 'expired' | 'terminated' | 'open'
export const STATUS_LABEL: Record<ContractStatus, string> = {
  active: 'Действащ', expiring: 'Изтича', expired: 'Приключил', terminated: 'Прекратен', open: 'Без краен срок',
}

/** Последният ден за предизвестие (за неподновяване / прекратяване) — ако има края и предизвестие */
export function noticeDeadline(end: string | null, noticeDays?: number | null): string | null {
  return end && noticeDays && noticeDays > 0 ? addDays(end, -noticeDays) : null
}

/**
 * Състояние по „действащия“ край (най-късният от договора и анексите му).
 * Изтича = до края (или до последния ден за предизвестие) остават ≤ remind_days.
 */
export function contractStatus(c: any, effectiveEnd: string | null, today = todayIso()): { status: ContractStatus; daysLeft: number | null; noticeBy: string | null } {
  if (c.terminated_on && c.terminated_on <= today) return { status: 'terminated', daysLeft: null, noticeBy: null }
  const noticeBy = noticeDeadline(effectiveEnd, c.notice_days)
  if (!effectiveEnd) return { status: 'open', daysLeft: null, noticeBy: null }
  const daysLeft = daysBetween(today, effectiveEnd)
  if (daysLeft < 0) return { status: 'expired', daysLeft, noticeBy }
  const remind = c.remind_days ?? 30
  // „просто изтича“ (напомняне 0) — без жълто „Изтича“: действа до края, после тихо „Приключил“
  if (remind === 0) return { status: 'active', daysLeft, noticeBy }
  const toNotice = noticeBy ? daysBetween(today, noticeBy) : null
  if (daysLeft <= remind || (toNotice !== null && toNotice >= 0 && toNotice <= remind)) return { status: 'expiring', daysLeft, noticeBy }
  return { status: 'active', daysLeft, noticeBy }
}

/** Действащият край: най-късният от договора и анексите му (ако някой е безсрочен — няма край) */
export function effectiveEndOf(c: any, annexes: any[]): string | null {
  const all = [c, ...annexes.filter(a => !a.terminated_on)]
  if (all.some(x => ['indefinite', 'until_done', 'until_amount'].includes(x.term_type))) return null
  const ends = all.map(x => x.end_date).filter(Boolean) as string[]
  return ends.length ? ends.sort().at(-1)! : null
}

export const eur = (n?: number | null) => n === null || n === undefined || n === ('' as any) ? '' :
  Number(n).toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
