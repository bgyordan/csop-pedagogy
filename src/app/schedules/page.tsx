import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { CalendarClock, BookOpen, GraduationCap, HeartPulse, Home, ArrowRight, Check, AlertTriangle, CircleSlash } from 'lucide-react'
import { getFullName } from '@/lib/utils'
import { ROLE_LABELS } from '@/types'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { STAFF_NORM_YEAR } from '@/lib/curriculum'
export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'classes', label: 'Паралелки', icon: BookOpen },
  { id: 'teachers', label: 'Класни/учители', icon: GraduationCap },
  { id: 'therapists', label: 'Терапевти', icon: HeartPulse },
  { id: 'ifo', label: 'Ученици ИФО', icon: Home },
]

export default async function SchedulesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; f?: string }>
}) {
  const params = await searchParams
  const tab = TABS.some(t => t.id === params.tab) ? params.tab! : 'classes'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: profile } = await supabase
    .from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!profile || !['admin', 'zdud', 'director'].includes(profile.role)) redirect('/dashboard')
  const { data: currentYear } = await supabase
    .from('academic_years').select('id, name').eq('is_current', true).single()
  // текущ срок: II срок от 3 февруари до лятото
  const now = new Date(); const md = (now.getMonth() + 1) * 100 + now.getDate()
  const term = md >= 203 && md < 901 ? 2 : 1
  const NORM = 21
  const filter = ['none', 'under', 'ok'].includes(params.f || '') ? params.f! : 'all'

  // ── Паралелки ──
  let classes: any[] = []
  if (tab === 'classes') {
    const { data: cls } = await supabase
      .from('classes').select('id, name').eq('academic_year_id', currentYear?.id).order('name')
    const { data: enr } = await supabase
      .from('student_enrollments').select('class_id, student:students(status)')
      .eq('academic_year_id', currentYear?.id)
    const { data: cta } = await supabase
      .from('class_teacher_assignments')
      .select('class_id, staff:staff_profiles(first_name, last_name, is_active)')
      .eq('academic_year_id', currentYear?.id)
    const countByClass = new Map<string, number>()
    ;(enr || []).forEach((e: any) => { if (e.student?.status === 'active') countByClass.set(e.class_id, (countByClass.get(e.class_id) || 0) + 1) })
    const teachersByClass = new Map<string, string[]>()
    ;(cta || []).forEach((a: any) => {
      if (!teachersByClass.has(a.class_id)) teachersByClass.set(a.class_id, [])
      if (a.staff && a.staff.is_active !== false) teachersByClass.get(a.class_id)!.push(getFullName(a.staff))
    })
    classes = (cls || []).map(c => ({
      id: c.id, name: c.name, count: countByClass.get(c.id) || 0, teachers: teachersByClass.get(c.id) || [],
    }))
  }

  // ── Класни/учители ──
  let teachers: any[] = []
  if (tab === 'teachers') {
    // Всички учители (класни + без паралелка), дори с празно разписание
    const { data: roleTeachers } = await supabase
      .from('staff_profiles')
      .select('id, first_name, last_name, role')
      .in('role', ['class_teacher', 'teacher'])
      .eq('is_active', true)
    // + всички с часове в паралелки по учебния план (напр. директор, ЗДУД с преподавателска заетост)
    const { data: planStaff } = await fetchAll(() => supabase.from('curriculum_lines').select('staff_id, hours_t1, hours_t2')
      .eq('academic_year_id', currentYear?.id).not('staff_id', 'is', null).not('class_id', 'is', null).order('id'))
    const known = new Set((roleTeachers || []).map((t: any) => t.id))
    const extraIds = Array.from(new Set((planStaff || []).map((r: any) => r.staff_id))).filter(id => !known.has(id))
    const { data: extra } = extraIds.length
      ? await supabase.from('staff_profiles').select('id, first_name, last_name, role').in('id', extraIds).eq('is_active', true)
        .not('role', 'in', '(psychologist,speech_therapist,rehabilitator,educator)')
      : { data: [] as any[] }
    const allTeachers = [...(roleTeachers || []), ...(extra || [])]
    const map: Record<string, { id: string; name: string; classes: Set<string>; ifo1: number; role: string }> = {}
    ;(allTeachers || []).forEach((t: any) => {
      map[t.id] = { id: t.id, name: getFullName(t), classes: new Set(), ifo1: 0, role: t.role || '' }
    })
    // часове седмично по учебния план за срока — за управата (годишна норма: 144 / 72, не 21 седмично)
    const planWeek: Record<string, number> = {}
    ;(planStaff || []).forEach((r: any) => { planWeek[r.staff_id] = (planWeek[r.staff_id] || 0) + Number((term === 2 ? r.hours_t2 : r.hours_t1) || 0) })
    // паралелки на които е класен
    const { data: cta } = await supabase
      .from('class_teacher_assignments')
      .select('staff_id, class:classes(name)')
      .eq('academic_year_id', currentYear?.id)
    ;(cta || []).forEach((a: any) => {
      if (map[a.staff_id] && a.class?.name) map[a.staff_id].classes.add(a.class.name)
    })
    // паралелки от разписанието (вкл. гостуващи)
    const { data: slotStaff } = await fetchAll(() => supabase
      .from('schedule_slots')
      .select('id, staff_id, schedule:class_schedules!inner(academic_year_id, class:classes(name))')
      .not('staff_id', 'is', null)
      .eq('schedule.academic_year_id', currentYear?.id)   // само текущата година (досега — всички, после филтър)
      .order('id'))
    ;(slotStaff || []).forEach((sl: any) => {
      if (sl.schedule?.academic_year_id !== currentYear?.id) return
      if (map[sl.staff_id] && sl.schedule?.class?.name) map[sl.staff_id].classes.add(sl.schedule.class.name)
    })
    // ИФО часове (текущия срок)
    const { data: ifoT } = await supabase
      .from('teacher_ifo_slots')
      .select('teacher_id, term, day, period, subject:subjects(name, allows_pullout)')
      .eq('academic_year_id', currentYear?.id)
    ;(ifoT || []).forEach((s: any) => {
      if (map[s.teacher_id] && s.term === term) map[s.teacher_id].ifo1++
    })
    // Норма: обикновен час = 1, час с „позволява вземане“ (терапии) = 0,7, „Час на класа“ винаги 1
    // (същото като брояча в „Моето разписание“). Един час в една клетка ден·час се брои веднъж.
    const weightOf = (sub: any) => (!sub?.allows_pullout ? 1 : String(sub.name || '').toLowerCase().includes('час на класа') ? 1 : 0.7)
    const cells: Record<string, Record<string, number>> = {}
    const put = (staffId: string, day: number, period: number, sub: any) => {
      if (!map[staffId]) return
      const k = `${day}-${period}`; (cells[staffId] ||= {})[k] = Math.max(cells[staffId][k] || 0, weightOf(sub))
    }
    const { data: normSlots } = await fetchAll(() => supabase
      .from('schedule_slots')
      .select('id, staff_id, day, period, subject:subjects(name, allows_pullout), schedule:class_schedules!inner(academic_year_id, term)')
      .not('staff_id', 'is', null)
      .eq('schedule.academic_year_id', currentYear?.id).eq('schedule.term', term)
      .order('id'))
    ;(normSlots || []).forEach((sl: any) => {
      if (sl.schedule?.academic_year_id === currentYear?.id && sl.schedule?.term === term) put(sl.staff_id, sl.day, sl.period, sl.subject)
    })
    ;(ifoT || []).forEach((sl: any) => { if (sl.term === term) put(sl.teacher_id, sl.day, sl.period, sl.subject) })
    teachers = Object.values(map).map(t => {
      const hours = Math.round(Object.values(cells[t.id] || {}).reduce((a, b) => a + b, 0) * 10) / 10
      // годишна норма (админ/ЗДАСД, ЗДУД, директор): пълно, когато са наредени часовете по учебния план
      const yearly = !!STAFF_NORM_YEAR[t.role]
      const placed = Object.keys(cells[t.id] || {}).length
      const status = hours === 0 ? 'none'
        : yearly ? (placed >= Math.floor((planWeek[t.id] || 0) + 1e-6) ? 'ok' : 'under')
        : hours < NORM ? 'under' : 'ok'
      return { id: t.id, name: t.name, classes: [...t.classes], ifoHours: t.ifo1, hours, status }
    }).sort((a, b) => a.name.localeCompare(b.name, 'bg'))
  }
  // ── Терапевти ──
  let therapists: any[] = []
  if (tab === 'therapists') {
    const { data: staff } = await supabase
      .from('staff_profiles').select('id, first_name, last_name, role, therapy_role, is_active')
      .or('role.in.(psychologist,speech_therapist,rehabilitator),therapy_role.in.(psychologist,speech_therapist,rehabilitator)').order('first_name')
    // с втора, терапевтична роля (напр. ЗДУД + логопед) — по нея
    const TH = ['psychologist', 'speech_therapist', 'rehabilitator']
    const activeStaff = (staff || []).filter((s: any) => s.is_active !== false)
      .map((s: any) => TH.includes(s.role) ? s : { ...s, role: s.therapy_role })
    const { data: allStud } = await supabase
      .from('students').select('therapist_psychologist_id, therapist_speech_id, therapist_rehab_id, therapist_rehab2_id, status').eq('status', 'active')
    const roleField: Record<string, string> = { psychologist: 'therapist_psychologist_id', speech_therapist: 'therapist_speech_id', rehabilitator: 'therapist_rehab_id' }
    const { data: scheds } = await supabase
      .from('therapist_schedules').select('id, staff_id, term').eq('academic_year_id', currentYear?.id).eq('term', 1)
    const schedByStaff: Record<string, string> = {}
    ;(scheds || []).forEach((s: any) => { schedByStaff[s.staff_id] = s.id })
    const schedIds = (scheds || []).map((s: any) => s.id)
    const { data: slotCounts } = schedIds.length > 0
      ? await supabase.from('therapist_slots').select('schedule_id').in('schedule_id', schedIds)
      : { data: [] }
    const countBySched: Record<string, number> = {}
    ;(slotCounts || []).forEach((s: any) => { countBySched[s.schedule_id] = (countBySched[s.schedule_id] || 0) + 1 })
    // „по образец“ днес: назначеният води графика на титуляря
    const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date())
    const { data: obr } = await supabase.from('substitutions').select('absent_staff_id, substitute_staff_id, absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name)')
      .eq('cover_type', 'contract').lte('date_from', todayIso).gte('date_to', todayIso).not('substitute_staff_id', 'is', null)
    const obrOf: Record<string, string> = {}, obrAway = new Set<string>()
    ;(obr || []).forEach((x: any) => { obrOf[x.substitute_staff_id] = x.absent ? `${x.absent.first_name} ${x.absent.last_name}` : ''; obrAway.add(x.absent_staff_id) })
    therapists = activeStaff.map((t: any) => {
      const field = roleField[t.role]
      const kids = (allStud || []).filter((s: any) =>
        s[field] === t.id || (field === 'therapist_rehab_id' && s.therapist_rehab2_id === t.id)).length
      const schedId = schedByStaff[t.id]
      const hours = schedId ? (countBySched[schedId] || 0) : 0
      return { id: t.id, name: getFullName(t), role: t.role, kids, hours, obrazec: obrOf[t.id] || null, away: obrAway.has(t.id) }
    }).sort((a: any, b: any) => a.name.localeCompare(b.name, 'bg'))
  }

  // ── Ученици ИФО ──
  let ifoStudents: any[] = []
  if (tab === 'ifo') {
    const { data: ifoEnr } = await supabase
      .from('student_enrollments')
      .select('student_id, class:classes(name), student:students(id, first_name, middle_name, last_name, status)')
      .eq('academic_year_id', currentYear?.id).eq('education_form', 'ifo')
    const activeIfo = (ifoEnr || []).filter((e: any) => e.student?.status === 'active')
    const ids = activeIfo.map((e: any) => e.student_id)
    const { data: slots } = ids.length > 0
      ? await supabase.from('teacher_ifo_slots')
          .select('student_id, term, teacher:staff_profiles(first_name, last_name)')
          .in('student_id', ids).eq('academic_year_id', currentYear?.id)
      : { data: [] }
    const bySt: Record<string, { count1: number; teachers: Set<string> }> = {}
    ;(slots || []).forEach((s: any) => {
      if (!bySt[s.student_id]) bySt[s.student_id] = { count1: 0, teachers: new Set() }
      if (s.term === 1) bySt[s.student_id].count1++
      if (s.teacher) bySt[s.student_id].teachers.add(`${s.teacher.first_name} ${s.teacher.last_name}`)
    })
    ifoStudents = activeIfo.map((e: any) => {
      const info = bySt[e.student_id] || { count1: 0, teachers: new Set() }
      return { id: e.student_id, name: getFullName(e.student), className: e.class?.name || '', count1: info.count1, teachers: [...info.teachers] }
    }).sort((a: any, b: any) => a.name.localeCompare(b.name, 'bg'))
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto">
      <div className="mb-6 flex items-center gap-3">
        <div className="p-2.5 rounded-xl" style={{ backgroundColor: '#0f2240' }}>
          <CalendarClock size={20} className="text-white" />
        </div>
        <div>
          <h1 className="text-xl md:text-2xl font-semibold text-slate-800">Разписания</h1>
          <p className="text-slate-500 text-sm mt-0.5">{currentYear?.name}</p>
        </div>
      </div>

      {/* Табове */}
      <div className="flex flex-wrap gap-1 p-1 bg-white border border-slate-200 rounded-xl mb-6 w-fit">
        {TABS.map(t => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <Link key={t.id} href={`/schedules?tab=${t.id}`}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                active ? 'text-white' : 'text-slate-600 hover:bg-slate-50'}`}
              style={active ? { backgroundColor: '#0f2240' } : {}}>
              <Icon size={15} /> {t.label}
            </Link>
          )
        })}
      </div>

      {/* ── Паралелки ── */}
      {tab === 'classes' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-semibold [&>th]:text-slate-500 [&>th]:text-xs [&>th]:uppercase [&>th]:tracking-wider">
                <th>Паралелка</th><th>Класен ръководител</th><th className="text-center">Ученици</th><th className="text-right">Разписание</th>
              </tr>
            </thead>
            <tbody className="[&>tr]:border-b [&>tr]:border-slate-100 [&>tr:last-child]:border-0 [&>tr>td]:border-r [&>tr>td]:border-slate-100 [&>tr>td:last-child]:border-0">
              {classes.map((c, i) => (
                <tr key={c.id} className={`hover:bg-blue-50/40 transition-colors ${i % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}`}>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{c.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{c.teachers.length > 0 ? c.teachers.join(', ') : <span className="text-slate-300">—</span>}</td>
                  <td className="px-4 py-2.5 text-center text-slate-500">{c.count}</td>
                  <td className="px-4 py-2.5 text-right">
                    {/служебна/i.test(c.name)
                      ? <span className="text-xs text-slate-400" title="Служебната паралелка може да е празна — разписание не ѝ трябва">не е нужно</span>
                      : <Link href={`/classes/${c.id}/schedule-view`} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800">Отвори <ArrowRight size={13} /></Link>}
                  </td>
                </tr>
              ))}
              {classes.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-400">Няма паралелки</td></tr>}
            </tbody>
          </table></div>
        </div>
      )}

      {/* ── Класни/учители ── */}
      {tab === 'teachers' && (() => {
        const cnt = { none: teachers.filter(t => t.status === 'none').length, under: teachers.filter(t => t.status === 'under').length, ok: teachers.filter(t => t.status === 'ok').length }
        const shown = filter === 'all' ? teachers : teachers.filter(t => t.status === filter)
        const fmt = (x: number) => x.toLocaleString('bg-BG', { maximumFractionDigits: 1 })
        const CHIPS = [
          { id: 'all', label: 'Всички', n: teachers.length, cls: 'border-slate-200 text-slate-600', on: 'bg-[#0f2240] text-white border-transparent' },
          { id: 'none', label: 'Без разписание', n: cnt.none, cls: 'border-rose-200 text-rose-700 bg-rose-50', on: 'bg-rose-600 text-white border-transparent' },
          { id: 'under', label: `Под ${NORM} часа`, n: cnt.under, cls: 'border-amber-200 text-amber-800 bg-amber-50', on: 'bg-amber-500 text-white border-transparent' },
          { id: 'ok', label: 'С пълна норма', n: cnt.ok, cls: 'border-emerald-200 text-emerald-700 bg-emerald-50', on: 'bg-emerald-600 text-white border-transparent' },
        ]
        return (<>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {CHIPS.map(c => (
              <Link key={c.id} href={`/schedules?tab=teachers${c.id === 'all' ? '' : `&f=${c.id}`}`}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[13px] font-medium transition ${filter === c.id ? c.on : c.cls + ' hover:shadow-sm'}`}>
                {c.label} <span className="tabular-nums opacity-80">{c.n}</span>
              </Link>
            ))}
            <span className="text-xs text-slate-400 ml-auto">{term === 1 ? 'I' : 'II'} срок · терапии и „вземане“ се броят 0,7</span>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-semibold [&>th]:text-slate-500 [&>th]:text-xs [&>th]:uppercase [&>th]:tracking-wider">
                  <th>Учител</th><th>Паралелка(и)</th><th className="text-center">Часове / {NORM}</th><th className="text-center">ИФО</th><th className="text-right">Разписание</th>
                </tr>
              </thead>
              <tbody className="[&>tr]:border-b [&>tr]:border-slate-100 [&>tr:last-child]:border-0 [&>tr>td]:border-r [&>tr>td]:border-slate-100 [&>tr>td:last-child]:border-0">
                {shown.map((t, i) => (
                  <tr key={t.id} className={`hover:bg-blue-50/40 transition-colors ${t.status === 'none' ? 'bg-rose-50/40' : t.status === 'under' ? 'bg-amber-50/40' : i % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}`}>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{t.name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{t.classes.length > 0 ? t.classes.join(', ') : <span className="text-slate-300">без клас</span>}</td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      {t.status === 'none'
                        ? <span className="inline-flex items-center gap-1 text-rose-600 text-xs font-semibold"><CircleSlash size={13} /> няма</span>
                        : t.status === 'under'
                          ? <span className="inline-flex items-center gap-1 text-amber-700 text-xs font-semibold" title={`Липсват ${fmt(Math.round((NORM - t.hours) * 10) / 10)} ч.`}><AlertTriangle size={13} /> {fmt(t.hours)}</span>
                          : <span className="inline-flex items-center gap-1 text-emerald-600 text-xs font-semibold"><Check size={13} /> {fmt(t.hours)}</span>}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      {t.ifoHours > 0
                        ? <span className="inline-flex items-center gap-1 text-teal-600 text-xs font-semibold"><GraduationCap size={13} /> {t.ifoHours}</span>
                        : <span className="text-slate-300 text-xs">—</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Link href={`/my-schedule/edit?staff=${t.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800">Отвори <ArrowRight size={13} /></Link>
                    </td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">{filter === 'all' ? 'Няма учители' : 'Няма учители в тази група'}</td></tr>}
              </tbody>
            </table></div>
          </div>
        </>)
      })()}

      {/* ── Терапевти ── */}
      {tab === 'therapists' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-semibold [&>th]:text-slate-500 [&>th]:text-xs [&>th]:uppercase [&>th]:tracking-wider">
                <th>Специалист</th><th>Роля</th><th className="text-center">Деца</th><th className="text-center">Часове</th><th className="text-right">График</th>
              </tr>
            </thead>
            <tbody className="[&>tr]:border-b [&>tr]:border-slate-100 [&>tr:last-child]:border-0 [&>tr>td]:border-r [&>tr>td]:border-slate-100 [&>tr>td:last-child]:border-0">
              {therapists.map((t, i) => (
                <tr key={t.id} className={`hover:bg-blue-50/40 transition-colors ${i % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}`}>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{t.name}
                    {t.obrazec && <div className="text-[11px] font-normal text-violet-700">по образец на мястото на {t.obrazec}</div>}
                    {t.away && <div className="text-[11px] font-normal text-slate-400">отсъства — графикът се води „по образец“</div>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{ROLE_LABELS[t.role as keyof typeof ROLE_LABELS] || t.role}</td>
                  <td className="px-4 py-2.5 text-center text-slate-500">{t.kids}</td>
                  <td className="px-4 py-2.5 text-center">
                    {t.hours > 0
                      ? <span className="inline-flex items-center gap-1 text-emerald-600 text-xs font-semibold"><Check size={13} /> {t.hours}</span>
                      : <span className="text-slate-300 text-xs">празно</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Link href={`/my-activities/schedule?staff=${t.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800">Отвори <ArrowRight size={13} /></Link>
                  </td>
                </tr>
              ))}
              {therapists.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">Няма терапевти</td></tr>}
            </tbody>
          </table></div>
        </div>
      )}

      {/* ── Ученици ИФО ── */}
      {tab === 'ifo' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left [&>th]:px-4 [&>th]:py-2.5 [&>th]:font-semibold [&>th]:text-slate-500 [&>th]:text-xs [&>th]:uppercase [&>th]:tracking-wider">
                <th>Ученик</th><th>Паралелка</th><th>Води се от</th><th className="text-center">Часове</th><th className="text-right">Разписание</th>
              </tr>
            </thead>
            <tbody className="[&>tr]:border-b [&>tr]:border-slate-100 [&>tr:last-child]:border-0 [&>tr>td]:border-r [&>tr>td]:border-slate-100 [&>tr>td:last-child]:border-0">
              {ifoStudents.map((s, i) => (
                <tr key={s.id} className={`hover:bg-blue-50/40 transition-colors ${i % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}`}>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{s.name}</td>
                  <td className="px-4 py-2.5 text-slate-500">{s.className || <span className="text-slate-300">—</span>}</td>
                  <td className="px-4 py-2.5 text-slate-600">{s.teachers.length > 0 ? s.teachers.join(', ') : <span className="text-amber-500 text-xs">няма зададен</span>}</td>
                  <td className="px-4 py-2.5 text-center">
                    {s.count1 > 0
                      ? <span className="inline-flex items-center gap-1 text-emerald-600 text-xs font-semibold"><Check size={13} /> {s.count1}</span>
                      : <span className="text-slate-300 text-xs">празно</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Link href={`/students/${s.id}/schedule?from=schedules`} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800">Отвори <ArrowRight size={13} /></Link>
                  </td>
                </tr>
              ))}
              {ifoStudents.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">Няма ученици на ИФО</td></tr>}
            </tbody>
          </table></div>
        </div>
      )}
    </div>
  )
}
