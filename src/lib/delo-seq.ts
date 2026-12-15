// Деловодна поредност: деловодната година е 15.09–14.09, номерът = най-големият seq за периода + 1.
// (Същата логика като в „Нова заповед“ / „Нов входящ“ — тук е обща, за да няма разминаване.)

export function deloYearBounds(ref: Date): { start: string; end: string } {
  const y = ref.getFullYear(), m = ref.getMonth() + 1, d = ref.getDate()
  const startYear = (m > 9 || (m === 9 && d >= 15)) ? y : y - 1
  const iso = (yy: number, mm: number, dd: number) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  return { start: iso(startYear, 9, 15), end: iso(startYear + 1, 9, 14) }
}

export async function nextOrderSeq(supabase: any, dateIso: string): Promise<number> {
  const { start, end } = deloYearBounds(new Date(dateIso))
  const { data } = await supabase.from('orders')
    .select('seq').gte('date', start).lte('date', end)
    .order('seq', { ascending: false, nullsFirst: false }).limit(1)
  const maxSeq = data && data[0] && typeof data[0].seq === 'number' ? data[0].seq : 0
  return maxSeq + 1
}

// Договори: „ДГ-NNN/ГГГГ“ — най-големият NNN за годината + 1 (не „брой + 1“, който се повтаря след изтриване)
export async function nextContractNumber(supabase: any, year: number): Promise<string> {
  const { data } = await supabase.from('contracts').select('number').like('number', `%/${year}`)
  let max = 0
  for (const r of data || []) {
    const m = String(r.number || '').match(/(\d+)\s*\/\s*\d{4}$/)
    if (m) max = Math.max(max, parseInt(m[1], 10))
  }
  return `ДГ-${String(max + 1).padStart(3, '0')}/${year}`
}

export const orderNumberText = (seq: number, dateIso: string) =>
  `${String(seq).padStart(3, '0')}/${dateIso.split('-').reverse().join('.')}г.`

// Записва документ с пореден номер и пази от ДВОЕН номер: ако двама души запишат в един и същи миг,
// и двамата биха взели „най-големия + 1“. След записа се проверява дали номерът е само наш; ако не е —
// единият (с по-голямото id — и двете страни стигат до един и същ извод) взима следващия номер.
// Работи и от браузъра (клиентския supabase), и от сървъра.
type NumberedTable = 'orders' | 'correspondence'

async function nextSeqFor(supabase: any, table: NumberedTable, dateIso: string, direction?: string): Promise<number> {
  if (table === 'orders') return nextOrderSeq(supabase, dateIso)
  const { start, end } = deloYearBounds(new Date(dateIso))
  const { data } = await supabase.from('correspondence')
    .select('seq').eq('direction', direction).gte('date', start).lte('date', end)
    .order('seq', { ascending: false, nullsFirst: false }).limit(1)
  const maxSeq = data && data[0] && typeof data[0].seq === 'number' ? data[0].seq : 0
  return maxSeq + 1
}

async function insertNumbered(
  supabase: any, table: NumberedTable, dateIso: string, row: Record<string, unknown>, direction?: string,
): Promise<{ id: string; seq: number; number: string } | { error: string }> {
  const { start, end } = deloYearBounds(new Date(dateIso))
  let seq = await nextSeqFor(supabase, table, dateIso, direction)
  const extra = table === 'correspondence' ? { direction } : {}
  const { data: created, error } = await supabase.from(table)
    .insert({ ...row, ...extra, date: dateIso, seq, number: orderNumberText(seq, dateIso) }).select('id, seq, number').single()
  if (error || !created) return { error: error?.message || 'Записът не беше направен' }
  // базата (2026-12-15_delo_povtoren_nomer.sql) сама дава следващия свободен номер при сблъсък — взимаме нейния
  if (typeof created.seq === 'number' && created.seq !== seq) return { id: created.id, seq: created.seq, number: created.number }
  for (let i = 0; i < 5; i++) {
    let q = supabase.from(table).select('id').eq('seq', seq).gte('date', start).lte('date', end)
    if (table === 'correspondence') q = q.eq('direction', direction)
    const { data: same } = await q.order('id').limit(2)
    if (!same || same.length < 2 || same[0].id === created.id) break
    seq = await nextSeqFor(supabase, table, dateIso, direction)
    const { error: uErr } = await supabase.from(table).update({ seq, number: orderNumberText(seq, dateIso) }).eq('id', created.id)
    if (uErr) return { error: uErr.message }
  }
  return { id: created.id, seq, number: orderNumberText(seq, dateIso) }
}

export function insertNumberedOrder(supabase: any, dateIso: string, row: Record<string, unknown>) {
  return insertNumbered(supabase, 'orders', dateIso, row)
}

/** Входящ/изходящ документ с пореден номер за посоката (incoming / outgoing / …) */
export function insertNumberedCorrespondence(supabase: any, dateIso: string, direction: string, row: Record<string, unknown>) {
  return insertNumbered(supabase, 'correspondence', dateIso, row, direction)
}
