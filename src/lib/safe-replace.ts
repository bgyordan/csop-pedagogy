// Подменя редовете на таблица „всичко или нищо“: пази копие, трие, вписва новите;
// ако новите не се запишат — връща старите. Така грешка при записа не изтрива данни.
// match: условията (по равенство), които определят кои редове се подменят.
export async function replaceRows(
  supabase: any, table: string, match: Record<string, unknown>, rows: Record<string, unknown>[],
): Promise<string | null> {
  const where = (q: any) => Object.entries(match).reduce((acc, [k, v]) => acc.eq(k, v), q)
  const { data: backup, error: bErr } = await where(supabase.from(table).select('*'))
  if (bErr) return bErr.message
  const { error: dErr } = await where(supabase.from(table).delete())
  if (dErr) return 'Старите записи не се изтриха: ' + dErr.message
  if (rows.length === 0) return null
  const { error } = await supabase.from(table).insert(rows)
  if (!error) return null
  if (backup && backup.length) await supabase.from(table).insert(backup)
  return error.message
}
