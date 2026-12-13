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
