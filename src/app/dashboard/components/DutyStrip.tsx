import Link from 'next/link'
import { ShieldCheck, AlertTriangle, ArrowRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { sofiaToday } from '@/lib/today-absences'
import { mondayOf, isoOf } from '@/lib/duty-weeks'

// Дежурните тази седмица (в събота/неделя — следващата), за всички колеги; дежурният го вижда отличено.
// Дежурен, който ДНЕС отсъства: дежурството поема заместникът на часовете му → „Мария П. (вместо Петя И.)“.
// Без заместник → „Петя И. (отсъства)“, а управата и деловодството виждат предупреждение да сложат друг.
const short = (p: any) => p ? `${p.first_name} ${p.last_name}` : ''
const MANAGERS = ['admin', 'zdud', 'director', 'secretary']

// bare — без собствена рамка: ред в „Днес накратко“ на админа
export default async function DutyStrip({ staffId, role, bare = false }: { staffId: string; role?: string; bare?: boolean }) {
  const supabase = await createClient()
  const today = sofiaToday()
  const dow = new Date(today + 'T00:00').getDay()
  const weekend = dow === 0 || dow === 6
  const mon = new Date(mondayOf(today) + 'T00:00')
  if (weekend) mon.setDate(mon.getDate() + 7)
  const fri = new Date(mon); fri.setDate(fri.getDate() + 4)
  const { data, error } = await supabase.from('duty_slots')
    .select('staff_id, start_date, p:staff_profiles(first_name, last_name)')
    .gte('start_date', isoOf(mon)).lte('start_date', isoOf(fri))
  if (error) return null
  // „Всички дежурства“ — целият график за годината (за колегите само преглед)
  const allLink = (
    <Link href="/duties" className="ml-auto inline-flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-[#0f2240] whitespace-nowrap">
      Всички дежурства <ArrowRight size={12} />
    </Link>
  )
  const label = weekend ? 'Следващата седмица дежурни' : 'Тази седмица дежурни'
  // без дежурни — лентата не изчезва, а казва това (управата и деловодството — с път към графика)
  if (!data || data.length === 0) return (
    <div className={`${bare ? '' : 'rounded-2xl border border-slate-200/70 bg-white shadow-sm '}px-5 py-3 flex flex-wrap items-center gap-x-3 gap-y-1`}>
      <ShieldCheck size={15} className="text-slate-400" />
      <span className="text-sm text-slate-500">{weekend ? 'Следващата седмица' : 'Тази седмица'} няма определени дежурни.</span>
      {allLink}
    </div>
  )

  // кой от дежурните отсъства днес и кой го замества днес
  const cover: Record<string, { ids: string[]; names: string[] }> = {}
  if (!weekend) {
    const ids = data.map((d: any) => d.staff_id)
    const { data: subs } = await supabase.from('substitutions')
      .select('id, absent_staff_id, substitute_staff_id, sub:staff_profiles!substitutions_substitute_staff_id_fkey(first_name, last_name)')
      .in('absent_staff_id', ids).lte('date_from', today).gte('date_to', today)
    if (subs?.length) {
      const { data: assigns } = await supabase.from('substitution_assignments')
        .select('substitution_id, substitute_staff_id, sub:staff_profiles!substitution_assignments_substitute_staff_id_fkey(first_name, last_name)')
        .in('substitution_id', subs.map((s: any) => s.id)).lte('date_from', today).gte('date_to', today)
      subs.forEach((s: any) => {
        const many = (assigns || []).filter((a: any) => a.substitution_id === s.id)
        const c = (cover[s.absent_staff_id] ||= { ids: [], names: [] })
        if (many.length) many.forEach((a: any) => { c.ids.push(a.substitute_staff_id); c.names.push(short(a.sub)) })
        else if (s.substitute_staff_id) { c.ids.push(s.substitute_staff_id); c.names.push(short(s.sub)) }
      })
    }
  }

  const rows = data.map((d: any) => {
    const c = cover[d.staff_id]
    if (!c) return { text: short(d.p), mine: d.staff_id === staffId, away: false, uncovered: false, absentName: '' }
    if (c.names.length) return { text: `${c.names.join(', ')} (вместо ${short(d.p)})`, mine: c.ids.includes(staffId), away: false, uncovered: false, absentName: short(d.p) }
    return { text: `${short(d.p)} (отсъства)`, mine: false, away: true, uncovered: true, absentName: short(d.p) }
  })
  const mineRow = rows.find(r => r.mine)
  const uncovered = rows.filter(r => r.uncovered)
  // ако не съм дежурен сега — кога е моето следващо дежурство
  const { data: next } = mineRow ? { data: null } : await supabase.from('duty_slots')
    .select('start_date, end_date').eq('staff_id', staffId).gt('start_date', isoOf(fri)).order('start_date').limit(1).maybeSingle()
  const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`

  return (
    <div className={bare ? `px-5 py-3 ${mineRow ? 'bg-sky-50/70' : ''}` : `rounded-2xl border px-5 py-3 ${mineRow ? 'border-sky-200 bg-sky-50/70' : 'border-slate-200/70 bg-white shadow-sm'}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ShieldCheck size={15} className={mineRow ? 'text-sky-600' : 'text-slate-400'} />
        {mineRow ? (() => {
          // аз съм дежурен (или днес поемам дежурството на отсъстващ): едно изречение
          const others = rows.filter(r => r !== mineRow)
          return (
            <span className="text-sm text-sky-900">
              {mineRow.absentName
                ? `Днес си дежурен вместо ${mineRow.absentName}`
                : weekend ? 'Следващата седмица си дежурен' : 'Тази седмица си дежурен'}
              {others.length
                ? <span className="text-slate-600"> · заедно с {others.map((r, i) => <span key={i} className={r.away ? 'text-slate-400' : ''}>{i ? ', ' : ''}{r.text}</span>)}</span>
                : '.'}
            </span>
          )
        })() : (
          <span className="text-sm text-slate-600">{label}:{' '}
            {rows.map((r, i) => <span key={i} className={r.away ? 'text-slate-400' : 'text-slate-800'}>{i ? ', ' : ''}{r.text}</span>)}
          </span>
        )}
        {next && <span className="text-[12.5px] text-slate-500">· твоето следващо: {dm(next.start_date)}–{dm(next.end_date || next.start_date)}</span>}
        {allLink}
      </div>
      {MANAGERS.includes(role || '') && uncovered.length > 0 && (
        <div className="mt-2 pt-2 border-t border-amber-100 flex flex-wrap items-center gap-2 text-[13px] text-amber-800">
          <AlertTriangle size={14} className="text-amber-600" />
          <span>Дежурство без покритие днес: {uncovered.map(r => r.absentName).join(', ')} {uncovered.length > 1 ? 'отсъстват и нямат заместник' : 'отсъства и няма заместник'}.</span>
          <Link href="/duties" className="underline underline-offset-2 hover:text-amber-950">Сложи друг в Дежурства</Link>
        </div>
      )}
    </div>
  )
}
