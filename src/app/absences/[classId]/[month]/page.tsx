'use client'

import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Save, CheckCircle2, Wand2 } from 'lucide-react'
import { BackButton } from '@/components/ui/BackButton'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { getMonthName } from '@/lib/utils'
import { iupEntryProblem } from '@/lib/iup-period'
import type { IupMember } from '@/lib/iup-members'
import { getIupMembers, getIupAccept, setIupAccept, suggestIupHours, type IupAccept } from '../../actions'

interface Entry {
  student_id: string
  ifo: boolean
  student_name: string
  move: Pick<IupMember, 'inOn' | 'inFrom' | 'outOn' | 'outTo' | 'leftOn'>   // движение през месеца
  planned_hours: number
  realized_hours: number
  reason: string
  compensation: string
}

const REASONS = ['Семейни', 'Здравословни', 'Семейни и здравословни']

const dm = (d: string) => d.slice(0, 10).split('-').reverse().join('.')
const dayBefore = (iso: string) => { const d = new Date(iso.slice(0, 10) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) }

export default function AbsenceEditorPage() {
  const params = useParams()
  const classId = params.classId as string
  const month = parseInt(params.month as string)
  const { toast } = useToast()
  const supabase = createClient()

  // Годината на отчетния месец идва от текущата учебна година (септ.–дек. = началната година,
  // януари–юни = следващата) — същото, което ползва списъкът „Реализация на ИУП“ и Excel-ът.
  const [year, setYear] = useState<number | null>(null)

  const [className, setClassName] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const [saving, setSaving] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [monthlyId, setMonthlyId] = useState<string | null>(null)
  const [staleCount, setStaleCount] = useState(0)   // деца в записания отчет, които вече не са в паралелката
  // „Приеми както е“ — ръководството приема непълния отчет (частен случай) и той се брои за подаден
  const [canAccept, setCanAccept] = useState(false)
  const [accept, setAccept] = useState<IupAccept | null>(null)
  const [acceptNote, setAcceptNote] = useState('')
  const [accepting, setAccepting] = useState(false)

  useEffect(() => { loadData() }, [classId, month])
  useEffect(() => { getIupAccept(classId, month).then(r => { setCanAccept(r.canAccept); setAccept(r.accept) }) }, [classId, month])

  async function toggleAccept(on: boolean) {
    if (!on && !(await confirmDialog('Да се отмени ли приемането? Отчетът отново ще се води непълен.'))) return
    setAccepting(true)
    const res = await setIupAccept(classId, month, on, acceptNote)
    setAccepting(false)
    if ('error' in res) { toast(res.error, 'error'); return }
    const r = await getIupAccept(classId, month)
    setAccept(r.accept); setAcceptNote('')
    toast(on ? 'Отчетът е приет — вече не се води непълен' : 'Приемането е отменено')
  }

  async function loadData() {
    const { data: cls } = await supabase.from('classes').select('name').eq('id', classId).single()
    setClassName(cls?.name || '')

    // Децата в отчета — общото правило (lib/iup-members): сегашните + преместените и отписаните през месеца.
    // Преместеното през месеца дете е и в двете паралелки — тук с часовете, докато е било в тази.
    const res = await getIupMembers(classId, month)
    if ('error' in res) { toast(res.error, 'error'); return }
    const year = res.year
    setYear(year)
    const students = res.members

    const { data: existing } = await supabase
      .from('monthly_absences')
      .select('id')
      .eq('class_id', classId)
      .eq('month', month)
      .eq('year', year)
      .single()

    if (existing) {
      setMonthlyId(existing.id)
      const { data: existingEntries } = await supabase
        .from('absence_entries')
        .select('*')
        .eq('monthly_absence_id', existing.id)

      const current = new Set(students.map((s: any) => s.id))
      setStaleCount((existingEntries || []).filter((e: any) => !current.has(e.student_id)).length)

      setEntries(students.map(s => {
        const found = existingEntries?.find(e => e.student_id === s.id)
        return {
          student_id: s.id,
          ifo: s.ifo,
          student_name: s.name,
          move: s,
          planned_hours: found?.planned_hours || 0,
          realized_hours: found?.realized_hours || 0,
          reason: found?.reason || '',
          compensation: found?.compensation || '',
        }
      }))
    } else {
      setEntries(students.map(s => ({
        student_id: s.id,
        ifo: s.ifo,
        student_name: s.name,
        move: s,
        planned_hours: 0,
        realized_hours: 0,
        reason: '',
        compensation: '',
      })))
    }
  }

  function updateEntry(index: number, field: keyof Entry, value: string | number) {
    setEntries(prev => prev.map((e, i) => {
      if (i !== index) return e
      const updated = { ...e, [field]: value }

      if (field === 'realized_hours' || field === 'planned_hours') {
        const planned = field === 'planned_hours' ? Number(value) : e.planned_hours
        const realized = field === 'realized_hours' ? Number(value) : e.realized_hours

        // планираните не могат да са по-малко от реализираните → реализираните се смъкват
        if (realized > planned) {
          if (field === 'realized_hours') return { ...e }
          updated.realized_hours = planned
        }
        const r = Math.min(realized, planned)

        if (r === planned) {
          updated.reason = 'Неприложимо'
          updated.compensation = 'Неприложимо'
        } else {
          if (updated.reason === 'Неприложимо') updated.reason = ''
          updated.compensation = 'Преразпределение на учебните часове'
        }
      }

      return updated
    }))
  }

  // „Предложи часовете“: от разписанието (ИФО — индивидуалните часове), учебния календар и отсъствията на децата.
  // Класният само проверява и поправя; нищо не се записва, докато не натисне „Запази“.
  async function handleSuggest() {
    if (entries.some(e => e.planned_hours > 0) &&
        !(await confirmDialog('Има въведени часове. Да се заменят ли с предложението от разписанието и отсъствията?'))) return
    setSuggesting(true)
    const res = await suggestIupHours(classId, month)
    setSuggesting(false)
    if ('error' in res) { toast(res.error, 'error'); return }
    let empty = 0
    setEntries(prev => prev.map(e => {
      const sg = res.byStudent[e.student_id]
      if (!sg) return e
      if (sg.planned === 0) empty++
      const full = sg.realized === sg.planned
      return {
        ...e,
        planned_hours: sg.planned,
        realized_hours: sg.realized,
        reason: full ? 'Неприложимо' : (sg.reason || e.reason === 'Неприложимо' ? sg.reason : e.reason),
        compensation: full ? 'Неприложимо' : 'Преразпределение на учебните часове',
      }
    }))
    toast(empty > 0
      ? `Попълнено по разписанието (${res.schoolDays} учебни дни). При ${empty} деца няма часове в разписанието — попълнете ги на ръка.`
      : `Попълнено по разписанието и отсъствията (${res.schoolDays} учебни дни). Проверете и запазете.`)
  }

  async function handleSave() {
    if (!year) return
    if (!entries.some(e => e.planned_hours > 0)) {
      toast('Няма въведени планирани часове — попълни ги и тогава запази', 'error')
      return
    }
    setSaving(true)
    const { data: yearData } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
    const { data: { user } } = await supabase.auth.getUser()
    const { data: profile } = await supabase.from('staff_profiles').select('id').eq('user_id', user?.id!).single()

    let absenceId = monthlyId
    let created = false
    if (!absenceId) {
      const { data: newAbsence } = await supabase
        .from('monthly_absences')
        .insert({ class_id: classId, academic_year_id: yearData?.id, month, year, submitted_by: profile?.id, submitted_at: new Date().toISOString() })
        .select('id').single()
      absenceId = newAbsence?.id
      created = !!absenceId
    }

    if (!absenceId) { toast('Записът не можа да се създаде — възможно е друг класен вече да е въвел паралелката', 'error'); setSaving(false); return }

    // Първо вмъкваме новите редове, после трием старите — ако вмъкването се провали, старите остават
    const { data: inserted, error: insErr } = await supabase.from('absence_entries').insert(
      entries.map(e => ({
        monthly_absence_id: absenceId,
        student_id: e.student_id,
        subject: 'ИУП',
        planned_hours: e.planned_hours,
        realized_hours: e.realized_hours,
        reason: e.reason,
        compensation: e.compensation,
      }))
    ).select('id')
    if (insErr) {
      // нов запис без редове не бива да остава — иначе паралелката изглежда „Въведено“ без данни
      if (created) await supabase.from('monthly_absences').delete().eq('id', absenceId)
      toast('Грешка при запис: ' + insErr.message, 'error'); setSaving(false); return
    }
    if (created) setMonthlyId(absenceId)
    const keep = (inserted || []).map((r: any) => r.id)
    let del = supabase.from('absence_entries').delete().eq('monthly_absence_id', absenceId)
    if (keep.length) del = del.not('id', 'in', `(${keep.join(',')})`)
    const { error: delErr } = await del
    if (delErr) { toast('Грешка при запис: ' + delErr.message, 'error'); setSaving(false); return }

    await supabase.from('monthly_absences').update({ submitted_at: new Date().toISOString() }).eq('id', absenceId)

    // отчетът е по дете — казваме колко деца още не са попълнени (паралелката е „Въведено“ само при всички)
    const left = entries.filter(e => iupEntryProblem(e)).length
    toast(left
      ? `Запазено, но ${left} ${left === 1 ? 'дете не е попълнено' : 'деца не са попълнени'} — отчетът се води „Частично“`
      : 'Данните са запазени — всички деца са попълнени', left ? 'error' : undefined)
    setSaving(false)
  }

  const filled = entries.filter(e => !iupEntryProblem(e)).length
  const moved = entries.filter(e => e.move.inFrom || e.move.outOn)
  const allFilled = entries.length > 0 && filled === entries.length

  return (
    <div className="p-8">
      <BackButton />
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800">Реализация на ИУП — {getMonthName(month)} {year ?? ''}</h1>
          <p className="text-slate-500 text-sm mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Паралелка {className} · {entries.length} деца</span>
            {entries.length > 0 && (
              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${allFilled ? 'bg-green-100 text-green-700' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                {allFilled ? `✓ Попълнени всички ${entries.length}` : `Попълнени ${filled} от ${entries.length}`}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
        <button onClick={handleSuggest} disabled={suggesting || saving} title="Планирани — от разписанието × учебните дни; реализирани — без дните, в които детето е отсъствало"
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50">
          <Wand2 size={15} />
          {suggesting ? 'Смятане...' : 'Предложи часовете'}
        </button>
        <button onClick={handleSave} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white" style={{ backgroundColor: '#0f2240' }}>
          <Save size={15} />
          {saving ? 'Запазване...' : 'Запази'}
        </button>
        </div>
      </div>

      {/* ПРИЕТО ОТ РЪКОВОДСТВОТО — за частните случаи, които системата не може да обхване */}
      {accept ? (
        <div className="mb-4 px-4 py-3 rounded-xl border border-sky-200 bg-sky-50 text-sm text-sky-800 flex flex-wrap items-center gap-x-3 gap-y-1">
          <CheckCircle2 size={16} className="text-sky-600 shrink-0" />
          <span><strong className="font-medium">Прието от ръководството</strong> — брои се за подаден, въпреки предупрежденията.</span>
          <span className="text-xs text-sky-700/80">{accept.by}{accept.at ? ` · ${new Date(accept.at).toLocaleDateString('bg-BG', { timeZone: 'Europe/Sofia' })}` : ''}{accept.note ? ` · „${accept.note}“` : ''}</span>
          {canAccept && (
            <button onClick={() => toggleAccept(false)} disabled={accepting} className="ml-auto text-xs text-sky-700 hover:underline">Отмени приемането</button>
          )}
        </div>
      ) : canAccept && monthlyId && !allFilled && (
        <div className="mb-4 px-4 py-3 rounded-xl border border-slate-200 bg-white shadow-sm text-sm flex flex-wrap items-center gap-3">
          <span className="text-slate-600">Частен случай? Приеми отчета както е — няма да се показва като непълен.</span>
          <input value={acceptNote} onChange={e => setAcceptNote(e.target.value)} placeholder="Бележка (по желание)"
            className="input text-sm flex-1 min-w-[180px]" />
          <button onClick={() => toggleAccept(true)} disabled={accepting}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100">
            <CheckCircle2 size={15} /> {accepting ? 'Приемане...' : 'Приеми както е'}
          </button>
        </div>
      )}

      {staleCount > 0 && (
        <div className="mb-4 px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-800">
          В записания отчет има {staleCount} {staleCount === 1 ? 'дете, което не е било' : 'деца, които не са били'} в паралелката през този месец (преместени или отписани преди него, или записани по-късно). При „Запази“ ще отпаднат от отчета.
        </div>
      )}

      {moved.length > 0 && (
        <div className="mb-4 px-4 py-3 rounded-xl border border-sky-100 bg-sky-50 text-sm text-sky-800">
          {moved.length === 1 ? 'Едно дете е преместено' : `${moved.length} деца са преместени`} през месеца ({moved.map(e => e.student_name).join(', ')}).
          {' '}Преместеното дете се отчита и в двете паралелки — тук въведете само планираните и реализираните часове за времето, в което е било в тази паралелка.
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="text-left px-4 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide">Три имена</th>
              <th className="text-center px-3 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide">Планирани ч.</th>
              <th className="text-center px-3 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide">Реализирани ч.</th>
              <th className="text-left px-3 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide">Причини</th>
              <th className="text-left px-3 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide">Компенсиране</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, idx) => {
              const diff = entry.planned_hours - entry.realized_hours
              const isEqual = entry.planned_hours > 0 && diff === 0
              const problem = iupEntryProblem(entry)
              return (
                <tr key={entry.student_id} className={`border-b border-slate-100 ${problem ? 'bg-amber-50/60' : idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}`}>
                  <td className={`px-4 py-2 font-medium text-slate-800 border-l-2 ${problem ? 'border-amber-300' : 'border-transparent'}`}>
                    {entry.student_name}
                    {entry.move.inOn && (
                      <span className="ml-2 text-[11px] font-normal px-1.5 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-100"
                        title={entry.move.inFrom ? `Преместено от паралелка ${entry.move.inFrom} на ${dm(entry.move.inOn)} — тук се отчитат часовете от тази дата` : `Записано на ${dm(entry.move.inOn)}`}>
                        {entry.move.inFrom ? `← от пар. ${entry.move.inFrom} · ${dm(entry.move.inOn)}` : `записано ${dm(entry.move.inOn)}`}
                      </span>
                    )}
                    {entry.move.outOn && (
                      <span className="ml-2 text-[11px] font-normal px-1.5 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-100"
                        title={`Преместено в паралелка ${entry.move.outTo || '—'} на ${dm(entry.move.outOn)} — тук се отчитат часовете до ${dm(dayBefore(entry.move.outOn))}`}>
                        {`→ в пар. ${entry.move.outTo || '—'} · ${dm(entry.move.outOn)}`}
                      </span>
                    )}
                    {entry.move.leftOn && <span className="ml-2 text-[11px] font-normal px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500">отписан {dm(entry.move.leftOn)}</span>}
                    {problem && <div className="text-[11px] font-light text-amber-700 mt-0.5">{problem}</div>}
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number" min="0"
                      value={entry.planned_hours}
                      onChange={e => updateEntry(idx, 'planned_hours', parseInt(e.target.value) || 0)}
                      className="input text-center w-20 mx-auto block"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number" min="0" max={entry.planned_hours}
                      value={entry.realized_hours}
                      onChange={e => updateEntry(idx, 'realized_hours', parseInt(e.target.value) || 0)}
                      className="input text-center w-20 mx-auto block"
                    />
                  </td>
                  <td className="px-3 py-2">
                    {isEqual || entry.planned_hours === 0 ? (
                      <span className="text-xs text-slate-400">{entry.reason || '—'}</span>
                    ) : (
                      <select
                        value={entry.reason === 'Неприложимо' ? '' : entry.reason}
                        onChange={e => updateEntry(idx, 'reason', e.target.value)}
                        className="input text-xs"
                      >
                        <option value="">— Избери —</option>
                        {REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {entry.compensation || '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
        {entries.length === 0 && <div className="text-center py-12 text-slate-400 text-sm">Няма ученици в тази паралелка</div>}
      </div>
    </div>
  )
}
