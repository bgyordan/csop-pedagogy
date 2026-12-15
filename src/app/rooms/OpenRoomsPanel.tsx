'use client'

// „Отвори стаи“ — за ръководството: повод, период и паралелките (една, няколко или всички с един клик).
// Паралелка, която вече има стая, застъпваща ИЗБРАНИЯ период, е заключена — не се отваря втора за същото време.
// Периодът се проверява веднага (край преди начало, минал край); „Всички“ прескача паралелките без деца.
// ЦОУД групите — отделен ред; „Всички с деца“ взима и тях (стая на ЦОУД групата, децата влизат със същия линк).

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, X, DoorOpen, MapPin } from 'lucide-react'
import { outreachShort } from '@/components/OutreachBadge'
import { useToast } from '@/components/ui/Toast'
import DateInput from '@/components/ui/DateInput'
import { todaySofia } from '@/lib/ores'
import { openClassRooms } from './actions'
import RegimeFields, { REGIME_DEFAULT, regimeToInput, type RegimeValue } from '@/components/ores/RegimeFields'

const REASONS = ['Грипна ваканция', 'Извънредни обстоятелства', 'Неучебни дни']

export default function OpenRoomsPanel({ classes, rooms, kids, coud = [], coudKids = {} }: {
  classes: { id: string; name: string; outreach_location?: string | null }[]; rooms: { class_id: string | null; coud_group_id?: string | null; from_date: string; to_date: string }[]; kids: Record<string, number>
  coud?: { id: string; name: string }[]; coudKids?: Record<string, number>
}) {
  const router = useRouter()
  const { toast } = useToast()
  const today = todaySofia()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('Грипна ваканция')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState('')
  const [regime, setRegime] = useState<RegimeValue>(REGIME_DEFAULT)
  const reversed = !!from && !!to && to < from
  const pastEnd = !!to && !reversed && to < today
  // заети = има стая, която застъпва избрания период (без крайна дата — поне началния ден)
  const busySet = useMemo(() => {
    const a = from || today, b = to && to >= a ? to : a
    return new Set(rooms.filter(r => r.from_date <= b && r.to_date >= a).map(r => (r.class_id || r.coud_group_id) as string))
  }, [rooms, from, to, today])
  // „Служебна“ е формална — не се показва; изнесените групи са отделно и не влизат във „Всички с деца“
  const visible = classes.filter(c => c.name !== 'Служебна')
  const main = visible.filter(c => !c.outreach_location)
  const outreach = visible.filter(c => !!c.outreach_location)
  const free = main.filter(c => !busySet.has(c.id) && (kids[c.id] || 0) > 0)
  const freeCoud = coud.filter(g => !busySet.has(g.id) && (coudKids[g.id] || 0) > 0)
  const coudIds = new Set(coud.map(g => g.id))
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  const pickedOk = Array.from(picked).filter(id => !busySet.has(id) && !coudIds.has(id))
  const pickedCoud = Array.from(picked).filter(id => !busySet.has(id) && coudIds.has(id))
  const nPicked = pickedOk.length + pickedCoud.length
  const chip = (c: { id: string; name: string; outreach_location?: string | null }, count?: number) => {
    const busy = busySet.has(c.id)
    const on = picked.has(c.id)
    const n = count ?? (kids[c.id] || 0)
    const where = outreachShort(c.outreach_location)
    return (
      <button key={c.id} type="button" disabled={busy} onClick={() => toggle(c.id)} aria-pressed={on}
        title={busy ? 'Вече има стая за този период' : `${n} ${n === 1 ? 'дете' : 'деца'}${where ? ` · изнесена група, ${c.outreach_location}` : ''}`}
        className={`min-w-[52px] px-3 py-1.5 rounded-xl text-[13px] border transition-colors tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${busy ? 'border-emerald-200 bg-emerald-50 text-emerald-700 cursor-not-allowed'
          : on ? 'border-sky-400 bg-sky-100 text-sky-900' : where ? 'border-teal-200 bg-teal-50/50 text-slate-600 hover:border-teal-400' : n ? 'border-slate-200 bg-white text-slate-700 hover:border-slate-400' : 'border-dashed border-slate-200 bg-white text-slate-400'}`}>
        {c.name}{busy ? ' ✓' : ''}
        {where && <span className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] text-teal-700"><MapPin size={10} />{where}</span>}
        <span className={`ml-1.5 text-[11px] ${on ? 'text-sky-700' : 'text-slate-400'}`}>{n}</span>
      </button>
    )
  }
  const toggle = (id: string) => setPicked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  const allFree = [...free.map(c => c.id), ...freeCoud.map(g => g.id)]
  const allPicked = allFree.length > 0 && allFree.every(id => picked.has(id))

  async function submit() {
    if (!from || !to) { toast('Изберете начална и крайна дата', 'error'); return }
    if (reversed) return
    if (!nPicked) { toast('Изберете паралелки', 'error'); return }
    setSaving(true)
    const r: any = await openClassRooms(pickedOk, from, to, reason, pickedCoud, regimeToInput(regime))
    setSaving(false)
    if (r?.error) { toast(r.error, 'error'); if (r.opened) router.refresh(); return }
    toast(`Отворени стаи: ${r.opened}${r.skipped ? ` · прескочени (вече отворени): ${r.skipped}` : ''}`)
    setPicked(new Set()); setOpen(false)
    router.refresh()
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-white text-sm hover:opacity-90 shadow-sm" style={{ backgroundColor: '#0f2240' }}>
        <DoorOpen size={16} /> Отвори стаи
      </button>
    )
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-5 py-4">
      <div className="flex items-center gap-2 mb-4">
        <DoorOpen size={17} className="text-sky-600" />
        <h2 className="text-[15px] font-light text-[#0f2240] flex-1">Отвори стаи за паралелки{coud.length ? ' и ЦОУД' : ''}</h2>
        <button type="button" onClick={() => setOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[12px] text-slate-500 flex-1 min-w-[220px]">Повод
          <input value={reason} onChange={e => setReason(e.target.value)} className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-[#0f2240]" />
        </label>
        <label className="text-[12px] text-slate-500">От<div className="mt-1"><DateInput value={from} onChange={setFrom} /></div></label>
        <label className="text-[12px] text-slate-500">До<div className={`mt-1 rounded-xl ${reversed ? 'ring-2 ring-rose-300' : ''}`}><DateInput value={to} onChange={setTo} min={from} /></div></label>
      </div>
      {reversed && <p role="alert" className="text-[12.5px] text-rose-700 mt-2">Крайната дата е преди началната — поправете я.</p>}
      {pastEnd && <p className="text-[12.5px] text-amber-700 mt-2">Крайната дата е минала — стаята ще е само за преглед.</p>}
      <div className="flex flex-wrap gap-1.5 mt-2">
        {REASONS.map(r => (
          <button key={r} type="button" onClick={() => setReason(r)}
            className={`px-2.5 py-1 rounded-full text-[12px] border ${reason === r ? 'border-sky-300 bg-sky-50 text-sky-800' : 'border-slate-200 text-slate-500 hover:border-slate-300'}`}>{r}</button>
        ))}
      </div>

      <div className="mt-4">
        <div className="text-[12px] text-slate-500 mb-1.5">Дневен режим — часовете, които виждат колегите и родителите (може да се смени и после, в стаята)</div>
        <RegimeFields value={regime} onChange={setRegime} />
      </div>

      <div className="flex items-center gap-3 mt-5 mb-2">
        <span className="text-[12px] text-slate-500">Паралелки — избрани {pickedOk.length}{coud.length ? ` · ЦОУД групи — ${pickedCoud.length}` : ''}</span>
        <button type="button" onClick={() => setPicked(allPicked ? new Set() : new Set(allFree))}
          className="text-[12px] px-2.5 py-1 rounded-full border border-slate-300 text-slate-700 hover:border-[#0f2240]">
          {allPicked ? 'Махни всички' : 'Всички с деца'}
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">{main.map(c => chip(c))}</div>
      {outreach.length > 0 && (
        <div className="mt-3">
          <div className="text-[12px] text-slate-500 mb-1.5">Изнесени групи — не влизат във „Всички с деца“; само ако наистина е нужно</div>
          <div className="flex flex-wrap gap-1.5">{outreach.map(c => chip(c))}</div>
        </div>
      )}
      {coud.length > 0 && (
        <div className="mt-3">
          <div className="text-[12px] text-slate-500 mb-1.5">ЦОУД групи — следобед; децата влизат със същия линк</div>
          <div className="flex flex-wrap gap-1.5">{coud.map(g => chip({ id: g.id, name: g.name }, coudKids[g.id] || 0))}</div>
        </div>
      )}
      <p className="text-[11.5px] text-slate-400 mt-2">Числото е броят деца.{busySet.size > 0 ? ' Зелените вече имат стая за този период.' : ''}</p>

      <div className="flex flex-wrap items-center gap-3 mt-4">
        <p className="text-[12px] text-slate-500 flex-1 min-w-[240px]">
          Родител, който вече има линка на детето, не получава нов. ОРЕС за едно дете — от досието; заповедта — от „Генератор на заповеди“.
        </p>
        <button type="button" onClick={submit} disabled={saving || !nPicked || reversed || !to}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: '#0f2240' }}>
          {saving ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} Отвори {nPicked || ''} {nPicked === 1 ? 'стая' : 'стаи'}
        </button>
      </div>
    </div>
  )
}
