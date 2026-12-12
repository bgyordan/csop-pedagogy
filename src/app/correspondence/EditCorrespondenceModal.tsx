'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { X, Loader2, Save, Lock, CalendarRange, Plus } from 'lucide-react'
import { FormSection, FileDrop, useFormKeys, KeysHint } from '@/components/registry/FormParts'
import { notify } from '@/components/ui/Toast'
import { getLeaveLinks, saveLeaveEdits, type LeaveLink } from './actions'
import { inst } from '@/lib/institution'

const EXTERNAL_SUGGESTIONS = [
  'МОН — Министерство на образованието и науката',
  'РУО — Варна', 'Община Варна', 'РЦПППО — Варна',
  'Агенция за социално подпомагане', 'РЗОК — Варна',
  'НОИ — Варна', 'Дирекция "Социално подпомагане"',
]

// имената — от „Служители“ (lib/institution), не вписани в кода
const internalPersons = () => [
  `${inst().director} — Директор`,
  'Йордан Йорданов — ЗДАСД',
  `${inst().zdud} — ЗДУД`,
  `${inst().accountant} — Счетоводство`,
]

interface NomItem { item_code: string; name: string; section_code: string }

interface Props {
  item: any
  onClose: () => void
  staff?: { first_name: string; last_name: string }[]   // колегите — подсказки за „От кого“ / „До кого“
}

export default function EditCorrespondenceModal({ item, onClose, staff = [] }: Props) {
  const personSuggestions = [
    ...staff.map(x => `${x.first_name} ${x.last_name}`).sort((a, b) => a.localeCompare(b, 'bg')),
    ...EXTERNAL_SUGGESTIONS,
  ]
  const router = useRouter()
  const supabase = createClient()

  const [saving, setSaving] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useFormKeys(rootRef, onClose)
  const [date, setDate] = useState(item.date || '')
  const [fromWhom, setFromWhom] = useState(item.from_whom || '')
  const [toWhom, setToWhom] = useState(item.to_whom || '')
  const [subject, setSubject] = useState(item.subject || '')
  const [description, setDescription] = useState(item.description || '')
  const [nomenclatureItem, setNomenclatureItem] = useState(item.nomenclature_item || '')
  const [newFile, setNewFile] = useState<File | null>(null)

  const [nomenclature, setNomenclature] = useState<NomItem[]>([])
  // молба за отпуск → свързаните отсъствия (периодът се сменя и там)
  const [leave, setLeave] = useState<LeaveLink[]>([])
  // окончателният списък с периоди: id — съществуващо отсъствие, без id — нов период
  type P = { key: string; id?: string; from: string; to: string }
  const [periods, setPeriods] = useState<P[]>([])
  useEffect(() => {
    if (item.direction !== 'incoming' || !item.staff_id) return
    getLeaveLinks(item.id).then(r => {
      setLeave(r.absences)
      setPeriods(r.absences.map(a => ({ key: a.id, id: a.id, from: a.from, to: a.to })))
    }).catch(() => {})
  }, [item.id])
  const anyLocked = leave.some(a => a.locked)
  const setP = (key: string, patch: Partial<P>) => setPeriods(ps => ps.map(p => p.key === key ? { ...p, ...patch } : p))

  const dir = item.direction

  useEffect(() => {
    supabase.from('nomenclature_items')
      .select('item_code, name, section_code')
      .eq('for_correspondence', true)
      .order('item_code')
      .then(({ data }) => setNomenclature(data || []))
  }, [])

  async function handleSave() {
    if (!subject) return
    setSaving(true)

    // периодите на отпуска → отсъствията (+ текстът в забележката)
    let desc = description
    const d = (x: string) => x.split('-').reverse().join('.')
    const lbl = (f: string, t: string) => f === t ? d(f) : `${d(f)}–${d(t)}`
    const all = (xs: { from: string; to: string }[]) => [...xs].sort((a, b) => a.from.localeCompare(b.from)).map(p => lbl(p.from, p.to)).join(', ')
    const changed = periods.length !== leave.length || periods.some(p => { const a = leave.find(x => x.id === p.id); return !a || a.from !== p.from || a.to !== p.to })
    if (changed || (leave.length && date !== item.date)) {
      const res: any = await saveLeaveEdits(item.id, date, periods.map(p => ({ id: p.id, from: p.from, to: p.to })))
      if (res?.error) { notify(res.error); setSaving(false); return }
      if (changed) {
        const oldL = all(leave), newL = all(periods)
        if (desc.includes(oldL)) desc = desc.replace(oldL, newL)
        else periods.forEach(p => { const a = leave.find(x => x.id === p.id); if (a) desc = desc.replace(lbl(a.from, a.to), lbl(p.from, p.to)) })
        // забележката е пипана на ръка и старият период не е намерен в нея → казваме, вместо да мълчим
        if (oldL !== newL && desc === description && description.trim()) notify(`Отсъствието е с новия период (${newL}), но текстът в забележката не се обнови сам — поправете го на ръка.`)
      }
    }

    let fileUrl = item.file_url
    let fileName = item.file_name

    if (newFile) {
      const currentYear = new Date().getFullYear()
      const ext = newFile.name.split('.').pop()
      const filePath = `correspondence/${currentYear}/${Date.now()}.${ext}`
      const { error: uploadError } = await supabase.storage.from('documents').upload(filePath, newFile, { upsert: true })
      if (!uploadError) { fileUrl = filePath; fileName = newFile.name }
      else notify('Файлът НЕ се качи — записът е без файл. Опитайте пак от „качи файл“ на реда.', 'error')
    }

        const { error } = await supabase.from('correspondence').update({
      date,
      from_whom: fromWhom || null,
      to_whom: toWhom || null,
      subject,
      description: desc || null,
      nomenclature_item: nomenclatureItem || null,
      file_url: fileUrl || null,
      file_name: fileName || null,
      is_reserved: false,
    }).eq('id', item.id)

    if (error) { notify(`Грешка: ${error.message}`); setSaving(false); return }
    setSaving(false)
    onClose()
    router.refresh()
  }

  // Групиране по секция за падащото меню
  const bySection = nomenclature.reduce((acc, n) => {
    if (!acc[n.section_code]) acc[n.section_code] = []
    acc[n.section_code].push(n)
    return acc
  }, {} as Record<string, NomItem[]>)

  const LBL = 'block text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5'
  const kindLabel = dir === 'outgoing' ? 'изходящ' : dir === 'internal' ? 'вътрешен' : 'входящ'

  return (
    <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div ref={rootRef} className="bg-white rounded-3xl border border-slate-200/80 max-w-3xl w-full shadow-2xl animate-in fade-in zoom-in-95 duration-200 flex flex-col" style={{ maxHeight: '92vh' }}>

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 flex-shrink-0">
          <div>
            <div className="text-[11px] text-slate-500 uppercase tracking-widest">Редакция — {kindLabel}</div>
            <div className="text-lg font-medium text-[#0f2240] tabular-nums leading-tight mt-0.5">№ {item.number}</div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-xl text-slate-400">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid md:grid-cols-[1.2fr_1fr] gap-6">
            <FormSection title="Данни">
              <div>
                <label className={LBL}>Дата</label>
                <input type="date" value={date} onChange={e => setDate(e.target.value)} className="input w-44" />
              </div>

              {dir === 'incoming' && (
                <div>
                  <label className={LBL}>От кого</label>
                  <input type="text" list="from-list" value={fromWhom} onChange={e => setFromWhom(e.target.value)}
                    placeholder="институция или лице" className="input w-full" />
                  <datalist id="from-list">{personSuggestions.map(s => <option key={s} value={s} />)}</datalist>
                </div>
              )}

              {dir === 'outgoing' && (
                <div>
                  <label className={LBL}>До кого</label>
                  <input type="text" list="to-list" value={toWhom} onChange={e => setToWhom(e.target.value)}
                    placeholder="институция или лице" className="input w-full" />
                  <datalist id="to-list">{personSuggestions.map(s => <option key={s} value={s} />)}</datalist>
                </div>
              )}

              {dir === 'internal' && (
                <div>
                  <label className={LBL}>От кого</label>
                  <input type="text" list="internal-list" value={fromWhom} onChange={e => setFromWhom(e.target.value)}
                    placeholder="длъжностно лице" className="input w-full" />
                  <datalist id="internal-list">{internalPersons().map(s => <option key={s} value={s} />)}</datalist>
                </div>
              )}

              <div>
                <label className={LBL}>Относно *</label>
                <input type="text" value={subject} onChange={e => setSubject(e.target.value)}
                  required className="input w-full" />
              </div>

              {leave.length > 0 && (
                <div className="rounded-2xl border border-sky-100 bg-sky-50/40 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-sky-800 uppercase tracking-wider">
                    <CalendarRange size={13} /> Отпуск — {periods.length > 1 ? 'периоди' : 'период'} в „Отсъствия и замествания“
                  </div>
                  {periods.map((v, i) => {
                    const a = leave.find(x => x.id === v.id)
                    const lockedRow = !!a?.locked
                    return (
                      <div key={v.key}>
                        <div className="flex flex-wrap items-center gap-2">
                          {periods.length > 1 && <span className="w-4 text-[11px] text-slate-400 tabular-nums">{i + 1}.</span>}
                          <input type="date" value={v.from} disabled={lockedRow}
                            onChange={e => setP(v.key, { from: e.target.value, to: v.to && v.to < e.target.value ? e.target.value : v.to })}
                            className="input w-40 disabled:opacity-60" />
                          <span className="text-slate-400">–</span>
                          <input type="date" value={v.to} min={v.from} disabled={lockedRow}
                            onChange={e => setP(v.key, { to: e.target.value })}
                            className="input w-40 disabled:opacity-60" />
                          {a?.substituteName && <span className="text-[11px] text-slate-500 font-light">зам. {a.substituteName}</span>}
                          {!anyLocked && periods.length > 1 && (
                            <button type="button" onClick={() => setPeriods(ps => ps.filter(p => p.key !== v.key))} title="Махни периода"
                              className="p-1.5 rounded-lg text-slate-300 hover:text-rose-600 hover:bg-rose-50"><X size={14} /></button>
                          )}
                        </div>
                        {lockedRow && <div className="flex items-center gap-1 mt-1 text-[11px] text-amber-700"><Lock size={11} /> {a!.lockReason}</div>}
                      </div>
                    )
                  })}
                  {!anyLocked && (
                    <button type="button" onClick={() => setPeriods(ps => [...ps, { key: `n${Date.now()}`, from: '', to: '' }])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] text-sky-800 hover:bg-sky-100">
                      <Plus size={13} /> Добави период
                    </button>
                  )}
                  <div className="text-[11px] text-slate-500 font-light">Периодите се записват и в отсъствието, и в текста на забележката.</div>
                </div>
              )}

              <div>
                <label className={LBL}>Забележка</label>
                <textarea rows={3} value={description} onChange={e => setDescription(e.target.value)}
                  className="input w-full resize-none" />
              </div>
            </FormSection>

            <div className="space-y-6 md:border-l md:border-slate-200 md:pl-6">
              <FormSection title="Архивен индекс">
                <select value={nomenclatureItem} onChange={e => setNomenclatureItem(e.target.value)} className="input w-full cursor-pointer">
                  <option value="">— Без индекс —</option>
                  {Object.entries(bySection).map(([section, items]) => (
                    <optgroup key={section} label={section}>
                      {items.map(n => (
                        <option key={n.item_code} value={n.item_code}>{n.item_code} — {n.name}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </FormSection>

              <FormSection title="Файл">
                <FileDrop file={newFile} onFile={setNewFile} currentName={item.file_name} missing={!item.file_url && !item.is_reserved} />
              </FormSection>
            </div>
          </div>
        </div>

        <div className="flex gap-2 justify-end items-center px-6 py-4 border-t border-slate-100 flex-shrink-0">
          <KeysHint submitLabel="записва" />
          <button type="button" onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium">
            Отказ
          </button>
          <button type="button" data-primary onClick={handleSave} disabled={saving || !subject}
            className="px-5 py-2 text-white rounded-xl text-xs font-medium flex items-center gap-2 whitespace-nowrap disabled:opacity-60 shadow-sm hover:opacity-90"
            style={{ backgroundColor: '#0f2240' }}>
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
            {saving ? 'Запазване…' : 'Запази промените'}
          </button>
        </div>
      </div>
    </div>
  )
}
