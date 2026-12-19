'use client'

// „Кампания“ — табло на ръководството за онлайн обучението.
//  • Отгоре: периодът, поводът, режимът и четири числа — стаи, линкове (изпратени / отворени), подготвено за деня, въпроси.
//  • Денят („Подготвено за“) — учебните дни на кампанията; превключва се с ?day=.
//  • Филтри: Всички · Паралелки · Изнесени · ЦОУД; само неподготвените / с въпроси / с неизпратени линкове; търсене по паралелка или учител.
//  • Таблица (на телефон — карти): паралелките по номер → изнесените → ЦОУД; класният / учителят ЦОУД; всяка стая — линк.

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, Link2, CalendarCheck, MessageCircle, ArrowRight, Clock, X, DoorOpen, MapPin, Moon, GraduationCap, Eye } from 'lucide-react'
import type { Campaign, CampaignRow } from './campaign'

const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември']
const DOW = ['нед', 'пон', 'вт', 'ср', 'чет', 'пет', 'съб']

const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`
const span = (a: string, b: string) => a === b ? `${Number(a.slice(8))} ${MONTHS[Number(a.slice(5, 7)) - 1]}`
  : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))}–${Number(b.slice(8))} ${MONTHS[Number(a.slice(5, 7)) - 1]}`
  : `${Number(a.slice(8))} ${MONTHS[Number(a.slice(5, 7)) - 1]} – ${Number(b.slice(8))} ${MONTHS[Number(b.slice(5, 7)) - 1]}`
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay()

type Kind = 'all' | 'class' | 'outreach' | 'coud'
type Only = 'todo' | 'questions' | 'links' | 'absent' | 'noteacher' | null

export default function CampaignBoard({ c, today }: { c: Campaign; today: string }) {
  const [kind, setKind] = useState<Kind>('all')
  const [only, setOnly] = useState<Only>(null)
  const [q, setQ] = useState('')
  const rows = c.rows

  const notReady = (r: CampaignRow) => (r.planned != null ? r.planned > 0 && r.covered < r.planned : r.kind === 'coud' && r.covered === 0)
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter(r =>
      (kind === 'all' || (kind === 'coud' ? r.kind === 'coud' : kind === 'outreach' ? !!r.outreach : r.kind === 'class' && !r.outreach))
      && (!only || (only === 'todo' ? notReady(r) : only === 'questions' ? r.unread > 0 : only === 'absent' ? r.kids > 0 && r.today === 0 : only === 'noteacher' ? !r.teacher : r.sent < r.kids))
      && (!s || r.name.toLowerCase().includes(s) || r.short.toLowerCase().includes(s) || (r.teacher || '').toLowerCase().includes(s)))
  }, [rows, kind, only, q]) // eslint-disable-line react-hooks/exhaustive-deps

  const nClass = rows.filter(r => r.kind === 'class' && !r.outreach).length
  const nOut = rows.filter(r => !!r.outreach).length
  const nCoud = rows.filter(r => r.kind === 'coud').length
  // родителите — по деца (детето в паралелка и в ЦОУД се брои веднъж)
  const { kids, sent, opened, today: inToday, now: inNow } = c.uniq
  const nAbsent = rows.filter(r => r.kids > 0 && r.today === 0).length
  const nNoTeacher = rows.filter(r => !r.teacher).length
  const planned = rows.reduce((s, r) => s + (r.planned || 0), 0)
  const covered = rows.reduce((s, r) => s + (r.planned != null ? Math.min(r.covered, r.planned) : 0), 0)
  const unread = rows.reduce((s, r) => s + r.unread, 0)
  const nTodo = rows.filter(notReady).length
  const nQ = rows.filter(r => r.unread > 0).length
  const nLinks = rows.filter(r => r.sent < r.kids).length
  const started = c.from <= today
  const dayShort = c.day ? (c.day === today ? 'днес' : `${DOW[dow(c.day)]} ${dm(c.day)}`) : ''

  // при „Всички“ — заглавия на групите в таблицата
  const groupOf = (r: CampaignRow) => (r.kind === 'coud' ? 'coud' : r.outreach ? 'outreach' : 'class')
  const GROUP: Record<string, { t: string; n: number }> = { class: { t: 'Паралелки', n: nClass }, outreach: { t: 'Изнесени паралелки', n: nOut }, coud: { t: 'ЦОУД', n: nCoud } }

  return (
    <section aria-label="Онлайн обучение — кампания" className="space-y-4">
      {/* ── заглавие и числата ── */}
      <div className="bg-white rounded-3xl border border-slate-300/80 shadow-[0_1px_2px_rgba(15,34,64,0.05),0_10px_30px_rgba(15,34,64,0.06)] overflow-hidden">
        <div className="px-5 md:px-6 pt-5 pb-4 flex flex-wrap items-start gap-x-6 gap-y-3 border-b border-slate-200">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${started ? 'bg-emerald-50 text-emerald-800 border-emerald-300' : 'bg-violet-50 text-violet-800 border-violet-300'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${started ? 'bg-emerald-500' : 'bg-violet-500'}`} />
                {started ? 'Тече' : `Започва ${dow(c.from) === 1 ? 'в понеделник' : dm(c.from)}`}
              </span>
              {c.reasons.map(r => <span key={r} className="px-2.5 py-1 rounded-full border border-slate-300 text-slate-700">{r}</span>)}
            </div>
            <h2 className="mt-2 text-[21px] md:text-[28px] font-light text-[#0f2240] leading-tight">Онлайн обучение <span className="whitespace-nowrap">· {span(c.from, c.to)}</span></h2>
            {c.regime && <p className="mt-1 text-[13px] md:text-[13.5px] text-slate-600 flex items-start gap-1.5"><Clock size={14} className="shrink-0 mt-0.5 text-slate-400" /> <span>Режим: {c.regime}</span></p>}
          </div>
          <div className="w-full sm:w-auto flex flex-wrap gap-2">
            <Link href="/rooms/links" className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-[13.5px] text-slate-800 hover:border-slate-500 hover:bg-slate-50 transition-colors">
              <Link2 size={15} /> Линкове за родителите
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-x divide-y lg:divide-y-0 divide-slate-200">
          <Stat icon={<DoorOpen size={16} />} label="Стаи" value={String(rows.length)}
            sub={[nClass && `${nClass} паралелки`, nOut && `${nOut} изнесени`, nCoud && `${nCoud} ЦОУД`].filter(Boolean).join(' · ')} />
          <Stat icon={<Link2 size={16} />} label="Линкове" value={`${sent}/${kids}`} bar={kids ? sent / kids : 0} tone="violet"
            sub={`изпратени · отворени ${opened}`} />
          <Stat icon={<Eye size={16} />} label="Родители днес" value={c.started ? `${inToday}/${kids}` : '—'} bar={c.started && kids ? inToday / kids : undefined} tone="green"
            sub={c.started ? (inNow ? `сега в стаите: ${inNow}` : 'сега никой') : 'от първия ден'} live={c.started && inNow > 0} />
          <Stat icon={<CalendarCheck size={16} />} label="Подготвено" value={planned ? `${covered}/${planned}` : '—'} bar={planned ? covered / planned : 0} tone={planned && covered === planned ? 'green' : 'amber'}
            sub={planned ? `часа за ${dayShort} · ${Math.round((covered / planned) * 100)}%` : `няма часове · ${dayShort}`} />
          <Stat icon={<MessageCircle size={16} />} label="Въпроси" value={String(unread)} sub={unread ? `от родители · ${nQ} ${nQ === 1 ? 'стая' : 'стаи'}` : 'няма нови'} alert={unread > 0} />
        </div>
      </div>

      {/* ── денят и филтрите ── */}
      <div className="bg-white rounded-2xl border border-slate-300/80 px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {c.days.length > 1 && <>
            <span className="text-[12.5px] text-slate-700 mr-1">Подготвено за:</span>
            {c.days.map(d => {
              const sel = d === c.day
              return (
                <Link key={d} href={`/rooms?day=${d}`} scroll={false} aria-current={sel ? 'date' : undefined}
                  className={`px-3 py-1.5 rounded-xl text-[13px] border transition-colors ${sel ? 'bg-[#0f2240] border-[#0f2240] text-white' : 'border-slate-300 text-slate-700 hover:border-slate-500 bg-white'}`}>
                  {d === today ? 'днес' : DOW[dow(d)]} <span className={sel ? 'text-white/70' : 'text-slate-400'}>{dm(d)}</span>
                </Link>
              )
            })}
          </>}
          <div className="relative w-full sm:w-64 sm:ml-auto">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Паралелка или учител…" aria-label="Търсене"
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-300 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 hover:border-slate-400 focus:outline-none focus:border-[#0f2240] focus:ring-4 focus:ring-[#0f2240]/10" />
            {q && <button type="button" onClick={() => setQ('')} aria-label="Изчисти" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Вид стаи" className="max-w-full overflow-x-auto no-scrollbar inline-flex p-1 rounded-xl border border-slate-300 bg-slate-50">
            {([['all', 'Всички', rows.length], ['class', 'Паралелки', nClass], ['outreach', 'Изнесени', nOut], ['coud', 'ЦОУД', nCoud]] as const)
              .filter(([v, , n]) => v === 'all' || n > 0).map(([v, l, n]) => (
                <button key={v} type="button" role="tab" aria-selected={kind === v} onClick={() => setKind(v)}
                  className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-[13px] transition-colors ${kind === v ? 'bg-white text-[#0f2240] shadow-sm ring-1 ring-slate-300' : 'text-slate-600 hover:text-slate-900'}`}>
                  {l} <span className={`tabular-nums ${kind === v ? 'text-slate-500' : 'text-slate-400'}`}>{n}</span>
                </button>
              ))}
          </div>
          <Toggle on={only === 'todo'} onClick={() => setOnly(only === 'todo' ? null : 'todo')} n={nTodo} tone="amber">Неподготвени</Toggle>
          <Toggle on={only === 'questions'} onClick={() => setOnly(only === 'questions' ? null : 'questions')} n={nQ} tone="green">С въпроси</Toggle>
          <Toggle on={only === 'links'} onClick={() => setOnly(only === 'links' ? null : 'links')} n={nLinks} tone="violet">Неизпратени линкове</Toggle>
          {c.started && <Toggle on={only === 'absent'} onClick={() => setOnly(only === 'absent' ? null : 'absent')} n={nAbsent} tone="amber">Без влезли днес</Toggle>}
          {nNoTeacher > 0 && <Toggle on={only === 'noteacher'} onClick={() => setOnly(only === 'noteacher' ? null : 'noteacher')} n={nNoTeacher} tone="amber">Без класен</Toggle>}
        </div>
      </div>

      {/* ── стаите ── */}
      {!list.length ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 px-6 py-10 text-center text-[14px] text-slate-500">Няма стаи по тези филтри.</div>
      ) : (
        <>
          {/* компютър — таблица */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-300/80 overflow-hidden">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-300 text-left text-[12px] text-slate-600">
                  <th className="px-4 py-2.5 font-normal w-[22%]">Стая</th>
                  <th className="px-4 py-2.5 font-normal">Класен / учител</th>
                  <th className="px-3 py-2.5 font-normal text-right w-16">Деца</th>
                  <th className="px-4 py-2.5 font-normal w-[17%] whitespace-nowrap">Линкове · изпр. / отв.</th>
                  <th className="px-4 py-2.5 font-normal w-[19%] whitespace-nowrap">Подготвено · {dayShort}</th>
                  <th className="px-3 py-2.5 font-normal w-[11%] whitespace-nowrap">Родители днес</th>
                  <th className="px-3 py-2.5 font-normal w-20 text-center">Въпроси</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {list.map((r, i) => {
                  const g = groupOf(r)
                  const head = kind === 'all' && (i === 0 || groupOf(list[i - 1]) !== g)
                  return (
                    <Row key={r.id} r={r} start={c.from} started={c.started} head={head ? `${GROUP[g].t} · ${list.filter(x => groupOf(x) === g).length}` : null} />
                  )
                })}
              </tbody>
            </table>
          </div>
          {/* телефон — карти */}
          <div className="md:hidden space-y-2.5">
            {list.map((r, i) => {
              const g = groupOf(r)
              const head = kind === 'all' && (i === 0 || groupOf(list[i - 1]) !== g)
              return (
                <div key={r.id}>
                  {head && <div className="px-1 pt-2 pb-1.5 text-[12.5px] text-slate-500">{GROUP[g].t} · {list.filter(x => groupOf(x) === g).length}</div>}
                  <Link href={`/rooms/${r.id}`} className="block bg-white rounded-2xl border border-slate-300/80 px-4 py-3 active:bg-slate-50">
                    <div className="flex items-center gap-2">
                      <RoomBadge r={r} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] text-[#0f2240] truncate">{r.name}</div>
                        <div className={`text-[12.5px] truncate ${r.teacher ? 'text-slate-600' : 'text-amber-700'}`}>{r.teacher || (r.kind === 'coud' ? 'без учител' : 'без класен')}{r.outreach ? ` · ${r.outreach}` : ''}</div>
                      </div>
                      {r.unread > 0 && <span className="shrink-0 inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-full bg-emerald-600 text-white"><MessageCircle size={12} /> {r.unread}</span>}
                      <ArrowRight size={16} className="shrink-0 text-slate-400" />
                    </div>
                    <div className="mt-2.5 grid grid-cols-2 gap-3">
                      {c.started && <Meter label={`Днес ${r.today}/${r.kids}`} v={r.kids ? r.today / r.kids : 0} tone="green" note={r.now ? `сега ${r.now}` : undefined} />}
                      <Meter label={`Линкове ${r.sent}/${r.kids}`} v={r.kids ? r.sent / r.kids : 0} tone="violet" note={`отворени ${r.opened}`} />
                      {r.planned != null
                        ? <Meter label={r.planned ? `Подготвено ${Math.min(r.covered, r.planned)}/${r.planned}` : 'Няма часове'} v={r.planned ? Math.min(r.covered, r.planned) / r.planned : 0} tone={r.planned && r.covered >= r.planned ? 'green' : 'amber'} />
                        : <Meter label={r.kind === 'coud' ? (r.covered ? `${r.covered} материала` : 'Няма материал') : 'Стаята още не е отворена'} v={r.covered ? 1 : 0} tone={r.covered ? 'green' : 'amber'} />}
                    </div>
                  </Link>
                </div>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}

function Row({ r, head, start, started }: { r: CampaignRow; head: string | null; start: string; started: boolean }) {
  const cov = r.planned != null ? Math.min(r.covered, r.planned) : 0
  return (
    <>
      {head && (
        <tr className="bg-slate-50/70 border-b border-slate-200">
          <td colSpan={8} className="px-4 py-1.5 text-[12px] text-slate-500">{head}</td>
        </tr>
      )}
      <tr className="group border-b border-slate-200 last:border-b-0 hover:bg-sky-50/50 transition-colors">
        <td className="px-4 py-2.5">
          <Link href={`/rooms/${r.id}`} className="flex items-center gap-2.5 focus:outline-none focus-visible:underline">
            <RoomBadge r={r} />
            <span className="min-w-0">
              <span className="block text-[14px] text-[#0f2240] truncate">{r.name}</span>
              {r.outreach && <span className="flex items-center gap-1 text-[11.5px] text-teal-700 truncate"><MapPin size={11} /> {r.outreach}</span>}
              {r.from !== start && !r.outreach && <span className="block text-[11.5px] text-violet-700">от {dm(r.from)}</span>}
            </span>
          </Link>
        </td>
        <td className="px-4 py-2.5 text-slate-700">{r.teacher ? <TeacherName t={r.teacher} /> : <span className="inline-flex px-2 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-[12px] text-amber-800">{r.kind === 'coud' ? 'без учител' : 'без класен'}</span>}</td>
        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{r.kids}</td>
        <td className="px-4 py-2.5"><Meter label={`${r.sent}/${r.kids}`} v={r.kids ? r.sent / r.kids : 0} tone="violet" note={`отв. ${r.opened}`} /></td>
        <td className="px-4 py-2.5">
          {r.planned != null
            ? r.planned ? <Meter label={`${cov}/${r.planned}${r.live ? ` · на живо ${r.live}` : ''}`} v={cov / r.planned} tone={cov >= r.planned ? 'green' : 'amber'} /> : <span className="text-slate-400 text-[12.5px]">няма часове</span>
            : r.kind === 'coud' ? <span className={`text-[12.5px] ${r.covered ? 'text-emerald-700' : 'text-amber-700'}`}>{r.covered ? `${r.covered} ${r.covered === 1 ? 'материал' : 'материала'}` : 'няма материал'}</span>
            : <span className="text-slate-400 text-[12.5px]">—</span>}
        </td>
        <td className="px-3 py-2.5">
          {started
            ? <Meter label={`${r.today}/${r.kids}`} v={r.kids ? r.today / r.kids : 0} tone="green" note={r.now ? `сега ${r.now}` : undefined} />
            : <span className="text-slate-400 text-[12.5px]">—</span>}
        </td>
        <td className="px-3 py-2.5 text-center">
          {r.unread > 0
            ? <span className="inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-full bg-emerald-600 text-white tabular-nums"><MessageCircle size={12} /> {r.unread}</span>
            : <span className="text-slate-300">·</span>}
        </td>
        <td className="pr-3"><Link href={`/rooms/${r.id}`} aria-label={`Отвори ${r.name}`} className="flex justify-end text-slate-300 group-hover:text-[#0f2240]"><ArrowRight size={16} /></Link></td>
      </tr>
    </>
  )
}

// номерът на стаята в квадратче: паралелка — синьо, изнесена — тюркоаз, ЦОУД — лилаво (номерът на групата)
function RoomBadge({ r }: { r: CampaignRow }) {
  const tone = r.kind === 'coud' ? 'bg-violet-50 text-violet-800 border-violet-300' : r.outreach ? 'bg-teal-50 text-teal-800 border-teal-300' : 'bg-sky-50 text-sky-900 border-sky-300'
  return (
    <span className={`shrink-0 w-9 h-9 rounded-xl border flex items-center justify-center text-[13px] tabular-nums ${tone}`} aria-hidden>
      {r.kind === 'coud' ? (r.short.match(/\d+/)?.[0] || <Moon size={15} />) : r.short.length <= 3 ? r.short : <GraduationCap size={15} />}
    </span>
  )
}

// „Иванова (по образец за Петрова)“ → името, под него дребно „по образец за Петрова“ (и при няколко класни)
function TeacherName({ t }: { t: string }) {
  return (
    <span className="block leading-tight">
      {t.split(', ').map((x, i) => {
        const m = x.match(/^(.*) \(по образец за (.*)\)$/)
        return (
          <span key={i} className="block">
            <span className="text-slate-800">{m ? m[1] : x}</span>
            {m && <span className="block text-[11.5px] text-violet-700">по образец за {m[2]}</span>}
          </span>
        )
      })}
    </span>
  )
}

function Meter({ label, v, tone, note }: { label: string; v: number; tone: 'violet' | 'green' | 'amber'; note?: string }) {
  const bar = tone === 'violet' ? 'bg-violet-500' : tone === 'green' ? 'bg-emerald-500' : 'bg-amber-500'
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-2 text-[12.5px] text-slate-700 tabular-nums">
        <span className="truncate">{label}</span>{note && <span className="ml-auto text-[11.5px] text-slate-500 shrink-0">{note}</span>}
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%` }} /></div>
    </div>
  )
}

function Stat({ icon, label, value, sub, bar, tone, alert, live }: { icon: React.ReactNode; label: string; value: string; sub?: string; bar?: number; tone?: 'violet' | 'green' | 'amber'; alert?: boolean; live?: boolean }) {
  return (
    <div className="px-5 py-4 min-w-0">
      <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600"><span className="text-slate-400">{icon}</span><span className="truncate">{label}</span></div>
      <div className={`mt-1 text-[26px] font-light tabular-nums leading-none ${alert ? 'text-emerald-700' : 'text-[#0f2240]'}`}>{value}</div>
      {bar != null && (
        <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden">
          <div className={`h-full rounded-full ${tone === 'violet' ? 'bg-violet-500' : tone === 'green' ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${Math.round(Math.max(0, Math.min(1, bar)) * 100)}%` }} />
        </div>
      )}
      {sub && <div className={`mt-1.5 text-[12px] leading-snug flex items-center gap-1.5 ${live ? 'text-emerald-700' : 'text-slate-500'}`}>
        {live && <span className="relative flex w-2 h-2"><span className="absolute inset-0 rounded-full bg-emerald-400 opacity-60 animate-ping" /><span className="relative w-2 h-2 rounded-full bg-emerald-500" /></span>}
        {sub}
      </div>}
    </div>
  )
}

function Toggle({ on, onClick, n, tone, children }: { on: boolean; onClick: () => void; n: number; tone: 'amber' | 'green' | 'violet'; children: React.ReactNode }) {
  const onCls = tone === 'amber' ? 'bg-amber-50 border-amber-400 text-amber-900' : tone === 'green' ? 'bg-emerald-50 border-emerald-400 text-emerald-900' : 'bg-violet-50 border-violet-400 text-violet-900'
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[13px] transition-colors ${on ? onCls : 'bg-white border-slate-300 text-slate-700 hover:border-slate-500'}`}>
      {children} <span className={`tabular-nums text-[12px] ${on ? '' : 'text-slate-400'}`}>{n}</span>
      {on && <X size={13} />}
    </button>
  )
}


