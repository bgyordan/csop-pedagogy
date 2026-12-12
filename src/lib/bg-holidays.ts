// Работни дни по Кодекса на труда: понеделник–петък без официалните празници (чл. 154 КТ).
// Ползва се за болничните: работодателят плаща първите 2 работни дни, от 3-тия — НОИ
// (затова по НП „Без свободен час“ може да се плати само в тези 2 дни).
// Училищните ваканции СА работни дни — те не са празници.

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`

// Православен Великден (юлиански изчисления + 13 дни разлика за 1900–2099)
function orthodoxEaster(y: number): Date {
  const a = y % 4, b = y % 7, c = y % 19
  const d = (19 * c + 15) % 30
  const e = (2 * a + 4 * b - d + 34) % 7
  const month = Math.floor((d + e + 114) / 31)
  const day = ((d + e + 114) % 31) + 1
  return new Date(Date.UTC(y, month - 1, day + 13))
}
const shift = (dt: Date, n: number) => { const x = new Date(dt); x.setUTCDate(x.getUTCDate() + n); return x }
const isoOf = (dt: Date) => dt.toISOString().slice(0, 10)
const dow = (s: string) => new Date(s + 'T12:00:00Z').getUTCDay()

const cache = new Map<number, Set<string>>()
export function bgHolidays(y: number): Set<string> {
  const hit = cache.get(y); if (hit) return hit
  const out = new Set<string>()
  // чл. 154, ал. 2 КТ: ако паднат в събота/неделя — почивни са първите работни дни след тях
  const moving = [iso(y, 1, 1), iso(y, 3, 3), iso(y, 5, 6), iso(y, 5, 24), iso(y, 9, 6), iso(y, 9, 22), iso(y, 12, 24), iso(y, 12, 25), iso(y, 12, 26)]
  const easter = orthodoxEaster(y)
  ;[iso(y, 5, 1), isoOf(shift(easter, -2)), isoOf(shift(easter, -1)), isoOf(easter), isoOf(shift(easter, 1)), ...moving].forEach(d => out.add(d))
  for (const h of moving) {
    const w = dow(h)
    if (w !== 0 && w !== 6) continue
    let d = new Date(h + 'T12:00:00Z')
    do { d = shift(d, 1) } while (dow(isoOf(d)) === 0 || dow(isoOf(d)) === 6 || out.has(isoOf(d)))
    out.add(isoOf(d))
  }
  cache.set(y, out)
  return out
}

export function isLaborDay(s: string): boolean {
  const w = dow(s)
  return w !== 0 && w !== 6 && !bgHolidays(Number(s.slice(0, 4))).has(s)
}

/** Първите n работни дни от дадена дата (включително) */
export function firstLaborDays(from: string, n: number): string[] {
  const out: string[] = []
  let d = new Date(from + 'T12:00:00Z')
  for (let i = 0; out.length < n && i < 60; i++) {
    const s = isoOf(d)
    if (isLaborDay(s)) out.push(s)
    d = shift(d, 1)
  }
  return out
}
