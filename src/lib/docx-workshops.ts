// „Работилници за родители“ — Word файловете:
//  • декларация + отчет-протокол на водещия за месеца (1:1 с хартиената бланка);
//  • заповед за изплащане за месеца (проверените декларации).
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle, ShadingType, VerticalAlign, TabStopType } from 'docx'
import { saveAs } from 'file-saver'
import { header } from './docx-substitution'
import { workshopHours, hoursText, eurText, sumOf, dmy, type Workshop } from './parent-workshops'

const F = 'Times New Roman'
const t = (text: string, o: any = {}) => new TextRun({ text, font: F, size: 24, ...o })
const P = (children: TextRun[], o: any = {}) => new Paragraph({ children, ...o })
const B = { style: BorderStyle.SINGLE, size: 4, color: '000000' }
const CELLS = { top: B, bottom: B, left: B, right: B }
const cell = (text: string, o: { bold?: boolean; align?: 'l' | 'c'; shade?: boolean; size?: number } = {}) => new TableCell({
  borders: CELLS, verticalAlign: VerticalAlign.CENTER,
  ...(o.shade ? { shading: { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' } } : {}),
  margins: { top: 40, bottom: 40, left: 80, right: 80 },
  children: text.split('\n').map(line => new Paragraph({ alignment: o.align === 'l' ? AlignmentType.LEFT : AlignmentType.CENTER, children: [t(line, { bold: o.bold, size: o.size || 22 })] })),
})

export type WorkshopDeclData = {
  name: string
  position: string
  monthLabel: string        // „ноември 2026“
  orderRef: string          // „Заповед № 012/20.09.2026г.“ или „Заповед № …………“
  rate: number
  items: Workshop[]
}

/** Декларацията и отчет-протоколът — една страница */
export function declChildren(d: WorkshopDeclData): any[] {
  const out: any[] = []
  header().forEach(p => out.push(p))
  const items = [...d.items].sort((a, b) => (a.date + a.timeFrom).localeCompare(b.date + b.timeFrom))
  const total = Math.round(items.reduce((a, w) => a + workshopHours(w.timeFrom, w.timeTo), 0) * 100) / 100
  const ref = d.orderRef.replace(/^Заповед\s*/, '')

  out.push(P([t('ДЕКЛАРАЦИЯ', { bold: true, size: 26 })], { alignment: AlignmentType.CENTER, spacing: { before: 120, after: 200 } }))
  out.push(P([t('Долуподписаният/ата: '), t(d.name, { bold: true })], { spacing: { after: 60 } }))
  out.push(P([t('Длъжност: '), t(d.position || '…………………………'), t(' в ЦСОП – гр. Варна')], { spacing: { after: 60 } }))
  out.push(P([t('ДЕКЛАРИРАМ, ЧЕ:')], { spacing: { after: 60 } }))
  const pts = [
    'Изпълнявам дейности по провеждане на групова работа с родители в рамките на инициативата „Работилници за родители“.',
    `Възнаграждението се изплаща въз основа на Заповед ${ref} на Директора на ЦСОП – гр. Варна, след представяне на настоящата декларация и отчет за проведените часове.`,
    'Запознат/а съм с условията за финансиране и приемам определеното възнаграждение.',
  ]
  pts.forEach((x, i) => out.push(P([t(`${i + 1}. ${x}`)], { alignment: AlignmentType.JUSTIFIED, indent: { left: 360, hanging: 360 }, spacing: { after: 40 } })))
  out.push(P([t('Известна ми е наказателната отговорност по чл. 313 от Наказателния кодекс за деклариране на неверни данни.', { italics: true })], { alignment: AlignmentType.JUSTIFIED, spacing: { before: 60, after: 120 } }))
  out.push(P([t('Дата: ……………………')], { spacing: { after: 60 } }))
  out.push(P([t('ДЕКЛАРАТОР: ……………………')], { spacing: { after: 60 } }))
  out.push(P([t(`гр. Варна (${d.name})`)], { spacing: { after: 240 } }))

  out.push(P([t('ОТЧЕТ-ПРОТОКОЛ', { bold: true, size: 26 })], { alignment: AlignmentType.CENTER, spacing: { after: 120 } }))
  out.push(P([t('за проведени часове в „Работилници за родители“')], { spacing: { after: 60 } }))
  out.push(P([t('От специалист: '), t(d.name, { bold: true })], { spacing: { after: 60 } }))
  out.push(P([t('Месец/Период: '), t(`${d.monthLabel} г.`, { bold: true })], { spacing: { after: 120 } }))

  const rows: TableRow[] = [new TableRow({ tableHeader: true, children: [
    cell('№', { bold: true, shade: true }), cell('Дата/час (от-до)', { bold: true, shade: true }), cell('Тема на работилницата', { bold: true, shade: true }),
    cell('Продължителност\n(астр. ч.)', { bold: true, shade: true, size: 19 }), cell('Брой\nприсъстващи\nродители', { bold: true, shade: true, size: 20 }),
  ] })]
  items.forEach((w, i) => rows.push(new TableRow({ children: [
    cell(String(i + 1)), cell(`${dmy(w.date)}\n${w.timeFrom} – ${w.timeTo}`), cell(w.topic, { align: 'l' }),
    cell(hoursText(workshopHours(w.timeFrom, w.timeTo))), cell(String(w.parents || '')),
  ] })))
  // бланката има поне 4 реда
  for (let i = items.length; i < 4; i++) rows.push(new TableRow({ children: [cell(String(i + 1)), cell(''), cell(''), cell(''), cell('')] }))
  out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: [450, 1800, 3350, 2150, 1750], rows }))

  out.push(P([t('Общо отработени часове за периода: ', { bold: true }), t(`${hoursText(total)} астр. часа × ${eurText(d.rate)} евро`)], { spacing: { before: 200, after: 60 } }))
  out.push(P([t('Сума за изплащане: ', { bold: true }), t(`${eurText(sumOf(total, d.rate))} евро.`)], { spacing: { after: 280 } }))
  out.push(P([t('ИЗГОТВИЛ: ', { bold: true }), t('……………………………')], { spacing: { after: 0 } }))
  out.push(P([t('(подпис на специалиста)', { italics: true, size: 20 })], { spacing: { after: 240 } }))
  out.push(P([t('УТВЪРДИЛ (Директор): ', { bold: true }), t('……………………………')], { spacing: { after: 0 } }))
  out.push(P([t('(подпис и печат)', { italics: true, size: 20 })]))
  return out
}

const PAGE = { margin: { top: 720, bottom: 720, left: 1134, right: 850 } }

/** Една или няколко декларации (всяка на своя страница) в един файл */
export async function generateWorkshopDeclarations(list: WorkshopDeclData[], fileTag = '') {
  if (!list.length) return
  const doc = new Document({
    styles: { default: { document: { run: { font: F, size: 24 } } } },
    sections: list.map(d => ({ properties: { page: PAGE }, children: declChildren(d) })),
  })
  const blob = await Packer.toBlob(doc)
  const who = list.length === 1 ? list[0].name.replace(/\s+/g, '_') : 'всички'
  saveAs(blob, `декларация_работилници_${who}_${list[0].monthLabel.replace(/\s+/g, '_')}${fileTag}.docx`)
}

export type WorkshopPaymentData = {
  monthLabel: string
  orgOrderRef: string        // заповедта за организиране („Заповед № 012/20.09.2026г.“)
  rate: number
  director: string
  accountant: string
  rows: { name: string; position: string; hours: number }[]
}

/** Заповед за изплащане на възнагражденията за месеца */
export async function generateWorkshopPaymentOrder(d: WorkshopPaymentData) {
  const doc = new Document({ styles: { default: { document: { run: { font: F, size: 24 } } } }, sections: [{ properties: { page: PAGE }, children: paymentChildren(d) }] })
  const blob = await Packer.toBlob(doc)
  saveAs(blob, `заповед_изплащане_работилници_${d.monthLabel.replace(/\s+/g, '_')}.docx`)
}

export function paymentChildren(d: WorkshopPaymentData): any[] {
  const out: any[] = []
  header().forEach(p => out.push(p))
  out.push(P([t('ЗАПОВЕД', { bold: true, size: 30 })], { alignment: AlignmentType.CENTER, spacing: { before: 120, after: 40 } }))
  out.push(P([t('№ ............ / ............ г.')], { alignment: AlignmentType.CENTER, spacing: { after: 200 } }))
  const ref = d.orgOrderRef.replace(/^Заповед\s*/, '')
  out.push(P([
    t('На основание чл. 259, ал. 1 от Закона за предучилищното и училищното образование, във връзка с '),
    t(`Заповед ${ref}`), t(' за организиране на „Работилници за родители“, Вътрешните правила за работната заплата и подадените декларации и отчет-протоколи за проведените работилници през '),
    t(`${d.monthLabel} г.`, { bold: true }), t(','),
  ], { alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 567 }, spacing: { after: 160, line: 300 } }))
  out.push(P([t('НАРЕЖДАМ:', { bold: true })], { alignment: AlignmentType.CENTER, spacing: { after: 160 } }))
  out.push(P([t(`1. Да се изплати възнаграждение за реално проведените „Работилници за родители“ през ${d.monthLabel} г. в размер на ${eurText(d.rate)} € за един астрономически час, както следва:`)],
    { alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 567 }, spacing: { after: 100, line: 300 } }))

  const rows: TableRow[] = [new TableRow({ tableHeader: true, children: [
    cell('№', { bold: true, shade: true }), cell('Име и фамилия', { bold: true, shade: true }), cell('Длъжност', { bold: true, shade: true }),
    cell('Астр. часове', { bold: true, shade: true }), cell('Сума, €', { bold: true, shade: true }),
  ] })]
  let tH = 0, tS = 0
  d.rows.forEach((r, i) => {
    const s = sumOf(r.hours, d.rate)
    tH += r.hours; tS += s
    rows.push(new TableRow({ children: [cell(String(i + 1)), cell(r.name, { align: 'l' }), cell(r.position, { align: 'l' }), cell(hoursText(r.hours)), cell(eurText(s))] }))
  })
  rows.push(new TableRow({ children: [cell(''), cell('Общо', { bold: true, align: 'l' }), cell(''), cell(hoursText(Math.round(tH * 100) / 100), { bold: true }), cell(eurText(Math.round(tS * 100) / 100), { bold: true })] }))
  out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: [500, 3300, 2600, 1400, 1400], rows }))

  const pt = (n: number, x: string) => out.push(P([t(`${n}. ${x}`)], { alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 567 }, spacing: { before: 100, after: 60, line: 300 } }))
  pt(2, 'Сумите да се изплатят по банков път с работната заплата, като се начислят дължимите осигурителни вноски.')
  pt(3, `Изпълнението на заповедта възлагам на ${d.accountant} – счетоводител.`)
  pt(4, 'Контрол по изпълнението на заповедта ще упражнявам лично.')
  out.push(P([t('Заповедта да се доведе до знанието на заинтересованите лица за сведение и изпълнение срещу подпис.')], { alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 567 }, spacing: { before: 60, after: 400 } }))

  out.push(P([t('ДИРЕКТОР:', { bold: true }), t('\t.................................')], { tabStops: [{ type: TabStopType.LEFT, position: 5200 }] }))
  out.push(P([t(`\t/ ${d.director} /`, { size: 22 })], { tabStops: [{ type: TabStopType.LEFT, position: 5200 }], spacing: { after: 360 } }))
  out.push(P([t('Запознат: ', { bold: true, size: 22 }), t(`${d.accountant} – счетоводител     ..............................`, { size: 22 })]))
  return out
}
