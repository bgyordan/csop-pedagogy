// Годишен доклад на Координационния съвет (противодействие на тормоза) — съставя се от дневника на случаите.
// Без имена на деца (докладът се представя пред ПС): повтарящите се случаи — само като брой.
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle,
  TableLayoutType, VerticalAlign, ShadingType, Footer, PageNumber,
} from 'docx'
import { saveAs } from 'file-saver'
import { CENTER_NAME } from './control'
import { analyze, ACTIONS, type Case, type Participant } from './incidents'

const F = 'Times New Roman'
const t = (text: string, o: any = {}) => new TextRun({ text, font: F, size: 24, ...o })
const P = (children: TextRun[], o: any = {}) => new Paragraph({ spacing: { after: 100, line: 300 }, ...o, children })
const H = (text: string) => P([t(text, { bold: true })], { spacing: { before: 240, after: 120 } })
const J = (text: string) => P([t(text)], { alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 567 } })
const B = { style: BorderStyle.SINGLE, size: 4, color: '000000' }
const CELLS = { top: B, bottom: B, left: B, right: B }
const footer = () => ({ default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ font: F, size: 18, children: ['стр. ', PageNumber.CURRENT, ' от ', PageNumber.TOTAL_PAGES] })] })] }) })

function cell(width: number, text: string, o: { head?: boolean; center?: boolean } = {}) {
  return new TableCell({
    borders: CELLS, width: { size: width, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
    margins: { top: 50, bottom: 50, left: 80, right: 80 },
    ...(o.head ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EEF1F6' } } : {}),
    children: [new Paragraph({ alignment: o.center ? AlignmentType.CENTER : AlignmentType.LEFT, children: [t(text, { size: 21, bold: o.head })] })],
  })
}
function table(cols: number[], head: string[], rows: string[][]) {
  return new Table({
    width: { size: cols.reduce((a, x) => a + x, 0), type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({ tableHeader: true, children: head.map((h, i) => cell(cols[i], h, { head: true, center: i > 0 })) }),
      ...rows.map(r => new TableRow({ children: r.map((v, i) => cell(cols[i], v, { center: i > 0 })) })),
    ],
  })
}
const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '—')
const dmy = (d: string) => d.split('-').reverse().join('.')

export type CouncilReportData = {
  yearName: string
  cases: Case[]
  parts: Participant[]
  members: { name: string; position?: string | null; is_chair: boolean }[]
  protocols: number              // брой заседания/протоколи на съвета за годината
  today: string
}

export async function generateCouncilAnnualReport(d: CouncilReportData, opts: { download?: boolean } = {}) {
  const a = analyze(d.cases, d.parts, {}, d.today)
  const ch: (Paragraph | Table)[] = []
  const chair = d.members.find(m => m.is_chair)

  ch.push(P([t(CENTER_NAME, { bold: true })], { alignment: AlignmentType.CENTER }))
  ch.push(P([t('ДОКЛАД', { bold: true, size: 32 })], { alignment: AlignmentType.CENTER, spacing: { before: 360, after: 60 } }))
  ch.push(P([t('за дейността на Координационния съвет за противодействие на тормоза и насилието', { bold: true })], { alignment: AlignmentType.CENTER }))
  ch.push(P([t(`през учебната ${d.yearName} година`)], { alignment: AlignmentType.CENTER, spacing: { after: 300 } }))

  // 1. Състав
  ch.push(H('1. Състав на съвета'))
  if (d.members.length) d.members.forEach(m => ch.push(P([t(`${m.is_chair ? 'Председател' : 'Член'}: ${m.name}${m.position ? ` — ${m.position}` : ''}`)], { indent: { left: 567 } })))
  else ch.push(J('Съставът не е въведен.'))
  ch.push(J(`През годината съветът е провел ${d.protocols} ${d.protocols === 1 ? 'заседание' : 'заседания'}, отразени в протоколи.`))

  // 2. Обобщение
  ch.push(H('2. Обобщени данни от дневника на случаите'))
  const closed = d.cases.filter(c => c.status === 'closed').length
  ch.push(J(`В дневника са вписани общо ${a.total} случая: ${a.bullying} — тормоз/насилие и ${a.behavior} — поведение. ` +
    `Приключени са ${closed} (${pct(closed, a.total)}), отворени остават ${a.open}` +
    (a.avgClose !== null ? `; средно един случай е приключван за ${a.avgClose} дни.` : '.') +
    ` Родителите са уведомени в ${a.parentsPct}% от случаите.`))
  ch.push(table([3600, 1900, 1900, 1900], ['Ниво / тежест', 'Тормоз', 'Поведение', 'Общо'],
    a.levels.map(l => [l.n === 1 ? 'I ниво / леко' : l.n === 2 ? 'II ниво / средно' : 'III ниво / тежко', String(l.bullying), String(l.behavior), String(l.bullying + l.behavior)])))

  // 3. По месеци
  if (a.months.length) {
    ch.push(H('3. Разпределение по месеци'))
    ch.push(table([3600, 1900, 1900, 1900], ['Месец', 'Тормоз', 'Поведение', 'Общо'],
      a.months.map(m => [m.label, String(m.bullying), String(m.behavior), String(m.bullying + m.behavior)])))
  }

  // 4. Къде и какво
  ch.push(H('4. Места и форми'))
  if (a.places.length) ch.push(table([6000, 1650, 1650], ['Място', 'Брой', 'Дял'], a.places.map(([k, n]) => [k, String(n), pct(n, a.total)])))
  if (a.forms.length) {
    ch.push(P([t('')]))
    ch.push(table([6000, 1650, 1650], ['Форма', 'Брой', 'Дял'], a.forms.map(([k, n]) => [k, String(n), pct(n, a.total)])))
  }

  // 5. Причини и реакция
  if (a.antecedents.length || a.consequences.length) {
    ch.push(H('5. Какво предхожда случаите и каква е реакцията'))
    if (a.antecedents.length) ch.push(J('Най-честите предшестващи обстоятелства: ' + a.antecedents.slice(0, 6).map(([k, n]) => `${k} (${n})`).join(', ') + '.'))
    if (a.consequences.length) ch.push(J('Най-честата непосредствена реакция: ' + a.consequences.slice(0, 6).map(([k, n]) => `${k} (${n})`).join(', ') + '.'))
  }
  const actions = ACTIONS.map(x => [x, d.cases.filter(c => (c.actions || []).includes(x)).length] as [string, number]).filter(([, n]) => n > 0)
  if (actions.length) {
    ch.push(H('6. Предприети действия'))
    ch.push(table([6000, 1650, 1650], ['Действие', 'Брой случаи', 'Дял'], actions.map(([k, n]) => [k, String(n), pct(n, a.total)])))
  }

  // 7. Повторяемост (без имена)
  ch.push(H('7. Повторяемост'))
  const rep = a.repeat.length
  ch.push(J(rep
    ? `${rep} ${rep === 1 ? 'дете участва' : 'деца участват'} в два или повече случая (без свидетелите); при тях е необходима продължаваща подкрепа и работа с родителите.` +
      (a.pairs.length ? ` Установени са ${a.pairs.length} повтарящи се двойки „извършител — пострадал“.` : '')
    : 'Няма деца с повтарящи се случаи.'))
  if (a.stale.length) ch.push(J(`Към ${dmy(d.today)} г. ${a.stale.length} ${a.stale.length === 1 ? 'случай е отворен' : 'случая са отворени'} повече от 14 дни и следва да бъдат приключени.`))

  // 8. Изводи — за попълване
  ch.push(H('8. Изводи и предложения за следващата учебна година'))
  for (let i = 0; i < 5; i++) ch.push(P([t('......................................................................................................................................')]))

  ch.push(P([t(`Дата: ${dmy(d.today)} г.`)], { spacing: { before: 480 } }))
  ch.push(P([t(`Председател на Координационния съвет: ................................${chair ? ` / ${chair.name} /` : ''}`)], { spacing: { before: 240 } }))

  const doc = new Document({ sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1300, right: 1000 } } }, footers: footer(), children: ch }] })
  const blob = await Packer.toBlob(doc)
  const file = `Доклад_Координационен_съвет_${d.yearName.replace(/\//g, '-')}.docx`
  if (opts.download !== false) saveAs(blob, file)
  return { blob, file }
}
