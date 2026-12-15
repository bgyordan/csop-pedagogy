'use client'
// Листчето „Днес отсъстват“ — като бележка, залепена с тиксо: ръкописен шрифт, редове от тетрадка.
// Две части: изречения „Иван Г. замества Петър П.“ и „Отсъстват“ (помощници, специалисти и др., които не се заместват —
// за да не ги търсят колегите). Показват се през целия период на отсъствието.
// • Изскача само когато има нещо НОВО за този колега: ново (или удължено) отсъствие от последната седмица.
// • „Видях“ го прибира; видяното се помни в браузъра.
// • Остава малка бележка в таблото — клик я отваря отново.
// • compact — за картата на управата: само карфица в заглавието (картата си показва списъка).
// Стил: едно мастило (тъмносиньо), датите в сиво, „ново“ — единственият червен акцент; всеки колега на два реда
// (име · до кога / под него „замества: …“); бледи редове на тетрадката, без червено поле.
import { isOpenEnd } from '@/lib/open-end'
import '@fontsource/caveat/500.css'
import '@fontsource/caveat/700.css'
import { useEffect, useState } from 'react'
import { Pin, Check, X } from 'lucide-react'
import type { TodayAbsence } from '@/lib/today-absences'

const KEY = 'eis-absent-seen'
const HAND = "'Caveat', cursive"
const short = (n: string) => { const [f, l] = n.trim().split(/\s+/); return l ? `${f} ${l[0]}.` : f }
const dm = (iso: string) => iso.split('-').reverse().slice(0, 2).join('.')
// ключ: самото отсъствие и до кога е (удължаване = ново). Без „кой замества“ — при заместници по дни
// той се сменя всеки ден и старите отсъствия излизаха като „ново“.
const keyOf = (r: TodayAbsence) => `${r.id}|${r.to}`
// „ново“ е само отсъствие, започнало в последната седмица (на ново устройство старите не крещят „ново“)
const recent = (r: TodayAbsence, today: string) => {
  if (!r.from) return true
  const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() - 7)
  return r.from >= d.toISOString().slice(0, 10)
}

export default function AbsentNote({ rows, today, compact = false }: { rows: TodayAbsence[]; today: string; compact?: boolean }) {
  const [seen, setSeen] = useState<Set<string> | null>(null)
  const [open, setOpen] = useState(false)
  // листчето е с постоянна големина: по 6 реда във всяка част, останалите — с „Повече…“
  const [more, setMore] = useState(false)
  const LIM = 6
  const subRows = rows.filter(r => !!r.by)
  const awayRows = rows.filter(r => !r.by)

  useEffect(() => {
    let s = new Set<string>()
    try { s = new Set(JSON.parse(localStorage.getItem(KEY) || '[]')) } catch {}
    setSeen(s)
    if (rows.some(r => !s.has(keyOf(r)) && recent(r, today))) setOpen(true)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function ack() {
    // добавяме към видяното (не заместваме) — различните изгледи (управа / колеги / „Виж като“) не се „бият“;
    // пазим последните 400 ключа
    const prev = seen ? Array.from(seen) : []
    const keys = Array.from(new Set([...prev, ...rows.map(keyOf)])).slice(-400)
    try { localStorage.setItem(KEY, JSON.stringify(keys)) } catch {}
    setSeen(new Set(keys)); setOpen(false)
  }

  const isNew = (r: TodayAbsence) => !!seen && !seen.has(keyOf(r)) && recent(r, today)
  const newCount = seen ? rows.filter(isNew).length : 0
  // „до кога“: без „от днес до 15.12“, когато 15.12 е днес
  const until = (r: TodayAbsence) => {
    if (isOpenEnd(r.to)) return r.from === today ? 'от днес' : ''
    if (r.to === today) return 'днес'
    return `до ${dm(r.to)}`
  }
  // малката бележка: най-много 4 реда — първо заместванията, после отсъстващите
  const preview = [...subRows, ...awayRows].slice(0, 4)

  return (
    <>
      {compact ? (
        <button type="button" onClick={() => setOpen(true)} title="Покажи листчето"
          className="relative p-1 -m-1 rounded-lg text-slate-400 hover:text-[#0f2240] hover:bg-slate-50">
          <Pin size={14} className="rotate-[25deg]" />
          {newCount > 0 && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-500" />}
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} style={{ fontFamily: HAND }}
          className="relative w-full text-left px-5 pt-3 pb-2.5 rounded-2xl border border-slate-200 bg-[#fffdf6] shadow-[0_1px_3px_rgba(15,34,64,0.08)] hover:shadow-md hover:-translate-y-0.5 transition-all">
          <Pin size={15} className="absolute top-2.5 right-3 text-slate-400 rotate-[25deg]" />
          <div className="flex items-baseline gap-2 pr-6">
            <span className="text-[24px] leading-none text-[#0f2240] font-bold">Днес отсъстват</span>
            <span className="text-[17px] leading-none text-slate-400">{rows.length}</span>
            {newCount > 0 && <span className="text-[17px] leading-none text-rose-600">· {newCount} ново</span>}
          </div>
          <div className="mt-1.5 space-y-0.5">
            {preview.map(r => (
              <div key={r.id} className="flex items-baseline gap-3 text-[19px] leading-[24px]">
                <span className="min-w-0 flex-1 truncate" title={plain(r)}>{r.by ? <Sentence r={r} brief /> : <span className="text-[#0f2240]">{short(r.absent)}</span>}</span>
                <span className="text-slate-400 text-[17px] tabular-nums shrink-0">{until(r)}</span>
              </div>
            ))}
          </div>
          {rows.length > preview.length && <div className="text-[17px] text-slate-500">и още {rows.length - preview.length}…</div>}
        </button>
      )}

      {/* листчето */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-slate-900/20 backdrop-blur-[2px] animate-in fade-in duration-300" onClick={ack}>
          <div onClick={e => e.stopPropagation()}
            className="relative w-full max-w-xl -rotate-[1.2deg] animate-in zoom-in-95 duration-300"
            style={{ filter: 'drop-shadow(0 18px 30px rgba(60,40,10,0.22))' }}>
            {/* тиксо */}
            <span className="note-tape absolute -top-3 left-1/2 -translate-x-1/2 w-28 h-7 rotate-[2deg] rounded-sm z-10" />
            {/* листът — редове от тетрадка; в тъмна тема — тъмен лист (globals.css .note-paper) */}
            <div className="note-paper rounded-[3px] px-6 pt-8 pb-5 max-h-[85vh] overflow-y-auto">
              <button type="button" onClick={ack} className="absolute top-3 right-3 p-1 rounded-lg text-slate-400 hover:text-slate-700"><X size={16} /></button>
              <div className="pl-2" style={{ fontFamily: HAND }}>
                <h2 className="text-[32px] leading-[34px] text-[#0f2240] font-bold">
                  Днес <span className="text-[19px] font-normal text-slate-400">· {dayLabel(today)}</span>
                </h2>

                {(more ? subRows : subRows.slice(0, LIM)).map(r => (
                  <div key={r.id} className="flex items-baseline gap-3 leading-[34px]">
                    <span className="text-[23px] min-w-0 flex-1 truncate" title={plain(r)}>
                      <Sentence r={r} />{isNew(r) && <span className="ml-2 text-[19px] text-rose-600">ново</span>}
                    </span>
                    <span className="text-[19px] text-slate-400 tabular-nums whitespace-nowrap">{until(r)}</span>
                  </div>
                ))}

                {awayRows.length > 0 && (
                  <>
                    <div className={`leading-[34px] text-[19px] text-slate-400 ${subRows.length ? 'mt-[34px]' : ''}`}>Отсъстват</div>
                    {(more ? awayRows : awayRows.slice(0, LIM)).map(r => (
                      <div key={r.id} className="flex items-baseline gap-3 leading-[34px]">
                        <span className="text-[23px] text-[#0f2240] min-w-0 flex-1 truncate">
                          {r.absent}{isNew(r) && <span className="ml-2 text-[19px] text-rose-600">ново</span>}
                        </span>
                        <span className="text-[19px] text-slate-400 tabular-nums whitespace-nowrap">{until(r)}</span>
                      </div>
                    ))}
                  </>
                )}

                {!more && (subRows.length > LIM || awayRows.length > LIM) && (
                  <button type="button" onClick={() => setMore(true)} className="leading-[34px] text-[19px] text-slate-500 hover:text-[#0f2240] underline decoration-dotted">
                    Повече… (още {Math.max(0, subRows.length - LIM) + Math.max(0, awayRows.length - LIM)})
                  </button>
                )}
                <div className="mt-4 flex justify-end">
                  <button type="button" onClick={ack}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border-2 border-[#0f2240]/70 text-[#0f2240] hover:bg-[#0f2240] hover:text-white transition-colors -rotate-[1deg]"
                    style={{ fontSize: 21 }}>
                    <Check size={16} /> Видях
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ── Изречението на един ред: „Иван Георгиев замества Драган Петров“ ──
// Имената — с мастило, свързващите думи — в сиво. brief = съкратени имена (малката бележка).
const INK = 'text-[#0f2240]'
const GREY = 'text-slate-400'
const joinNames = (a: string[]) => a.length <= 1 ? (a[0] || '') : `${a.slice(0, -1).join(', ')} и ${a[a.length - 1]}`

type Part = { t: string; ink?: boolean }
function parts(r: TodayAbsence, brief = false): Part[] {
  const nm = (n: string) => brief ? short(n) : n
  // директор: само кой изпълнява функциите (никога „замества директора“)
  if (r.acting && r.acting !== '—') return [{ t: nm(r.acting), ink: true }, { t: ' изпълнява функциите на директор' }]
  if (r.contract) {
    if (r.by === 'назначен по образец') return [{ t: 'На мястото на ' }, { t: nm(r.absent), ink: true }, { t: ' – назначен по образец' }]
    return [{ t: 'На мястото на ' }, { t: nm(r.absent), ink: true }, { t: ': ' }, { t: r.by, ink: true }]
  }
  // винаги ЕДИН ред на отсъстващ: показват се само днешните заместници; при повече от двама — „+N“
  // (целият списък — при посочване с мишката)
  const subs = r.by.split(', ').filter(Boolean)
  const names = subs.map(n => brief || subs.length > 1 ? short(n) : n)
  const who = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : joinNames(names)
  return [{ t: who, ink: true }, { t: subs.length > 1 ? ' заместват ' : ' замества ' }, { t: nm(r.absent), ink: true }]
}
// подсказка при посочване — с всички днешни заместници
const plain = (r: TodayAbsence) => r.by && !r.acting && !r.contract ? `${r.by} → ${r.absent}` : parts(r).map(p => p.t).join('')

function Sentence({ r, brief = false }: { r: TodayAbsence; brief?: boolean }) {
  return <>{parts(r, brief).map((p, i) => <span key={i} className={p.ink ? INK : GREY}>{p.t}</span>)}</>
}

const DAYS = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота']
const dayLabel = (iso: string) => `${DAYS[new Date(iso + 'T00:00:00').getDay()]}, ${dm(iso)}`

