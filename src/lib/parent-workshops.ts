// „Работилници за родители“ — общи помощни функции (клиент и сървър).
// Плаща се на АСТРОНОМИЧЕСКИ час (от–до), по ставката от заповедта за учебната година (8,18 € за 2026/2027).
// Отчитането е по календарни месеци: месечен отчет-протокол + декларация от водещия.

export const WORKSHOP_DEFAULT_RATE = 8.18
export const WORKSHOP_TITLE = 'Работилници за родители'

export type Workshop = {
  id: string; staffId: string; date: string; timeFrom: string; timeTo: string; topic: string; parents: number
}

const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември']
const pad = (n: number) => String(n).padStart(2, '0')

/** „10:30“ → минути от полунощ; невалидно → null */
export function minutesOf(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t || '').trim())
  if (!m) return null
  const h = Number(m[1]), mm = Number(m[2])
  return h < 24 && mm < 60 ? h * 60 + mm : null
}

/** Астрономическите часове между „от“ и „до“ (10:30–12:30 → 2; 16:30–17:45 → 1,25) */
export function workshopHours(from: string, to: string): number {
  const a = minutesOf(from), b = minutesOf(to)
  if (a === null || b === null || b <= a) return 0
  return Math.round(((b - a) / 60) * 100) / 100
}

export const hoursText = (h: number) => (Math.round(h * 100) / 100).toString().replace('.', ',')
export const eurText = (v: number) => v.toFixed(2).replace('.', ',')
export const sumOf = (hours: number, rate: number) => Math.round(hours * rate * 100) / 100

export type WsMonth = { key: string; from: string; to: string; label: string; current: boolean; past: boolean }

/** Месеците на учебната година (септември – юни); юли–август — още предходната */
export function schoolMonths(today = new Date().toISOString().slice(0, 10)): WsMonth[] {
  const [y, m] = today.split('-').map(Number)
  const sy = m >= 9 ? y : y - 1
  return [9, 10, 11, 12, 1, 2, 3, 4, 5, 6].map(mm => {
    const yy = mm >= 9 ? sy : sy + 1
    const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate()
    const from = `${yy}-${pad(mm)}-01`, to = `${yy}-${pad(mm)}-${pad(last)}`
    return { key: from, from, to, label: `${MONTHS[mm - 1]} ${yy}`, current: today >= from && today <= to, past: today > to }
  })
}

/** Подразбиране: текущият месец, а в първите 10 дни — предходният (тогава се предават декларациите) */
export function defaultWsMonth(list: WsMonth[], today = new Date().toISOString().slice(0, 10)): WsMonth {
  const cur = list.find(x => x.current)
  if (cur && Number(today.slice(8, 10)) <= 10) {
    const i = list.indexOf(cur)
    if (i > 0) return list[i - 1]
  }
  return cur || [...list].reverse().find(x => x.past) || list[0]
}

/** „11.11 · 10:30 – 12:30“ */
export const dmy = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
