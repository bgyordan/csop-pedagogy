'use client'

// Под материала: „Направихме го“ (основното), „Не разбирам“, „Пратете отново“ и кратък въпрос.
// След изпращане страницата се опреснява.

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, HelpCircle, RotateCcw, Send, Loader2, MessageCircle } from 'lucide-react'
import { sendParentMessage } from './actions'

export default function ParentReply({ token, postRef, done }: { token: string; postRef: string; done: boolean }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)

  async function send(kind: string) {
    setBusy(kind); setMsg(null)
    const r: any = await sendParentMessage(token, postRef, kind, kind === 'text' ? text : '')
    setBusy(null)
    if (r?.error) { setMsg({ ok: false, t: r.error }); return }
    setText(''); setOpen(false)
    setMsg({ ok: true, t: kind === 'done' ? 'Благодарим — учителят ще види, че сте го направили.' : 'Изпратено — учителят ще го види.' })
    router.refresh()
  }

  const btn = 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-[15px] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2240]/30'
  return (
    <div className="mt-3 pt-3 border-t border-slate-100">
      <div className="flex flex-wrap gap-2">
        {done ? (
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 text-emerald-800 text-[15px]"><Check size={16} /> Направихте го</span>
        ) : (
          <button type="button" disabled={!!busy} onClick={() => send('done')} className={`${btn} border-emerald-600 bg-emerald-600 text-white`}>
            {busy === 'done' ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Направихме го
          </button>
        )}
        <button type="button" disabled={!!busy} onClick={() => send('unclear')} className={`${btn} border-amber-200 bg-amber-50 text-amber-900`}>
          {busy === 'unclear' ? <Loader2 size={15} className="animate-spin" /> : <HelpCircle size={15} />} Не разбирам
        </button>
        <button type="button" disabled={!!busy} onClick={() => send('resend')} className={`${btn} border-slate-200 bg-white text-slate-700`}>
          {busy === 'resend' ? <Loader2 size={15} className="animate-spin" /> : <RotateCcw size={15} />} Пратете отново
        </button>
        {!open && <button type="button" onClick={() => setOpen(true)} className={`${btn} border-slate-200 bg-white text-slate-700`}><MessageCircle size={15} /> Въпрос</button>}
      </div>
      {open && (
        <div className="flex gap-2 mt-2">
          <input value={text} onChange={e => setText(e.target.value.slice(0, 500))} placeholder="Кратък въпрос към учителя…" aria-label="Въпрос към учителя"
            className="flex-1 min-w-0 px-3 py-2.5 border border-slate-200 rounded-xl text-[15px] focus:outline-none focus:border-[#0f2240]" />
          <button type="button" disabled={!!busy || !text.trim()} onClick={() => send('text')} aria-label="Изпрати"
            className={`${btn} border-[#0f2240] text-white`} style={{ backgroundColor: '#0f2240' }}>
            {busy === 'text' ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
          </button>
        </div>
      )}
      {msg && <p role="status" className={`text-[14px] mt-2 ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.t}</p>}
    </div>
  )
}
