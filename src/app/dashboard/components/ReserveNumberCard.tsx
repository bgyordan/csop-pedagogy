'use client'
import { useState } from 'react'
import { todayIso } from '@/lib/contracts'
import { createClient } from '@/lib/supabase/client'
import { insertNumberedOrder, insertNumberedCorrespondence } from '@/lib/delo-seq'
import { Bookmark, Loader2, Check, ArrowDownLeft, ArrowUpRight, ClipboardList } from 'lucide-react'


type Kind = 'incoming' | 'outgoing' | 'order'
const KINDS: { id: Kind; label: string; icon: any }[] = [
  { id: 'incoming', label: 'Вх.', icon: ArrowDownLeft },
  { id: 'outgoing', label: 'Изх.', icon: ArrowUpRight },
  { id: 'order', label: 'Заповед', icon: ClipboardList },
]

export default function ReserveNumberCard({ profileId }: { profileId: string }) {
  const supabase = createClient()
  const [kind, setKind] = useState<Kind>('incoming')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [note, setNote] = useState('')

  async function reserve() {
    setBusy(true); setResult(null)
    const dateISO = todayIso()
    // номерът се дава при самия запис — пази от двоен номер при едновременно вписване
    const res = kind === 'order'
      ? await insertNumberedOrder(supabase, dateISO, { title: 'Резервиран номер', description: note.trim() || null, is_reserved: true, created_by: profileId })
      : await insertNumberedCorrespondence(supabase, dateISO, kind, { subject: 'Резервиран номер', description: note.trim() || null, is_reserved: true, created_by: profileId })
    if ('error' in res) setResult('Грешка: ' + res.error)
    else { setResult(res.number); setNote('') }
    setBusy(false)
  }

  // Плочка като останалите в таблото: вид · бележка · бутон; резервираният номер излиза едро
  return (
    <div className="flex flex-col bg-white px-5 py-5 min-h-[160px] rounded-2xl border border-slate-200 shadow-sm">
      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 mb-2">
        <Bookmark size={13} className="text-amber-500" /> Резервирай номер
      </div>
      <div className="flex gap-1 p-0.5 rounded-lg bg-slate-100 mb-2">
        {KINDS.map(k => {
          const Icon = k.icon
          const on = kind === k.id
          return (
            <button key={k.id} onClick={() => { setKind(k.id); setResult(null) }}
              className={`flex-1 inline-flex items-center justify-center gap-1 px-1 py-1 rounded-md text-[11px] transition ${
                on ? 'bg-white shadow-sm text-[#0f2240]' : 'text-slate-500 hover:text-slate-700'
              }`}>
              <Icon size={11} /> {k.label}
            </button>
          )
        })}
      </div>
      {result && !result.startsWith('Грешка') ? (
        <button onClick={() => setResult(null)} title="Нов резерв"
          className="flex-1 flex flex-col items-start justify-center text-left">
          <span className="text-[11px] text-amber-600 inline-flex items-center gap-1"><Check size={12} /> резервиран</span>
          <span className="text-2xl font-medium text-slate-800 tracking-tight">{result}</span>
        </button>
      ) : (
        <>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="бележка — за кого е"
            onKeyDown={e => { if (e.key === 'Enter' && !busy) reserve() }}
            className="w-full px-2.5 py-1.5 mb-2 bg-white border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:border-slate-400" />
          <button onClick={reserve} disabled={busy}
            className="mt-auto w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-[13px] hover:bg-amber-100 disabled:opacity-60">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Bookmark size={14} />} Резервирай
          </button>
          {result?.startsWith('Грешка') && <span className="mt-1 text-xs text-rose-600">{result}</span>}
        </>
      )}
    </div>
  )
}
