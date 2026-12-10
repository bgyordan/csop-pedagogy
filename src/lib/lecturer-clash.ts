// Застъпване на лекторски часове: един и същ отрязък време, платен два пъти — заместване в часа на собствения
// час над норматив / ИФО, или заместване на двама отсъстващи едновременно. Сравнява се по време (PERIOD_DEFS),
// не по номер: „ИФО 1“ (12:50–13:25) се застъпва с „ЦОУД 1“ (12:25–13:00) и „ЦОУД 2“ (13:20–13:55).
// Резултатът е по ДЕН и по двойка източници — един ред „01.10: ИФО 1–3 (12:50–14:45) ↔ заместване ЦОУД №1: ЦОУД 1–3 (12:25–14:50)“,
// а не по ред за всяка двойка часове; броят часове = по-малката от двете страни (толкова часа са платени два пъти).
import { periodsOverlap, PERIOD_BY_N } from '@/lib/periods'

export type ClashItem = { date: string; period: number; what: string }   // what: „над норматив“, „ИФО“, „заместване 01“…
export type Clashes = { lines: string[]; hours: number }

const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
const isSub = (w: string) => w.startsWith('заместване')

/** „ИФО 1–3 (12:50–14:45)“ / „3., 5. час (10:20–12:25)“ */
function span(periods: number[]): string {
  const ps = Array.from(new Set(periods)).sort((a, b) => (PERIOD_BY_N[a]?.start ?? a) - (PERIOD_BY_N[b]?.start ?? b))
  const defs = ps.map(p => PERIOD_BY_N[p]).filter(Boolean)
  const labels = ps.map(p => PERIOD_BY_N[p]?.label ?? String(p))
  // еднакъв префикс („ИФО“, „ЦОУД“) и поредни номера → „ИФО 1–3“
  const m = labels.map(l => l.match(/^(\D*?)\s*(\d+)$/))
  let text: string
  if (m.every(Boolean) && new Set(m.map(x => x![1])).size === 1) {
    const pre = m[0]![1], nums = m.map(x => Number(x![2]))
    const consecutive = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1)
    const list = consecutive && nums.length > 1 ? `${nums[0]}–${nums[nums.length - 1]}` : nums.join(', ')
    text = pre ? `${pre} ${list}` : `${list}. час`
  } else text = labels.join(', ')
  return defs.length ? `${text} (${hm(Math.min(...defs.map(d => d.start)))}–${hm(Math.max(...defs.map(d => d.end)))})` : text
}

export function findClashes(items: ClashItem[]): Clashes {
  const byDate: Record<string, ClashItem[]> = {}
  items.forEach(i => (byDate[i.date] ||= []).push(i))
  const lines: string[] = []
  let hours = 0
  Object.keys(byDate).sort().forEach(date => {
    const list = byDate[date]
    const sources = Array.from(new Set(list.map(i => i.what)))
    for (let x = 0; x < sources.length; x++) for (let y = x + 1; y < sources.length; y++) {
      const A = sources[x], B = sources[y]
      if (!isSub(A) && !isSub(B)) continue          // собствените часове помежду си не са застъпване за плащане
      const a = list.filter(i => i.what === A), b = list.filter(i => i.what === B)
      const ha = a.filter(i => b.some(j => periodsOverlap(i.period, j.period)))
      const hb = b.filter(j => a.some(i => periodsOverlap(i.period, j.period)))
      if (!ha.length) continue
      hours += Math.min(new Set(ha.map(i => i.period)).size, new Set(hb.map(i => i.period)).size)
      const d = date.split('-').reverse().slice(0, 2).join('.')
      const side = (w: string, ps: number[]) => w === 'ИФО' ? span(ps) : `${w}: ${span(ps)}`   // „ИФО 1–3“, не „ИФО ИФО 1–3“
      lines.push(`${d}: ${side(A, ha.map(i => i.period))} ↔ ${side(B, hb.map(i => i.period))}`)
    }
  })
  return { lines, hours }
}
