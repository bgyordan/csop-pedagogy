'use client'

// „Подготви“ — бърза подготовка на един час, без да се влиза в стаята.
// На телефон се отваря като лист отдолу, на компютър — като панел отдясно.
// Тема, указания, файлове (линк — под „Още“) и кога да го видят: Веднага / В деня на часа / Друг ден и час.
// След запазване предлага следващия неподготвен час — подготовката на целия ден става на един дъх.
// Подготвен час: показва какво е подготвено; промяна и „на живо“ — в стаята (пълната форма).

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { X, Paperclip, Link2, Loader2, Clock, Send, ArrowRight, CircleCheck, ChevronDown, User, Users, ExternalLink } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/components/ui/Toast'
import DateInput from '@/components/ui/DateInput'
import { classLabel } from '@/lib/class-rooms'
import { isoToSofia, parseLessonKey, sofiaToISO, whenText } from '@/lib/ores-day'
import type { MyPlanCell } from '@/app/rooms/actions'

const MAX_MB = 20
type When = 'now' | 'day' | 'custom'

export const dayName = (iso: string, today: string, long = false) => {
  if (iso === today) return 'днес'
  const t = new Date(`${today}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1)
  if (iso === t.toISOString().slice(0, 10)) return 'утре'
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return (long ? ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'] : ['нед', 'пон', 'вт', 'ср', 'чет', 'пет', 'съб'])[d]
}
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`

export default function PrepareSheet({ cell, meId, today, next, onClose, onSaved, onNext }: {
  cell: MyPlanCell; meId: string; today: string
  next: MyPlanCell | null                 // следващият неподготвен час (за „Подготви следващия“)
  onClose: () => void; onSaved: () => void; onNext: (c: MyPlanCell) => void
}) {
  const supabase = createClient()
  const { toast } = useToast()
  const k = parseLessonKey(cell.key)
  const dayOk = !!cell.dayAt && Date.parse(cell.dayAt) > Date.now()
  const [topic, setTopic] = useState('')
  const [body, setBody] = useState('')
  const [link, setLink] = useState('')
  const [more, setMore] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [when, setWhen] = useState<When>(dayOk && cell.date > today ? 'day' : 'now')
  const [cDate, setCDate] = useState(cell.date)
  const [cTime, setCTime] = useState(cell.dayAt ? isoToSofia(cell.dayAt).time : '08:30')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const topicRef = useRef<HTMLInputElement>(null)
  const prepared = cell.status !== 'none'

  // нов час → чиста форма
  useEffect(() => {
    setTopic(''); setBody(''); setLink(''); setFiles([]); setMore(false); setDone(false)
    setWhen(dayOk && cell.date > today ? 'day' : 'now'); setCDate(cell.date)
    if (!prepared) setTimeout(() => topicRef.current?.focus(), 250)
  }, [cell.key, cell.roomId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Esc затваря; страницата отдолу не се скролва
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  function publishAt(): { at: string | null; error?: string } {
    if (when === 'now') return { at: null }
    if (when === 'day') return { at: dayOk ? cell.dayAt! : null }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cDate) || !/^\d{1,2}:\d{2}$/.test(cTime)) return { at: null, error: 'Изберете ден и час' }
    const iso = sofiaToISO(cDate, cTime)
    if (Date.parse(iso) <= Date.now()) return { at: null, error: 'Изберете бъдещ ден и час — или „Веднага“' }
    return { at: iso }
  }

  async function save() {
    const url = link.trim()
    if (!topic.trim() && !body.trim() && !url && !files.length) { toast('Напишете тема или указания, или прикачете файл', 'error'); topicRef.current?.focus(); return }
    if (url && !/^https?:\/\//i.test(url)) { toast('Линкът трябва да започва с http:// или https://', 'error'); return }
    const big = files.find(f => f.size > MAX_MB * 1024 * 1024)
    if (big) { toast(`„${big.name}“ е над ${MAX_MB} MB`, 'error'); return }
    const pa = publishAt()
    if (pa.error) { toast(pa.error, 'error'); return }
    if (!k) { toast('Часът не е разпознат — отворете го в стаята', 'error'); return }
    setBusy(true)
    // файловете първо (при грешка — нищо не остава качено)
    const up: { path: string; name: string }[] = []
    for (const f of files) {
      const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
      const path = `class/${cell.roomId}/${crypto.randomUUID()}.${ext}`
      const r = await supabase.storage.from('online-room').upload(path, f, { contentType: f.type || undefined })
      if (r.error) {
        if (up.length) await supabase.storage.from('online-room').remove(up.map(x => x.path))
        setBusy(false); toast(`Грешка при качване на „${f.name}“: ` + r.error.message, 'error'); return
      }
      up.push({ path, name: f.name })
    }
    const batch = up.length > 1 ? crypto.randomUUID() : null
    const common = {
      room_id: cell.roomId, author_id: meId, subject: cell.subject || null, student_id: cell.studentId || null,
      lesson_date: k.date, period: k.period, topic: topic.trim() || null, publish_at: pa.at, ...(batch ? { batch_id: batch } : {}),
    }
    const rows = (up.length ? up : [null]).map((f, i) => ({
      ...common, body: i === 0 ? body.trim() || null : null, link_url: i === 0 ? url || null : null,
      file_path: f?.path || null, file_name: f?.name || null,
    }))
    let error: { message: string } | null = null
    // отзад напред — публикацията с указанията излиза най-отгоре
    for (let i = rows.length - 1; i >= 0 && !error; i--) {
      error = (await supabase.from('class_room_posts').insert(rows[i])).error
      if (error) {
        const left = rows.slice(0, i + 1).map(r => r.file_path).filter(Boolean) as string[]
        if (left.length) await supabase.storage.from('online-room').remove(left)
      }
    }
    setBusy(false)
    if (error) {
      toast('Грешка: ' + (/publish_at|topic|batch_id/.test(error.message) ? 'пуснете SQL файла 2026-12-15_ores_plan.sql' : error.message), 'error')
      return
    }
    toast(pa.at ? `Насрочено — родителите ще го видят ${whenText(pa.at, today)}` : cell.studentId ? 'Публикувано — вижда го само родителят на детето' : 'Публикувано')
    onSaved()
    setDone(true)
  }

  const pa = publishAt()
  const sched = !!pa.at
  const who = cell.studentId ? (cell.childName || 'едно дете') : classLabel(cell.roomName)
  const pubTime = cell.dayAt ? isoToSofia(cell.dayAt).time.replace(/^0/, '') : '8:30'
  const roomHref = `/rooms/${cell.roomId}?l=${encodeURIComponent(cell.key)}`

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={`Подготви: ${cell.subject}`}>
      <div className="absolute inset-0 bg-slate-900/35 backdrop-blur-[2px] fade-in" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 max-h-[92vh] md:inset-y-0 md:left-auto md:right-0 md:w-[460px] md:max-h-none flex flex-col bg-white rounded-t-3xl md:rounded-none md:rounded-l-3xl border-t md:border-t-0 md:border-l border-slate-300 shadow-[0_-8px_40px_rgba(15,34,64,0.22)] sheet-in">
        {/* дръжка (телефон) */}
        <div className="md:hidden pt-2.5 pb-1 flex justify-center" aria-hidden><span className="w-10 h-1.5 rounded-full bg-slate-300" /></div>
        {/* горе: часът */}
        <div className="flex items-start gap-3 px-5 pt-2 md:pt-6 pb-4 border-b border-slate-200">
          <div className="shrink-0 w-12 h-12 rounded-2xl bg-violet-50 border border-violet-300 text-violet-900 flex flex-col items-center justify-center leading-none">
            <span className="text-[15px] tabular-nums">{cell.time.split('–')[0]}</span>
            <span className="text-[10.5px] mt-1 text-violet-600">{dayName(cell.date, today)}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[17px] text-[#0f2240] leading-tight truncate">{cell.subject}</div>
            <div className="text-[12.5px] text-slate-600 mt-1 flex flex-wrap items-center gap-x-1.5">
              <span>{dayName(cell.date, today, true)} {dm(cell.date)}</span>
              <span>·</span>
              <span className={`inline-flex items-center gap-1 ${cell.studentId ? 'text-violet-700' : ''}`}>
                {cell.studentId ? <User size={12} /> : <Users size={12} />}{cell.studentId ? `само за родителя на ${who}` : who}
              </span>
            </div>
            {cell.coverFor && <div className="text-[12px] text-violet-700 mt-0.5">заместване за {cell.coverFor}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Затвори" className="shrink-0 p-2 -mr-1 rounded-xl border border-slate-300 text-slate-600 hover:text-slate-900 hover:border-slate-500 hover:bg-slate-50"><X size={17} /></button>
        </div>

        {done ? (
          // готово → следващият
          <div className="flex-1 overflow-y-auto px-5 py-8 text-center">
            <div className="mx-auto w-14 h-14 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-600 flex items-center justify-center pop-in"><CircleCheck size={30} /></div>
            <p className="mt-3 text-[16px] text-[#0f2240]">Часът е подготвен</p>
            {next ? (
              <>
                <p className="mt-6 text-[12.5px] text-slate-500">Следващ неподготвен час</p>
                <button type="button" onClick={() => onNext(next)}
                  className="mt-2 w-full flex items-center gap-3 px-4 py-3 rounded-2xl border border-violet-300 bg-white text-left hover:bg-violet-50 hover:border-violet-500 transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-violet-100">
                  <span className="text-[14px] tabular-nums text-violet-900">{next.time.split('–')[0]}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14px] text-slate-800 truncate">{next.childName || next.subject}</span>
                    <span className="block text-[12px] text-slate-500 truncate">{dayName(next.date, today, true)} · {next.childName ? `${next.subject} · ` : ''}{classLabel(next.roomName)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[13px] text-violet-800">Подготви <ArrowRight size={14} /></span>
                </button>
              </>
            ) : <p className="mt-2 text-[13px] text-slate-500">Всичките ви часове за седмицата са подготвени.</p>}
            <button type="button" onClick={onClose} className="mt-6 text-[13px] text-slate-500 hover:text-slate-800 underline-offset-2 hover:underline">Затвори</button>
          </div>
        ) : prepared ? (
          // вече подготвен
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
            <div className={`rounded-2xl border px-4 py-3 ${cell.status === 'scheduled' ? 'bg-violet-50 border-violet-300 text-violet-900' : 'bg-emerald-50 border-emerald-300 text-emerald-900'}`}>
              <div className="flex items-center gap-1.5 text-[13px]">
                {cell.status === 'scheduled' ? <><Clock size={14} /> Насрочено — излиза {whenText(cell.at!, today)}</> : <><CircleCheck size={14} /> Публикувано — родителите го виждат</>}
              </div>
              {cell.topic && <div className="mt-1.5 text-[15px]">{cell.topic}</div>}
            </div>
            <p className="text-[13px] text-slate-500">Промяна, още материали или час на живо — в стаята, където е пълната форма.</p>
            <Link href={roomHref} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-sm hover:opacity-90" style={{ backgroundColor: '#0f2240' }}>
              Отвори в стаята <ExternalLink size={14} />
            </Link>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
              <label className="block">
                <span className="block text-[12.5px] text-slate-700 mb-1">Тема на урока</span>
                <input ref={topicRef} value={topic} onChange={e => setTopic(e.target.value.slice(0, 160))} placeholder="напр. „Звук и буква Ш“"
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 shadow-[inset_0_1px_2px_rgba(15,34,64,0.04)] hover:border-slate-400 focus:outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100 transition text-[16px]" />
              </label>
              <label className="block">
                <span className="block text-[12.5px] text-slate-700 mb-1">{cell.studentId ? 'Указания за родителя' : 'Указания за родителите'}</span>
                <textarea value={body} onChange={e => setBody(e.target.value)} rows={4}
                  placeholder={cell.studentId ? 'Какво да направят заедно, колко време…' : 'Какво да направят, как, колко време…'}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 shadow-[inset_0_1px_2px_rgba(15,34,64,0.04)] hover:border-slate-400 focus:outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100 transition text-[15px] resize-y" />
              </label>
              {files.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {files.map((f, i) => (
                    <span key={f.name + f.size} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-[13px] text-slate-800 max-w-full">
                      <Paperclip size={13} /> <span className="truncate max-w-[200px]">{f.name}</span>
                      <button type="button" onClick={() => setFiles(cur => cur.filter((_, j) => j !== i))} aria-label={`Махни ${f.name}`} className="text-slate-400 hover:text-slate-700"><X size={13} /></button>
                    </span>
                  ))}
                </div>
              )}
              <input ref={fileRef} type="file" multiple className="hidden"
                onChange={e => { const add = Array.from(e.target.files || []); setFiles(cur => [...cur, ...add.filter(a => !cur.some(c => c.name === a.name && c.size === a.size))].slice(0, 10)); e.target.value = '' }} />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-[13.5px] text-slate-800 hover:border-slate-500 hover:bg-slate-50 transition-colors">
                  <Paperclip size={15} /> {files.length ? 'Още файлове' : 'Прикачи'}
                </button>
                <button type="button" onClick={() => setMore(v => !v)} aria-expanded={more}
                  className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl border text-[13.5px] transition-colors ${more ? 'border-slate-400 bg-slate-50 text-slate-900' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-500'}`}>
                  Още <ChevronDown size={14} className={`transition-transform ${more ? 'rotate-180' : ''}`} />
                </button>
              </div>
              {more && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-2 px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl hover:border-slate-400 focus-within:border-violet-500 focus-within:ring-4 focus-within:ring-violet-100 transition">
                    <Link2 size={15} className="text-slate-400 shrink-0" />
                    <input value={link} onChange={e => setLink(e.target.value)} placeholder="Линк — клип, файл в Drive…" aria-label="Линк"
                      className="flex-1 min-w-0 bg-transparent text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
                  </div>
                  <Link href={roomHref} className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-500 hover:text-[#0f2240]">
                    Час на живо, материал от библиотеката — в стаята <ExternalLink size={12} />
                  </Link>
                </div>
              )}
            </div>
            {/* долу: кога + бутонът */}
            <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-slate-50">
              <div className="text-[12.5px] text-slate-700 mb-1.5">Кога да го видят родителите</div>
              <div role="radiogroup" aria-label="Кога родителите виждат публикацията" className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white border border-slate-300 text-[13px]">
                {([
                  ['now', 'Веднага', true],
                  ['day', `В деня · ${pubTime}`, dayOk],
                  ['custom', 'Друг час', true],
                ] as const).map(([v, l, ok]) => (
                  <button key={v} type="button" role="radio" aria-checked={when === v} disabled={!ok} onClick={() => setWhen(v)}
                    className={`px-2 py-2 rounded-lg transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${when === v ? 'bg-violet-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'}`}>{l}</button>
                ))}
              </div>
              {when === 'custom' && (
                <div className="flex items-center gap-2 mt-2">
                  <DateInput value={cDate} onChange={setCDate} min={today} />
                  <input type="time" value={cTime} onChange={e => setCTime(e.target.value)} aria-label="Час"
                    className="px-3 py-1.5 border border-slate-300 rounded-xl text-[13px] bg-white focus:outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
                </div>
              )}
              <button type="button" onClick={save} disabled={busy}
                className={`mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl text-white text-[15px] hover:opacity-95 active:scale-[0.99] transition disabled:opacity-60 ${sched ? 'bg-violet-600' : ''}`}
                style={sched ? undefined : { backgroundColor: '#0f2240' }}>
                {busy ? <Loader2 size={17} className="animate-spin" /> : sched ? <Clock size={17} /> : <Send size={17} />}
                {sched ? `Насрочи · ${whenText(pa.at!, today)}` : 'Публикувай сега'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
