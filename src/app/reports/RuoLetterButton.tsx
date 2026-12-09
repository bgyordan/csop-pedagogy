'use client'
import { useState } from 'react'
import { FileText, Loader2, X, AlertTriangle } from 'lucide-react'
import { generateRuoClassesLetter } from '@/lib/docx-generator'
import { notify } from '@/components/ui/Toast'
import { inst } from '@/lib/institution'
interface Props {
  yearName: string
  classes: {
    className: string
    students: { name: string; school: string; externalClass: string }[]
  }[]
  label?: string
  defaultAddressee?: string
  defaultPosition?: string
  defaultInstitution?: string
  subject?: string
  intro?: string
}
export default function RuoLetterButton({ yearName, classes, label = 'Писмо до РУО (паралелки)', defaultAddressee, defaultPosition, defaultInstitution, subject, intro }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [addressee, setAddressee] = useState(defaultAddressee || 'ДО Г-ЖА РАДЕВА')
  const [position, setPosition] = useState(defaultPosition || 'НАЧАЛНИК НА')
  const [institution, setInstitution] = useState(defaultInstitution || 'РУО ВАРНА')
  const [director, setDirector] = useState(() => inst().director)

  // Изключваме служебната паралелка (без класен/постоянни деца) от официалните списъци.
  const usable = classes.filter(c => !/служебна/i.test(c.className))

  async function generate() {
    const withStudents = usable.filter(c => c.students.length > 0)
    if (withStudents.length === 0) { notify('Няма ученици за включване'); return }
    setBusy(true)
    try {
      await generateRuoClassesLetter(yearName, withStudents, {
        addressee, position, institution, directorName: director, subject, intro,
      })
      setOpen(false)
    } catch (e: any) {
      notify(`Грешка: ${e.message}`)
    }
    setBusy(false)
  }
  const total = usable.reduce((s, c) => s + c.students.length, 0)
  const missing = usable.flatMap(c =>
    c.students
      .filter(s => !s.school?.trim() || !s.externalClass?.trim())
      .map(s => ({
        name: s.name,
        className: c.className,
        what: [!s.school?.trim() ? 'училище' : null, !s.externalClass?.trim() ? 'клас' : null]
          .filter(Boolean).join(' и '),
      }))
  )
  return (
    <>
      <button onClick={() => setOpen(true)}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-sm transition-all">
        <FileText size={13} className="text-slate-400" /> {label}
      </button>
      {open && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-3xl border border-slate-200/80 max-w-md w-full shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div>
                <h3 className="font-medium text-slate-800 text-sm">{label}</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {usable.filter(c => c.students.length > 0).length} паралелки · {total} ученика
                </p>
              </div>
              <button onClick={() => setOpen(false)} className="p-2 hover:bg-slate-100 rounded-xl text-slate-400"><X size={18} /></button>
            </div>
            <div className="p-6 space-y-3">
              {missing.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 mb-2">
                    <AlertTriangle size={13} />
                    {missing.length} {missing.length === 1 ? 'ученик е с непълни данни' : 'ученика са с непълни данни'}
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-0.5">
                    {missing.map((m, i) => (
                      <div key={i} className="text-[11px] text-amber-900 flex justify-between gap-2">
                        <span className="truncate">{m.name}</span>
                        <span className="text-amber-600 whitespace-nowrap">липсва {m.what}</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-[10px] text-amber-600 mt-2">
                    Ще излязат с тире. Може да генерирате и да ги допълните после.
                  </p>
                </div>
              )}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">До кого</label>
                <input value={addressee} onChange={e => setAddressee(e.target.value)} className="input w-full text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Длъжност</label>
                  <input value={position} onChange={e => setPosition(e.target.value)} className="input w-full text-sm" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Институция</label>
                  <input value={institution} onChange={e => setInstitution(e.target.value)} className="input w-full text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Директор</label>
                <input value={director} onChange={e => setDirector(e.target.value)} className="input w-full text-sm" />
              </div>
              <button onClick={generate} disabled={busy}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-60 transition-opacity hover:opacity-90"
                style={{ backgroundColor: '#0f2240' }}>
                {busy ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
                {busy ? 'Генериране...' : 'Свали Word'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
