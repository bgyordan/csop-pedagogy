'use client'
// „По образец“ — редки, но сериозни замени: служител е назначен на мястото на титуляр до завръщането му
// (НЕИСПУО: номерът на титуляря + буква — 53 → 53а). Записът е отсъствие на титуляря с cover_type = 'contract':
// без лекторски и без заповед за заместване. За периода часовете на назначения СА часовете на титуляря —
// ако назначеният отсъства, заповедта и лекторските на заместника му се смятат с тях.
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Pencil, Plus, Loader2, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { isOpenEnd, OPEN_END } from '@/lib/open-end'
import type { CoverageGap } from '@/lib/coverage-gaps'
import { ackCoverage, unackCoverage } from './coverage-actions'
import type { SubRow } from './page'
import { KT_ARTICLES, fmt, reasonFromKt, PersonCombo, type Staff } from './sub-helpers'

// за титуляря — и майчинството (чл. 163/164), което го няма в краткия списък за отпуските
const KT_OBRAZEC = [
  { v: '163', l: 'чл. 163 / 164 – майчинство, отглеждане на дете' },
  ...KT_ARTICLES.filter(k => ['162', '160', '176'].includes(k.v)),
]
const period = (f: string, t: string) => `${fmt(f)} – ${isOpenEnd(t) ? 'до завръщане' : fmt(t)}`

// Карта за администратора: какво остава без човек от дадена дата
export function UncoveredCard({ items }: { items: CoverageGap[] }) {
  const router = useRouter()
  const { toast } = useToast()
  const [asking, setAsking] = useState<string | null>(null)   // ключ на реда, за който се пише бележка
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [showAcked, setShowAcked] = useState(false)
  const open = items.filter(g => !g.ack)
  const acked = items.filter(g => g.ack)
  const when = (g: CoverageGap) => `От ${fmt(g.from)}${g.to && !isOpenEnd(g.to) ? ` до ${fmt(g.to)}` : ''}:`

  async function run(p: Promise<{ error?: string } | { ok: true }>) {
    setBusy(true)
    const r: any = await p
    setBusy(false)
    if (r?.error) { toast(r.error, 'error'); return false }
    router.refresh(); return true
  }
  async function ack(key: string) {
    if (await run(ackCoverage(key, note))) { setAsking(null); setNote('') }
  }

  return (
    <div className="space-y-1.5">
      {open.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-medium text-amber-900">
            <AlertTriangle size={15} className="text-amber-500" /> Непокрито от дата
            <span className="text-[11px] font-normal text-amber-700">· вижда се само от администратора</span>
          </div>
          <ul className="mt-1.5 space-y-1.5">
            {open.map(g => (
              <li key={g.key} className="text-[13px] text-amber-900 leading-snug">
                <div className="flex items-start gap-2">
                  <span className="flex-1">
                    <b className="font-medium tabular-nums">{when(g)}</b>{' '}
                    <b className="font-medium">{g.name}</b> ({g.what}) — {g.why}.
                  </span>
                  {asking !== g.key && (
                    <button onClick={() => { setAsking(g.key); setNote('') }}
                      className="shrink-0 text-[12px] px-2 py-0.5 rounded-lg border border-amber-300 bg-white/70 hover:bg-white text-amber-800">
                      Знам
                    </button>
                  )}
                </div>
                {asking === g.key && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <input autoFocus value={note} onChange={e => setNote(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') ack(g.key); if (e.key === 'Escape') setAsking(null) }}
                      placeholder="Бележка (по желание) — напр. „терапиите се поемат от колегите“"
                      className="flex-1 min-w-[220px] text-[13px] px-2.5 py-1 rounded-lg border border-amber-300 bg-white focus:outline-none focus:ring-2 focus:ring-amber-200" />
                    <button disabled={busy} onClick={() => ack(g.key)}
                      className="text-[12px] px-2.5 py-1 rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50">
                      {busy ? <Loader2 size={12} className="animate-spin" /> : 'Потвърди'}
                    </button>
                    <button onClick={() => setAsking(null)} className="text-[12px] text-amber-700 hover:underline">Отказ</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] text-amber-700">Кой поема — запис „По образец“ (раздел по-долу) или заместване в общия списък. „Знам“ — ако е известно и е съзнателно така.</p>
        </div>
      )}
      {acked.length > 0 && (
        <div className="px-1 text-[12px] text-slate-500">
          <button onClick={() => setShowAcked(v => !v)} className="hover:underline">
            ✓ Потвърдени като известни: {acked.length} {showAcked ? '▴' : '▾'}
          </button>
          {showAcked && (
            <ul className="mt-1 space-y-1">
              {acked.map(g => (
                <li key={g.key} className="flex items-start gap-2">
                  <span className="flex-1">
                    <span className="tabular-nums">{when(g)}</span> {g.name} ({g.what})
                    {g.ack?.note ? <> — <i>{g.ack.note}</i></> : null}
                    <span className="text-slate-400"> · {g.ack?.by}, {fmt(g.ack!.at)}</span>
                  </span>
                  <button disabled={busy} onClick={() => run(unackCoverage(g.key))}
                    className="shrink-0 text-[11px] text-slate-500 hover:text-slate-800 hover:underline">върни</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export default function ObrazecPanel({ rows, allStaff, activeStaff, onEdit }: {
  rows: SubRow[]
  allStaff: (Staff & { is_active?: boolean | null })[]
  activeStaff: Staff[]
  onEdit: (r: SubRow) => void
}) {
  const supabase = createClient()
  const router = useRouter()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [titular, setTitular] = useState('')
  const [repl, setRepl] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [kt, setKt] = useState('163')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const reset = () => { setTitular(''); setRepl(''); setFrom(''); setTo(''); setKt('163'); setNote(''); setOpen(false) }

  const sorted = [...rows].sort((a, b) => b.dateFrom.localeCompare(a.dateFrom))

  // съобщенията на базата за „по образец“ са на български (длъжност, вече на друго място) — показват се както са
  const errText = (m: string) => /cover_type/.test(m) ? 'Пуснете SQL файла 2026-12-10_substitution_cover_contract.sql'
    : /[а-яА-Я]/.test(m) ? m : 'Грешка при запис'
  async function save() {
    if (!titular || !repl || !from || !to) { toast('Титуляр, назначен и период са задължителни', 'error'); return }
    if (titular === repl) { toast('Назначеният не може да е самият титуляр', 'error'); return }
    if (!isOpenEnd(to) && to < from) { toast('„До“ е преди „от“', 'error'); return }
    setSaving(true)
    try {
      const fields = {
        substitute_staff_id: repl, date_from: from, date_to: to, reason: reasonFromKt(kt), kt_article: kt,
        bsch_eligible: false, over_norm: false, no_order_needed: true, cover_type: 'contract', note: note.trim() || null,
      }
      // титулярят вече има отсъствие за тези дни (напр. „не се замества“) → то става „по образец“, не се въвежда второ
      const { data: ex } = await supabase.from('substitutions')
        .select('id, date_from, date_to, substitute_staff_id, substitution_order_id, manual_order_number')
        .eq('absent_staff_id', titular).lte('date_from', to).gte('date_to', from)
      const list = ex || []
      if (list.length > 1) { toast('Титулярят има няколко отсъствия в този период — оправете ги в общия списък и опитайте пак', 'error'); return }
      if (list.length === 1) {
        const e: any = list[0]
        if (e.substitution_order_id || e.manual_order_number) { toast(`Титулярят има отсъствие ${period(e.date_from, e.date_to)} с издадена заповед — то не се пипа. Въведете „По образец“ след него.`, 'error'); return }
        const { count } = await supabase.from('substitution_assignments').select('id', { count: 'exact', head: true }).eq('substitution_id', e.id)
        if (e.substitute_staff_id || (count || 0) > 0) { toast(`Титулярят има отсъствие ${period(e.date_from, e.date_to)} със заместник — оправете го в общия списък`, 'error'); return }
        if (e.date_from < from) {
          // отсъствието е започнало ПРЕДИ „по образец“ → то остава до деня преди, а „по образец“ е нов запис (началото не се губи)
          const dayBefore = new Date(from + 'T12:00:00Z'); dayBefore.setUTCDate(dayBefore.getUTCDate() - 1)
          const cut = dayBefore.toISOString().slice(0, 10)
          if (!await confirmDialog(`Титулярят вече има отсъствие ${period(e.date_from, e.date_to)}.\nТо ще остане до ${fmt(cut)}, а от ${fmt(from)} — „По образец“.`)) return
          const { error: uErr } = await supabase.from('substitutions').update({ date_to: cut }).eq('id', e.id)
          if (uErr) { toast(errText(uErr.message), 'error'); return }
          const { error } = await supabase.from('substitutions').insert({ absent_staff_id: titular, ...fields })
          if (error) { await supabase.from('substitutions').update({ date_to: e.date_to }).eq('id', e.id); toast(errText(error.message), 'error'); return }
          toast('Записано — „По образец“'); reset(); router.refresh(); return
        }
        if (!await confirmDialog(`Титулярят вече има въведено отсъствие ${period(e.date_from, e.date_to)}.\nТо ще стане „По образец“ с новия период и назначения.`)) return
        const { error } = await supabase.from('substitutions').update(fields).eq('id', e.id)
        if (error) { toast(errText(error.message), 'error'); return }
      } else {
        const { error } = await supabase.from('substitutions').insert({ absent_staff_id: titular, ...fields })
        if (error) { toast(errText(error.message), 'error'); return }
      }
      toast('Записано — „По образец“')
      reset()
      router.refresh()
    } catch {
      toast('Записът не мина — презаредете страницата (F5) и опитайте пак', 'error')
    } finally {
      setSaving(false)
    }
  }

  const inp = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-slate-400'
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <p className="text-[13px] text-slate-600 max-w-2xl leading-relaxed">
          Служител, назначен на мястото на титуляр до завръщането му (в НЕИСПУО — номерът на титуляря с буква, напр. 53 → 53а).
          Без лекторски и без заповед. За периода <b className="font-medium text-slate-800">часовете на назначения са часовете на титуляря</b> —
          ако назначеният отсъства, заповедта и лекторските на заместника му се смятат с тях.
        </p>
        {!open && (
          <button type="button" onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-4 py-2 rounded-xl border-2 border-[#0f2240] text-[#0f2240] bg-white hover:bg-[#0f2240] hover:text-white transition-all">
            <Plus size={14} /> Нов запис по образец
          </button>
        )}
      </div>

      {open && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h3 className="text-sm font-medium text-[#0f2240]">Нов запис по образец</h3>
            <button type="button" onClick={reset} className="p-1 rounded-lg text-slate-400 hover:text-slate-700"><X size={16} /></button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-500 mb-1">Титуляр (отсъства) *</span>
              <PersonCombo people={allStaff} value={titular} onChange={setTitular} placeholder="Кой отсъства…" excludeId={repl} />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-500 mb-1">Назначен на негово място *</span>
              <PersonCombo people={activeStaff} value={repl} onChange={setRepl} placeholder="Кой е назначен…" excludeId={titular} />
              <span className="block mt-1 text-[11px] text-slate-400">Новоназначен, който още не е в JORDAN, първо се добавя в „Служители“.</span>
            </label>
            <label className="block">
              <span className="block text-xs text-slate-500 mb-1">От *</span>
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} className={inp} />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-500 mb-1">До *</span>
              {isOpenEnd(to) ? (
                <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">
                  <span className="flex-1">до завръщане (не се знае)</span>
                  <button type="button" onClick={() => setTo('')} className="p-0.5 rounded text-amber-700 hover:bg-amber-100"><X size={14} /></button>
                </div>
              ) : (
                <>
                  <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={inp} />
                  <button type="button" onClick={() => setTo(OPEN_END)} className="mt-1 text-[11px] text-slate-500 hover:text-[#0f2240] underline decoration-dotted underline-offset-2">не се знае до кога</button>
                </>
              )}
            </label>
            <label className="block">
              <span className="block text-xs text-slate-500 mb-1">Отсъствие на титуляря</span>
              <select value={kt} onChange={e => setKt(e.target.value)} className={inp}>
                {KT_OBRAZEC.map(k => <option key={k.v} value={k.v}>{k.l}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="block text-xs text-slate-500 mb-1">Договор / споразумение</span>
              <input value={note} onChange={e => setNote(e.target.value)} placeholder="№ и дата (по желание)" className={inp} />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={reset} className="px-4 py-2 rounded-xl text-sm text-slate-600 bg-slate-100 hover:bg-slate-200">Отказ</button>
            <button type="button" onClick={save} disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium text-white bg-[#0f2240] hover:bg-[#1a3560] disabled:opacity-60">
              {saving && <Loader2 size={14} className="animate-spin" />} Запази
            </button>
          </div>
        </div>
      )}

      {sorted.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl px-6 py-10 text-center text-sm text-slate-500">Още няма записи по образец.</div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="hidden md:grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_40px] gap-3 px-4 py-2 bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
            <span>Титуляр</span><span>Назначен на негово място</span><span>Период</span><span>Договор</span><span />
          </div>
          {sorted.map(r => {
            const today = new Date().toISOString().slice(0, 10)
            const past = !isOpenEnd(r.dateTo) && r.dateTo < today
            return (
              <div key={r.id} className={`grid grid-cols-1 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_40px] gap-1 md:gap-3 px-4 py-2.5 border-b border-slate-100 last:border-b-0 items-center ${past ? 'opacity-60' : ''}`}>
                <span className="text-sm text-slate-800">{r.absentName}</span>
                <span className="text-sm text-slate-800">{r.substituteName || <span className="text-amber-700">— не е избран</span>}</span>
                <span className="text-[13px] text-slate-600 tabular-nums">{period(r.dateFrom, r.dateTo)}{past ? ' · приключил' : ''}</span>
                <span className="text-[13px] text-slate-500 truncate">{r.contractNote || '—'}</span>
                <button type="button" onClick={() => onEdit(r)} title="Редактирай" className="justify-self-end p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"><Pencil size={14} /></button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
