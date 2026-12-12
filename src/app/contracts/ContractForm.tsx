'use client'

import { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { X, Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { nextContractNumber } from '@/lib/delo-seq'
import { FormSection, FileDrop, useFormKeys, KeysHint } from '@/components/registry/FormParts'
import { notify } from '@/components/ui/Toast'
import {
  CONTRACT_KINDS, CONTRACT_BASIS, TERM_TYPES, type TermType,
  computeEnd, todayIso, daysBetween, noticeDeadline,
} from '@/lib/contracts'

type Staff = { id: string; first_name: string; last_name: string }

interface Props {
  item?: any | null                 // редакция; без него — нов договор
  contracts: any[]                  // за „анекс към“ и подсказките за контрагент
  staff: Staff[]
  currentUserId: string
  onClose: () => void
  presetParentId?: string | null    // „Нов анекс“ от прегледа на договор
}

const LBL = 'block text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5'
const SQL_HINT = 'Пуснете SQL файла supabase/migrations/2026-12-10_contracts_fields.sql (новите полета на договорите).'

// Общата форма за нов договор и за редакция
export default function ContractForm({ item, contracts, staff, currentUserId, onClose, presetParentId = null }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const rootRef = useRef<HTMLDivElement>(null)
  useFormKeys(rootRef, onClose)
  const isEdit = !!item
  const today = todayIso()
  const parentPreset = presetParentId ? contracts.find(c => c.id === presetParentId) : null

  const [saving, setSaving] = useState(false)
  const [saveAction, setSaveAction] = useState<'close' | 'new'>('close')
  const [number, setNumber] = useState(item?.number || '')
  const [date, setDate] = useState(item?.date || today)
  const [isAnnex, setIsAnnex] = useState(!!(item?.parent_id || presetParentId))
  const [parentId, setParentId] = useState<string>(item?.parent_id || presetParentId || '')
  const [kind, setKind] = useState(item?.kind || parentPreset?.kind || '')
  const [counterparty, setCounterparty] = useState(item?.counterparty || parentPreset?.counterparty || '')
  const [eik, setEik] = useState(item?.counterparty_eik || parentPreset?.counterparty_eik || '')
  const [subject, setSubject] = useState(item?.subject || (parentPreset ? `Анекс към ${parentPreset.number} — ` : ''))
  const [valueNet, setValueNet] = useState(item?.value_net != null ? String(item.value_net) : '')
  const [valueGross, setValueGross] = useState(item?.value_gross != null ? String(item.value_gross) : '')
  const [basis, setBasis] = useState(item?.basis || parentPreset?.basis || '')
  const [responsibleId, setResponsibleId] = useState(item?.responsible_id || parentPreset?.responsible_id || '')
  const [startDate, setStartDate] = useState(item?.start_date || today)
  const [termType, setTermType] = useState<TermType>(item?.term_type || (isEdit ? 'until_date' : 'months'))
  const [termValue, setTermValue] = useState(item?.term_value ? String(item.term_value) : '')
  const [untilDate, setUntilDate] = useState(item?.end_date || '')
  const [autoRenew, setAutoRenew] = useState(!!item?.auto_renew)
  const [noticeDays, setNoticeDays] = useState(item?.notice_days ? String(item.notice_days) : '')
  const [remindDays, setRemindDays] = useState(String(item?.remind_days ?? 30))
  const [description, setDescription] = useState(item?.description || '')
  const [terminatedOn, setTerminatedOn] = useState(item?.terminated_on || '')
  const [terminationReason, setTerminationReason] = useState(item?.termination_reason || '')
  const [file, setFile] = useState<File | null>(null)

  const endDate = computeEnd(startDate, termType, parseInt(termValue) || null, untilDate)
  const daysLeft = endDate ? daysBetween(today, endDate) : null
  const noticeBy = noticeDeadline(endDate, parseInt(noticeDays) || null)

  // подсказки: контрагентите от досегашните договори (с ЕИК, ако го има)
  const known = useMemo(() => {
    const m = new Map<string, string>()
    contracts.forEach(c => { if (c.counterparty && !m.get(c.counterparty)) m.set(c.counterparty, c.counterparty_eik || '') })
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'bg'))
  }, [contracts])
  const parents = useMemo(() => contracts.filter(c => !c.parent_id && c.id !== item?.id)
    .sort((a, b) => String(b.date).localeCompare(String(a.date))), [contracts, item?.id])

  function onCounterparty(v: string) {
    setCounterparty(v)
    const hit = known.find(([n]) => n === v)
    if (hit && hit[1] && !eik) setEik(hit[1])
  }
  function onParent(id: string) {
    setParentId(id)
    const p = contracts.find(c => c.id === id)
    if (p) {
      if (!counterparty) setCounterparty(p.counterparty || '')
      if (!eik) setEik(p.counterparty_eik || '')
      if (!kind) setKind(p.kind || '')
      if (!responsibleId) setResponsibleId(p.responsible_id || '')
      if (!subject) setSubject(`Анекс към ${p.number} — `)
    }
  }
  const num = (s: string) => s.trim() === '' ? null : Number(s.replace(',', '.'))

  function reset() {
    setIsAnnex(false); setParentId(''); setKind(''); setCounterparty(''); setEik(''); setSubject('')
    setValueNet(''); setValueGross(''); setBasis(''); setResponsibleId(''); setStartDate(today)
    setTermType('months'); setTermValue(''); setUntilDate(''); setAutoRenew(false); setNoticeDays('')
    setRemindDays('30'); setDescription(''); setFile(null); setDate(today)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!counterparty.trim() || !subject.trim()) return
    if (isAnnex && !parentId) { notify('Изберете към кой договор е анексът'); return }
    if ((termType === 'months' || termType === 'days') && !(parseInt(termValue) > 0)) { notify('Въведете срока (брой месеци или дни)'); return }
    if (termType === 'until_date' && !untilDate) { notify('Въведете крайната дата'); return }
    if (terminatedOn && !terminationReason.trim()) { notify('Напишете причината за прекратяването'); return }
    setSaving(true)

    let fileUrl = item?.file_url || null, fileName = item?.file_name || null
    if (file) {
      const ext = file.name.split('.').pop()
      const path = `contracts/${item?.id || 'new'}-${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage.from('documents').upload(path, file, { upsert: true })
      if (upErr) { notify('Файлът не се качи: ' + upErr.message); setSaving(false); return }
      fileUrl = path; fileName = file.name
    }

    const row: Record<string, unknown> = {
      date, counterparty: counterparty.trim(), subject: subject.trim(),
      kind: kind || null, parent_id: isAnnex ? parentId : null,
      counterparty_eik: eik.trim() || null,
      value_net: num(valueNet), value_gross: num(valueGross),
      basis: basis || null, responsible_id: responsibleId || null,
      start_date: startDate || null, end_date: endDate,
      term_type: termType, term_value: termType === 'months' || termType === 'days' ? parseInt(termValue) : null,
      auto_renew: autoRenew, notice_days: parseInt(noticeDays) || null, remind_days: remindDays === '0' ? 0 : (parseInt(remindDays) || 30),
      description: description.trim() || null, file_url: fileUrl, file_name: fileName,
      terminated_on: terminatedOn || null, termination_reason: terminatedOn ? terminationReason.trim() : null,
    }

    let error: any
    if (isEdit) {
      const n = number.trim()
      if (!n) { notify('Номерът на договора не може да е празен'); setSaving(false); return }
      if (n !== item.number) {
        const { data: dup } = await supabase.from('contracts').select('id, counterparty').eq('number', n).neq('id', item.id).limit(1)
        if (dup?.length) { notify(`Вече има договор № ${n} (${dup[0].counterparty || '—'})`); setSaving(false); return }
      }
      ;({ error } = await supabase.from('contracts').update({ ...row, number: n, updated_at: new Date().toISOString() }).eq('id', item.id))
    } else {
      // номерът е по годината на ДОГОВОРА (не по днешната)
      const year = parseInt(date.slice(0, 4)) || new Date().getFullYear()
      const docNumber = await nextContractNumber(supabase, year)
      ;({ error } = await supabase.from('contracts').insert({ ...row, number: docNumber, created_by: currentUserId }))
      if (!error) notify(`Регистриран договор ${docNumber}`, 'success')
    }
    setSaving(false)
    if (error) { notify(/column|schema cache/i.test(error.message) ? SQL_HINT : `Грешка: ${error.message}`); return }
    router.refresh()
    if (!isEdit && saveAction === 'new') reset()
    else onClose()
  }

  const year = parseInt(date.slice(0, 4)) || new Date().getFullYear()
  const needsValue = termType === 'months' || termType === 'days'

  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div ref={rootRef} className="bg-white rounded-3xl border border-slate-200/80 max-w-5xl w-full shadow-2xl flex flex-col" style={{ maxHeight: '94vh' }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 flex-shrink-0">
          <div>
            <h3 className="text-[11px] text-slate-500 uppercase tracking-widest">{isEdit ? 'Редакция на договор' : isAnnex ? 'Нов анекс' : 'Нов договор'}</h3>
            <p className="text-lg font-medium text-[#0f2240] tabular-nums leading-tight mt-1.5">{isEdit ? `№ ${item.number}` : `ДГ-???/${year}`}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 hover:bg-slate-100 rounded-xl text-slate-400"><X size={18} /></button>
        </div>

        <form onSubmit={save} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <div className="grid md:grid-cols-[1.25fr_1fr] gap-6">
              <div className="space-y-6">
                <FormSection title="Данни">
                  <div className="grid grid-cols-2 gap-3">
                    {isEdit && (
                      <div>
                        <label className={LBL}>№ *</label>
                        <input value={number} onChange={e => setNumber(e.target.value)} className="input w-full tabular-nums" />
                      </div>
                    )}
                    <div>
                      <label className={LBL}>Дата на сключване *</label>
                      <input type="date" required value={date} onChange={e => setDate(e.target.value)} className="input w-full" />
                    </div>
                    <div>
                      <label className={LBL}>Вид</label>
                      <select value={kind} onChange={e => setKind(e.target.value)} className="input w-full">
                        <option value="">—</option>
                        {CONTRACT_KINDS.map(k => <option key={k.v} value={k.v}>{k.l}</option>)}
                      </select>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={isAnnex} onChange={e => { setIsAnnex(e.target.checked); if (!e.target.checked) setParentId('') }} />
                    Анекс към договор
                  </label>
                  {isAnnex && (
                    <select value={parentId} onChange={e => onParent(e.target.value)} className="input w-full">
                      <option value="">— изберете договора —</option>
                      {parents.map(p => <option key={p.id} value={p.id}>{p.number} · {p.counterparty} · {p.subject}</option>)}
                    </select>
                  )}

                  <div className="grid grid-cols-[1fr_150px] gap-3">
                    <div>
                      <label className={LBL}>Контрагент *</label>
                      <input autoFocus={!isEdit} required list="contract-counterparties" value={counterparty}
                        onChange={e => onCounterparty(e.target.value)} placeholder="фирма или лице" className="input w-full" />
                      <datalist id="contract-counterparties">{known.map(([n]) => <option key={n} value={n} />)}</datalist>
                    </div>
                    <div>
                      <label className={LBL}>ЕИК / ЕГН</label>
                      <input value={eik} onChange={e => setEik(e.target.value)} className="input w-full tabular-nums" />
                    </div>
                  </div>
                  <div>
                    <label className={LBL}>Предмет *</label>
                    <input required value={subject} onChange={e => setSubject(e.target.value)} placeholder="предмет на договора" className="input w-full" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={LBL}>Стойност без ДДС, €</label>
                      <input inputMode="decimal" value={valueNet} onChange={e => setValueNet(e.target.value)} className="input w-full tabular-nums" />
                    </div>
                    <div>
                      <label className={LBL}>
                        Стойност с ДДС, €
                        {valueNet && !valueGross && (
                          <button type="button" onClick={() => setValueGross(((num(valueNet) || 0) * 1.2).toFixed(2))}
                            className="ml-2 normal-case tracking-normal text-sky-700 hover:underline">+20%</button>
                        )}
                      </label>
                      <input inputMode="decimal" value={valueGross} onChange={e => setValueGross(e.target.value)} className="input w-full tabular-nums" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={LBL}>Основание</label>
                      <select value={basis} onChange={e => setBasis(e.target.value)} className="input w-full">
                        <option value="">—</option>
                        {CONTRACT_BASIS.map(b => <option key={b.v} value={b.v}>{b.l}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={LBL}>Отговорник (контрол на изпълнението)</label>
                      <select value={responsibleId} onChange={e => setResponsibleId(e.target.value)} className="input w-full">
                        <option value="">—</option>
                        {staff.map(s => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
                      </select>
                    </div>
                  </div>
                </FormSection>

                <FormSection title="Срок">
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className={LBL}>Начало</label>
                      <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="input w-full" />
                    </div>
                    <div>
                      <label className={LBL}>Срок</label>
                      <select value={termType} onChange={e => setTermType(e.target.value as TermType)} className="input w-full">
                        {TERM_TYPES.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
                      </select>
                    </div>
                    <div>
                      {needsValue ? (<>
                        <label className={LBL}>{termType === 'months' ? 'Брой месеци' : 'Брой дни'}</label>
                        <input type="number" min={1} value={termValue} onChange={e => setTermValue(e.target.value)} className="input w-full tabular-nums" />
                      </>) : termType === 'until_date' ? (<>
                        <label className={LBL}>Краен ден</label>
                        <input type="date" value={untilDate} onChange={e => setUntilDate(e.target.value)} className="input w-full" />
                      </>) : (<>
                        <label className={LBL}>Край</label>
                        <div className="input w-full !bg-slate-50 text-slate-500 text-sm">няма краен ден</div>
                      </>)}
                    </div>
                  </div>
                  {needsValue && (
                    <div className="text-sm text-slate-600">
                      Край: <b className="tabular-nums text-slate-800">{endDate ? endDate.split('-').reverse().join('.') : '—'}</b>
                      <span className="text-slate-400"> (последният ден е включен)</span>
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-3 items-end">
                    <label className="flex items-center gap-2 text-sm text-slate-700 pb-2">
                      <input type="checkbox" checked={autoRenew} onChange={e => setAutoRenew(e.target.checked)} /> Подновява се автоматично
                    </label>
                    <div>
                      <label className={LBL}>Предизвестие, дни</label>
                      <input type="number" min={0} value={noticeDays} onChange={e => setNoticeDays(e.target.value)} placeholder="напр. 30" className="input w-full tabular-nums" />
                    </div>
                    <div>
                      <label className={LBL}>Напомни, дни преди</label>
                      {remindDays === '0'
                        ? <div className="input w-full text-slate-500 text-sm">без напомняне</div>
                        : <input type="number" min={1} value={remindDays} onChange={e => setRemindDays(e.target.value)} className="input w-full tabular-nums" />}
                      {/* договор за период, който просто изтича — без жълто „Изтича“ и без известие на таблото */}
                      <label className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
                        <input type="checkbox" checked={remindDays === '0'} onChange={e => setRemindDays(e.target.checked ? '0' : '30')} /> просто изтича
                      </label>
                    </div>
                  </div>
                  {noticeBy && (
                    <div className="text-sm text-slate-600">Последен ден за предизвестие: <b className="tabular-nums text-slate-800">{noticeBy.split('-').reverse().join('.')}</b>
                      {autoRenew && <span className="text-slate-400"> — иначе договорът се подновява</span>}</div>
                  )}
                  {daysLeft !== null && !terminatedOn && (daysLeft < 0 || (remindDays !== '0' && daysLeft <= (parseInt(remindDays) || 30))) && (
                    <div className={`text-sm px-4 py-2.5 rounded-xl border ${daysLeft < 0 ? 'bg-slate-50 text-slate-600 border-slate-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                      {daysLeft < 0 ? `Приключил преди ${Math.abs(daysLeft)} дни` : `Изтича след ${daysLeft} дни`}
                    </div>
                  )}
                </FormSection>
              </div>

              <div className="space-y-6 md:border-l md:border-slate-200 md:pl-6">
                <FormSection title="Бележки">
                  <textarea rows={3} value={description} onChange={e => setDescription(e.target.value)} placeholder="по желание" className="input w-full resize-none" />
                </FormSection>
                <FormSection title="Сканиран договор">
                  <FileDrop file={file} onFile={setFile} currentName={item?.file_name} />
                </FormSection>
                {isEdit && (
                  <FormSection title="Предсрочно прекратяване">
                    <div>
                      <label className={LBL}>Прекратен на</label>
                      <input type="date" value={terminatedOn} onChange={e => setTerminatedOn(e.target.value)} className="input w-44" />
                    </div>
                    {terminatedOn && (
                      <div>
                        <label className={LBL}>Причина *</label>
                        <input value={terminationReason} onChange={e => setTerminationReason(e.target.value)} placeholder="напр. по взаимно съгласие, с предизвестие" className="input w-full" />
                      </div>
                    )}
                  </FormSection>
                )}
              </div>
            </div>
          </div>

          <div className="flex gap-2 justify-end items-center px-6 py-4 border-t border-slate-100 flex-shrink-0 bg-white rounded-b-3xl">
            <KeysHint submitLabel={isEdit ? 'запис' : 'регистрира'} />
            <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium">Отказ</button>
            {!isEdit && (
              <button type="submit" disabled={saving} onClick={() => setSaveAction('new')}
                className="px-4 py-2 border border-[#0f2240] text-[#0f2240] rounded-xl text-xs font-medium flex items-center gap-1.5 disabled:opacity-60 hover:bg-slate-50">
                {saving && saveAction === 'new' && <Loader2 size={12} className="animate-spin" />} Регистрирай и нов
              </button>
            )}
            <button type="submit" disabled={saving} data-primary onClick={() => setSaveAction('close')}
              className="px-5 py-2 text-white rounded-xl text-xs font-medium flex items-center gap-1.5 disabled:opacity-60 shadow-sm hover:opacity-90" style={{ backgroundColor: '#0f2240' }}>
              {saving && saveAction === 'close' && <Loader2 size={12} className="animate-spin" />}
              {saving ? 'Записване…' : isEdit ? 'Запази' : isAnnex ? 'Регистрирай анекс' : 'Регистрирай договор'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
