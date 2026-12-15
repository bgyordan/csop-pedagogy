'use client'

// Режим на деня при ОРЕС: плъзгач „Обичайното разписание | Режим за ОРЕС“ + начало, час (мин), междучасие (мин)
// и живо показване как излизат първите часове. Ползва се при „Отвори стаи“ и в стаята (ръководството).

import { regimeSlot, type Regime } from '@/lib/ores-day'

export type RegimeValue = { on: boolean; dayStart: string; lessonMin: number; breakMin: number }
export const REGIME_DEFAULT: RegimeValue = { on: false, dayStart: '08:30', lessonMin: 30, breakMin: 10 }
export const regimeFromRoom = (r: Regime | null | undefined): RegimeValue =>
  r?.dayStart ? { on: true, dayStart: r.dayStart, lessonMin: r.lessonMin || 30, breakMin: r.breakMin ?? 10 } : REGIME_DEFAULT
export const regimeToInput = (v: RegimeValue) => (v.on ? { dayStart: v.dayStart, lessonMin: v.lessonMin, breakMin: v.breakMin } : null)

export default function RegimeFields({ value, onChange }: { value: RegimeValue; onChange: (v: RegimeValue) => void }) {
  const set = (p: Partial<RegimeValue>) => onChange({ ...value, ...p })
  const r: Regime = { dayStart: value.dayStart, lessonMin: value.lessonMin, breakMin: value.breakMin }
  const preview = [1, 2, 3].map(n => regimeSlot(r, n)?.time).filter(Boolean)
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Дневен режим" className="inline-flex p-0.5 rounded-xl bg-slate-100 text-[12.5px]">
        {[{ on: false, l: 'Обичайното разписание' }, { on: true, l: 'Режим за ОРЕС' }].map(o => (
          <button key={String(o.on)} type="button" role="radio" aria-checked={value.on === o.on} onClick={() => set({ on: o.on })}
            className={`px-3 py-1.5 rounded-[10px] transition-colors ${value.on === o.on ? 'bg-white shadow-sm text-[#0f2240]' : 'text-slate-500 hover:text-slate-700'}`}>{o.l}</button>
        ))}
      </div>
      {value.on && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[12px] text-slate-500">Начало на 1. час
            <input type="time" value={value.dayStart} onChange={e => set({ dayStart: e.target.value || '08:30' })}
              className="block mt-1 px-3 py-1.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-[#0f2240]" />
          </label>
          <label className="text-[12px] text-slate-500">Час (мин)
            <input type="number" min={10} max={60} step={5} value={value.lessonMin} onChange={e => set({ lessonMin: Number(e.target.value) || 30 })}
              className="block mt-1 w-20 px-3 py-1.5 border border-slate-200 rounded-xl text-sm tabular-nums focus:outline-none focus:border-[#0f2240]" />
          </label>
          <label className="text-[12px] text-slate-500">Междучасие (мин)
            <input type="number" min={0} max={30} step={5} value={value.breakMin} onChange={e => set({ breakMin: Number(e.target.value) })}
              className="block mt-1 w-20 px-3 py-1.5 border border-slate-200 rounded-xl text-sm tabular-nums focus:outline-none focus:border-[#0f2240]" />
          </label>
          <span className="text-[12px] text-slate-500 pb-2">1. час {preview[0]} · 2. час {preview[1]} · 3. час {preview[2]} …</span>
        </div>
      )}
    </div>
  )
}
