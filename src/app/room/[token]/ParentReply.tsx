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

  const btn = 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-2xl text-[15px] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2240]/30'
  const small = 'inline-flex items-center gap-1 px-1.5 py-2 rounded-xl text-[13.5px] text-slate-600 hover:bg-[#F3F6F9] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2240]/30'
  return (
    <div className="mt-4">
      {done ? (
        <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-emerald-50 text-emerald-800 text-[15px]"><Check size={17} /> Направихте го</span>
      ) : (
        <button type="button" disabled={!!busy} onClick={() => send('done')} className={`${btn} px-5 bg-[#0E7A55] hover:bg-[#0B6A49] text-white`}>
          {busy === 'done' ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />} Направихме го
        </button>
      )}
      {/* второстепенните — компактно, на един ред и на телефон */}
      <div className="flex flex-wrap gap-x-0.5 mt-1.5 -ml-1.5">
        <button type="button" disabled={!!busy} onClick={() => send('unclear')} className={small}>
          {busy === 'unclear' ? <Loader2 size={14} className="animate-spin" /> : <HelpCircle size={14} />} Не разбирам
        </button>
        <button type="button" disabled={!!busy} onClick={() => send('resend')} className={small}>
          {busy === 'resend' ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Пратете отново
        </button>
        {!open && <button type="button" onClick={() => setOpen(true)} className={small}><MessageCircle size={14} /> Въпрос</button>}
      </div>
      {open && (
        <div className="flex gap-2 mt-2">
          <input value={text} onChange={e => setText(e.target.value.slice(0, 500))} placeholder="Кратък въпрос към учителя…" aria-label="Въпрос към учителя" autoFocus
            onKeyDown={e => { if (e.key === 'Enter' && text.trim() && !busy) send('text') }}
            className="flex-1 min-w-0 px-3.5 py-2.5 border border-[#D9E2EC] rounded-2xl text-[15px] bg-white focus:outline-none focus:border-[#0f2240]" />
          <button type="button" disabled={!!busy || !text.trim()} onClick={() => send('text')} aria-label="Изпрати"
            className={`${btn} text-white bg-[#0f2240]`}>
            {busy === 'text' ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
          </button>
        </div>
      )}
      {msg && <p role="status" className={`text-[14px] mt-2 ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.t}</p>}
    </div>
  )
}
