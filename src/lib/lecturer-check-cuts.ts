// Поправки при проверката на декларациите (lecturer_check_cuts): деловодството маха часове, които не се плащат.
// Прилагат се след корекциите на колегата навсякъде, където се броят платените часове: „Отчитане“,
// декларацията (и при колегата, и при печат от деловодството), файлът за МОН. Колегата не може да ги върне.
//  • заместване: key „subId|дд.мм.гггг|паралелка“ → колко часа остават (0 = махнат)
//  • над норматив / ИФО: key „slotId|гггг-мм-дд“ → махнат
export type CheckCuts = {
  sub: Record<string, Record<string, number>>
  over: Record<string, Set<string>>
  ready: boolean
}

export async function loadCheckCuts(supabase: any, from: string, to: string, staffIds?: string[]): Promise<CheckCuts> {
  const out: CheckCuts = { sub: {}, over: {}, ready: true }
  let q = supabase.from('lecturer_check_cuts').select('staff_id, kind, key, hours').gte('day', from).lte('day', to)
  if (staffIds?.length) q = q.in('staff_id', staffIds)
  const { data, error } = await q
  if (error) { out.ready = false; return out }   // преди SQL файла — без поправки
  ;(data || []).forEach((r: any) => {
    if (r.kind === 'sub') (out.sub[r.staff_id] ||= {})[r.key] = Number(r.hours) || 0
    else (out.over[r.staff_id] ||= new Set<string>()).add(r.key)
  })
  return out
}

export const overCutKey = (slotId: string, iso: string) => `${slotId}|${iso}`

// Корекциите на колегата по над норматив / ИФО („Редакция“ в „Моите лекторски“, declaration_edits.data.removed):
// „slotId|гггг-мм-дд“ — часове, които не е взел (напр. ИФО детето не е дошло). Броят се като хартията, която е подписал:
// „Отчитане“, подробностите по дни и разпечатката от деловодството. Връща staffId → ключове с дата в [from, to].
export async function loadOverRemoved(supabase: any, from: string, to: string, staffIds?: string[]): Promise<Record<string, Set<string>>> {
  let q = supabase.from('declaration_edits').select('staff_id, data').lte('period_from', to).gte('period_to', from)
  if (staffIds?.length) q = q.in('staff_id', staffIds)
  const { data, error } = await q
  const out: Record<string, Set<string>> = {}
  if (error) return out   // преди SQL файла — без корекции
  ;(data || []).forEach((r: any) => ((r.data?.removed || []) as string[]).forEach(k => {
    const iso = String(k).split('|')[1] || ''
    if (iso >= from && iso <= to) (out[r.staff_id] ||= new Set<string>()).add(k)
  }))
  return out
}

