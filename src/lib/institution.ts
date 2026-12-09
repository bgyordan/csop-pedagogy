// Хората, които се подписват/съгласуват в документите (директор, ЗДУД, счетоводител).
// Досега имената бяха вписани направо в кода на ~10 места — при смяна на човек трябваше програмист.
// Сега се взимат от „Служители“ по роля/длъжност; ако няма такъв активен служител — остават досегашните.
// Зарежда се веднъж при отваряне на системата (от менюто) и генераторите на Word четат inst().

export type Institution = {
  director: string     // „Светлана Иванова“
  zdud: string         // ЗДУД
  accountant: string   // счетоводител
}

export const INSTITUTION_DEFAULTS: Institution = {
  director: 'Светлана Иванова',
  zdud: 'Силвия Кьошкерян',
  accountant: 'Радка Георгиева',
}

let current: Institution = { ...INSTITUTION_DEFAULTS }

/** Текущите имена (след зареждане — от „Служители“; дотогава — досегашните) */
export const inst = (): Institution => current

const nameOf = (p: any) => p ? `${p.first_name || ''} ${p.last_name || ''}`.trim() : ''

export async function loadInstitution(supabase: any): Promise<Institution> {
  try {
    const { data } = await supabase.from('staff_profiles')
      .select('first_name, last_name, role, position, is_active')
      .or('role.in.(director,zdud),position.ilike.%счетовод%')
      .eq('is_active', true)
    const list = data || []
    const pick = (f: (p: any) => boolean) => nameOf(list.find(f))
    current = {
      director: pick(p => p.role === 'director') || INSTITUTION_DEFAULTS.director,
      zdud: pick(p => p.role === 'zdud') || INSTITUTION_DEFAULTS.zdud,
      accountant: pick(p => /счетовод/i.test(p.position || '')) || INSTITUTION_DEFAULTS.accountant,
    }
  } catch { /* без връзка — остават досегашните имена */ }
  return current
}
