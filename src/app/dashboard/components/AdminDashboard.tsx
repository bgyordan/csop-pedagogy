import { MERGED_ATTACHMENT_TYPES } from '@/lib/student-doc-scans'
import { createClient } from '@/lib/supabase/server'
import OnlineNow from './OnlineNow'
import { upcomingTasks } from '@/lib/upcoming-tasks'
import { NewsCard } from './ClassTeacherSide'
import OpsPanel from './OpsPanel'
import Link from 'next/link'
import SharedFiles from './SharedFiles'
import ExpiringDocsCard from './ExpiringDocsCard'
import { Users, BookOpen, Calendar, Bell, ArrowRight, GraduationCap, Home, Wifi, Coffee, ShieldX, ShieldAlert, ClipboardList, Clock, AlertTriangle, UserSearch, CheckCircle2 } from 'lucide-react'
import { formatDate, getDaysUntil, getMonthName } from '@/lib/utils'
import { isOresActive, todaySofia, ORES_ACTIVE_COLS } from '@/lib/ores'
export default async function AdminDashboard({ profile, currentYearId, dutyRow = null, birthdayRow = null }: any) {
  const supabase = await createClient()
  const now = new Date()
  const currentDay = now.getDate()
  const currentMonth = now.getMonth() + 1
  const currentYearNum = now.getFullYear()
  const todayStr = now.toISOString().split('T')[0]
  const nextMonth = currentMonth === 12 ? 1 : currentMonth + 1
  const { data: currentYear } = await supabase
    .from('academic_years').select('name').eq('id', currentYearId).single()
  const currentYearName = currentYear?.name || ''
  const [
    { count: totalStudents },
    { count: totalClasses },
    { data: deadlines },
    { data: announcements },
    { data: formStats },
    { data: oresActive },
    { data: attachments },
    { data: dataCheck },
    { count: coudCount },
    { count: coudGroups },
  ] = await Promise.all([
    supabase.from('student_enrollments').select('student:students!inner(status)', { count: 'exact', head: true }).eq('academic_year_id', currentYearId).eq('student.status', 'active'),
    supabase.from('classes').select('*', { count: 'exact', head: true }).eq('academic_year_id', currentYearId).not('name', 'ilike', '%служебна%'),
    upcomingTasks(supabase, 6).then(data => ({ data })),   // от „График срокове“
    supabase.from('announcements').select('*').eq('is_active', true).order('created_at', { ascending: false }).limit(3),
    supabase.from('student_enrollments').select('education_form, student:students!inner(status)').eq('academic_year_id', currentYearId).eq('student.status', 'active'),
    supabase.from('student_ores').select(ORES_ACTIVE_COLS).lte('from_date', todaySofia()),
    supabase.from('student_attachments').select('student_id, valid_until_year, doc_type'),
    supabase.from('student_enrollments')
      .select('student:students(id, status, external_class, sending_school_id, sending_school_other)')
      .eq('academic_year_id', currentYearId),
    supabase.from('coud_enrollments').select('*', { count: 'exact', head: true }).eq('academic_year_id', currentYearId),
    supabase.from('coud_groups').select('*', { count: 'exact', head: true }).eq('academic_year_id', currentYearId),
  ])
  const dailyCount = formStats?.filter(e => (e.education_form || 'daily') === 'daily').length || 0
  const ifoCount = formStats?.filter(e => e.education_form === 'ifo').length || 0
  const oresCount = new Set((oresActive || []).filter((o: any) => isOresActive(o)).map((o: any) => o.student_id)).size
  // Документи — изтекли / изтичащи
  const baseYear = currentYearName ? parseInt(currentYearName.split('/')[0]) : currentYearNum
  const expiredStudents = new Set<string>()
  const expiringStudents = new Set<string>()
  ;(attachments || []).forEach(a => {
    if (!a.valid_until_year) return
    if (['enrollment_application', 'coud_application'].includes(a.doc_type)) return
    // ТЕЛК и заповедта РЦПППО — срокът им е в „Документи със срок“ (картата „Изтичащи документи“)
    if (MERGED_ATTACHMENT_TYPES.includes(a.doc_type)) return
    const y = parseInt(a.valid_until_year.split('/')[0])
    if (y < baseYear) expiredStudents.add(a.student_id)
    else if (y === baseYear) expiringStudents.add(a.student_id)
  })
  const expiredCount = expiredStudents.size
  // „изтичащи тази година“ има смисъл едва към края на годината (май–август), не от септември
  const nowMonth = new Date().getMonth() + 1
  const expiringCount = nowMonth >= 5 && nowMonth <= 8 ? expiringStudents.size : 0
  // имената на децата — за да се покажат в самото предупреждение (без да се отваря целият списък)
  const flagged = Array.from(new Set([...Array.from(expiredStudents), ...(expiringCount ? Array.from(expiringStudents) : [])]))
  const { data: flaggedKids } = flagged.length
    ? await supabase.from('students').select('id, first_name, last_name').in('id', flagged)
    : { data: [] as any[] }
  const kidName: Record<string, string> = {}
  ;(flaggedKids || []).forEach((k: any) => { kidName[k.id] = `${k.first_name} ${k.last_name}` })
  const peopleOf = (ids: Set<string>) => Array.from(ids).map(id => ({ id, name: kidName[id] || '—' })).sort((a, b) => a.name.localeCompare(b.name, 'bg'))
  // Ученици с непълни данни (за писмото до РУО и справките)
  const incompleteStudents = (dataCheck || [])
    .map((e: any) => e.student)
    .filter((s: any) => s && s.status === 'active')
    .filter((s: any) => !s.external_class?.trim() || (!s.sending_school_id && !s.sending_school_other?.trim()))
  const incompleteCount = incompleteStudents.length
  // Събиране на всички аларми
  const alerts: { type: 'error' | 'warning' | 'info'; icon: any; text: string; href: string; badge?: string; people?: { id: string; name: string }[] }[] = []
  if (expiredCount > 0) {
    alerts.push({ type: 'error', icon: <ShieldX size={16} />, text: `Изтекли документи`, href: '/students/documents', badge: `${expiredCount} ${expiredCount === 1 ? 'ученик' : 'ученика'}`, people: peopleOf(expiredStudents) })
  }
  if (expiringCount > 0) {
    alerts.push({ type: 'warning', icon: <ShieldAlert size={16} />, text: `Изтичащи документи тази година`, href: '/students/documents', badge: `${expiringCount} ${expiringCount === 1 ? 'ученик' : 'ученика'}`, people: peopleOf(expiringStudents) })
  }
  if (incompleteCount > 0) {
    alerts.push({
      type: 'info',
      icon: <UserSearch size={16} />,
      text: 'Ученици без клас или изпращащо училище',
      href: '/students?incomplete=1',
      badge: `${incompleteCount} ${incompleteCount === 1 ? 'ученик' : 'ученика'}`,
    })
  }
  // ИУП не е тук — картата „Реализация на ИУП“ в „Оперативно“ го показва (и го отличава, докато въвеждането е отворено)
  // сроковете от „График срокове“: просрочени и наближаващи (според „напомни N дни преди“)
  ;(deadlines || []).forEach(d => {
    if (d.state === 'upcoming') return
    alerts.push({
      type: d.state === 'overdue' ? 'error' : 'warning', icon: <Calendar size={16} />, text: d.title, href: '/admin/tasks',
      badge: d.days < 0 ? `просрочено ${-d.days} дни` : d.days === 0 ? 'Днес' : `след ${d.days} дни`,
    })
  })
  // ── Подредба на таблото на управата (отгоре надолу — от спешното към справочното) ──
  //  1. „Днес накратко“ — ЕДНА карта с тънки редове: дежурни + каквото изисква внимание (до 3, останалите — „още N“).
  //     Без отделни ленти една под друга и без голяма празна карта за 1–2 реда.
  //  2. Оперативно — днес отсъстват / ИУП / ЕПЛР / разписания (тук е и ИУП — затова не и в „внимание“).
  //  3. За сведение — съобщения и споделено от колеги (без съобщения „Споделено“ е на целия ред).
  //  4. Числа, на линия, изтичащи документи.
  const anns = (announcements || []) as any[]
  const hasNews = anns.length > 0
  const SHOW = 3
  const dotOf = (t: string) => <span className={`shrink-0 w-1.5 h-1.5 rounded-full ${t === 'error' ? 'bg-rose-400' : t === 'warning' ? 'bg-amber-400' : 'bg-sky-400'}`} />
  const alertRow = (a: typeof alerts[number], i: number) => {
    const badge = a.badge && <span className={`shrink-0 text-[12px] tabular-nums ${a.type === 'error' ? 'text-rose-600' : a.type === 'warning' ? 'text-amber-700' : 'text-slate-500'}`}>{a.badge}</span>
    // с деца → разгъва се на място (имената водят към досието), без да отваря целия списък
    if (a.people?.length) return (
      <details key={i} className="group">
        <summary className="flex items-center gap-2.5 px-5 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer list-none">
          {dotOf(a.type)}
          <span className="text-sm text-slate-700 flex-1 min-w-0 truncate">{a.text}</span>
          {badge}
          <ArrowRight size={13} className="shrink-0 text-slate-300 group-open:rotate-90 transition-transform" />
        </summary>
        <div className="flex flex-wrap gap-1 px-5 pb-2.5 pl-9">
          {a.people.map(p => (
            <Link key={p.id} href={`/students/${p.id}`} className="px-1.5 py-0.5 rounded-md bg-slate-50 text-[11.5px] text-slate-600 hover:text-[#0f2240]">{p.name}</Link>
          ))}
        </div>
      </details>
    )
    return (
      <Link key={i} href={a.href} className="flex items-center gap-2.5 px-5 py-2.5 hover:bg-slate-50 transition-colors group">
        {dotOf(a.type)}
        <span className="text-sm text-slate-700 flex-1 min-w-0 truncate" title={a.text}>{a.text}</span>
        {badge}
        <ArrowRight size={13} className="shrink-0 text-slate-300 group-hover:text-slate-500 transition-colors" />
      </Link>
    )
  }
  return (
    <div className="animate-in fade-in duration-500 space-y-4">
      {/* ── 1. ДНЕС НАКРАТКО ── */}
      <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm overflow-hidden divide-y divide-slate-100 empty:hidden">
        {dutyRow}
        {birthdayRow}
        {alerts.slice(0, SHOW).map(alertRow)}
        {alerts.length > SHOW && (
          <details className="group/more">
            <summary className="flex items-center gap-2 px-5 py-2 text-[12.5px] text-slate-500 hover:text-[#0f2240] cursor-pointer list-none">
              <AlertTriangle size={13} className="text-slate-400" />
              още {alerts.length - SHOW} за внимание
              <ArrowRight size={12} className="group-open/more:rotate-90 transition-transform" />
            </summary>
            <div className="divide-y divide-slate-100 border-t border-slate-100">{alerts.slice(SHOW).map((a, i) => alertRow(a, i + SHOW))}</div>
          </details>
        )}
        {!alerts.length && (
          <div className="flex items-center gap-1.5 px-5 py-2 text-[12.5px] text-slate-500">
            <CheckCircle2 size={14} className="text-emerald-500" /> Нищо не изисква внимание
            {!hasNews && <Link href="/admin/announcements" className="ml-auto text-slate-400 hover:text-[#0f2240]">Няма активни съобщения · управление →</Link>}
          </div>
        )}
        {!!alerts.length && !hasNews && (
          <div className="flex px-5 py-1.5 text-[12px]">
            <Link href="/admin/announcements" className="ml-auto text-slate-400 hover:text-[#0f2240]">Няма активни съобщения · управление →</Link>
          </div>
        )}
      </div>

      {/* ── 2. ОПЕРАТИВНО: днес отсъстват · ИУП · ЕПЛР · разписания ── */}
      <OpsPanel currentYearId={currentYearId} />

      {/* ── 3. ЗА СВЕДЕНИЕ: съобщения · споделено от колеги ── */}
      {hasNews ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <NewsCard announcements={anns} newsHref="/admin/announcements" />
          <SharedFiles bare />
        </div>
      ) : <SharedFiles bare cols={3} limit={6} />}
      {/* ── КЛЮЧОВИ ЧИСЛА ── */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        <Link href="/students" className="bg-white p-4 rounded-2xl border border-slate-200/70 shadow-sm hover:border-slate-300 transition-all group col-span-2 md:col-span-1">
          <div className="flex items-center gap-2 mb-2">
            <Users size={15} className="text-blue-500" />
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Ученици</div>
          </div>
          <div className="text-2xl font-semibold text-slate-800">{totalStudents || 0}</div>
        </Link>
        <Link href="/classes" className="bg-white p-4 rounded-2xl border border-slate-200/70 shadow-sm hover:border-slate-300 transition-all col-span-2 md:col-span-1">
          <div className="flex items-center gap-2 mb-2">
            <BookOpen size={15} className="text-purple-500" />
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Паралелки</div>
          </div>
          <div className="text-2xl font-semibold text-slate-800">{totalClasses || 0}</div>
        </Link>
        <Link href="/students?form=daily" className="bg-white p-4 rounded-2xl border border-slate-200/70 shadow-sm hover:border-slate-300 transition-all">
          <div className="flex items-center gap-2 mb-2">
            <GraduationCap size={15} className="text-slate-400" />
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Дневна</div>
          </div>
          <div className="text-2xl font-semibold text-slate-800">{dailyCount}</div>
        </Link>
        <Link href="/students?form=ifo" className="bg-white p-4 rounded-2xl border border-slate-200/70 shadow-sm hover:border-slate-300 transition-all">
          <div className="flex items-center gap-2 mb-2">
            <Home size={15} className="text-slate-400" />
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">ИФО</div>
          </div>
          <div className="text-2xl font-semibold text-slate-800">{ifoCount}</div>
        </Link>
        <Link href="/classes?tab=coud" className="bg-white p-4 rounded-2xl border border-slate-200/70 shadow-sm hover:border-slate-300 transition-all">
          <div className="flex items-center gap-2 mb-2">
            <Coffee size={15} className="text-slate-400" />
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">ЦОУД</div>
          </div>
          <div className="text-2xl font-semibold text-slate-800">{coudGroups || 0} <span className="text-sm font-normal text-slate-500">групи</span></div>
          <div className="text-xs text-slate-500 mt-0.5">{coudCount || 0} ученика</div>
        </Link>
        <Link href="/students?ores=1" className={`bg-white p-4 rounded-2xl border shadow-sm hover:border-slate-300 transition-all ${oresCount > 0 ? 'border-amber-200' : 'border-slate-200/70'}`}>
          <div className="flex items-center gap-2 mb-2">
            <Wifi size={15} className={oresCount > 0 ? 'text-amber-500' : 'text-slate-400'} />
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">ОРЕС</div>
          </div>
          <div className={`text-2xl font-semibold ${oresCount > 0 ? 'text-amber-600' : 'text-slate-800'}`}>{oresCount}</div>
        </Link>
      </div>
      {/* ── На линия сега ── */}
      <OnlineNow />
      {/* Изтичащи документи */}
      <div>
        <ExpiringDocsCard />
      </div>
    </div>
  )
}
