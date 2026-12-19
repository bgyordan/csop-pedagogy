'use client'

// „Моят ден“ — началото на онлайн обучението за колегата: часовете му от всички стаи, ден по ден.
//  • Отгоре дните (с колко са подготвени) и лента „подготвени 3 от 5“ — веднага се вижда какво остава.
//  • Часът: празен (пунктир, „+ Подготви“) · насрочен (лилав, кога излиза) · публикуван (зелен).
//  • Клик на час → листът „Подготви“ (без влизане в стаята); след запазване — следващият неподготвен час.
//  • „Седмица“ — същите часове в пет колони (на телефон — един под друг).
//  • Вдясно (на телефон — отдолу): въпросите от родители и линковете.
//  • На телефон — долно меню: Ден · Седмица · Въпроси · Линкове.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, Loader2, Plus, Clock, CircleCheck, CalendarDays, CalendarRange, MessageCircle, Link2, ArrowRight, Sparkles, User } from 'lucide-react'
import { isoToSofia } from '@/lib/ores-day'
import { classLabel } from '@/lib/class-rooms'
import { getMyWeek, type MyPlanCell } from '@/app/rooms/actions'
import PrepareSheet, { dayName } from './PrepareSheet'

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mondayOf = (iso: string) => { const dow = new Date(`${iso}T12:00:00Z`).getUTCDay() || 7; return addDays(iso, 1 - dow) }
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
const MONTHS = ['яну', 'фев', 'мар', 'апр', 'май', 'юни', 'юли', 'авг', 'сеп', 'окт', 'ное', 'дек']
const span = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7)
  ? `${Number(a.slice(8))}–${Number(b.slice(8))} ${MONTHS[Number(a.slice(5, 7)) - 1]}`
  : `${Number(a.slice(8))} ${MONTHS[Number(a.slice(5, 7)) - 1]} – ${Number(b.slice(8))} ${MONTHS[Number(b.slice(5, 7)) - 1]}`

const COLS: Record<number, string> = { 1: 'md:grid-cols-1', 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-4', 5: 'md:grid-cols-5' }

export type Question = { roomId: string; name: string; unread: number }
type Week = { cells: MyPlanCell[]; from: string | null; to: string | null }

export default function MyDay({ today, start, meId, questions, showLinks }: {
  today: string; start?: string; meId: string; questions: Question[]; showLinks: boolean
}) {
  const first = mondayOf(start && start > today ? start : today)
  const [monday, setMonday] = useState(first)
  const [weeks, setWeeks] = useState<Record<string, Week>>({})
  const [err, setErr] = useState('')
  const [mode, setMode] = useState<'day' | 'week'>('day')
  const [day, setDay] = useState<string | null>(null)
  const [open, setOpen] = useState<MyPlanCell | null>(null)
  const week = weeks[monday]

  const load = useCallback((m: string) => {
    getMyWeek(m).then((r: any) => {
      if (r?.error) { setErr(r.error); return }
      setWeeks(w => ({ ...w, [m]: { cells: r.cells, from: r.from || null, to: r.to || null } }))
    })
  }, [])
  useEffect(() => { if (!weeks[monday]) load(monday) }, [monday]) // eslint-disable-line react-hooks/exhaustive-deps

  const cells = useMemo(() => week?.cells || [], [week])
  // дните от седмицата, в които има отворена стая (иначе — пон–пет)
  const dates = useMemo(() => {
    const all = [0, 1, 2, 3, 4].map(i => addDays(monday, i))
    const inRoom = week?.from && week?.to ? all.filter(d => d >= week.from! && d <= week.to!) : all
    return inRoom.length ? inRoom : all
  }, [monday, week])
  // избраният ден: днес, ако има часове; иначе първият ден напред с часове
  useEffect(() => {
    if (!week) return
    if (day && dates.includes(day)) return
    const withLessons = dates.filter(d => cells.some(c => c.date === d))
    setDay(withLessons.find(d => d >= today) || withLessons[0] || dates.find(d => d >= today) || dates[0])
  }, [week, dates]) // eslint-disable-line react-hooks/exhaustive-deps

  const dayCells = cells.filter(c => c.date === day)
  const ready = dayCells.filter(c => c.status !== 'none').length
  const pct = dayCells.length ? Math.round((ready / dayCells.length) * 100) : 0
  const todo = cells.filter(c => c.status === 'none' && c.date >= today)
  const nextAfter = (c: MyPlanCell) => {
    const rest = todo.filter(x => !(x.roomId === c.roomId && x.key === c.key))
    return rest.find(x => x.date > c.date || (x.date === c.date && x.start > c.start)) || rest[0] || null
  }
  const unread = questions.reduce((s, q) => s + q.unread, 0)
  const range = week?.from && week?.to ? span(week.from, week.to) : null

  const go = (to: 'day' | 'week' | 'questions') => {
    if (to === 'questions') { document.getElementById('questions')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return }
    setMode(to)
    document.getElementById('my-day')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <>
      <section id="my-day" className="mt-2 scroll-mt-20 md:scroll-mt-4" aria-label="Моят ден">
        {/* горе: заглавие + Ден/Седмица */}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 mb-4">
          <div className="min-w-0">
            {range && <div className="text-[12.5px] text-violet-700 flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-violet-500" /> Онлайн обучение · {range}</div>}
            <h2 className="text-[22px] md:text-[24px] font-light text-[#0f2240] leading-tight">{mode === 'day' ? 'Моят ден' : 'Моята седмица'}</h2>
          </div>
          <div className="ml-auto inline-flex p-1 rounded-xl border border-slate-300 bg-white text-[13px]" role="tablist" aria-label="Изглед">
            {([['day', 'Ден', CalendarDays], ['week', 'Седмица', CalendarRange]] as const).map(([v, l, I]) => (
              <button key={v} type="button" role="tab" aria-selected={mode === v} onClick={() => setMode(v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl transition-all ${mode === v ? 'bg-[#0f2240] text-white' : 'text-slate-600 hover:text-slate-900'}`}>
                <I size={14} /> {l}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px] items-start">
          <div className="min-w-0">
            {/* дните */}
            <div className="flex items-center gap-1.5 mb-4">
              <button type="button" onClick={() => setMonday(addDays(monday, -7))} disabled={monday <= mondayOf(today) && monday <= first} aria-label="Предишна седмица"
                className="shrink-0 p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-25"><ChevronLeft size={16} /></button>
              <div className="flex-1 min-w-0 flex gap-2 overflow-x-auto no-scrollbar py-0.5">
                {dates.map(d => {
                  const list = cells.filter(c => c.date === d)
                  const ok = list.filter(c => c.status !== 'none').length
                  const sel = mode === 'day' && d === day
                  const full = list.length > 0 && ok === list.length
                  return (
                    <button key={d} type="button" onClick={() => { setDay(d); setMode('day') }} aria-pressed={sel}
                      className={`shrink-0 min-w-[78px] flex-1 max-w-[150px] px-3 py-2 rounded-2xl text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${sel ? 'bg-[#0f2240] text-white shadow-md' : 'bg-white border border-slate-300 text-slate-700 hover:border-slate-500'}`}>
                      <div className={`text-[11.5px] ${sel ? 'text-white/70' : d === today ? 'text-sky-700' : 'text-slate-400'}`}>{d === today ? 'днес' : dayName(d, today)}</div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-[17px] tabular-nums">{dm(d)}</span>
                        {week && list.length > 0 && (
                          <span className={`ml-auto text-[11px] tabular-nums ${sel ? 'text-white/80' : full ? 'text-emerald-600' : 'text-slate-400'}`}>{full ? '✓' : `${ok}/${list.length}`}</span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
              <button type="button" onClick={() => setMonday(addDays(monday, 7))} aria-label="Следваща седмица"
                className="shrink-0 p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"><ChevronRight size={16} /></button>
            </div>

            {err ? <p className="px-4 py-3 rounded-2xl bg-rose-50 text-[13px] text-rose-700">{err}</p>
              : !week ? <div className="flex justify-center py-12 text-slate-400"><Loader2 className="animate-spin" size={22} /></div>
              : mode === 'day' ? (
                <div>
                  {/* напредък */}
                  {dayCells.length > 0 && (
                    <div className="mb-4 bg-white rounded-2xl border border-slate-300 px-4 py-3">
                      <div className="flex items-center gap-2 text-[13px]">
                        {ready === dayCells.length
                          ? <span className="inline-flex items-center gap-1.5 text-emerald-700"><Sparkles size={15} /> Всичко за {dayName(day!, today) === 'днес' ? 'днес' : dayName(day!, today, true)} е готово</span>
                          : <span className="text-slate-600">Подготвени <b className="font-normal text-[#0f2240] tabular-nums">{ready} от {dayCells.length}</b></span>}
                        <span className="ml-auto text-[12px] text-slate-400 tabular-nums">{pct}%</span>
                      </div>
                      <div className="mt-2 h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className={`h-full rounded-full transition-[width] duration-500 ${ready === dayCells.length ? 'bg-emerald-500' : 'bg-violet-500'}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )}
                  {!dayCells.length ? (
                    <div className="bg-white border border-dashed border-slate-300 rounded-2xl px-6 py-10 text-center text-[13.5px] text-slate-500">Този ден нямате часове в онлайн стаите.</div>
                  ) : (
                    <ol className="space-y-2.5">
                      {dayCells.map(c => <LessonCard key={c.roomId + c.key} c={c} today={today} onOpen={() => setOpen(c)} />)}
                    </ol>
                  )}
                </div>
              ) : (
                // седмицата
                <div className={`grid grid-cols-1 gap-2.5 ${COLS[dates.length] || 'md:grid-cols-5'}`}>
                  {dates.map(d => {
                    const list = cells.filter(c => c.date === d)
                    return (
                      <div key={d} className={`rounded-2xl p-2 min-h-[120px] ${d === today ? 'bg-sky-50/70 ring-1 ring-sky-200' : 'bg-slate-100/60'}`}>
                        <button type="button" onClick={() => { setDay(d); setMode('day') }} className="w-full text-left px-1.5 pb-2 text-[12px] text-slate-500 hover:text-[#0f2240]">
                          {d === today ? 'днес' : dayName(d, today, true)} <span className="tabular-nums">{dm(d)}</span>
                        </button>
                        {!list.length ? <p className="px-1.5 text-[11.5px] text-slate-400">нямате часове</p> : (
                          <div className="space-y-1.5">{list.map(c => <MiniCell key={c.roomId + c.key} c={c} today={today} onOpen={() => setOpen(c)} />)}</div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
          </div>

          {/* отстрани: въпроси + линкове */}
          <aside className="space-y-3">
            <div id="questions" className="scroll-mt-20 md:scroll-mt-4 bg-white rounded-2xl border border-slate-300 overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200">
                <MessageCircle size={16} className={unread ? 'text-emerald-600' : 'text-slate-400'} />
                <span className="text-[14px] text-[#0f2240]">Въпроси от родители</span>
                {unread > 0 && <span className="ml-auto text-[12px] px-2 py-0.5 rounded-full bg-emerald-500 text-white tabular-nums">{unread}</span>}
              </div>
              {!questions.length ? <p className="px-4 py-4 text-[13px] text-slate-400">Няма нови въпроси.</p> : (
                <ul className="divide-y divide-slate-100">
                  {questions.map(q => (
                    <li key={q.roomId}>
                      <Link href={`/rooms/${q.roomId}`} className="flex items-center gap-3 px-4 py-3 text-[13.5px] text-slate-700 hover:bg-emerald-50/50">
                        <span className="flex-1 min-w-0 truncate">{q.name}</span>
                        <span className="text-[12px] text-emerald-700 tabular-nums">{q.unread} {q.unread === 1 ? 'нов' : 'нови'}</span>
                        <ArrowRight size={14} className="text-slate-300" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {showLinks && (
              <Link href="/rooms/links" className="flex items-center gap-3 px-4 py-3 rounded-2xl border border-violet-200 bg-violet-50/50 hover:border-violet-400 transition-colors">
                <span className="w-9 h-9 rounded-xl bg-white text-violet-700 flex items-center justify-center shadow-sm"><Link2 size={17} /></span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] text-[#0f2240]">Линкове за родителите</span>
                  <span className="block text-[12px] text-slate-500">изпратете и отметнете</span>
                </span>
                <ArrowRight size={15} className="text-violet-600" />
              </Link>
            )}
            {todo.length > 0 && (
              <button type="button" onClick={() => setOpen(todo[0])}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl bg-white border border-dashed border-slate-300 text-left hover:border-violet-400 transition-colors">
                <span className="w-9 h-9 rounded-xl bg-violet-50 text-violet-700 flex items-center justify-center"><Plus size={17} /></span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] text-[#0f2240]">Подготви следващия</span>
                  <span className="block text-[12px] text-slate-500 truncate">{dayName(todo[0].date, today)} {todo[0].time.split('–')[0]} · {todo[0].childName || todo[0].subject}{todo.length > 1 ? ` · остават ${todo.length}` : ''}</span>
                </span>
              </button>
            )}
          </aside>
        </div>
      </section>

      {/* долно меню — само на телефон */}
      <nav className="myday-bar md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/90 backdrop-blur-md border-t border-slate-200 pb-[env(safe-area-inset-bottom)]" aria-label="Онлайн обучение">
        <div className={`grid ${showLinks ? 'grid-cols-4' : 'grid-cols-3'}`}>
          {([['day', 'Ден', CalendarDays], ['week', 'Седмица', CalendarRange]] as const).map(([v, l, I]) => (
            <button key={v} type="button" onClick={() => go(v)} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${mode === v ? 'text-violet-700' : 'text-slate-500'}`}>
              <I size={20} /> {l}
            </button>
          ))}
          <button type="button" onClick={() => go('questions')} className="relative flex flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500">
            <MessageCircle size={20} /> Въпроси
            {unread > 0 && <span className="absolute top-1 left-1/2 ml-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-white text-[10.5px] leading-[18px] text-center tabular-nums">{unread}</span>}
          </button>
          {showLinks && (
            <Link href="/rooms/links" className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500">
              <Link2 size={20} /> Линкове
            </Link>
          )}
        </div>
      </nav>

      {open && (
        <PrepareSheet cell={open} meId={meId} today={today} next={nextAfter(open)}
          others={todo.filter(x => !(x.roomId === open.roomId && x.key === open.key))}
          onClose={() => setOpen(null)} onNext={c => setOpen(c)}
          onSaved={() => {
            // часът става „подготвен“ веднага; седмицата се презарежда тихо
            setWeeks(w => {
              const wk = w[monday]
              if (!wk) return w
              return { ...w, [monday]: { ...wk, cells: wk.cells.map(x => (x.roomId === open.roomId && x.key === open.key ? { ...x, status: 'published' as const } : x)) } }
            })
            load(monday)
          }} />
      )}
    </>
  )
}

// един час в „Ден“
function LessonCard({ c, today, onOpen }: { c: MyPlanCell; today: string; onOpen: () => void }) {
  const past = c.date < today
  const at = c.at ? isoToSofia(c.at) : null
  const tone = c.status === 'scheduled' ? 'bg-violet-50 border-violet-300 hover:border-violet-500'
    : c.status === 'published' ? 'bg-emerald-50/70 border-emerald-300 hover:border-emerald-500'
    : past ? 'bg-white border-dashed border-slate-200 opacity-70'
    : 'bg-white border-dashed border-slate-400 hover:border-violet-500 hover:bg-violet-50/30'
  return (
    <li>
      <button type="button" onClick={onOpen}
        className={`group w-full flex items-stretch gap-3.5 px-3.5 py-3 rounded-2xl border text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${tone}`}>
        <div className="shrink-0 w-14 flex flex-col justify-center">
          <span className="text-[16px] text-[#0f2240] tabular-nums leading-none">{c.time.split('–')[0]}</span>
          <span className="text-[11px] text-slate-400 mt-1">{c.label}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[14.5px] text-slate-800">
            {c.studentId && <User size={13} className="text-violet-600 shrink-0" />}
            <span className="truncate">{c.childName || c.subject}</span>
          </div>
          <div className="text-[12.5px] text-slate-500 truncate">{c.childName ? `${c.subject} · ` : ''}{classLabel(c.roomName)}{c.coverFor ? <span className="text-violet-700"> · заместване за {c.coverFor}</span> : null}</div>
          {c.topic && <div className={`mt-1 text-[13.5px] truncate ${c.status === 'scheduled' ? 'text-violet-900' : 'text-emerald-900'}`}>{c.topic}</div>}
        </div>
        <div className="shrink-0 self-center">
          {c.status === 'none' ? (
            past ? <span className="text-[12px] text-slate-400">без материал</span>
              : <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-violet-600 text-white text-[12.5px] group-hover:bg-violet-700 transition-colors"><Plus size={14} /> Подготви</span>
          ) : c.status === 'scheduled' ? (
            <span className="inline-flex items-center gap-1 text-[12px] text-violet-800"><Clock size={13} /> {at!.date === c.date ? '' : `${dm(at!.date)} `}{at!.time.replace(/^0/, '')}</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[12px] text-emerald-700"><CircleCheck size={13} /> излезе</span>
          )}
        </div>
      </button>
    </li>
  )
}

// един час в „Седмица“
function MiniCell({ c, today, onOpen }: { c: MyPlanCell; today: string; onOpen: () => void }) {
  const past = c.date < today
  const tone = c.status === 'none'
    ? (past ? 'border border-dashed border-slate-200 text-slate-400' : 'bg-white border border-dashed border-slate-300 text-slate-600 hover:border-violet-400 hover:text-violet-800')
    : c.status === 'scheduled' ? 'bg-violet-50 text-violet-900 ring-1 ring-violet-200 hover:ring-violet-400'
    : 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200 hover:ring-emerald-400'
  return (
    <button type="button" onClick={onOpen} className={`w-full text-left block rounded-xl px-2.5 py-2 transition-colors ${tone}`}>
      <div className="flex items-center gap-1 text-[12.5px] leading-tight">
        <span className="truncate">{c.childName || c.subject}</span>
        <span className="ml-auto shrink-0 tabular-nums opacity-70">{c.time.split('–')[0]}</span>
      </div>
      <div className="text-[11px] opacity-70 truncate">{c.childName ? `${c.subject} · ` : ''}{classLabel(c.roomName)}</div>
      {c.topic && <div className="text-[11.5px] truncate mt-0.5">{c.topic}</div>}
      {c.status === 'none' && !past && <div className="flex items-center gap-1 text-[11px] mt-0.5"><Plus size={11} /> подготви</div>}
    </button>
  )
}
