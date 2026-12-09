import Link from 'next/link'
import { ArrowRight, CalendarClock } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getSubActions, type SubAction, type SubActions } from '@/lib/subs-actions'
import { isOpenEnd } from '@/lib/open-end'
import { sofiaToday } from '@/lib/today-absences'

// „Замествания — за действие“ — с имена и дати, само това, по което има работа.
//  card   — самостоятелна карта (деловодството);
//  inline — секция в „Днес отсъстват“ на управата: там днешните без заместник вече се виждат,
//           затова от „чакат заместник“ остават само предстоящите (от утре нататък);
//  line   — като inline, но един ред само с броя („За действие: 2 заповеди без файл →“), без имената.
const dm = (iso: string) => iso.split('-').reverse().slice(0, 2).join('.')
const period = (r: SubAction) => r.from === r.to ? dm(r.from) : isOpenEnd(r.to) ? `от ${dm(r.from)}` : `${dm(r.from)}–${dm(r.to)}`
const sn = (n: string) => n.split(', ').map(x => { const [f, l] = x.trim().split(/\s+/); return l ? `${f} ${l[0]}.` : f }).join(', ')
const MAX = 4

export default async function SubsActionsCard({ variant = 'card' }: { variant?: 'card' | 'inline' | 'line' }) {
  const supabase = await createClient()
  return <SubsActionsView all={await getSubActions(supabase)} variant={variant} today={sofiaToday()} />
}

export function SubsActionsView({ all, variant, today }: { all: SubActions; variant: 'card' | 'inline' | 'line'; today: string }) {
  const waiting = variant !== 'card' ? all.waiting.filter(r => r.from > today) : all.waiting
  const total = waiting.length + all.noOrder.length + all.noFile.length

  if (variant === 'line') {
    if (!total) return null
    const parts = [
      waiting.length > 0 && { href: '/substitutions?todo=nosub', text: `${waiting.length} ${waiting.length === 1 ? 'чака' : 'чакат'} заместник` },
      all.noOrder.length > 0 && { href: '/substitutions?todo=noorder', text: `${all.noOrder.length} ${all.noOrder.length === 1 ? 'готово' : 'готови'} за заповед` },
      all.noFile.length > 0 && { href: '/orders?f=nofile', text: `${all.noFile.length} ${all.noFile.length === 1 ? 'заповед' : 'заповеди'} без файл` },
    ].filter(Boolean) as { href: string; text: string }[]
    return (
      <div className="mt-3 pt-3 border-t border-slate-100 text-[12.5px] text-slate-500 leading-snug">
        <span className="font-medium">За действие: </span>
        {parts.map((p, i) => (
          <span key={p.href}>
            {i ? <span className="text-slate-300"> · </span> : null}
            <Link href={p.href} className="text-slate-700 hover:text-[#0f2240] hover:underline">{p.text}</Link>
          </span>
        ))}
        <ArrowRight size={11} className="inline ml-1 text-slate-400" />
      </div>
    )
  }

  const Group = ({ label, dot, href, count, children }: { label: string; dot: string; href: string; count: number; children: React.ReactNode }) => (
    <div>
      <Link href={href} className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider mb-1 text-slate-400 hover:text-[#0f2240]">
        <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />{label}
        <span className="ml-auto normal-case tracking-normal tabular-nums">{count}</span>
      </Link>
      <div className="space-y-1">{children}</div>
      {count > MAX && <Link href={href} className="mt-1 inline-flex items-center gap-1 text-[11.5px] text-slate-500 hover:text-[#0f2240]">още {count - MAX} <ArrowRight size={11} /></Link>}
    </div>
  )
  const Row = ({ name, right, sub }: { name: string; right: string; sub?: string }) => (
    <div className="text-[13px] leading-snug">
      <div className="flex items-baseline gap-2">
        <span className="text-slate-800 truncate">{name}</span>
        <span className="ml-auto text-[11px] text-slate-400 tabular-nums shrink-0">{right}</span>
      </div>
      {sub && <div className="text-[12px] text-slate-500 truncate">{sub}</div>}
    </div>
  )

  const body = (
    <div className="space-y-3">
      {waiting.length > 0 && (
        <Group label={variant === 'inline' ? 'Напред чакат заместник' : 'Чакат заместник'} dot="bg-amber-400" href="/substitutions?todo=nosub" count={waiting.length}>
          {waiting.slice(0, MAX).map(r => <Row key={r.id} name={sn(r.absent)} right={period(r)} />)}
        </Group>
      )}
      {all.noOrder.length > 0 && (
        <Group label="Готови за заповед" dot="bg-sky-400" href="/substitutions?todo=noorder" count={all.noOrder.length}>
          {all.noOrder.slice(0, MAX).map(r => <Row key={r.id} name={sn(r.absent)} right={period(r)} sub={`замества: ${sn(r.by)}`} />)}
        </Group>
      )}
      {all.noFile.length > 0 && (
        <Group label="Заповед без файл" dot="bg-slate-400" href="/orders?f=nofile" count={all.noFile.length}>
          {all.noFile.slice(0, MAX).map(o => <Row key={o.id} name={sn(o.absent) || '—'} right={o.number} />)}
        </Group>
      )}
    </div>
  )

  if (variant === 'inline') {
    if (!total) return null
    return (
      <div className="mt-3 pt-3 border-t border-slate-100">
        <div className="text-[11px] font-medium text-slate-500 mb-2">За действие</div>
        {body}
      </div>
    )
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col">
      <div className="flex items-center gap-2 mb-3">
        <CalendarClock size={16} className="text-slate-400" />
        <h2 className="dash-title">Замествания — за действие</h2>
        {total > 0 && <span className="ml-auto text-xs text-slate-400 tabular-nums">{total}</span>}
      </div>
      {total === 0
        ? <p className="text-sm text-emerald-700">✓ Няма нищо за действие.</p>
        : <div className="dash-scroll pr-1">{body}</div>}
      <Link href="/substitutions" className="mt-auto pt-3 text-[11px] text-slate-400 hover:text-[#0f2240] inline-flex items-center gap-1">
        Отсъствия и замествания <ArrowRight size={11} />
      </Link>
    </div>
  )
}
