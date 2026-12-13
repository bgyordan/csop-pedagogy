import { isOpenEnd } from '@/lib/open-end'
import Link from 'next/link'
import { iupPeriod, inIup, iupDoneClasses, iupAccepted, IUP_ROWS_SELECT } from '@/lib/iup-period'
import { createClient } from '@/lib/supabase/server'
import { UserX, ClipboardList, HeartPulse, ArrowRight, CalendarClock } from 'lucide-react'
import { getFullName, getMonthName } from '@/lib/utils'
import NoDocsCount from './NoDocsCount'
import { getTodayAbsences, getReturningSoon, sofiaToday } from '@/lib/today-absences'
import SubsActionsCard from './SubsActionsCard'
import AbsentNote from './AbsentNote'
import AbsenceQuick from './AbsenceQuick'
import { listQuickAbsences } from '../absence-actions'
import { fetchAll } from '@/lib/supabase/fetch-all'

// "01" → "I"
function roman(name: string) {
  const m = (name || '').trim().match(/^0*(\d+)$/)
  if (!m) return name || ''
  let n = parseInt(m[1]), r = ''
  for (const [v, t] of [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as [number, string][]) while (n >= v) { r += t; n -= v }
  return r
}
const short = (p: any) => (p ? `${p.first_name} ${p.last_name}` : '')

// Оперативен панел за управата: ДНЕС (отсъстващи/заместници) · реализация на ИУП · ЕПЛР и документи
export default async function OpsPanel({ currentYearId }: { currentYearId: string }) {
  const supabase = await createClient()
  // едно правило за периода (lib/iup-period)
  const P = iupPeriod()
  const isSummer = P.offSeason

  // „Отсъствам“ — ръководството отмята себе си (директорът — и кой изпълнява функциите му)
  const { data: { user } } = await supabase.auth.getUser()
  const { data: meP } = user ? await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single() : { data: null }
  const [{ rows: myAbs }, { data: activeStaff }] = await Promise.all([
    listQuickAbsences({ mine: true }),
    supabase.from('staff_profiles').select('id, first_name, last_name, role').eq('is_active', true),
  ])

  const [allToday, returning, { data: cta }, { data: iup }, { data: enr }, { data: teams }, { data: newKids }] = await Promise.all([
    getTodayAbsences(supabase, { all: true }),   // всички отсъстващи днес — за картата и листчето
    getReturningSoon(supabase),
    supabase.from('class_teacher_assignments')
      .select('class_id, class:classes(name, created_at), staff:staff_profiles(first_name, last_name)').eq('academic_year_id', currentYearId),
    isSummer ? Promise.resolve({ data: [] as any[] })
      : supabase.from('monthly_absences').select(IUP_ROWS_SELECT).eq('year', P.year).in('month', P.months.map(x => x.month)),
    supabase.from('student_enrollments')
      .select('class:classes(outreach_location, eplr_class_teacher_only), student:students!inner(id, first_name, middle_name, last_name, status)').eq('academic_year_id', currentYearId).eq('student.status', 'active'),
    supabase.from('eplr_teams').select('student_id').eq('academic_year_id', currentYearId),
    supabase.from('students').select('id').eq('is_new', true).eq('status', 'active'),
  ])

  // РЕАЛИЗАЦИЯ НА ИУП — кои паралелки не са подали (само докато прозорецът е отворен; просрочване няма)
  const iupClasses = (cta || []).filter((c: any) => inIup(c.class?.name))
  // подали ВСИЧКИ дължими отчети на прозореца (септ.+окт. са два; новата паралелка — само месеците, в които я има)
  // приетите от ръководството („Приеми както е“) се броят за подадени
  const done = iupDoneClasses(iup as any, P, new Map(iupClasses.map((c: any) => [c.class_id, c.class?.created_at])), await iupAccepted(supabase))
  const missingIup = !P.open ? [] : iupClasses
    .filter((c: any) => !done.has(c.class_id))
    .map((c: any) => ({ cls: roman(c.class?.name || ''), who: short(c.staff), raw: c.class?.name || '' }))
    .sort((a: any, b: any) => a.raw.localeCompare(b.raw, 'bg', { numeric: true }))

  // ЕПЛР
  // паралелките „ЕПЛР само класен“ не се броят в „Деца без ЕПЛР екип“
  const students = (enr || []).filter((e: any) => !e.class?.eplr_class_teacher_only).map((e: any) => e.student).filter(Boolean)
  const withTeam = new Set((teams || []).map((t: any) => t.student_id))
  const noTeam = students.filter((s: any) => !withTeam.has(s.id)).length
  const newIds = (newKids || []).map((k: any) => k.id)
  const { data: doneSurveys } = newIds.length
    ? await supabase.from('student_surveys').select('student_id').in('student_id', newIds).eq('status', 'completed')
    : { data: [] as any[] }
  const noSurvey = newIds.length - new Set((doneSurveys || []).map((d: any) => d.student_id)).size
  // изнесените групи (Виница/Тополи) са на специален режим — не ги броим в „Ученици без документи“
  const kids = (enr || []).filter((e: any) => e.student && !e.class?.outreach_location).map((e: any) => e.student)
    .map((s: any) => ({ id: s.id, name: getFullName(s) })).sort((a: any, b: any) => a.name.localeCompare(b.name, 'bg'))

  const card = 'bg-white rounded-2xl border border-slate-200/70 shadow-sm p-5 flex flex-col'
  const head = 'flex items-center gap-2 mb-3'
  const more = 'mt-auto pt-3 text-[11px] text-slate-400 hover:text-[#0f2240] inline-flex items-center gap-1'

  // РАЗПИСАНИЯ — кой още не е въвел своето за текущия срок
  const { data: calDay } = await supabase.from('academic_calendar_days').select('term').eq('date', new Date().toISOString().slice(0, 10)).maybeSingle()
  const mo = new Date().getMonth() + 1
  const term = calDay?.term ?? (mo >= 2 && mo <= 8 ? 2 : 1)
  const [{ data: staffAll }, { data: scheds }, { data: ifoT }, { data: therT }, { data: outreachCta }] = await Promise.all([
    supabase.from('staff_profiles').select('id, first_name, last_name, role, is_active')
      .in('role', ['class_teacher', 'teacher', 'psychologist', 'speech_therapist', 'rehabilitator']),
    supabase.from('class_schedules').select('id').eq('academic_year_id', currentYearId).eq('term', term),
    supabase.from('teacher_ifo_slots').select('teacher_id').eq('academic_year_id', currentYearId).eq('term', term),
    supabase.from('therapist_slots').select('schedule:therapist_schedules!inner(staff_id, term, academic_year_id)')
      .eq('schedule.term', term).eq('schedule.academic_year_id', currentYearId),
    // класни на изнесени паралелки — специален режим, не ги броим в „Учители без разписание“
    supabase.from('class_teacher_assignments').select('staff_id, class:classes!inner(outreach_location)')
      .eq('academic_year_id', currentYearId).not('class.outreach_location', 'is', null),
  ])
  const outreachTeachers = new Set((outreachCta || []).filter((x: any) => x.class?.outreach_location).map((x: any) => x.staff_id))
  const schedIds = (scheds || []).map((x: any) => x.id)
  const { data: classT } = schedIds.length
    ? await fetchAll(() => supabase.from('schedule_slots').select('id, staff_id').in('schedule_id', schedIds).order('id'))
    : { data: [] as any[] }
  const hasTeach = new Set([...(classT || []).map((x: any) => x.staff_id), ...(ifoT || []).map((x: any) => x.teacher_id)])
  const hasTher = new Set((therT || []).map((x: any) => x.schedule?.staff_id))
  const active = (staffAll || []).filter((p: any) => p.is_active !== false)
  // „по образец“: назначеният работи по графика на титуляря — не е „без график“
  {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date())
    const { data: ob } = await supabase.from('substitutions').select('absent_staff_id, substitute_staff_id')
      .eq('cover_type', 'contract').lte('date_from', today).gte('date_to', today).not('substitute_staff_id', 'is', null)
    ;(ob || []).forEach((x: any) => {
      if (hasTeach.has(x.absent_staff_id)) hasTeach.add(x.substitute_staff_id)
      if (hasTher.has(x.absent_staff_id)) hasTher.add(x.substitute_staff_id)
    })
  }
  const noTeach = active.filter((p: any) => ['class_teacher', 'teacher'].includes(p.role) && !hasTeach.has(p.id) && !outreachTeachers.has(p.id))
    .map((p: any) => `${p.first_name} ${p.last_name}`).sort((a: string, b: string) => a.localeCompare(b, 'bg'))
  const noTher = active.filter((p: any) => ['psychologist', 'speech_therapist', 'rehabilitator'].includes(p.role) && !hasTher.has(p.id))
    .map((p: any) => `${p.first_name} ${p.last_name}`).sort((a: string, b: string) => a.localeCompare(b, 'bg'))
  const missingRow = (label: string, names: string[], href: string) => names.length === 0 ? (
    <Link href={href} className="flex items-center justify-between gap-2 text-sm text-slate-700 hover:text-[#0f2240]">
      <span>{label}</span><span className="px-2 py-0.5 rounded-full text-xs bg-emerald-50 text-emerald-700">✓</span>
    </Link>
  ) : (
    <details className="group">
      <summary className="flex items-center justify-between gap-2 text-sm text-slate-700 cursor-pointer list-none">
        <span>{label}</span><span className="px-2 py-0.5 rounded-full text-xs bg-amber-50 text-amber-700">{names.length}</span>
      </summary>
      <div className="mt-2 flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
        {names.map(n => <span key={n} className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-100 text-[11px] text-slate-600">{n}</span>)}
      </div>
    </details>
  )

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {/* ДНЕС */}
      <div className={card}>
        <div className={head}>
          <UserX size={16} className="text-slate-400" />
          <h2 className="dash-title">Днес отсъстват</h2>
          <span className="ml-auto text-xs text-slate-400">{allToday.length}</span>
          {allToday.length > 0 && <AbsentNote rows={allToday} today={sofiaToday()} compact />}
        </div>
        {allToday.length === 0 ? (
          <p className="text-sm text-slate-400 font-light">Няма отсъстващи.</p>
        ) : (() => {
          // три групи: заместени · чакат заместник (учители без заместник) · не се заместват (помощници, специалисти…)
          const subbed = allToday.filter(r => r.by)
          const waitingRows = allToday.filter(r => !r.by && r.substitutable)
          const away = allToday.filter(r => !r.by && !r.substitutable)
          const sn = (n: string) => { const [f, l] = n.trim().split(/\s+/); return l ? `${f} ${l[0]}.` : f }
          const until = (iso: string) => isOpenEnd(iso) ? 'без срок' : 'до ' + iso.split('-').reverse().slice(0, 2).join('.')
          // спокойно: едни и същи заглавия на групите, имената тъмни, датите сиви; цвят — само малка точка пред групата
          const Group = ({ label, dot, children }: { label: string; dot?: string; children: React.ReactNode }) => (
            <div>
              <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider mb-1 text-slate-400">
                {dot && <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />}{label}
              </div>
              <div className="space-y-1.5">{children}</div>
            </div>
          )
          // НП не се показва — тук е важно кой го няма и кой поема, не как се плаща.
          // Един ред на човек; заместеният — „Радина Ч. замества Албена М.“ (кой кого, както се казва).
          const Row = ({ name, right, by, acting, fix, obr }: { name: string; right: string; by?: string; acting?: string; fix?: boolean; obr?: boolean }) => (
            <div className="text-[13px] leading-snug">
              <div className="flex items-baseline gap-2">
                <span className="text-slate-800 truncate min-w-0" title={by && !acting ? `${by} ${obr ? 'е на мястото на' : 'замества'} ${name}` : name}>
                  {by && !acting ? <>{by} <span className="text-slate-400">{obr ? 'е на мястото на' : 'замества'}</span> {name}</> : name}
                </span>
                {/* действието е на самия ред — без да се търси в „Отсъствия и замествания“ */}
                {fix && <Link href="/substitutions" className="shrink-0 text-[11.5px] font-medium text-amber-700 hover:underline">Определи →</Link>}
                <span className="ml-auto text-[11px] text-slate-400 tabular-nums shrink-0">{right}</span>
              </div>
              {/* при директор е важно само кой изпълнява функциите ѝ — не кой поема часовете */}
              {acting && <div className="text-[12px] text-[#0f2240] truncate">{acting === '—' ? 'не е посочено кой изпълнява функциите на директор' : `изпълнява функциите на директор: ${acting}`}</div>}
            </div>
          )
          // постоянна големина: най-много 5 реда общо (първо чакащите), останалите — „Повече… (още N)“
          const LIM = 5
          let left = LIM
          const take = <T,>(xs: T[]) => { const t = xs.slice(0, Math.max(0, left)); left -= t.length; return t }
          const wShow = take(waitingRows), sShow = take(subbed), aShow = take(away)
          const hidden = allToday.length - wShow.length - sShow.length - aShow.length
          return (
            <div className="space-y-3">
              {wShow.length > 0 && (
                <Group label="Чакат заместник" dot="bg-amber-400">
                  {wShow.map(r => <Row key={r.id} fix name={sn(r.absent)} right={until(r.to)} acting={r.acting && r.acting !== '—' ? sn(r.acting) : r.acting || ''} />)}
                </Group>
              )}
              {sShow.length > 0 && (
                <Group label="Заместват се">
                  {sShow.map(r => <Row key={r.id} name={sn(r.absent)} right={until(r.to)} by={r.contract ? r.by : r.by.split(', ').map(sn).join(', ')} obr={!!r.contract && r.by !== 'назначен по образец'} acting={r.acting && r.acting !== '—' ? sn(r.acting) : r.acting || ''} />)}
                </Group>
              )}
              {aShow.length > 0 && (
                <Group label="Отсъстват">
                  {aShow.map(r => <Row key={r.id} name={sn(r.absent)} right={until(r.to)} acting={r.acting && r.acting !== '—' ? sn(r.acting) : r.acting || ''} />)}
                </Group>
              )}
              {hidden > 0 && <Link href="/substitutions" className="inline-flex items-center gap-1 text-[11.5px] text-slate-500 hover:text-[#0f2240]">Повече… (още {hidden}) <ArrowRight size={11} /></Link>}
            </div>
          )
        })()}
        {/* за действие: предстоящи без заместник, готови за заповед, заповед без файл — един ред с броя */}
        <SubsActionsCard variant="line" />
        {returning.length > 0 && (
          <div className="mt-2 pt-2 border-t border-slate-100 space-y-1">
            {returning.map(p => (
              <Link key={p.id} href="/admin/staff" className="flex items-center justify-between gap-2 text-xs hover:text-[#0f2240]">
                <span className="text-slate-700 truncate">Връща се: {p.name}</span>
                <span className={`shrink-0 tabular-nums ${p.overdue ? 'text-rose-600' : 'text-slate-500'}`}>
                  {p.until.split('-').reverse().slice(0, 2).join('.')}{p.overdue ? ' · активирай' : ''}
                </span>
              </Link>
            ))}
          </div>
        )}
        {meP && <AbsenceQuick mode="self" me={meP as any} people={(activeStaff || []) as any} rows={myAbs} />}
        <Link href="/substitutions" className={more}>Отсъствия и замествания <ArrowRight size={11} /></Link>
      </div>

      {/* РЕАЛИЗАЦИЯ НА ИУП — акцент, докато въвеждането е отворено и има неподадени */}
      <div className={`${card} ${!isSummer && P.open && missingIup.length > 0 ? '!border-amber-300 !bg-amber-50/50 ring-4 ring-amber-100' : ''}`}>
        <div className={head}>
          <ClipboardList size={16} className="text-amber-500" />
          <h2 className="dash-title">Реализация на ИУП</h2>
          {P.open && <span className="ml-auto text-xs text-slate-400">{P.label} · до {P.window.split('– ')[1]}</span>}
        </div>
        {!P.open ? (
          <p className="text-sm text-slate-400 font-light">Сега няма отворен отчет. Следва: {P.label} — {P.window}.</p>
        ) : missingIup.length === 0 ? (
          <p className="text-sm text-emerald-700">✓ Всички паралелки са подали.</p>
        ) : (
          <>
            <p className="text-xs mb-2 text-slate-500">Не са подали: {missingIup.length} от {iupClasses.length}</p>
            <div className="space-y-1">
              {missingIup.slice(0, 8).map((m: any, i: number) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className="w-9 text-xs text-slate-400">{m.cls}</span>
                  <span className="text-slate-700 truncate">{m.who}</span>
                </div>
              ))}
              {missingIup.length > 8 && <div className="text-[11px] text-slate-400">и още {missingIup.length - 8}…</div>}
            </div>
          </>
        )}
        <Link href="/absences" className={more}>Реализация на ИУП <ArrowRight size={11} /></Link>
      </div>

      {/* ЕПЛР И ДОКУМЕНТИ */}
      <div className={card}>
        <div className={head}>
          <HeartPulse size={16} className="text-teal-500" />
          <h2 className="dash-title">ЕПЛР и документи</h2>
        </div>
        <div className="space-y-2.5">
          <Link href="/admin/eplr-assignment" className="flex items-center justify-between gap-2 text-sm text-slate-700 hover:text-[#0f2240]">
            <span>Деца без ЕПЛР екип</span>
            <span className={`px-2 py-0.5 rounded-full text-xs ${noTeam ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>{noTeam || '✓'}</span>
          </Link>
          <Link href="/surveys?f=open" className="flex items-center justify-between gap-2 text-sm text-slate-700 hover:text-[#0f2240]">
            <span>Нови деца без завършена анкета</span>
            <span className={`px-2 py-0.5 rounded-full text-xs ${noSurvey ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>{noSurvey || '✓'}</span>
          </Link>
          <NoDocsCount students={kids} />
        </div>
      </div>
      {/* РАЗПИСАНИЯ */}
      <div className={card}>
        <div className={head}>
          <CalendarClock size={16} className="text-sky-500" />
          <h2 className="dash-title">Разписания</h2>
          <span className="ml-auto text-xs text-slate-400">{term === 2 ? 'II' : 'I'} срок</span>
        </div>
        <div className="space-y-2.5">
          {missingRow('Учители без разписание', noTeach, '/schedules')}
          {missingRow('Специалисти без график', noTher, '/admin/therapists')}
        </div>
        <Link href="/schedules" className={more}>Разписания <ArrowRight size={11} /></Link>
      </div>
    </div>
  )
}
