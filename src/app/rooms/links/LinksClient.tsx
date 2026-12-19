'use client'

// Линкове за родителите — по паралелки. За всяко дете: родителят (с телефон), състоянието на линка
// (не е изпратен / изпратен / отворен / спрян), Viber, Копирай, „Изпратен“ (ръчно) и Нов линк / Спри.
// Viber от телефона отваря готово съобщение с линка — изберете родителя и изпратете.

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Copy, Check, Send, Phone, QrCode, RefreshCw, Ban, RotateCcw } from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import Collapse from '@/components/ui/Collapse'
import { classLabel } from '@/lib/class-rooms'
import { viberText } from '@/lib/ores-links'
import { setStudentLink } from '../actions'
import { markLinkSent } from './actions'

export type LinkKid = {
  studentId: string; firstName: string; name: string; url: string | null; revoked: boolean
  sentAt: string | null; sentBy: string; openedAt: string | null; openCount: number
  guardians: { name: string; relation: string; phone: string | null }[]
}
export type LinkClass = { id: string; name: string; outreach: boolean; coud?: boolean; canLinks?: boolean; teacher?: string; kids: LinkKid[] }

const day = (iso: string) => new Date(iso).toLocaleDateString('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit' })

export default function LinksClient({ classes, single, canMark }: { classes: LinkClass[]; single: boolean; canMark: boolean }) {
  const [open, setOpen] = useState<Record<string, boolean>>(single && classes[0] ? { [classes[0].id]: true } : {})
  const all = classes.flatMap(c => c.kids)
  const sent = all.filter(k => k.sentAt || k.openedAt).length
  const opened = all.filter(k => k.openedAt).length

  if (!classes.length) return <div className="text-sm text-slate-400 py-10 text-center">Няма деца в паралелките.</div>

  return (
    <div className="space-y-3">
      {!single && (
        <div className="text-[13px] text-slate-500 mb-1">
          Общо {all.length} деца · изпратени <span className="text-slate-800 tabular-nums">{sent}</span> · отворили <span className="text-slate-800 tabular-nums">{opened}</span>
        </div>
      )}
      {classes.map((c, i) => {
        const s = c.kids.filter(k => k.sentAt || k.openedAt).length
        const o = c.kids.filter(k => k.openedAt).length
        const done = s === c.kids.length
        const isOpen = !!open[c.id]
        const firstOutreach = c.outreach && (i === 0 || !classes[i - 1].outreach)
        const firstCoud = c.coud && i > 0 && !classes[i - 1].coud
        return (
          <div key={c.id}>
            {firstOutreach && <div className="text-[12px] uppercase tracking-wider text-slate-400 mt-6 mb-2">Изнесени групи</div>}
            {firstCoud && <div className="text-[12px] uppercase tracking-wider text-slate-400 mt-6 mb-2">ЦОУД</div>}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <button type="button" onClick={() => setOpen(p => ({ ...p, [c.id]: !p[c.id] }))} aria-expanded={isOpen}
                className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-slate-50/60">
                <span className="flex-1 min-w-[160px]">
                  <span className="block text-[15px] text-[#0f2240]">{c.coud ? c.name : classLabel(c.name)}</span>
                  {!c.coud && (c.teacher
                    ? <span className="block text-[12.5px] text-slate-600">класен: {c.teacher}</span>
                    : <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-[12px] text-amber-800">без класен</span>)}
                </span>
                <span className="text-[12.5px] text-slate-500 tabular-nums">{c.kids.length} деца</span>
                <span className={`text-[12.5px] px-2 py-0.5 rounded-full tabular-nums ${done ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>изпратени {s}/{c.kids.length}</span>
                <span className="text-[12.5px] text-slate-500 tabular-nums">отворили {o}</span>
                <ChevronDown size={16} className={`text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              <Collapse open={isOpen}>
                <div className="border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-slate-50/50 text-[12.5px] text-slate-500">
                    <span className="flex-1 min-w-[200px]">От телефона: „Viber“ отваря готово съобщение — изберете родителя и изпратете.</span>
                    <a href={c.coud ? `/rooms/links/print?coud=${c.id}` : `/rooms/links/print?class=${c.id}`} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:border-[#0f2240]">
                      <QrCode size={13} /> Лист с QR кодове
                    </a>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {c.kids.map((k, j) => <KidRow key={k.studentId} k={k} zebra={j % 2 === 1} canMark={canMark} canLinks={c.canLinks !== false} />)}
                  </div>
                </div>
              </Collapse>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function KidRow({ k, zebra, canMark, canLinks }: { k: LinkKid; zebra: boolean; canMark: boolean; canLinks: boolean }) {
  const router = useRouter()
  const { toast } = useToast()
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sentLocal, setSentLocal] = useState<boolean | null>(null)
  const isSent = sentLocal ?? !!k.sentAt
  const text = k.url ? viberText(k.firstName, k.url) : ''

  async function run(fn: () => Promise<any>, ok?: string) {
    setBusy(true)
    const r = await fn()
    setBusy(false)
    if (r?.error) { toast(r.error, 'error'); return false }
    if (ok) toast(ok)
    router.refresh()
    return true
  }
  async function copy() {
    try { await navigator.clipboard.writeText(k.url || ''); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { toast('Копирайте линка ръчно', 'error') }
  }
  async function toggleSent() {
    const next = !isSent
    setSentLocal(next)
    const ok = await run(() => markLinkSent(k.studentId, next))
    if (!ok) setSentLocal(!next)
  }

  const status = k.revoked
    ? <span className="text-[12px] px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">линкът е спрян</span>
    : k.openedAt
      ? <span title={`Отварян ${k.openCount} пъти`} className="text-[12px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800">отворен · {day(k.openedAt)}</span>
      : isSent
        ? <span title={k.sentBy ? `Отметнат от ${k.sentBy}` : undefined} className="text-[12px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-800">изпратен{k.sentAt ? ` · ${day(k.sentAt)}` : ''}</span>
        : <span className="text-[12px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">не е изпратен</span>

  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${zebra ? 'bg-slate-50/40' : ''} ${k.revoked ? 'opacity-70' : ''}`}>
      <div className="min-w-[200px] flex-1">
        <div className="text-[14px] text-slate-800">{k.name}</div>
        <div className="text-[12px] text-slate-500 flex flex-wrap gap-x-3">
          {k.guardians.length ? k.guardians.map((g, i) => (
            <span key={i} className="inline-flex items-center gap-1">{g.relation} {g.name}
              {g.phone && <a href={`tel:${g.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-0.5 text-emerald-800 hover:underline tabular-nums"><Phone size={11} /> {g.phone}</a>}
            </span>
          )) : <span className="text-amber-700">няма въведен родител</span>}
        </div>
      </div>
      <div className="w-36">{status}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        {k.url && !k.revoked && <>
          <a href={`viber://forward?text=${encodeURIComponent(text)}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-violet-200 text-[12px] text-violet-800 hover:bg-violet-50">
            <Send size={12} /> Viber
          </a>
          <button type="button" onClick={copy} title="Копира само линка"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-700 hover:border-[#0f2240]">
            {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} {copied ? 'Копирано' : 'Копирай'}
          </button>
          {canMark && (
            <button type="button" role="switch" aria-checked={isSent} disabled={busy} onClick={toggleSent}
              className="inline-flex items-center gap-2 pl-1.5 pr-1 py-1 disabled:opacity-60">
              <span className={`w-[34px] h-[19px] rounded-full relative transition-colors ${isSent ? 'bg-emerald-500' : 'bg-slate-300'}`}>
                <span className={`absolute top-0.5 w-[15px] h-[15px] rounded-full bg-white shadow transition-all ${isSent ? 'left-[17px]' : 'left-0.5'}`} />
              </span>
              <span className="text-[12.5px] text-slate-600">Изпратен</span>
            </button>
          )}
        </>}
        {k.url && canLinks && (k.revoked
          ? <>
              <button type="button" disabled={busy} onClick={() => run(() => setStudentLink(k.studentId, 'resume', '/rooms/links'), 'Линкът работи отново')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-700 hover:border-[#0f2240]"><RotateCcw size={12} /> Пусни отново</button>
              <button type="button" disabled={busy} onClick={async () => await confirmDialog(`Нов линк за ${k.name}? Старият спира да работи — изпратете новия на родителя.`) && run(() => setStudentLink(k.studentId, 'renew', '/rooms/links'), 'Готово — изпратете новия линк')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-700 hover:border-[#0f2240]"><RefreshCw size={12} /> Нов линк</button>
            </>
          : <>
              <button type="button" disabled={busy} title="Нов линк — старият спира" onClick={async () => await confirmDialog(`Нов линк за ${k.name}? Старият спира да работи навсякъде — изпратете новия на родителя.`) && run(() => setStudentLink(k.studentId, 'renew', '/rooms/links'), 'Готово — изпратете новия линк')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"><RefreshCw size={13} /></button>
              <button type="button" disabled={busy} title="Спри линка" onClick={async () => await confirmDialog(`Да се спре ли линкът на ${k.name}? Родителят няма да може да влиза, докато не го пуснете отново или не дадете нов.`) && run(() => setStudentLink(k.studentId, 'stop', '/rooms/links'), 'Линкът е спрян')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50"><Ban size={13} /></button>
            </>)}
      </div>
    </div>
  )
}
