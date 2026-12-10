'use client'
import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Pencil, Trash2, FileDown, Loader2, Lock, X, Check, Info } from 'lucide-react'
import { notify, confirmDialog } from '@/components/ui/Toast'
import { sofiaTodayIso } from '@/lib/declaration-periods'
import { schoolMonths, defaultWsMonth, workshopHours, hoursText, eurText, sumOf, dmy, type Workshop } from '@/lib/parent-workshops'
import { saveWorkshop, deleteWorkshop } from './actions'
import { logDeclGenerated } from '@/lib/decl-log-actions'

type CheckLite = { from: string; locked: boolean; paid: boolean; received: boolean }
interface Props {
  ready: boolean; isLeader: boolean; name: string; position: string; yearName: string
  orderRef: string; hasOrder: boolean; rate: number; workshops: Workshop[]; checks: CheckLite[]
}
type Form = { id?: string; date: string; timeFrom: string; timeTo: string; topic: string; parents: string }

export default function WorkshopsClient(p: Props) {
  const router = useRouter()
  const today = sofiaTodayIso()
  const months = useMemo(() => schoolMonths(today), [today])
  const [monthKey, setMonthKey] = useState(() => defaultWsMonth(months, today).key)
  const month = months.find(m => m.key === monthKey) || months[0]
  const list = p.workshops.filter(w => w.date >= month.from && w.date <= month.to)
  const hours = Math.round(list.reduce((a, w) => a + workshopHours(w.timeFrom, w.timeTo), 0) * 100) / 100
  const check = p.checks.find(c => c.from === month.from)
  const locked = !!check?.locked

  const blank = (): Form => ({ date: today >= month.from && today <= month.to ? today : month.from, timeFrom: '', timeTo: '', topic: '', parents: '' })
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState<'' | 'save' | 'word' | string>('')
  const f = form
  const formHours = f ? workshopHours(f.timeFrom, f.timeTo) : 0

  if (!p.ready) return <Note tone="amber">Модулът още не е включен — трябва да се пусне SQL файлът 2026-12-07_parent_workshops.sql.</Note>
  if (!p.isLeader) return <Note tone="slate">Не сте в списъка на водещите по заповедта за „Работилници за родители“ за {p.yearName || 'учебната година'}. Ако водите работилници, обърнете се към ЗДУД.</Note>

  async function save() {
    if (!f) return
    setBusy('save')
    const res: any = await saveWorkshop({ id: f.id, date: f.date, timeFrom: f.timeFrom, timeTo: f.timeTo, topic: f.topic, parents: Number(f.parents) || 0 })
    setBusy('')
    if (res?.error) { notify(res.error); return }
    notify(f.id ? 'Записано' : 'Работилницата е добавена', 'success')
    // ако датата е в друг месец — отиваме там
    const m = months.find(x => f.date >= x.from && f.date <= x.to)
    if (m) setMonthKey(m.key)
    setForm(null)
    router.refresh()
  }
  async function remove(w: Workshop) {
    if (!await confirmDialog(`Да се изтрие работилницата от ${dmy(w.date)} „${w.topic}“?`, { danger: true, confirmLabel: 'Изтрий' })) return
    setBusy(w.id)
    const res: any = await deleteWorkshop(w.id)
    setBusy('')
    if (res?.error) { notify(res.error); return }
    router.refresh()
  }
  async function word() {
    if (!list.length) return
    setBusy('word')
    try {
      const { generateWorkshopDeclarations } = await import('@/lib/docx-workshops')
      await generateWorkshopDeclarations([{ name: p.name, position: p.position, monthLabel: month.label, orderRef: p.orderRef, rate: p.rate, items: list }])
      logDeclGenerated({ from: month.from, to: month.to, hours: { workshop: hours } }).catch(() => {})
      if (!p.hasOrder) notify('Заповедта още не е вързана — в декларацията е „Заповед № …“. Обърнете се към ЗДУД.')
    } catch (e: any) { notify(`Word файлът не се създаде: ${e?.message || e}`) }
    setBusy('')
  }

  const countIn = (from: string, to: string) => p.workshops.filter(w => w.date >= from && w.date <= to).length

  return (
    <div className="space-y-5">
      {/* заповед и ставка */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-500 font-light px-1">
        <span>{p.hasOrder ? p.orderRef : <span className="text-amber-700">Заповедта още не е вързана</span>}</span>
        <span>Ставка: <span className="text-slate-700 font-normal">{eurText(p.rate)} € / астр. час</span></span>
      </div>

      {/* месеци */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <div className="text-[10px] uppercase tracking-widest text-slate-400 mb-2">Месец</div>
        <div className="flex flex-wrap gap-1.5">
          {months.map(m => {
            const n = countIn(m.from, m.to)
            return (
              <button key={m.key} onClick={() => { setMonthKey(m.key); setForm(null) }}
                className={`px-3 py-1.5 rounded-lg text-sm transition border ${m.key === monthKey ? 'bg-rose-50 border-rose-200 text-rose-800 font-medium'
                  : m.past || m.current ? 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50' : 'bg-white border-dashed border-slate-200 text-slate-300'}`}>
                {m.label.replace(/\s\d{4}$/, '')}{n > 0 && <span className="ml-1.5 text-[10px] px-1.5 rounded-full bg-slate-100 text-slate-500">{n}</span>}
              </button>
            )
          })}
        </div>
      </div>

      {/* обобщение за месеца */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm text-slate-800 capitalize">{month.label}</div>
          <div className="text-[13px] text-slate-500 font-light mt-0.5">
            {list.length} {list.length === 1 ? 'работилница' : 'работилници'} · {hoursText(hours)} астр. ч. × {eurText(p.rate)} € = <span className="text-slate-800 font-normal">{eurText(sumOf(hours, p.rate))} €</span>
          </div>
          {check && (
            <div className={`inline-flex items-center gap-1.5 mt-2 text-[11px] px-2 py-0.5 rounded-full border ${check.paid ? 'bg-slate-100 text-slate-500 border-slate-200' : check.locked ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-sky-50 text-sky-700 border-sky-200'}`}>
              {check.locked && <Lock size={11} />}{check.paid ? 'изплатена' : check.locked ? 'проверена — месецът е заключен' : 'декларацията е получена'}
            </div>
          )}
        </div>
        <button onClick={word} disabled={!list.length || busy === 'word'}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium text-white bg-[#0f2240] hover:bg-[#1a3358] shadow-sm disabled:opacity-40">
          {busy === 'word' ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />} Декларация за месеца
        </button>
      </div>

      {/* списък */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <div className="text-sm font-medium text-slate-700">Проведени работилници</div>
          {!locked && !f && (
            <button onClick={() => setForm(blank())} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100">
              <Plus size={14} /> Нова работилница
            </button>
          )}
        </div>

        {f && (
          <div className="px-4 py-4 bg-slate-50/60 border-b border-slate-100">
            <div className="grid grid-cols-2 sm:grid-cols-[150px_110px_110px_1fr_110px] gap-3">
              <L label="Дата"><input type="date" value={f.date} min={months[0].from} max={months[months.length - 1].to} onChange={e => setForm({ ...f, date: e.target.value })} className={inp} /></L>
              <L label="От"><input type="time" value={f.timeFrom} onChange={e => setForm({ ...f, timeFrom: e.target.value })} className={inp} /></L>
              <L label="До"><input type="time" value={f.timeTo} onChange={e => setForm({ ...f, timeTo: e.target.value })} className={inp} /></L>
              <L label="Тема" wide><input value={f.topic} onChange={e => setForm({ ...f, topic: e.target.value })} placeholder="напр. Активно слушане" className={inp} /></L>
              <L label="Родители"><input type="number" min={0} value={f.parents} onChange={e => setForm({ ...f, parents: e.target.value })} className={inp} /></L>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <span className="text-xs text-slate-500 font-light">{formHours > 0 ? `${hoursText(formHours)} астр. ч. · ${eurText(sumOf(formHours, p.rate))} €` : 'Продължителността се смята от „от“ и „до“'}</span>
              <div className="ml-auto flex gap-2">
                <button onClick={() => setForm(null)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-slate-600 bg-white border border-slate-200 hover:bg-slate-50"><X size={13} /> Отказ</button>
                <button onClick={save} disabled={busy === 'save'} className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-medium text-white bg-[#0f2240] hover:bg-[#1a3358] disabled:opacity-50">
                  {busy === 'save' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Запази
                </button>
              </div>
            </div>
          </div>
        )}

        {list.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-400 font-light">Няма записани работилници за {month.label}.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {list.map((w, i) => {
              const h = workshopHours(w.timeFrom, w.timeTo)
              return (
                <div key={w.id} className={`flex items-center gap-3 px-4 py-2.5 ${i % 2 ? 'bg-slate-50/40' : ''}`}>
                  <div className="w-24 shrink-0 text-sm text-slate-700 tabular-nums">{dmy(w.date).slice(0, 5)}<div className="text-[11px] text-slate-400 font-light">{w.timeFrom} – {w.timeTo}</div></div>
                  <div className="flex-1 min-w-0 text-sm text-slate-700 truncate">{w.topic}</div>
                  <div className="w-20 text-right text-sm text-slate-600 tabular-nums">{hoursText(h)} ч.</div>
                  <div className="w-24 text-right text-[12px] text-slate-400 font-light">{w.parents} род.</div>
                  {!locked ? (
                    <div className="flex gap-0.5">
                      <button onClick={() => setForm({ id: w.id, date: w.date, timeFrom: w.timeFrom, timeTo: w.timeTo, topic: w.topic, parents: String(w.parents || '') })}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2240] hover:bg-slate-100" title="Редакция"><Pencil size={14} /></button>
                      <button onClick={() => remove(w)} disabled={busy === w.id} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="Изтрий">
                        {busy === w.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                      </button>
                    </div>
                  ) : <Lock size={13} className="text-slate-300 mx-2" />}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <p className="flex items-start gap-1.5 text-[12px] text-slate-400 font-light px-1">
        <Info size={13} className="mt-0.5 shrink-0" />
        Записвайте всяка работилница след провеждането ѝ. След месеца изтеглете декларацията, подпишете я и я предайте до 10-о число. Ако двама водят заедно, всеки записва работилницата при себе си.
      </p>
    </div>
  )
}

const inp = 'w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none focus:border-[#0f2240] focus:ring-2 focus:ring-[#0f2240]/10'
function L({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <label className={`block ${wide ? 'col-span-2 sm:col-span-1' : ''}`}><span className="block text-[11px] text-slate-500 mb-1">{label}</span>{children}</label>
}
function Note({ tone, children }: { tone: 'amber' | 'slate'; children: React.ReactNode }) {
  return <div className={`px-4 py-3 rounded-xl border text-sm font-light ${tone === 'amber' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-white text-slate-600'}`}>{children}</div>
}
