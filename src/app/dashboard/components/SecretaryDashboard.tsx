import { createClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, ClipboardList, FileSignature, Plus, Paperclip, UserPlus, ArrowRight } from 'lucide-react'
import ReserveNumberCard from './ReserveNumberCard'
import SharedFiles from './SharedFiles'
import SubsActionsCard from './SubsActionsCard'
import { contractStatus, effectiveEndOf, todayIso } from '@/lib/contracts'

// Таблото на деловодството (Ванина): бързи бутони · регистрите с „без файл“ · споделено от колеги · срокове
export default async function SecretaryDashboard({ profile, showShared = true }: any) {
  const supabase = await createClient()
  const now = new Date()
  const currentYear = now.getFullYear()
  const today = todayIso()   // днешната дата в София (не UTC — след полунощ иначе е „вчера“)
  // Деловодна година (15.09–14.09)
  const _m = now.getMonth() + 1, _d = now.getDate()
  const deloStartYear = (_m > 9 || (_m === 9 && _d >= 15)) ? currentYear : currentYear - 1
  const deloStart = `${deloStartYear}-09-15`, deloEnd = `${deloStartYear + 1}-09-14`
  const deloLabel = `${deloStartYear}/${String(deloStartYear + 1).slice(2)}`

  const corr = (dir: string) => supabase.from('correspondence').select('*', { count: 'exact', head: true }).eq('direction', dir).gte('date', deloStart).lte('date', deloEnd)
  const ord = () => supabase.from('orders').select('*', { count: 'exact', head: true }).gte('date', deloStart).lte('date', deloEnd)

  const [
    { data: lastIncoming },
    { count: incomingCount },
    { count: incomingNoFile },
    { data: lastOutgoing },
    { count: outgoingCount },
    { count: outgoingNoFile },
    { data: lastOrder },
    { count: orderCount },
    { count: orderNoFile },
    { data: lastContract },
    { count: contractCount },
    { count: contractNoFile },
    { data: contractsAll },
    { data: enrollments },
    { data: couds },
  ] = await Promise.all([
    supabase.from('correspondence').select('number, date, subject').eq('direction', 'incoming').order('created_at', { ascending: false }).limit(1),
    corr('incoming'),
    corr('incoming').is('file_url', null).not('is_reserved', 'is', true),
    supabase.from('correspondence').select('number, date, subject').eq('direction', 'outgoing').order('created_at', { ascending: false }).limit(1),
    corr('outgoing'),
    corr('outgoing').is('file_url', null).not('is_reserved', 'is', true),
    supabase.from('orders').select('number, date, title').order('created_at', { ascending: false }).limit(1),
    ord(),
    ord().is('file_url', null).not('is_reserved', 'is', true),
    supabase.from('contracts').select('number, date, subject, counterparty').order('created_at', { ascending: false }).limit(1),
    supabase.from('contracts').select('*', { count: 'exact', head: true }),
    supabase.from('contracts').select('*', { count: 'exact', head: true }).is('file_url', null),
    // изтичащите — по същите правила като „Договори“ и камбанката (анекси, „просто изтича“, предизвестие, прекратени)
    supabase.from('contracts').select('*'),
    supabase.from('student_attachments').select('student_id').eq('doc_type', 'enrollment_application'),
    supabase.from('student_attachments').select('student_id').eq('doc_type', 'coud_application'),
  ])

  // основните договори със статус „Изтича“ (действащият край — с анексите им)
  const allC = (contractsAll || []) as any[]
  const expiringContracts = allC.filter(c => !c.parent_id).map(c => {
    const st = contractStatus(c, effectiveEndOf(c, allC.filter(a => a.parent_id === c.id)), today)
    return { ...c, st }
  }).filter(c => c.st.status === 'expiring').sort((a, b) => (a.st.daysLeft ?? 0) - (b.st.daysLeft ?? 0))

  const registers = [
    { label: 'Входящи', icon: ArrowDownLeft, count: incomingCount, year: deloLabel, last: lastIncoming?.[0]?.number, sub: lastIncoming?.[0]?.subject,
      href: '/correspondence?direction=incoming', noFile: incomingNoFile, noFileHref: '/correspondence?direction=incoming&f=nofile' },
    { label: 'Изходящи', icon: ArrowUpRight, count: outgoingCount, year: deloLabel, last: lastOutgoing?.[0]?.number, sub: lastOutgoing?.[0]?.subject,
      href: '/correspondence?direction=outgoing', noFile: outgoingNoFile, noFileHref: '/correspondence?direction=outgoing&f=nofile' },
    { label: 'Заповеди', icon: ClipboardList, count: orderCount, year: deloLabel, last: lastOrder?.[0]?.number, sub: lastOrder?.[0]?.title,
      href: '/orders', noFile: orderNoFile, noFileHref: '/orders?f=nofile' },
    { label: 'Договори', icon: FileSignature, count: contractCount, year: 'общо', last: lastContract?.[0]?.number, sub: lastContract?.[0]?.counterparty,
      href: '/contracts', noFile: contractNoFile, noFileHref: '/contracts' },
  ]

  const quick = [
    { label: 'Нов входящ', href: '/correspondence?direction=incoming&new=1', icon: ArrowDownLeft },
    { label: 'Нов изходящ', href: '/correspondence?direction=outgoing&new=1', icon: ArrowUpRight },
    { label: 'Нова заповед', href: '/orders?new=1', icon: ClipboardList },
  ]

  const enrollN = new Set((enrollments || []).map((e: any) => e.student_id)).size
  const coudN = new Set((couds || []).map((c: any) => c.student_id)).size

  return (
    <div className="animate-in fade-in duration-500 space-y-4">

      {/* Бързи бутони — най-честите действия с един клик */}
      <div className="flex items-center gap-2 flex-wrap">
        {quick.map(q => (
          <Link key={q.href} href={q.href}
            className="inline-flex items-center gap-2 text-sm px-4 py-2.5 rounded-xl border-2 border-[#0f2240] text-[#0f2240] bg-white hover:bg-[#0f2240] hover:text-white transition-colors">
            <Plus size={15} /> {q.label}
          </Link>
        ))}
        <span className="text-xs text-slate-500 ml-1">деловодна година {deloLabel}</span>
      </div>

      {/* Регистрите: брой · последен номер · колко са без файл */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {registers.map(r => (
          <div key={r.label} className="bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition flex flex-col">
            <Link href={r.href} className="block px-5 pt-4 pb-3 flex-1">
              <div className="flex justify-between items-center">
                <span className="inline-flex items-center gap-1.5 text-sm text-slate-600"><r.icon size={14} /> {r.label}</span>
                <span className="text-[11px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded tabular-nums">{r.year}</span>
              </div>
              <div className="text-4xl font-light text-[#0f2240] tracking-tight mt-2 tabular-nums">{r.count || 0}</div>
              <div className="text-xs text-slate-500 mt-2 truncate">
                {r.last ? <><span className="text-slate-700 tabular-nums">{r.last}</span>{r.sub ? ` · ${r.sub}` : ''}</> : 'Няма записи'}
              </div>
            </Link>
            <div className="px-5 py-2.5 border-t border-slate-100">
              {(r.noFile || 0) > 0 ? (
                <Link href={r.noFileHref} className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 transition-colors">
                  <Paperclip size={12} /> {r.noFile} без файл
                </Link>
              ) : (
                <span className="text-xs text-emerald-700">✓ всички с файл</span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Споделено от колеги (голяма карта) · вдясно: замествания за действие, заявления, резерв, изтичащи договори */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* от портфолиото — само публикациите, чакащи за сайта (това е работата на деловодството там) */}
        {showShared && <div className="lg:col-span-2">
          <SharedFiles limit={5} portfolio="site" />
        </div>}

        <div className={showShared ? 'space-y-4' : 'space-y-4 lg:col-span-3 lg:grid lg:grid-cols-3 lg:gap-4 lg:space-y-0'}>
          {/* Замествания — за действие: с имена и дати (вместо само брояч) */}
          <SubsActionsCard />
          <div>
            <Link href="/reports/enrollments"
              className="block bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-4 hover:shadow-md hover:-translate-y-0.5 transition">
              <div className="flex items-center gap-1.5 text-sm text-slate-600"><UserPlus size={14} /> Заявления</div>
              <div className="text-3xl font-light text-[#0f2240] tracking-tight mt-2 tabular-nums">{enrollN}</div>
              <div className="text-xs text-slate-500 mt-1">за прием · {coudN} за ЦОУД</div>
            </Link>
          </div>

          <ReserveNumberCard profileId={profile.id} />

          {expiringContracts && expiringContracts.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
              <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-100">
                <AlertTriangle size={14} className="text-amber-600" />
                <span className="dash-title flex-1">Изтичащи договори</span>
                <Link href="/contracts" className="text-xs text-slate-500 hover:text-[#0f2240] inline-flex items-center gap-1">Всички <ArrowRight size={13} /></Link>
              </div>
              <div className="p-2 dash-scroll">
                {expiringContracts.map((c, idx) => {
                  const days = c.st.daysLeft ?? 0
                  return (
                    <div key={idx} className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl hover:bg-slate-50">
                      <div className="min-w-0">
                        <div className="text-sm text-slate-900 truncate">{c.counterparty}</div>
                        <div className="text-xs text-slate-500 truncate tabular-nums">{c.number}</div>
                      </div>
                      <span className="text-xs px-2 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                        {days === 0 ? 'днес' : days === 1 ? 'утре' : `${days} дни`}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
