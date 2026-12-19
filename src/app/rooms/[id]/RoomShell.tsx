'use client'

// Новият вид на стаята (по модела на Classroom / Teams / Seesaw):
//  • Banner — цветна шапка: паралелката, класният, периодът и режимът; Meet; „Виж като родител“; „⋯“ (управление).
//  • Tabs — Днес · План · Въпроси · Деца и линкове (подчертан раздел, броячи).
//  • DayStream — часовете на деня по ред (не хронологичен поток): кой учител, тема, излязло / насрочено / чака,
//    видели · направили · въпроси; „+ подготви“ за моите часове; терапиите на колегите — свити в един ред.
//  • SideStats — подготвено за деня, родители влезли днес (кои не са), нови въпроси, Meet.
//  • Inbox — всички разговори с родители на едно място, непрочетените отгоре, отговор на място.
//  • Drawer — панелът за публикуване: отдясно на компютър, отдолу на телефон.

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MoreHorizontal, Eye, Video, Clock, Plus, CircleCheck, MessageCircle, Sun, User, Users, ChevronDown, X, ExternalLink, Pencil,
  CalendarDays, Inbox as InboxIcon, ChevronUp, Paperclip, TriangleAlert,
} from 'lucide-react'
import { coverLessons, isoToSofia, lessonKey, regimeText, type Lesson, type Regime } from '@/lib/ores-day'
import { seenBy } from '@/lib/class-rooms'

// ── общи типове (огледални на ClassRoomClient) ──
type PostL = {
  id: string; student_id: string | null; author_id: string | null; subject: string | null; body: string | null; created_at: string
  hidden_at: string | null; lesson_date: string | null; period: number | null; live_url: string | null; publish_at?: string | null; topic?: string | null; batch_id?: string | null
  file_name?: string | null; link_url?: string | null
}
type MsgL = { id: string; post_id: string; member_id: string; from_parent: boolean; author_id: string | null; kind: string; body: string | null; read_at: string | null; created_at: string }
type MemberL = { id: string; studentId: string; firstName: string; name: string; ifo?: boolean; revokedAt: string | null; link: string | null; token: string; linkRevoked: boolean }

const DOW = ['нед', 'пон', 'вт', 'ср', 'чет', 'пет', 'съб']
const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`
const fmt = (d: string) => d.split('-').reverse().join('.')
const isOut = (p: { publish_at?: string | null }) => !p.publish_at || Date.parse(p.publish_at) <= Date.now()
const shownAt = (p: { created_at: string; publish_at?: string | null }) => p.publish_at && p.publish_at > p.created_at ? p.publish_at : p.created_at
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '?'
const isQuestion = (k: string) => k === 'unclear' || k === 'resend' || k === 'text'
const sofiaDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })

// тонове за инициалите на учителите — постоянни по име
const TONES = ['bg-sky-100 text-sky-900 border-sky-300', 'bg-violet-100 text-violet-900 border-violet-300', 'bg-emerald-100 text-emerald-900 border-emerald-300',
  'bg-amber-100 text-amber-900 border-amber-300', 'bg-rose-100 text-rose-900 border-rose-300', 'bg-teal-100 text-teal-900 border-teal-300']
const toneOf = (s: string) => TONES[Array.from(s).reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length]
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span className={`shrink-0 inline-flex items-center justify-center rounded-full border text-[11.5px] ${toneOf(name)}`} style={{ width: size, height: size }} aria-hidden>
      {initials(name)}
    </span>
  )
}

// ── шапката ──
export function Banner({ title, teacher, coud, from, to, reason, regime, live, upcoming, closedText, meet, members, previewBase, menu }: {
  title: string; teacher: string; coud: boolean; from: string; to: string; reason: string | null; regime?: Regime
  live: boolean; upcoming: boolean; closedText: string; meet: string | null
  members: MemberL[]; previewBase: string
  menu: React.ReactNode            // съдържанието на „⋯“ (управлението)
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [prevOpen, setPrevOpen] = useState(false)
  const kids = members.filter(m => !m.revokedAt && !(m.link ? m.linkRevoked : false))
  return (
    <div className="relative rounded-3xl overflow-visible">
      <div className={`rounded-3xl px-5 md:px-7 pt-5 pb-5 text-white shadow-[0_10px_30px_rgba(15,34,64,0.18)] ${coud ? 'bg-gradient-to-br from-[#3C3489] via-[#4b3fb0] to-[#534AB7]' : 'bg-gradient-to-br from-[#0f2240] via-[#16346a] to-[#1E6FB8]'}`}>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              {live ? <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-300/60 text-emerald-50"><span className="w-1.5 h-1.5 rounded-full bg-emerald-300" /> отворена</span>
                : upcoming ? <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 border border-white/40">предстои · подгответе материали</span>
                : <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/30 text-white/80">{closedText} · само преглед</span>}
              <span className="text-white/75">{fmt(from)} – {fmt(to)}{reason ? ` · ${reason}` : ''}</span>
            </div>
            <h1 className="mt-2 text-[26px] md:text-[32px] font-light leading-tight">{title}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-white/85">
              {teacher && <span className="inline-flex items-center gap-1.5"><User size={14} className="text-white/60" />{coud ? 'учител' : 'класен'}: {teacher}</span>}
              <span className="inline-flex items-center gap-1.5"><Users size={14} className="text-white/60" />{kids.length} {kids.length === 1 ? 'дете' : 'деца'}</span>
              {!coud && regime?.dayStart && <span className="inline-flex items-center gap-1.5"><Clock size={14} className="text-white/60" />{regimeText(regime)}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {meet && (
              <a href={meet} target="_blank" rel="noopener noreferrer" title="Линкът за часове на живо на паралелката"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 border border-white/35 text-[13px] hover:bg-white/25 transition-colors">
                <Video size={15} /> Meet
              </a>
            )}
            {kids.length > 0 && (
              <div className="relative">
                <button type="button" onClick={() => { setPrevOpen(o => !o); setMenuOpen(false) }} aria-expanded={prevOpen}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white text-[#0f2240] text-[13px] hover:bg-sky-50 transition-colors">
                  <Eye size={15} /> Виж като родител <ChevronDown size={14} />
                </button>
                {prevOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setPrevOpen(false)} />
                    <div className="absolute right-0 mt-2 z-40 w-72 max-h-80 overflow-y-auto rounded-2xl border border-slate-300 bg-white text-slate-800 shadow-[0_12px_32px_rgba(15,34,64,0.18)] p-1.5">
                      <div className="px-3 pt-2 pb-1.5 text-[12px] text-slate-500">Страницата на родителя — точно както я вижда. Нищо не се записва.</div>
                      {kids.map(m => (
                        <a key={m.id} href={`${previewBase}/room/${m.link || m.token}?preview=1`} target="_blank" rel="noopener noreferrer" onClick={() => setPrevOpen(false)}
                          className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] hover:bg-slate-100">
                          <Avatar name={m.name} size={26} /> <span className="flex-1 truncate">{m.name}</span>
                          {m.ifo && <span className="text-[11px] px-1.5 py-0.5 rounded-md border border-violet-300 text-violet-800">ИФО</span>}
                          <ExternalLink size={13} className="text-slate-400" />
                        </a>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="relative">
              <button type="button" onClick={() => { setMenuOpen(o => !o); setPrevOpen(false) }} aria-label="Още действия" aria-expanded={menuOpen}
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-white/15 border border-white/35 hover:bg-white/25 transition-colors">
                <MoreHorizontal size={18} />
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 mt-2 z-40 w-64 rounded-2xl border border-slate-300 bg-white text-slate-800 shadow-[0_12px_32px_rgba(15,34,64,0.18)] p-1.5" onClick={() => setMenuOpen(false)}>
                    {menu}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
export function MenuItem({ icon, children, onClick, danger, disabled }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] text-left disabled:opacity-40 ${danger ? 'text-rose-700 hover:bg-rose-50' : 'hover:bg-slate-100'}`}>
      <span className={danger ? 'text-rose-500' : 'text-slate-400'}>{icon}</span>{children}
    </button>
  )
}

// ── разделите ──
export type TabKey = 'today' | 'plan' | 'questions' | 'people'
export function Tabs({ tab, onTab, items }: { tab: TabKey; onTab: (t: TabKey) => void; items: { k: TabKey; label: React.ReactNode; n?: number; alert?: boolean }[] }) {
  return (
    <div role="tablist" aria-label="Раздели на стаята" className="flex gap-1 md:gap-5 border-b border-slate-300 overflow-x-auto no-scrollbar">
      {items.map(({ k, label, n, alert }) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => onTab(k)}
          className={`shrink-0 relative -mb-px inline-flex items-center gap-1.5 px-2 md:px-1 py-3 text-[14px] border-b-2 transition-colors ${tab === k ? 'border-[#0f2240] text-[#0f2240]' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'}`}>
          {label}
          {typeof n === 'number' && n > 0 && <span className={`text-[11.5px] px-1.5 py-px rounded-full tabular-nums ${alert ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}`}>{n}</span>}
        </button>
      ))}
    </div>
  )
}

// ── „Днес“: часовете на деня ──
export function DayStream({ days, today, day, onDay, posts, msgs, visits, members, meId, canPost, names, targetsOf, onPrepare, onOpenPost, onEdit, coud }: {
  days: { date: string; lessons: Lesson[] }[]; today: string; day: string | null; onDay: (d: string) => void
  posts: PostL[]; msgs: MsgL[]; visits: Record<string, string[]>; members: MemberL[]; meId: string; canPost: boolean
  names: Record<string, string>; targetsOf: (p: any) => string[]
  onPrepare: (key: string) => void; onOpenPost: (id: string) => void; onEdit: (p: PostL) => void
  coud: boolean
}) {
  const [showOthers, setShowOthers] = useState(false)
  const [openKey, setOpenKey] = useState<string | null>(null)   // „Виж“ — материалът на часа, отворен на място
  const d = days.find(x => x.date === day) || days[0]
  const kidName = (sid: string | null) => (sid ? members.find(m => m.studentId === sid)?.name || '' : '')
  if (coud || !d) return null
  const all = posts.filter(p => !p.hidden_at)
  const cov = coverLessons<PostL>(d.lessons, all)
  const whole = all.filter(p => p.lesson_date === d.date && p.period == null)
  // терапиите и ИФО часовете на колегите — свити (много са, по една на дете)
  const others = d.lessons.filter(l => !!l.studentId && l.staffId !== meId)
  const rows = d.lessons.filter(l => showOthers || !others.includes(l))
  const othersDone = others.filter(l => cov.get(l)!.covered).length
  const stat = (list: PostL[]) => {
    const ids = new Set(list.map(p => p.id))
    const t = Array.from(new Set(list.flatMap(p => targetsOf(p))))
    const seen = new Set(list.flatMap(p => seenBy(shownAt(p), targetsOf(p), visits)))
    const done = new Set(msgs.filter(m => m.from_parent && m.kind === 'done' && ids.has(m.post_id)).map(m => m.member_id))
    const q = msgs.filter(m => m.from_parent && isQuestion(m.kind) && ids.has(m.post_id)).length
    return { of: t.length, seen: seen.size, done: done.size, q }
  }

  return (
    <div className="space-y-3">
      {/* дните */}
      {days.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {days.map(x => {
            const sel = x.date === d.date
            const c = coverLessons<PostL>(x.lessons, all)
            const ok = x.lessons.filter(l => c.get(l)!.covered).length
            return (
              <button key={x.date} type="button" onClick={() => onDay(x.date)} aria-pressed={sel}
                className={`shrink-0 px-3.5 py-2 rounded-xl border text-left transition-colors ${sel ? 'bg-[#0f2240] border-[#0f2240] text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-slate-500'}`}>
                <span className="block text-[11.5px] opacity-70">{x.date === today ? 'днес' : DOW[new Date(`${x.date}T12:00:00Z`).getUTCDay()]}</span>
                <span className="text-[15px] tabular-nums">{dm(x.date)}</span>
                {x.lessons.length > 0 && <span className={`ml-2 text-[11.5px] tabular-nums ${sel ? 'text-white/75' : ok === x.lessons.length ? 'text-emerald-700' : 'text-slate-500'}`}>{ok === x.lessons.length ? '✓' : `${ok}/${x.lessons.length}`}</span>}
              </button>
            )
          })}
        </div>
      )}

      {/* за целия ден */}
      {whole.filter(p => !p.batch_id || whole.find(x => x.batch_id === p.batch_id)?.id === p.id).map(p => (
        <button key={p.id} type="button" onClick={() => onOpenPost(p.id)}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl border border-sky-300 bg-sky-50 text-left hover:border-sky-500 transition-colors">
          <Sun size={18} className="shrink-0 text-sky-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] text-[#0f2240] truncate">За целия ден{p.topic ? ` · ${p.topic}` : ''}</span>
            <span className="block text-[12.5px] text-slate-600 truncate">{(p.author_id && names[p.author_id]) || ''}{!isOut(p) && p.publish_at ? ` · излиза ${isoToSofia(p.publish_at).time.replace(/^0/, '')}` : ''}</span>
          </span>
        </button>
      ))}

      {!d.lessons.length ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 px-6 py-8 text-center text-[13.5px] text-slate-500">Няма часове по разписание за този ден.</div>
      ) : (
        <ol className="space-y-2">
          {rows.map(l => {
            const c = cov.get(l)!
            const list = c.own
            const mine = l.staffId === meId
            const sched = list.length > 0 && list.every(p => !isOut(p))
            const head = list[0]
            const s = list.length ? stat(list) : null
            const status = c.live ? 'live' : list.length ? (sched ? 'sched' : 'out') : c.day.length ? 'day' : 'none'
            const box = status === 'none'
              ? `border-dashed ${mine && canPost ? 'border-slate-400 bg-white' : 'border-slate-300 bg-white/60'}`
              : status === 'sched' ? 'border-violet-300 bg-violet-50/60' : status === 'day' ? 'border-sky-300 bg-white' : 'border-slate-300 bg-white'
            const title = [l.subject, l.studentId ? kidName(l.studentId) : ''].filter(Boolean).join(' · ')
            return (
              <li key={lessonKey(l)} className={`rounded-2xl border ${box} ${openKey === lessonKey(l) ? 'ring-4 ring-violet-100' : ''}`}>
                <div className="px-3.5 md:px-4 py-3 flex items-center gap-3 md:gap-4">
                <div className="shrink-0 w-12 text-right">
                  <div className="text-[15px] text-[#0f2240] tabular-nums leading-none">{l.time.split('–')[0]}</div>
                  <div className="text-[11px] text-slate-500 mt-1">{l.label}</div>
                </div>
                <Avatar name={l.staffName || '?'} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[14.5px] text-slate-900">
                    {l.studentId && <User size={13} className="shrink-0 text-violet-600" />}
                    <span className="truncate">{title}</span>
                  </div>
                  <div className="text-[12.5px] text-slate-600 truncate">
                    {l.staffName}{head?.topic ? <> · <span className="text-slate-800">{head.topic}</span></> : ''}
                  </div>
                  {s && (
                    <div className="mt-1 flex flex-wrap gap-x-3 text-[12px] text-slate-600">
                      {status === 'sched'
                        ? (() => {
                            const w = isoToSofia(head!.publish_at!)
                            const [hh, mm] = w.time.split(':').map(Number)
                            // излиза след началото на часа (по режима) — родителите ще го видят късно
                            const late = w.date > d.date || (w.date === d.date && hh * 60 + mm > l.start)
                            return late
                              ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-amber-900"><TriangleAlert size={12} /> излиза {w.date === d.date ? '' : `${dm(w.date)} `}{w.time.replace(/^0/, '')} — след часа ({l.time.split('–')[0]})</span>
                              : <span className="inline-flex items-center gap-1 text-violet-800"><Clock size={12} /> излиза {w.date === d.date ? '' : `${dm(w.date)} `}{w.time.replace(/^0/, '')}</span>
                          })()
                        : <>
                            <span className="inline-flex items-center gap-1"><Eye size={12} /> видели {s.seen}/{s.of}</span>
                            <span className={`inline-flex items-center gap-1 ${s.done ? 'text-emerald-700' : ''}`}><CircleCheck size={12} /> направили {s.done}</span>
                            {s.q > 0 && <span className="inline-flex items-center gap-1 text-emerald-800"><MessageCircle size={12} /> {s.q} {s.q === 1 ? 'въпрос' : 'въпроса'}</span>}
                          </>}
                    </div>
                  )}
                </div>
                <div className="shrink-0 flex items-center gap-1.5">
                  {status === 'live' && <span className="hidden sm:inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-full border border-emerald-300 bg-emerald-50 text-emerald-800"><Video size={12} /> на живо</span>}
                  {status === 'day' && <span className="text-[12px] text-sky-800">за целия ден</span>}
                  {status === 'none' && (mine && canPost
                    ? <button type="button" onClick={() => onPrepare(lessonKey(l))} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-violet-600 text-white text-[12.5px] hover:bg-violet-700 transition-colors"><Plus size={14} /> Подготви</button>
                    : <span className="text-[12px] text-amber-700">чака материал</span>)}
                  {head && status !== 'none' && (
                    <button type="button" onClick={() => setOpenKey(k0 => (k0 === lessonKey(l) ? null : lessonKey(l)))} aria-expanded={openKey === lessonKey(l)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-[12.5px] transition-colors ${openKey === lessonKey(l) ? 'border-[#0f2240] bg-[#0f2240] text-white' : 'border-slate-300 bg-white text-slate-800 hover:border-slate-500'}`}>
                      {openKey === lessonKey(l) ? <>Скрий <ChevronUp size={14} /></> : <>Виж <ChevronDown size={14} /></>}
                    </button>
                  )}
                </div>
                </div>
                {/* материалът на часа — на място, без скачане надолу */}
                {openKey === lessonKey(l) && list.length > 0 && (
                  <div className="mx-3.5 md:mx-4 mb-3.5 rounded-xl border border-slate-300 bg-white px-4 py-3.5 fade-in">
                    {list.map((p, i) => (
                      <div key={p.id} className={i ? 'mt-2.5 pt-2.5 border-t border-slate-200' : ''}>
                        {p.topic && <div className="text-[15px] text-[#0f2240] leading-snug">{p.topic}</div>}
                        {p.body && <p className="mt-1 text-[14px] text-slate-800 whitespace-pre-line leading-relaxed">{p.body}</p>}
                        {(p.link_url || p.file_name || p.live_url) && (
                          <div className="mt-2 flex flex-wrap gap-2 text-[12.5px]">
                            {p.link_url && <a href={p.link_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-300 bg-sky-50 text-sky-800 hover:border-sky-500 max-w-full"><ExternalLink size={12} /> <span className="truncate max-w-[260px]">{p.link_url.replace(/^https?:\/\/(www\.)?/, '')}</span></a>}
                            {p.file_name && <button type="button" onClick={() => onOpenPost(p.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-500 max-w-full"><Paperclip size={12} /> <span className="truncate max-w-[220px]">{p.file_name}</span></button>}
                            {p.live_url && <a href={p.live_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800"><Video size={12} /> на живо</a>}
                          </div>
                        )}
                      </div>
                    ))}
                    <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2">
                      {sched && head!.author_id === meId && canPost && (
                        <button type="button" onClick={() => onEdit(head!)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 text-white text-[12.5px] hover:bg-violet-700"><Pencil size={13} /> Промени</button>
                      )}
                      <button type="button" onClick={() => onOpenPost(head!.id)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-[12.5px] text-slate-700 hover:border-slate-500">
                        Към лентата ↓ <span className="text-slate-500">файлове, кой е видял, разговори</span>
                      </button>
                      {sched && head!.author_id !== meId && <span className="text-[12px] text-slate-500">Промяна — само от {l.staffName}.</span>}
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {others.length > 0 && (
        <button type="button" onClick={() => setShowOthers(v => !v)} className="w-full text-center text-[12.5px] text-slate-600 py-1.5 hover:text-slate-900">
          Терапии и ИФО на колегите: {othersDone} от {others.length} с материал · <span className="underline underline-offset-2">{showOthers ? 'скрий' : 'покажи'}</span>
        </button>
      )}
    </div>
  )
}

// ── отстрани: числата за деня ──
export function SideStats({ days, day, posts, members, visits, unread, onQuestions, meet, coud, today }: {
  days: { date: string; lessons: Lesson[] }[]; day: string | null; posts: PostL[]; members: MemberL[]; visits: Record<string, string[]>
  unread: number; onQuestions: () => void; meet: string | null; coud: boolean; today: string
}) {
  const d = days.find(x => x.date === day) || days[0]
  const c = d ? coverLessons<PostL>(d.lessons, posts.filter(p => !p.hidden_at)) : null
  const planned = d?.lessons.length || 0
  const covered = d ? d.lessons.filter(l => c!.get(l)!.covered).length : 0
  const kids = members.filter(m => !m.revokedAt)
  const inToday = kids.filter(m => (visits[m.id] || []).some(v => sofiaDay(v) === today))
  const notIn = kids.filter(m => !inToday.includes(m))
  return (
    <>
    {/* телефон — три кратки числа в ред */}
    <div className="lg:hidden grid grid-cols-3 gap-2">
      <div className="bg-white rounded-xl border border-slate-300 px-3 py-2">
        <div className="text-[11px] text-slate-500">Подготвено</div>
        <div className="text-[17px] text-[#0f2240] tabular-nums">{coud || !d ? '—' : `${covered}/${planned}`}</div>
      </div>
      <div className="bg-white rounded-xl border border-slate-300 px-3 py-2">
        <div className="text-[11px] text-slate-500">Родители днес</div>
        <div className="text-[17px] text-[#0f2240] tabular-nums">{inToday.length}/{kids.length}</div>
      </div>
      <button type="button" onClick={onQuestions} className={`text-left rounded-xl border px-3 py-2 ${unread ? 'bg-emerald-50 border-emerald-400' : 'bg-white border-slate-300'}`}>
        <div className={`text-[11px] ${unread ? 'text-emerald-800' : 'text-slate-500'}`}>Въпроси</div>
        <div className={`text-[17px] tabular-nums ${unread ? 'text-emerald-900' : 'text-[#0f2240]'}`}>{unread}</div>
      </button>
    </div>
    <aside className="hidden lg:block space-y-3">
      {!coud && d && (
        <div className="bg-white rounded-2xl border border-slate-300 px-4 py-3.5">
          <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600"><CalendarDays size={14} className="text-slate-400" /> Подготвено · {d.date === today ? 'днес' : `${DOW[new Date(`${d.date}T12:00:00Z`).getUTCDay()]} ${dm(d.date)}`}</div>
          <div className="mt-1 text-[24px] font-light text-[#0f2240] tabular-nums leading-none">{covered}<span className="text-slate-400 text-[18px]"> / {planned}</span></div>
          <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className={`h-full rounded-full ${planned && covered === planned ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${planned ? Math.round((covered / planned) * 100) : 0}%` }} /></div>
        </div>
      )}
      <div className="bg-white rounded-2xl border border-slate-300 px-4 py-3.5">
        <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600"><Eye size={14} className="text-slate-400" /> Родители влезли днес</div>
        <div className="mt-1 text-[24px] font-light text-[#0f2240] tabular-nums leading-none">{inToday.length}<span className="text-slate-400 text-[18px]"> / {kids.length}</span></div>
        {notIn.length > 0 && inToday.length > 0 && (
          <div className="mt-2 text-[12px] text-slate-600 leading-relaxed"><span className="text-slate-500">Още не: </span>{notIn.slice(0, 6).map(m => m.firstName).join(', ')}{notIn.length > 6 ? ` и още ${notIn.length - 6}` : ''}</div>
        )}
      </div>
      <button type="button" onClick={onQuestions}
        className={`w-full text-left rounded-2xl border px-4 py-3.5 transition-colors ${unread ? 'bg-emerald-50 border-emerald-400 hover:border-emerald-600' : 'bg-white border-slate-300 hover:border-slate-500'}`}>
        <div className={`flex items-center gap-1.5 text-[12.5px] ${unread ? 'text-emerald-800' : 'text-slate-600'}`}><MessageCircle size={14} /> Въпроси от родители</div>
        <div className={`mt-1 text-[15px] ${unread ? 'text-emerald-900' : 'text-slate-500'}`}>{unread ? `${unread} ${unread === 1 ? 'нов' : 'нови'} · отговори` : 'няма нови'}</div>
      </button>
      {meet && (
        <a href={meet} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-2xl border border-slate-300 bg-white px-4 py-3 hover:border-emerald-500 transition-colors">
          <span className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-700 flex items-center justify-center"><Video size={17} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] text-[#0f2240]">Часове на живо</span>
            <span className="block text-[12px] text-slate-500 truncate">{meet.replace(/^https:\/\//, '')}</span>
          </span>
        </a>
      )}
    </aside>
    </>
  )
}

// ── „Въпроси“: всички разговори на едно място ──
export function Inbox({ msgs, posts, memberById, names, renderThread }: {
  msgs: MsgL[]; posts: PostL[]; memberById: Record<string, MemberL>; names: Record<string, string>
  renderThread: (post: PostL, memberId: string, list: MsgL[]) => React.ReactNode
}) {
  const threads = useMemo(() => {
    const g = new Map<string, MsgL[]>()
    msgs.filter(m => m.kind !== 'done' && m.kind !== 'joined').forEach(m => { const k = `${m.post_id}|${m.member_id}`; (g.get(k) || g.set(k, []).get(k)!).push(m) })
    return Array.from(g.entries())
      .filter(([, list]) => list.some(m => m.from_parent && isQuestion(m.kind)))
      .map(([k, list]) => {
        const [postId, memberId] = k.split('|')
        const last = list[list.length - 1]
        const waiting = last.from_parent && isQuestion(last.kind)
        return { postId, memberId, list, last, waiting }
      })
      .sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.last.created_at.localeCompare(a.last.created_at))
  }, [msgs])
  if (!threads.length) return (
    <div className="bg-white rounded-2xl border border-dashed border-slate-300 px-6 py-12 text-center">
      <InboxIcon size={28} className="mx-auto text-slate-300" />
      <p className="mt-2 text-[14px] text-slate-600">Още няма въпроси от родители.</p>
      <p className="text-[12.5px] text-slate-500">Когато родител натисне „Не разбирам“ или напише въпрос, той идва тук.</p>
    </div>
  )
  return (
    <div className="space-y-3">
      {threads.map(t => {
        const post = posts.find(p => p.id === t.postId)
        const m = memberById[t.memberId]
        if (!post) return null
        return (
          <div key={`${t.postId}|${t.memberId}`} className={`bg-white rounded-2xl border px-4 py-3.5 ${t.waiting ? 'border-emerald-400 shadow-[0_0_0_3px_rgba(16,185,129,0.08)]' : 'border-slate-300'}`}>
            <div className="flex items-center gap-2.5 mb-2">
              <Avatar name={m?.name || '?'} />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] text-slate-900 truncate">Родителят на {m?.name || '—'}</div>
                <div className="text-[12px] text-slate-500 truncate">
                  {[post.lesson_date ? `${dm(post.lesson_date)}` : '', post.subject, post.topic || (post.body || '').split('\n')[0]].filter(Boolean).join(' · ')}
                  {post.author_id && names[post.author_id] ? ` · ${names[post.author_id]}` : ''}
                </div>
              </div>
              {t.waiting && <span className="shrink-0 text-[11.5px] px-2 py-0.5 rounded-full bg-emerald-600 text-white">чака отговор</span>}
            </div>
            {renderThread(post, t.memberId, t.list)}
          </div>
        )
      })}
    </div>
  )
}

// ── панелът за публикуване: отдясно на компютър, отдолу на телефон ──
export function Drawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px] fade-in" onClick={onClose} />
      <div ref={ref} className="absolute inset-x-0 bottom-0 max-h-[94vh] md:inset-y-0 md:left-auto md:right-0 md:w-[600px] md:max-h-none flex flex-col bg-slate-50 rounded-t-3xl md:rounded-none md:rounded-l-3xl border-t md:border-t-0 md:border-l border-slate-300 shadow-[0_-8px_40px_rgba(15,34,64,0.22)] sheet-in">
        <div className="md:hidden pt-2.5 pb-1 flex justify-center" aria-hidden><span className="w-10 h-1.5 rounded-full bg-slate-300" /></div>
        <div className="flex items-center gap-3 px-5 pt-2 md:pt-5 pb-3 border-b border-slate-300 bg-white md:rounded-tl-3xl">
          <span className="flex-1 text-[17px] text-[#0f2240]">{title}</span>
          <button type="button" onClick={onClose} aria-label="Затвори" className="p-2 rounded-xl border border-slate-300 text-slate-600 hover:text-slate-900 hover:border-slate-500 hover:bg-slate-50"><X size={17} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-3 md:p-4">{children}</div>
      </div>
    </div>
  )
}

