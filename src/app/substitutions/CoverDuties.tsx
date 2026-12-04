'use client'
// „В тези дни … замества и …“ — часовете, в които отсъстващият сам замества колега.
// Показват се във формата на отсъствието, до неговите часове, за да се реши всичко на едно място:
// колега поема (нова заповед „заместник на заместника“), без заместник (съвместяване) или по-късно (жълтата лента).
import { UserCheck } from 'lucide-react'
import { PersonCombo, fmt, type Staff } from './sub-helpers'
import type { CoverDuty } from './actions'

export type DutyPick = { mode: 'later' | 'person' | 'none'; to: string }
export const dutyPickOf = (picks: Record<string, DutyPick>, subId: string): DutyPick => picks[subId] || { mode: 'later', to: '' }

const MODES: [DutyPick['mode'], string][] = [
  ['person', 'Колега поема'],
  ['none', 'Без заместник (съвместяване)'],
  ['later', 'Реши по-късно'],
]

export default function CoverDuties({ duties, picks, onPick, people, absentId, absentName, defaultTo }: {
  duties: CoverDuty[]
  picks: Record<string, DutyPick>
  onPick: (subId: string, p: DutyPick) => void
  people: Staff[]
  absentId: string
  absentName: string
  defaultTo?: string          // заместникът за собствените часове — предлага се и тук
}) {
  if (!duties.length) return null
  const range = (d: CoverDuty) => (d.from === d.to ? fmt(d.from) : `${fmt(d.from)} – ${fmt(d.to)}`)
  return (
    <div className="border-t border-slate-100 pt-3 space-y-2">
      <div className="text-xs text-slate-500">
        {absentName || 'Отсъстващият'} в тези дни замества и колеги — кой поема и тези часове?
      </div>
      {duties.map(d => {
        const p = dutyPickOf(picks, d.subId)
        const oneDay = d.days.length === 1
        return (
          <div key={d.subId} className="rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2.5 space-y-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-700">
              <UserCheck size={14} className="text-sky-600 shrink-0" />
              <span>Замества <span className="font-medium">{d.titular}</span> · {range(d)}</span>
              {d.hasOrder && <span className="text-[11px] font-light text-slate-400">по заповед</span>}
            </div>
            {/* часовете (слотовете) от заместването */}
            <div className="flex flex-wrap gap-1">
              {oneDay
                ? d.days[0].hours.map(h => <span key={h} className="text-[11px] font-light px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600">{h}</span>)
                : d.days.map(x => (
                  <span key={x.iso} title={x.hours.join('\n')} className="text-[11px] font-light px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600">
                    {fmt(x.iso).slice(0, 5)} · {x.hours.length} ч.
                  </span>
                ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {MODES.map(([v, l]) => (
                <button key={v} type="button" onClick={() => onPick(d.subId, { mode: v, to: p.to || (v === 'person' ? defaultTo || '' : '') })}
                  className="px-3 py-1.5 rounded-xl text-xs border transition-all"
                  style={p.mode === v ? { backgroundColor: '#475569', color: '#fff', borderColor: '#475569' } : { backgroundColor: '#fff', color: '#475569', borderColor: '#e2e8f0' }}>
                  {l}
                </button>
              ))}
              {p.mode === 'person' && (
                <div className="w-64">
                  <PersonCombo people={people} value={p.to} onChange={v => onPick(d.subId, { mode: 'person', to: v })} placeholder="Кой поема…" excludeId={absentId} />
                </div>
              )}
            </div>
            {p.mode === 'person' && d.hasOrder && (
              <p className="text-[11px] font-light text-slate-500">Издадената заповед не се пипа — за новия колега излиза отделна заповед само за тези дни.</p>
            )}
            {p.mode === 'none' && (
              <p className="text-[11px] font-light text-slate-500">Децата са поети по съвместяване — без заповед и без лекторски.</p>
            )}
          </div>
        )
      })}
    </div>
  )
}
