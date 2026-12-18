'use client'

// „Моят план“ — седмицата на колегата от всички стаи наведнъж (като Classroom, където всичките деца са на едно място):
// терапевтите и ИФО учителите виждат часовете си с всяко дете, по дни; учителите — и общите си часове.
// Клетка: празна („+ подготви“) · насрочена (лилава — кога излиза) · публикувана (зелена). Клик → стаята, формата за този час.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, Loader2, Plus, Clock, CircleCheck, CalendarRange } from 'lucide-react'
import { isoToSofia } from '@/lib/ores-day'
import { classLabel } from '@/lib/class-rooms'
import { getMyWeek, type MyPlanCell } from '@/app/rooms/actions'

const DOW = ['пон', 'вт', 'ср', 'чет', 'пет']
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mondayOf = (iso: string) => { const dow = new Date(`${iso}T12:00:00Z`).getUTCDay() || 7; return addDays(iso, 1 - dow) }
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`

export default function MyPlanBoard({ today, start }: { today: string; start?: string }) {
  // от тази седмица (или от първата седмица на стая, която още предстои)
  const first = mondayOf(start && start > today ? start : today)
  const [monday, setMonday] = useState(first)
  const [weeks, setWeeks] = useState<Record<string, { cells: MyPlanCell[] }>>({})
  const [err, setErr] = useState('')
  const week = weeks[monday]

  useEffect(() => {
    if (weeks[monday]) return
    let off = false
    getMyWeek(monday).then((r: any) => {
      if (off) return
      if (r?.error) { setErr(r.error); return }
      setWeeks(w => ({ ...w, [monday]: { cells: r.cells } }))
    })
    return () => { off = true }
  }, [monday]) // eslint-disable-line react-hooks/exhaustive-deps

  const cells = week?.cells || []
  const ready = cells.filter(c => c.status !== 'none').length

  return (
    <section id="my-plan" className="mt-6 scroll-mt-4 bg-white rounded-2xl border border-slate-200 shadow-sm" aria-label="Моят план">
      <div className="flex flex-wrap items-center gap-2 px-5 pt-4 pb-3 border-b border-slate-100">
        <CalendarRange size={17} className="text-violet-600" />
        <h2 className="text-[15px] text-[#0f2240]">Моят план</h2>
        <span className="text-[12.5px] text-slate-500">{week ? `всичките ви часове от всички стаи · подготвени ${ready} от ${cells.length}` : ''}</span>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => setMonday(addDays(monday, -7))} disabled={monday <= mondayOf(today) && monday <= first} aria-label="Предишна седмица"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronLeft size={16} /></button>
          <span className="text-[12.5px] text-slate-600 tabular-nums min-w-[96px] text-center">{dm(monday)} – {dm(addDays(monday, 4))}</span>
          <button type="button" onClick={() => setMonday(addDays(monday, 7))} aria-label="Следваща седмица"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><ChevronRight size={16} /></button>
        </div>
      </div>
      {err ? <p className="px-5 py-4 text-[13px] text-rose-700">{err}</p>
        : !week ? <div className="flex justify-center py-10 text-slate-400"><Loader2 className="animate-spin" size={20} /></div>
        : !cells.length ? <p className="px-5 py-6 text-[13px] text-slate-500">Тази седмица нямате часове в отворени стаи.</p>
        : (
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-3">
            {[0, 1, 2, 3, 4].map(i => {
              const date = addDays(monday, i)
              const list = cells.filter(c => c.date === date)
              const isToday = date === today
              const past = date < today
              return (
                <div key={date} className={`rounded-xl p-1.5 min-h-[110px] ${isToday ? 'bg-sky-50/60 ring-1 ring-sky-200' : 'bg-slate-50/60'}`}>
                  <div className={`px-1.5 pb-1.5 text-[12px] ${isToday ? 'text-sky-800' : 'text-slate-500'}`}>{isToday ? 'днес' : DOW[i]} <span className="tabular-nums">{dm(date)}</span></div>
                  {!list.length ? <p className="px-1.5 text-[11.5px] text-slate-400">нямате часове</p> : (
                    <div className="space-y-1.5">
                      {list.map(c => {
                        const tone = c.status === 'none'
                          ? (past ? 'border border-dashed border-slate-200 text-slate-400' : 'border border-dashed border-slate-300 text-slate-600 hover:border-violet-300 hover:text-violet-800 hover:bg-white')
                          : c.status === 'scheduled' ? 'bg-violet-50 text-violet-900 ring-1 ring-violet-200 hover:ring-violet-300'
                          : 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200 hover:ring-emerald-300'
                        const at = c.at ? isoToSofia(c.at) : null
                        return (
                          <Link key={c.roomId + c.key} href={`/rooms/${c.roomId}?l=${encodeURIComponent(c.key)}`}
                            className={`block rounded-lg px-2 py-1.5 transition-colors ${tone}`} title={`${classLabel(c.roomName)} — отвори за подготовка`}>
                            <div className="flex items-center gap-1 text-[12px] leading-tight">
                              <span className="truncate">{c.childName || c.subject}</span>
                              <span className="ml-auto shrink-0 tabular-nums opacity-75">{c.time.split('–')[0]}</span>
                            </div>
                            <div className="text-[11px] opacity-75 truncate">{c.childName ? `${c.subject} · ` : ''}{classLabel(c.roomName)}</div>
                            {c.coverFor && <div className="text-[11px] text-violet-700 truncate">заместване за {c.coverFor}</div>}
                            {c.topic && <div className="text-[11.5px] truncate mt-0.5">{c.topic}</div>}
                            <div className="flex items-center gap-1 text-[11px] mt-0.5 opacity-80">
                              {c.status === 'none' ? <><Plus size={11} /> {past ? 'няма' : 'подготви'}</>
                                : c.status === 'scheduled' ? <><Clock size={11} /> излиза {at!.date === date ? '' : `${dm(at!.date)} `}{at!.time.replace(/^0/, '')}</>
                                : <><CircleCheck size={11} /> публикувано</>}
                            </div>
                          </Link>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
    </section>
  )
}
