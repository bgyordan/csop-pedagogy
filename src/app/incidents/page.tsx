// Дневник на случаите — тормоз и инциденти с поведение (вместо хартиената книга).
// Екипът (Координационният съвет, координиращият екип, управата) вижда и движи всички случаи.
// Класният ръководител вписва случаи и вижда своите и тези с деца от паралелката си (така пуска и базата).
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import IncidentsClient from './IncidentsClient'
import { actingFor } from '@/lib/acting'
export const dynamic = 'force-dynamic'

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ open?: string; year?: string; new?: string }> }) {
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!me) redirect('/dashboard')
  const { data: cy } = await supabase.from('academic_years').select('id, name').eq('is_current', true).single()

  const { data: council, error: rpcErr } = await supabase.rpc('incident_is_council')
  if (rpcErr) return (
    <div className="p-8 max-w-3xl mx-auto">
      <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-2xl px-4 py-3">Дневникът на случаите още не е подготвен в базата — пуснете SQL файла 2026-10-17_incidents.sql.</div>
    </div>
  )
  const isCouncil = !!council
  // класният ръководител (текущата година) също вписва случаи
  const { data: myCls } = isCouncil ? { data: [] as any[] } : await supabase.from('class_teacher_assignments').select('class_id').in('staff_id', (await actingFor(me.id)).ids).eq('academic_year_id', cy?.id)
  const isClassTeacher = (myCls || []).length > 0
  if (!isCouncil && !isClassTeacher) redirect('/dashboard')

  // година: текущата по подразбиране; „all“ — всички (дирята остава и след края на годината)
  const { data: years } = await supabase.from('academic_years').select('id, name').order('name', { ascending: false })
  const yearSel = sp.year === 'all' ? 'all' : (years || []).some((y: any) => y.id === sp.year) ? sp.year! : (cy?.id || '')
  let cq = supabase.from('incident_cases').select('*').order('occurred_on', { ascending: false })
  if (yearSel !== 'all') cq = cq.eq('academic_year_id', yearSel)
  const [{ data: casesRaw }, { data: studentsRaw }, { data: enr }, { data: staff }, { data: protocols }, { data: members }] = await Promise.all([
    cq,
    supabase.from('students').select('id, first_name, last_name').eq('status', 'active').order('first_name'),
    supabase.from('student_enrollments').select('student_id, class:classes(name)').eq('academic_year_id', cy?.id),
    supabase.from('staff_profiles').select('id, first_name, last_name'),
    isCouncil ? supabase.from('bullying_protocols').select('id, number, date').eq('academic_year_id', cy?.id).order('number', { ascending: false }) : Promise.resolve({ data: [] as any[] }),
    // съставът на съвета — за подписите в годишния доклад
    supabase.from('bullying_council_members').select('name, position, is_chair, sort').eq('academic_year_id', cy?.id).order('is_chair', { ascending: false }).order('sort').order('name'),
  ])
  // отворен от досието случай от друга година — добавяме го
  let cases = casesRaw || []
  if (sp.open && !cases.some((c: any) => c.id === sp.open)) {
    const { data: one } = await supabase.from('incident_cases').select('*').eq('id', sp.open).maybeSingle()
    if (one) cases = [one, ...cases]
  }
  const ids = cases.map((c: any) => c.id)
  // на части: при много случаи („Всички години“) един общ списък с id-та е твърде дълъг, а базата връща най-много 1000 реда наведнъж
  const loadAll = async (table: 'incident_participants' | 'incident_events') => {
    const out: any[] = []
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      for (let off = 0; ; off += 1000) {
        const { data } = await supabase.from(table).select('*').in('case_id', chunk).order('id').range(off, off + 999)
        out.push(...(data || []))
        if (!data || data.length < 1000) break
      }
    }
    return out
  }
  const [parts, events] = await Promise.all([loadAll('incident_participants'), loadAll('incident_events')])

  const clsBy: Record<string, string> = {}
  ;(enr || []).forEach((e: any) => { if (e.class?.name) clsBy[e.student_id] = `${e.class.name}` })
  const students = (studentsRaw || []).map((s: any) => ({ id: s.id, name: `${s.first_name} ${s.last_name}`, cls: clsBy[s.id] ? `паралелка ${clsBy[s.id]}` : undefined }))
  // имена и на деца, които вече не са активни, но са в стари случаи
  const missing = Array.from(new Set(parts.map((x: any) => x.student_id).filter((id: string) => id && !students.some(s => s.id === id))))
  const { data: old } = missing.length ? await supabase.from('students').select('id, first_name, last_name').in('id', missing) : { data: [] as any[] }

  return (
    <IncidentsClient
      meId={me.id} isCouncil={isCouncil} isAdmin={['admin', 'zdud', 'director'].includes(me.role)}
      yearId={cy?.id || null} yearName={cy?.name || ''}
      cases={cases as any} initialOpen={sp.open || null} initialNewStudent={sp.new || null}
      years={(years || []).map((y: any) => ({ id: y.id, name: y.name }))} yearSel={yearSel} parts={parts as any} events={events as any}
      students={students}
      studentNames={Object.fromEntries((old || []).map((s: any) => [s.id, `${s.first_name} ${s.last_name}`]))}
      staffNames={Object.fromEntries((staff || []).map((s: any) => [s.id, `${s.first_name} ${s.last_name}`]))}
      protocols={(protocols || []) as any}
      members={(members || []) as any}
    />
  )
}
