// Обикновено заместване (не „по образец“) в онлайн стаите: заместникът получава часовете на отсъстващия
// САМО за дните (и часовете) на заместването — вижда ги като свои, публикува за тях; после достъпът изчезва.
// Записите идват от „Отсъствия и замествания“ (един заместник или „няколко заместника“ по дни / по часове).
export type Cover = { absentId: string; absentName: string; from: string; to: string; periods: number[] | null }

export const coverMatch = (covers: Cover[], staffId: string | null | undefined, date: string, period?: number | null) =>
  !staffId ? null : covers.find(c => c.absentId === staffId && c.from <= date && date <= c.to && (!c.periods || period == null || c.periods.includes(period))) || null

// часовете на отсъстващия в дните на заместване → като мои (staffId = аз), с бележка „зам. …“
export function asMine<L extends { staffId?: string | null; staffName?: string; date: string; period: number }>(lessons: L[], covers: Cover[], meId: string): L[] {
  if (!covers.length) return lessons
  return lessons.map(l => {
    const c = coverMatch(covers, l.staffId, l.date, l.period)
    return c ? { ...l, staffId: meId, staffName: `заместване за ${c.absentName}` } : l
  })
}
