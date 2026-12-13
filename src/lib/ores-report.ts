// ОРЕС — отчет за периода в Excel (за стаята на паралелката или за личната стая на дете):
//  • „Деца“ — по дни: отворил ли е родителят, колко „Направихме го“, влизания в часове на живо, въпроси;
//  • „Часове“ — всеки час по разписанието: с какво е покрит (на живо / материал / за целия ден) или не е;
//  • „Учители“ — по учител и ден: часове по разписание, покрити, от тях на живо (за отчитане на работата от разстояние);
//  • „Публикации“ — всяка публикация: ден, час, предмет, учител, за кого, видели, направили.
import * as XLSX from 'xlsx'

export type OresReportData = {
  title: string                 // „Паралелка 05“ / „Иван Иванов“
  from: string; to: string
  dates: string[]               // дните от периода, които влизат в „Деца“
  kids: { name: string; byDay: Record<string, { opened: boolean; done: number; joined: number; questions: number }> }[]
  posts: { at: string; date: string; lesson: string; subject: string; author: string; live: boolean; target: string; seen: string; done: string }[]
  // часовете по разписанието с покритието им (ако липсва — „Учители“ се смята по публикациите, както преди)
  lessons?: { date: string; time: string; label: string; subject: string; teacher: string; target: string; status: 'live' | 'post' | 'day' | 'none' }[]
}
const STATUS = { live: 'на живо', post: 'материал', day: 'за целия ден', none: '—' } as const

const d = (s: string) => s.split('-').reverse().join('.')

export function generateOresReport(r: OresReportData) {
  const wb = XLSX.utils.book_new()

  const head = ['Дете', ...r.dates.map(x => d(x).slice(0, 5)), 'Дни с отваряне', 'Направени', 'На живо', 'Въпроси']
  const rows = r.kids.map(k => {
    const cells = r.dates.map(x => {
      const v = k.byDay[x]
      if (!v || (!v.opened && !v.done && !v.joined)) return '—'
      return [v.opened ? 'отворил' : '', v.done ? `✓${v.done}` : '', v.joined ? `на живо ${v.joined}` : ''].filter(Boolean).join(' ')
    })
    const vals = Object.values(k.byDay)
    return [k.name, ...cells, vals.filter(v => v.opened).length, vals.reduce((s, v) => s + v.done, 0), vals.reduce((s, v) => s + v.joined, 0), vals.reduce((s, v) => s + v.questions, 0)]
  })
  const ws1 = XLSX.utils.aoa_to_sheet([[`${r.title} — участие по дни, ${d(r.from)} – ${d(r.to)}`], [], head, ...rows])
  ws1['!cols'] = [{ wch: 28 }, ...r.dates.map(() => ({ wch: 14 })), { wch: 14 }, { wch: 11 }, { wch: 9 }, { wch: 9 }]
  XLSX.utils.book_append_sheet(wb, ws1, 'Деца')

  if (r.lessons) {
    const wsL = XLSX.utils.aoa_to_sheet([
      [`${r.title} — часове по разписание`], [],
      ['Ден', 'Час', 'Начало', 'Предмет / дейност', 'Учител', 'За кого', 'Покрит с'],
      ...r.lessons.map(l => [d(l.date), l.label, l.time, l.subject, l.teacher, l.target, STATUS[l.status]]),
    ])
    wsL['!cols'] = [{ wch: 11 }, { wch: 9 }, { wch: 12 }, { wch: 26 }, { wch: 26 }, { wch: 22 }, { wch: 14 }]
    XLSX.utils.book_append_sheet(wb, wsL, 'Часове')

    const by: Record<string, Record<string, { n: number; c: number; live: number }>> = {}
    r.lessons.forEach(l => {
      const t = ((by[l.teacher || '—'] ||= {})[l.date] ||= { n: 0, c: 0, live: 0 })
      t.n++; if (l.status !== 'none') t.c++; if (l.status === 'live') t.live++
    })
    const rowsT: (string | number)[][] = []
    Object.keys(by).sort((a, b) => a.localeCompare(b, 'bg')).forEach(name => {
      Object.keys(by[name]).sort().forEach(day => { const v = by[name][day]; rowsT.push([name, d(day), v.n, v.c, v.live, v.c - v.live, v.n - v.c]) })
    })
    const wsT = XLSX.utils.aoa_to_sheet([[`${r.title} — покрити часове по учител`], [], ['Учител', 'Ден', 'По разписание', 'Покрити', 'На живо (синхронно)', 'С материал (несинхронно)', 'Непокрити'], ...rowsT])
    wsT['!cols'] = [{ wch: 28 }, { wch: 11 }, { wch: 14 }, { wch: 10 }, { wch: 20 }, { wch: 24 }, { wch: 11 }]
    XLSX.utils.book_append_sheet(wb, wsT, 'Учители')
  }

  const ws2 = XLSX.utils.aoa_to_sheet([
    [`${r.title} — публикации`], [],
    ['Ден', 'Час', 'Предмет / дейност', 'Учител', 'Вид', 'За кого', 'Видели', 'Направили', 'Публикувано'],
    ...r.posts.map(p => [d(p.date), p.lesson, p.subject, p.author, p.live ? 'на живо' : 'материал', p.target, p.seen, p.done,
      new Date(p.at).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })]),
  ])
  ws2['!cols'] = [{ wch: 11 }, { wch: 16 }, { wch: 26 }, { wch: 24 }, { wch: 10 }, { wch: 22 }, { wch: 9 }, { wch: 10 }, { wch: 16 }]
  XLSX.utils.book_append_sheet(wb, ws2, 'Публикации')

  if (!r.lessons) {
    // без разписание: по учител и ден — часове с публикация (уникални ден+час+за кого) и от тях на живо
    const by: Record<string, Record<string, { n: Set<string>; live: Set<string> }>> = {}
    r.posts.forEach(p => {
      if (!p.lesson) return
      const t = ((by[p.author] ||= {})[p.date] ||= { n: new Set(), live: new Set() })
      const k = `${p.lesson}|${p.target}`
      t.n.add(k); if (p.live) t.live.add(k)
    })
    const tRows: (string | number)[][] = []
    Object.keys(by).sort((a, b) => a.localeCompare(b, 'bg')).forEach(name => {
      Object.keys(by[name]).sort().forEach(day => tRows.push([name, d(day), by[name][day].n.size, by[name][day].live.size, by[name][day].n.size - by[name][day].live.size]))
    })
    const ws3 = XLSX.utils.aoa_to_sheet([[`${r.title} — покрити часове по учител`], [], ['Учител', 'Ден', 'Часове', 'На живо (синхронно)', 'С материал (несинхронно)'], ...tRows])
    ws3['!cols'] = [{ wch: 28 }, { wch: 11 }, { wch: 9 }, { wch: 20 }, { wch: 24 }]
    XLSX.utils.book_append_sheet(wb, ws3, 'Учители')
  }

  XLSX.writeFile(wb, `ОРЕС ${r.title} ${d(r.from)}-${d(r.to)}.xlsx`.replace(/[\\/:*?"<>|]/g, ''))
}
