'use client'

// Под задачата: един основен бутон „Направихме го“ и „Попитай учителя“ (иконка; брой отговори на учителя).
// „Попитай“ отваря лист отдолу: „Не разбирам задачата“, „Не се отваря — пратете отново“, кратък въпрос — и разговорът.
// След изпращане страницата се опреснява (направеното се свива в зелен ред).

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, HelpCircle, RotateCcw, Send, Loader2, MessageCircle, X } from 'lucide-react'
import { sendParentMessage } from './actions'
// същите като в ./lib (без да се тегли сървърният код в браузъра)
const MSG_LABEL: Record<string, string> = { ok: 'Разбрахме', unclear: 'Не разбирам — моля, обяснете', resend: 'Моля, изпратете материала отново', text: '' }

export type ThreadMsg = { id: string; fromParent: boolean; who: string; when: string; kind: string; text: string | null }

export default function CardActions({ token, postRef, done, thread, teacher, title, soft, preview }: {
  token: string; postRef: string; done: boolean; thread: ThreadMsg[]; teacher: string; title: string
  soft?: boolean   // часът е на живо — „Влез в часа“ е главното, „Направихме го“ е по-тихо
  preview?: boolean  // „Виж като родител“ — нищо не се изпраща
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [cheer, setCheer] = useState(false)
  const replies = thread.filter(m => !m.fromParent).length

  async function send(kind: string) {
    if (preview) { setOpen(o => o); setMsg({ ok: true, t: 'Преглед — тук родителят изпраща. Нищо не е записано.' }); if (kind === 'done') { setCheer(true); setTimeout(() => setCheer(false), 1500) } return }
    setBusy(kind); setMsg(null)
    const r: any = await sendParentMessage(token, postRef, kind, kind === 'text' ? text : '')
    setBusy(null)
    if (r?.error) { setMsg({ ok: false, t: r.error }); return }
    if (kind === 'done') {
      setCheer(true)
      setTimeout(() => router.refresh(), 900)
      return
    }
    setText('')
    setMsg({ ok: true, t: 'Изпратено — учителят ще го види.' })
    router.refresh()
  }

  // листът: Esc затваря, страницата отдолу не се скролва
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open])

  const opt = 'w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl bg-white border border-[#C9D5E2] text-left text-[15.5px] text-[#14233D] hover:bg-[#F3F6F9] hover:border-[#9FB2C8] transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0f2240]/15'
  return (
    <>
      <div className="mt-4 flex items-stretch gap-2">
        {done ? (
          <span className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-emerald-50 text-emerald-800 text-[16px]"><Check size={18} /> Направено</span>
        ) : cheer ? (
          <span className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-[#0E7A55] text-white text-[16px] pop-in"><Check size={19} /> Браво!</span>
        ) : (
          <button type="button" disabled={!!busy} onClick={() => send('done')}
            className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl active:scale-[0.99] transition text-[16px] ${soft ? 'ring-1 ring-[#0E7A55]/40 text-[#0E7A55] hover:bg-emerald-50' : 'bg-[#0E7A55] hover:bg-[#0B6A49] text-white'} disabled:opacity-60 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200`}>
            {busy === 'done' ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Направихме го
          </button>
        )}
        <button type="button" onClick={() => { setOpen(true); setMsg(null) }} aria-label={replies ? `Попитай учителя — ${replies} отговор` : 'Попитай учителя'}
          className="relative shrink-0 inline-flex items-center justify-center gap-1.5 px-4 rounded-2xl bg-white border border-[#C9D5E2] text-slate-700 hover:bg-[#F3F6F9] hover:border-[#9FB2C8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2240]/30">
          <MessageCircle size={19} />
          {replies > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-[#1E6FB8] text-white text-[11.5px] leading-5 text-center tabular-nums">{replies}</span>}
        </button>
      </div>
      {thread.length > 0 && !open && (
        <button type="button" onClick={() => setOpen(true)} className="mt-2 text-[13px] text-[#1E6FB8] hover:underline underline-offset-2">
          {replies ? `Учителят отговори${replies > 1 ? ` (${replies})` : ''} — виж` : 'Вашият въпрос — виж'}
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Попитай учителя">
          <div className="absolute inset-0 bg-[#0F2240]/35 backdrop-blur-[2px] fade-in" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 mx-auto max-w-xl max-h-[88vh] flex flex-col bg-white rounded-t-[28px] border-t border-x border-[#C9D5E2] shadow-[0_-10px_40px_rgba(15,34,64,0.22)] sheet-up">
            <div className="pt-2.5 pb-1 flex justify-center" aria-hidden><span className="w-10 h-1.5 rounded-full bg-slate-300" /></div>
            <div className="flex items-start gap-3 px-5 pb-3 mb-3 border-b border-[#E3E9F0]">
              <div className="min-w-0 flex-1">
                <div className="text-[18px] text-[#14233D]">Попитай учителя</div>
                <div className="text-[13.5px] text-slate-500 truncate">{teacher}{title ? ` · ${title}` : ''}</div>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Затвори" className="p-2 -mr-1 rounded-xl border border-[#C9D5E2] text-slate-600 hover:text-slate-900 hover:bg-slate-50"><X size={18} /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 pb-3 space-y-2">
              {thread.length > 0 && (
                <div className="space-y-1.5 pb-2">
                  {thread.map(m => (
                    <div key={m.id} className={`text-[15px] px-3.5 py-2.5 rounded-2xl ${m.fromParent ? 'bg-[#F3F6F9] border border-[#D9E2EC] text-slate-700 ml-8' : 'bg-[#E9F1FB] border border-[#C7DBF1] text-[#14233D] mr-8'}`}>
                      <span className="block text-[12px] text-slate-500 mb-0.5">{m.who} · {m.when}</span>
                      <span className="whitespace-pre-line">{[MSG_LABEL[m.kind], m.text].filter(Boolean).join(' — ')}</span>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" disabled={!!busy} onClick={() => send('unclear')} className={opt}>
                {busy === 'unclear' ? <Loader2 size={19} className="animate-spin text-slate-400" /> : <HelpCircle size={19} className="text-[#534AB7]" />} Не разбирам задачата
              </button>
              <button type="button" disabled={!!busy} onClick={() => send('resend')} className={opt}>
                {busy === 'resend' ? <Loader2 size={19} className="animate-spin text-slate-400" /> : <RotateCcw size={19} className="text-[#534AB7]" />} Не се отваря — пратете отново
              </button>
              <textarea value={text} onChange={e => setText(e.target.value.slice(0, 500))} rows={3} placeholder="Или напишете въпрос…" aria-label="Въпрос към учителя"
                className="w-full mt-1 px-4 py-3 rounded-2xl bg-white border border-[#C9D5E2] text-[16px] text-[#14233D] placeholder:text-slate-400 hover:border-[#9FB2C8] focus:outline-none focus:border-[#0f2240] focus:ring-4 focus:ring-[#0f2240]/10 resize-none transition" />
              {msg && <p role="status" className={`text-[14px] ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.t}</p>}
            </div>
            <div className="px-5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <button type="button" disabled={!!busy || !text.trim()} onClick={() => send('text')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl bg-[#0F2240] text-white text-[16px] disabled:opacity-40 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-200">
                {busy === 'text' ? <Loader2 size={18} className="animate-spin" /> : <Send size={17} />} Изпрати въпроса
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
