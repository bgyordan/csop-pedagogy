'use client'

// Стаята на паралелката — изгледът на учителя.
//  • „Материали“: нова публикация (за цялата паралелка или само за едно дете, предмет/дейност, указания, линк, файл,
//    материал от библиотеката), лента с публикациите (филтър по предмет и по дете), „видели X от Y“ с имената,
//    въпросите на всеки родител поотделно и отговор само към него.
//  • „Днес по разписание“: часовете на паралелката за деня (общи, ИФО, терапии) — кое е публикувано, кое е на живо,
//    колко родители са отбелязали „Направихме го“; „Публикувай“ отваря формата точно за този час.
//  • Публикация към час: дата + час от разписанието; „На живо“ = линк за среща (Meet и др.) — родителят влиза с „Влез в часа“.
//  • „Родители и линкове“: ЕДИНСТВЕНИЯТ линк на детето (копирай, Viber), отваряния, спиране/нов линк, лист с QR кодове.
//  • Хронология (Word) и Отчет (Excel) — доказателство за периода. Нищо не се трие — публикация само се скрива.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import {
  Loader2, Send, Link2, Paperclip, Copy, Check, MonitorSmartphone, X, ExternalLink, EyeOff, Eye, FileDown, MessageCircle,
  CircleCheck, Square, RotateCcw, Library, Trash2, Users, User, QrCode, Ban, RefreshCw, UserPlus, Phone, CalendarDays,
  Video, FileSpreadsheet, Clock, PlayCircle,
} from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import DateInput from '@/components/ui/DateInput'
import { LibraryPicker } from '@/app/students/[id]/room/OnlineRoomTab'
import { MSG_LABEL, seenBy } from '@/lib/class-rooms'
import { generateClassRoomChronology } from '@/lib/docx-class-room'
import { closeClassRoom, reopenClassRoom, extendClassRoom, deleteEmptyRoom, syncMembers, stopLink, newLink, setStudentLink } from '../actions'
import { lessonKey, parseLessonKey, postMatchesLesson, type Lesson } from '@/lib/ores-day'
import { PERIOD_BY_N } from '@/lib/periods'
import { PUBLIC_BASE, viberText as linkText } from '@/lib/ores-links'
import { generateOresReport } from '@/lib/ores-report'

const MAX_MB = 20
const MEET_KEY = 'ores-meet-link'
const isQuestion = (k: string) => k === 'unclear' || k === 'resend' || k === 'text'
const LABEL: Record<string, string> = { ...MSG_LABEL, done: 'Направихме го', joined: 'Влязохме в часа на живо' }
const perLabel = (n: number | null) => { const p = n ? PERIOD_BY_N[n] : null; return p ? (p.afternoon ? p.label : `${p.label} час`) : '' }
const dayLabel = (d: string, today: string) => {
  const diff = Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000)
  const wd = new Date(`${d}T12:00:00Z`).toLocaleDateString('bg-BG', { timeZone: 'UTC', weekday: 'long' })
  return diff === 0 ? 'Днес' : diff === 1 ? 'Утре' : `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${d.slice(8)}.${d.slice(5, 7)}`
}

type Room = { id: string; className: string; from: string; to: string; reason: string | null; closedAt: string | null; toBeforeClose: string | null }
type Member = { id: string; studentId: string; token: string; revokedAt: string | null; link: string | null; linkRevoked: boolean; firstName: string; name: string; active: boolean; guardians: { name: string; relation: string; phone: string | null }[] }
type Post = { id: string; student_id: string | null; author_id: string | null; subject: string | null; body: string | null; link_url: string | null; file_path: string | null; file_name: string | null; material_id: string | null; created_at: string; hidden_at: string | null; hidden_by: string | null; lesson_date: string | null; period: number | null; live_url: string | null }
type Day = { date: string; lessons: Lesson[] }
type Msg = { id: string; post_id: string; member_id: string; from_parent: boolean; author_id: string | null; kind: string; body: string | null; read_at: string | null; created_at: string }

const fmt = (d: string) => d.split('-').reverse().join('.')
const when = (d: string) => new Date(d).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function ClassRoomClient({ room, live, upcoming, meId, isManager, canManage, members, missing, subjects, today, days, initialLesson }: {
  room: Room; live: boolean; upcoming: boolean; meId: string; isManager: boolean; canManage: boolean
  members: Member[]; missing: number; subjects: string[]; today: string; days: Day[]; initialLesson: string
}) {
  const supabase = createClient()
  const router = useRouter()
  const { toast } = useToast()
  const canPost = live || upcoming
  const [tab, setTab] = useState<'posts' | 'links'>('posts')
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [visits, setVisits] = useState<Record<string, string[]>>({})   // member_id → времена на отваряне
  const [names, setNames] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [lesson, setLesson] = useState(initialLesson)          // към кой час е новата публикация
  const composerRef = useRef<HTMLDivElement>(null)
  const pickLesson = (k: string) => { setLesson(k); setTimeout(() => composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }

  const memberById = useMemo(() => Object.fromEntries(members.map(m => [m.id, m])), [members])
  const memberByStudent = useMemo(() => Object.fromEntries(members.map(m => [m.studentId, m])), [members])
  const linkMembers = useMemo(() => members.filter(m => !m.revokedAt), [members])

  const load = useCallback(async () => {
    const [ps, ms, vs] = await Promise.all([
      supabase.from('class_room_posts').select('id, student_id, author_id, subject, body, link_url, file_path, file_name, material_id, created_at, hidden_at, hidden_by, lesson_date, period, live_url')
        .eq('room_id', room.id).order('created_at', { ascending: false }),
      supabase.from('class_room_messages').select('id, post_id, member_id, from_parent, author_id, kind, body, read_at, created_at').eq('room_id', room.id).order('created_at'),
      supabase.from('class_room_visits').select('member_id, visited_at').eq('room_id', room.id).order('visited_at'),
    ])
    if (ps.error || ms.error) { setErr((ps.error?.message || '').includes('lesson_date') || (ps.error?.message || '').includes('live_url') ? 'Пуснете SQL файла 2026-12-13_ores_v2.sql (часове и „на живо“ в стаите).' : 'Стаите още не са подготвени в базата — пуснете SQL файла 2026-10-17_class_rooms.sql.'); return }
    const P = (ps.data || []) as Post[]
    const M = (ms.data || []) as Msg[]
    setPosts(P); setMsgs(M)
    const v: Record<string, string[]> = {}
    ;(vs.data || []).forEach((r: any) => { (v[r.member_id] = v[r.member_id] || []).push(r.visited_at) })
    setVisits(v)
    const ids = Array.from(new Set([...P, ...M].flatMap((p: any) => [p.author_id, p.hidden_by]).filter(Boolean))) as string[]
    if (ids.length) {
      const { data: st } = await supabase.from('staff_profiles').select('id, first_name, last_name').in('id', ids)
      const n: Record<string, string> = {}
      ;(st || []).forEach((s: any) => { n[s.id] = `${s.first_name} ${s.last_name}` })
      setNames(n)
    }
    // въпросите към МОИТЕ публикации — прочетени (ръководството, което само разглежда, не ги „изяжда“)
    const mine = new Set(P.filter(p => p.author_id === meId).map(p => p.id))
    const unread = M.filter(m => m.from_parent && !m.read_at && mine.has(m.post_id) && isQuestion(m.kind)).map(m => m.id)
    if (unread.length) await supabase.from('class_room_messages').update({ read_at: new Date().toISOString() }).in('id', unread)
  }, [room.id, meId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load() }, [load])

  // към кого е публикацията → кои линкове се броят за „видели“
  const targetsOf = useCallback((p: Post) => p.student_id
    ? (memberByStudent[p.student_id] && !memberByStudent[p.student_id].revokedAt ? [memberByStudent[p.student_id].id] : [])
    : linkMembers.map(m => m.id), [memberByStudent, linkMembers])

  async function act(fn: () => Promise<any>, ok: string) {
    setBusy(true)
    const r = await fn()
    setBusy(false)
    if (r?.error) { toast(r.error, 'error'); return false }
    toast(ok); router.refresh(); return true
  }

  async function exportChronology() {
    if (!posts) return
    setExporting(true)
    try {
      await generateClassRoomChronology({
        className: room.className, from: room.from, to: room.to, reason: room.reason,
        posts: [...posts].reverse().map(p => {
          const t = targetsOf(p)
          const seen = seenBy(p.created_at, t, visits)
          return {
            at: p.created_at, author: (p.author_id && names[p.author_id]) || '—',
            subject: [p.subject, p.lesson_date ? `${fmt(p.lesson_date)}, ${perLabel(p.period)}` : '', p.live_url ? 'на живо' : ''].filter(Boolean).join(' · '),
            target: p.student_id ? (memberByStudent[p.student_id]?.name || 'едно дете') : 'цялата паралелка',
            body: p.body || '', link: [p.link_url, p.live_url ? `среща: ${p.live_url}` : ''].filter(Boolean).join(' · '), file: p.file_name || '',
            hidden: p.hidden_at ? `скрита от родителите ${when(p.hidden_at)}${p.hidden_by && names[p.hidden_by] ? ` (${names[p.hidden_by]})` : ''}` : '',
            seen: seen.length, of: t.length, seenNames: seen.map(id => memberById[id]?.name || ''),
            thread: msgs.filter(m => m.post_id === p.id).map(m => ({
              at: m.created_at,
              who: m.from_parent ? `Родител на ${memberById[m.member_id]?.name || '—'}` : `${(m.author_id && names[m.author_id]) || 'Учител'} → родител на ${memberById[m.member_id]?.firstName || '—'}`,
              text: [LABEL[m.kind], m.body].filter(Boolean).join(' — '),
            })),
          }
        }),
        parents: members.map(m => {
          const v = visits[m.id] || []
          return { name: m.name, visits: v.length, first: v[0] || null, last: v[v.length - 1] || null, stopped: !!m.revokedAt }
        }),
      })
    } catch { toast('Грешка при генериране', 'error') }
    setExporting(false)
  }

  function exportReport() {
    if (!posts) return
    const end = room.to < today ? room.to : today
    const dates: string[] = []
    for (let d = room.from; d <= end && dates.length < 80; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
      const dow = new Date(`${d}T12:00:00Z`).getUTCDay()
      if (dow >= 1 && dow <= 5) dates.push(d)
    }
    const sofia = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
    const doneBy = (pid: string) => new Set(msgs.filter(m => m.post_id === pid && m.from_parent && m.kind === 'done').map(m => m.member_id))
    generateOresReport({
      title: `Паралелка ${room.className}`, from: room.from, to: room.to, dates,
      kids: members.map(m => {
        const byDay: Record<string, { opened: boolean; done: number; joined: number; questions: number }> = {}
        dates.forEach(x => { byDay[x] = { opened: false, done: 0, joined: 0, questions: 0 } })
        ;(visits[m.id] || []).forEach(v => { const x = sofia(v); if (byDay[x]) byDay[x].opened = true })
        msgs.filter(x => x.member_id === m.id && x.from_parent).forEach(x => {
          const day = byDay[sofia(x.created_at)]; if (!day) return
          if (x.kind === 'done') day.done++; else if (x.kind === 'joined') day.joined++; else if (isQuestion(x.kind)) day.questions++
        })
        return { name: m.name, byDay }
      }),
      posts: [...posts].filter(p => !p.hidden_at).reverse().map(p => {
        const t = targetsOf(p)
        return {
          at: p.created_at, date: p.lesson_date || sofia(p.created_at), lesson: p.lesson_date ? perLabel(p.period) : '', subject: p.subject || '',
          author: (p.author_id && names[p.author_id]) || '—', live: !!p.live_url,
          target: p.student_id ? (memberByStudent[p.student_id]?.name || 'едно дете') : 'цялата паралелка',
          seen: `${seenBy(p.created_at, t, visits).length}/${t.length}`, done: `${doneBy(p.id).size}/${t.length}`,
        }
      }),
    })
  }

  if (err) return <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-2xl px-4 py-3">{err}</div>

  const unreadTotal = msgs.filter(m => m.from_parent && !m.read_at && isQuestion(m.kind)).length

  return (
    <div className="space-y-4">
      <Header room={room} live={live} upcoming={upcoming} isManager={isManager} busy={busy} exporting={exporting}
        hasPosts={(posts || []).length > 0} onExport={exportChronology} onReport={exportReport}
        onClose={async () => await confirmDialog('Да се затвори ли стаята днес? Линковете на родителите спират веднага. Хронологията остава.') && act(() => closeClassRoom(room.id), 'Стаята е затворена')}
        onReopen={async () => await confirmDialog('Да се отвори ли стаята отново? Линковете ще работят пак.') && act(() => reopenClassRoom(room.id), 'Стаята е отворена отново')}
        onExtend={(to: string) => act(() => extendClassRoom(room.id, to), 'Крайната дата е променена')}
        onDelete={async () => {
          if (!await confirmDialog('Да се изтрие ли стаята? Само ако е отворена по грешка — в нея няма публикации.')) return
          setBusy(true); const r: any = await deleteEmptyRoom(room.id); setBusy(false)
          if (r?.error) { toast(r.error, 'error'); return }
          toast('Стаята е изтрита'); router.push('/rooms')
        }} />

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
        {([['posts', 'Материали', posts?.length], ['links', 'Родители и линкове', linkMembers.length]] as const).map(([k, l, n]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`px-4 py-1.5 rounded-lg text-[13px] transition-all ${tab === k ? 'bg-white text-[#0f2240] shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700'}`}>
            {l}{typeof n === 'number' ? ` (${n})` : ''}{k === 'posts' && unreadTotal > 0 ? ` · ${unreadTotal} нови въпроса` : ''}
          </button>
        ))}
      </div>

      {tab === 'posts' ? (
        <>
          {canPost && days.length > 0 && (
            <DayBoard days={days} today={today} posts={posts || []} msgs={msgs} members={members} memberByStudent={memberByStudent}
              targetsOf={targetsOf} meId={meId} onPick={pickLesson} />
          )}
          {canPost && (
            <div ref={composerRef} className="scroll-mt-4">
              <Composer roomId={room.id} meId={meId} members={members} subjects={subjects} upcoming={upcoming} onDone={load}
                days={days} today={today} lesson={lesson} setLesson={setLesson} />
            </div>
          )}
          <Feed posts={posts} msgs={msgs} names={names} visits={visits} members={members} memberById={memberById} memberByStudent={memberByStudent}
            targetsOf={targetsOf} live={live} canPost={canPost} meId={meId} isManager={isManager} roomId={room.id} onChange={load} />
        </>
      ) : (
        <Links room={room} members={members} visits={visits} canManage={canManage} live={live || upcoming} missing={missing}
          onStop={async (m) => await confirmDialog(`Да се спре ли линкът на ${m.name}? Родителят няма да може да влиза, докато не го пуснете отново или не дадете нов.`) && act(() => m.link ? setStudentLink(m.studentId, 'stop', `/rooms/${room.id}`) : stopLink(m.id, room.id), 'Линкът е спрян')}
          onResume={async (m) => act(() => setStudentLink(m.studentId, 'resume', `/rooms/${room.id}`), 'Линкът работи отново')}
          onNew={async (m) => await confirmDialog(`Нов линк за ${m.name}? Старият спира да работи навсякъде — изпратете новия на родителя.`) && act(() => m.link ? setStudentLink(m.studentId, 'renew', `/rooms/${room.id}`) : newLink(m.id, room.id), 'Готово — изпратете новия линк')}
          onSync={() => act(() => syncMembers(room.id), 'Новите деца са добавени')} />
      )}
    </div>
  )
}

// ── Заглавие: период, състояние, хронология, управление ──
function Header({ room, live, upcoming, isManager, busy, exporting, hasPosts, onExport, onReport, onClose, onReopen, onExtend, onDelete }: any) {
  const [editTo, setEditTo] = useState(false)
  const [to, setTo] = useState(room.to)
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonitorSmartphone size={18} className={live ? 'text-sky-600' : 'text-slate-400'} />
        <h1 className="text-xl font-light text-[#0f2240]">Паралелка {room.className} · онлайн стая</h1>
        {live ? <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">отворена</span>
          : upcoming ? <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200">предстои — може да подготвите материали</span>
          : <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">{room.closedAt ? `затворена ${when(room.closedAt)}` : 'приключила'} — само преглед</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <span className="text-[13px] text-slate-600">{fmt(room.from)} – {fmt(room.to)}{room.reason ? ` · ${room.reason}` : ''}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" onClick={onExport} disabled={exporting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240] disabled:opacity-50">
            {exporting ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />} Хронология
          </button>
          {hasPosts && (
            <button type="button" onClick={onReport} title="Участие по дни, часове, покрити часове по учител"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240]">
              <FileSpreadsheet size={13} /> Отчет
            </button>
          )}
          {isManager && (live || upcoming) && !editTo && (
            <button type="button" onClick={() => setEditTo(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240]">
              <CalendarDays size={13} /> Крайна дата
            </button>
          )}
          {isManager && live && (
            <button type="button" onClick={onClose} disabled={busy} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 text-[13px] text-rose-700 hover:bg-rose-50 disabled:opacity-50">
              <Square size={12} /> Затвори стаята
            </button>
          )}
          {isManager && !live && !upcoming && room.closedAt && (
            <button type="button" onClick={onReopen} disabled={busy} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240] disabled:opacity-50">
              <RotateCcw size={13} /> Отвори отново
            </button>
          )}
          {isManager && !hasPosts && (
            <button type="button" onClick={onDelete} disabled={busy} title="Само за стая, отворена по грешка — без публикации"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] text-slate-400 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-50">
              <Trash2 size={13} /> Изтрий
            </button>
          )}
        </div>
      </div>
      {editTo && (
        <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-slate-100">
          <span className="text-[12px] text-slate-500">Нова крайна дата</span>
          <DateInput value={to} onChange={setTo} min={room.from} />
          <button type="button" disabled={busy || !to} onClick={async () => { if (await onExtend(to)) setEditTo(false) }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white text-[13px] disabled:opacity-50" style={{ backgroundColor: '#0f2240' }}>
            <Check size={13} /> Запази
          </button>
          <button type="button" onClick={() => setEditTo(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={15} /></button>
        </div>
      )}
    </div>
  )
}

// ── Днес по разписание: часовете за деня и какво е публикувано за всеки ──
function DayBoard({ days, today, posts, msgs, members, memberByStudent, targetsOf, meId, onPick }: {
  days: Day[]; today: string; posts: Post[]; msgs: Msg[]; members: Member[]; memberByStudent: Record<string, Member>
  targetsOf: (p: Post) => string[]; meId: string; onPick: (k: string) => void
}) {
  const [di, setDi] = useState(0)
  const [onlyMine, setOnlyMine] = useState(false)
  const [showTher, setShowTher] = useState(false)
  const day = days[Math.min(di, days.length - 1)]
  const visible = posts.filter(p => !p.hidden_at)
  // терапиите на другите колеги са много (по една за дете) — свити в един ред, докато не се отворят
  const otherTher = day.lessons.filter(l => l.kind === 'therapy' && l.staffId !== meId)
  const rows = day.lessons.filter(l => (!onlyMine || l.staffId === meId) && (showTher || !(l.kind === 'therapy' && l.staffId !== meId)))
  const therDone = otherTher.filter(l => visible.some(p => postMatchesLesson(p, l))).length
  const covered = day.lessons.filter(l => visible.some(p => postMatchesLesson(p, l))).length
  const mineCount = day.lessons.filter(l => l.staffId === meId).length
  void members
  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm" aria-label="Часовете по разписание">
      <div className="flex flex-wrap items-center gap-2 px-5 pt-4 pb-3">
        <h2 className="text-[15px] text-slate-800">По разписание</h2>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl" role="tablist">
          {days.map((d, i) => (
            <button key={d.date} type="button" role="tab" aria-selected={i === di} onClick={() => setDi(i)}
              className={`px-3 py-1 rounded-lg text-[12.5px] ${i === di ? 'bg-white text-[#0f2240] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{dayLabel(d.date, today)}</button>
          ))}
        </div>
        <span className="text-[12.5px] text-slate-500">покрити {covered} от {day.lessons.length}</span>
        {mineCount > 0 && mineCount < day.lessons.length && (
          <button type="button" onClick={() => setOnlyMine(v => !v)} aria-pressed={onlyMine}
            className={`ml-auto px-2.5 py-1 rounded-full text-[12px] border ${onlyMine ? 'border-[#0f2240] bg-[#0f2240] text-white' : 'border-slate-200 text-slate-600'}`}>
            Само моите ({mineCount})
          </button>
        )}
      </div>
      {rows.length === 0 && !(otherTher.length && !onlyMine) ? (
        <p className="px-5 pb-4 text-[13px] text-slate-400">{day.lessons.length ? 'Нямате часове в този ден.' : 'В разписанието няма часове за този ден.'}</p>
      ) : (<>
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {rows.map(l => {
            const k = lessonKey(l)
            const list = visible.filter(p => postMatchesLesson(p, l))
            const liveP = list.find(p => p.live_url)
            const tgt = list.length ? Array.from(new Set(list.flatMap(p => targetsOf(p)))) : []
            const doneN = new Set(msgs.filter(m => m.from_parent && m.kind === 'done' && list.some(p => p.id === m.post_id)).map(m => m.member_id)).size
            const joinedN = new Set(msgs.filter(m => m.from_parent && m.kind === 'joined' && list.some(p => p.id === m.post_id)).map(m => m.member_id)).size
            const mine = l.staffId === meId
            const kid = l.studentId ? memberByStudent[l.studentId] : null
            return (
              <li key={k} className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5 ${mine ? 'bg-sky-50/40' : ''}`}>
                <div className="w-24 shrink-0">
                  <div className="text-[13px] text-slate-800 tabular-nums">{l.time.split('–')[0]}</div>
                  <div className="text-[11.5px] text-slate-400">{l.label}</div>
                </div>
                <div className="min-w-[180px] flex-1">
                  <div className="text-[14px] text-slate-800">{l.subject}{kid && <span className="text-violet-700"> · {kid.name}</span>}</div>
                  <div className="text-[12px] text-slate-500">{l.staffName || '—'}{mine && <span className="text-sky-700"> · вие</span>}</div>
                </div>
                <div className="flex items-center gap-2 text-[12.5px]">
                  {list.length ? <>
                    {liveP ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800"><Video size={12} /> на живо</span>
                      : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-800"><CircleCheck size={12} /> материал</span>}
                    <span className="text-slate-500 tabular-nums" title="Родители, отбелязали „Направихме го“">✓ {doneN}/{tgt.length}</span>
                    {liveP && <span className="text-slate-500 tabular-nums" title="Влезли в часа на живо">● {joinedN}</span>}
                  </> : <span className="inline-flex items-center gap-1 text-slate-400"><Clock size={12} /> няма публикация</span>}
                </div>
                <button type="button" onClick={() => onPick(k)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12.5px] ${list.length ? 'text-slate-500 hover:bg-slate-100' : 'border border-[#0f2240]/30 text-[#0f2240] hover:bg-slate-50'}`}>
                  <Send size={12} /> {list.length ? 'Добави' : 'Публикувай'}
                </button>
              </li>
            )
          })}
        </ul>
        {otherTher.length > 0 && !onlyMine && (
          <button type="button" onClick={() => setShowTher(v => !v)} aria-expanded={showTher}
            className="w-full flex items-center gap-2 px-5 py-2.5 border-t border-slate-100 text-left text-[12.5px] text-slate-500 hover:bg-slate-50 rounded-b-2xl">
            <span className="flex-1">{showTher ? 'Скрий терапиите на колегите' : `Терапии на колегите с децата: ${otherTher.length}`}{!showTher ? ` · с публикация ${therDone}` : ''}</span>
            <span aria-hidden>{showTher ? '▴' : '▾'}</span>
          </button>
        )}
      </>)}
    </section>
  )
}

// ── Нова публикация ──
function Composer({ roomId, meId, members, subjects, upcoming, onDone, days, today, lesson, setLesson }: {
  roomId: string; meId: string; members: Member[]; subjects: string[]; upcoming: boolean; onDone: () => void
  days: Day[]; today: string; lesson: string; setLesson: (k: string) => void
}) {
  const supabase = createClient()
  const { toast } = useToast()
  const [target, setTarget] = useState('')            // '' = цялата паралелка, иначе student_id
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [link, setLink] = useState('')
  const [isLive, setIsLive] = useState(false)
  const [meet, setMeet] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const kids = members.filter(m => !m.revokedAt)
  const allLessons = useMemo(() => days.flatMap(d => d.lessons), [days])
  const L = useMemo(() => { const p = parseLessonKey(lesson); return p ? allLessons.find(l => lessonKey(l) === lessonKey(p)) || null : null }, [lesson, allLessons])

  // избран час → предметът и „за кого“ идват от разписанието
  useEffect(() => {
    if (!L) return
    setSubject(L.kind === 'therapy' ? `Терапия — ${L.staffName}` : L.subject)
    setTarget(L.studentId || '')
  }, [L])
  // последният линк за среща на колегата — за да не го търси всеки път
  useEffect(() => { try { setMeet(localStorage.getItem(MEET_KEY) || '') } catch {} }, [])

  function reset() { setBody(''); setLink(''); setFiles([]); setIsLive(false); if (L) { setSubject(''); setTarget('') } setLesson(''); if (fileRef.current) fileRef.current.value = '' }

  async function publish() {
    const url = link.trim()
    const liveUrl = isLive ? meet.trim() : ''
    if (isLive && !/^https:\/\//i.test(liveUrl)) { toast('Поставете линка за срещата (започва с https://)', 'error'); return }
    if (!body.trim() && !url && !files.length && !liveUrl) { toast('Напишете указания, добавете линк, файл или линк за среща', 'error'); return }
    if (url && !/^https?:\/\//i.test(url)) { toast('Линкът трябва да започва с http:// или https://', 'error'); return }
    const big = files.find(f => f.size > MAX_MB * 1024 * 1024)
    if (big) { toast(`„${big.name}“ е над ${MAX_MB} MB`, 'error'); return }
    setBusy(true)
    if (liveUrl) { try { localStorage.setItem(MEET_KEY, liveUrl) } catch {} }
    // няколко файла наведнъж: качват се всички; при грешка вече качените се махат и нищо не се публикува
    const up: { path: string; name: string }[] = []
    for (const f of files) {
      const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
      const path = `class/${roomId}/${crypto.randomUUID()}.${ext}`
      const r = await supabase.storage.from('online-room').upload(path, f, { contentType: f.type || undefined })
      if (r.error) {
        if (up.length) await supabase.storage.from('online-room').remove(up.map(x => x.path))
        setBusy(false); toast(`Грешка при качване на „${f.name}“: ` + r.error.message, 'error'); return
      }
      up.push({ path, name: f.name })
    }
    // първата публикация носи указанията, линка и срещата; всеки следващ файл е отделна публикация точно под нея
    const rows = (up.length ? up : [null]).map((u, i) => ({
      room_id: roomId, student_id: target || null, author_id: meId, subject: subject.trim() || null,
      body: i === 0 ? body.trim() || null : null, link_url: i === 0 ? url || null : null,
      file_path: u?.path || null, file_name: u?.name || null,
      lesson_date: L?.date || null, period: L?.period || null, live_url: i === 0 ? liveUrl || null : null,
    }))
    // записват се отзад напред, за да излезе публикацията с указанията най-отгоре (часът го слага базата)
    let error: { message: string } | null = null
    for (let i = rows.length - 1; i >= 0 && !error; i--) {
      error = (await supabase.from('class_room_posts').insert(rows[i])).error
      if (error) {
        const left = rows.slice(0, i + 1).map(r => r.file_path).filter(Boolean) as string[]
        if (left.length) await supabase.storage.from('online-room').remove(left)
      }
    }
    setBusy(false)
    if (error) { toast('Грешка: ' + (error.message.includes('lesson_date') || error.message.includes('live_url') ? 'пуснете SQL файла 2026-12-13_ores_v2.sql' : error.message), 'error'); return }
    reset()
    toast(liveUrl ? 'Часът на живо е публикуван — родителите ще видят „Влез в часа“' : target ? 'Публикувано — вижда го само родителят на детето' : 'Публикувано за цялата паралелка')
    onDone()
  }

  async function pickMaterial(m: any) {
    const { error } = await supabase.from('class_room_posts').insert({
      room_id: roomId, student_id: target || null, author_id: meId, subject: subject.trim() || null,
      body: body.trim() || [m.title, m.description].filter(Boolean).join(' — '), link_url: null,
      file_path: null, file_name: m.file_name, material_id: m.id, lesson_date: L?.date || null, period: L?.period || null,
    })
    if (error) { toast('Грешка: ' + error.message, 'error'); return }
    setBody(''); setPicker(false); setLesson('')
    toast('Материалът е публикуван')
    onDone()
  }

  const forKid = kids.find(k => k.studentId === target)
  return (
    <div className={`bg-white rounded-2xl border shadow-sm px-5 py-4 space-y-3 ${forKid ? 'border-violet-200' : 'border-slate-200'}`}>
      {upcoming && <p className="text-[12px] text-violet-700">Стаята още не е започнала — родителите ще видят публикациите от първия ден.</p>}
      {/* към кой час */}
      {allLessons.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12.5px] text-slate-500" htmlFor="lesson-pick">Към час</label>
          <select id="lesson-pick" value={L ? lessonKey(L) : ''} onChange={e => setLesson(e.target.value)}
            className={`flex-1 min-w-[240px] px-3 py-1.5 border rounded-xl text-[13px] focus:outline-none ${L ? 'border-sky-300 bg-sky-50/50 text-sky-900' : 'border-slate-200 text-slate-600'}`}>
            <option value="">Без конкретен час — общ материал</option>
            {days.map(d => (
              <optgroup key={d.date} label={dayLabel(d.date, today)}>
                {d.lessons.map(l => {
                  const kid = l.studentId ? members.find(m => m.studentId === l.studentId) : null
                  return <option key={lessonKey(l)} value={lessonKey(l)}>{l.time.split('–')[0]} · {l.label} · {l.subject}{kid ? ` (${kid.name})` : ''}{l.staffId === meId ? ' — вие' : l.staffName ? ` — ${l.staffName}` : ''}</option>
                })}
              </optgroup>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {/* за кого: плъзгащ превключвател „Цялата паралелка | Едно дете“ */}
        <div className="flex items-center p-1 bg-slate-100 rounded-xl">
          <button type="button" onClick={() => setTarget('')} disabled={!!L?.studentId}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] transition-all disabled:opacity-40 ${!target ? 'bg-white text-[#0f2240] shadow-sm ring-1 ring-slate-200' : 'text-slate-500'}`}>
            <Users size={13} /> Цялата паралелка
          </button>
          <button type="button" onClick={() => setTarget(target || kids[0]?.studentId || '')} disabled={!kids.length || (!!L && !L.studentId)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] transition-all disabled:opacity-40 ${target ? 'bg-white text-violet-800 shadow-sm ring-1 ring-violet-200' : 'text-slate-500'}`}>
            <User size={13} /> Само за едно дете
          </button>
        </div>
        {target && (
          <select value={target} onChange={e => setTarget(e.target.value)} disabled={!!L?.studentId}
            className="px-3 py-1.5 border border-violet-200 rounded-xl text-[13px] text-violet-900 bg-violet-50/50 focus:outline-none">
            {kids.map(k => <option key={k.studentId} value={k.studentId}>{k.name}</option>)}
          </select>
        )}
        <input value={subject} onChange={e => setSubject(e.target.value)} list="class-room-subjects" placeholder="Предмет / дейност (по желание)"
          className="flex-1 min-w-[200px] px-3 py-1.5 border border-slate-200 rounded-xl text-[13px] focus:outline-none focus:border-[#0f2240]" />
        <datalist id="class-room-subjects">{subjects.map(s => <option key={s} value={s} />)}</datalist>
      </div>
      <textarea value={body} onChange={e => setBody(e.target.value)} rows={3}
        placeholder={isLive ? 'Какво да приготвят за часа (по желание)…' : forKid ? `Указания само за родителя на ${forKid.firstName}…` : 'Указания за родителите — какво да направят днес, как, колко време…'}
        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#0f2240] resize-y" />
      {/* час на живо */}
      <div className={`rounded-xl border px-3 py-2.5 ${isLive ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200'}`}>
        <label className="flex items-center gap-2 text-[13.5px] text-slate-700 cursor-pointer">
          <input type="checkbox" checked={isLive} onChange={e => setIsLive(e.target.checked)} className="accent-emerald-600" />
          <Video size={15} className={isLive ? 'text-emerald-700' : 'text-slate-400'} /> Час на живо
          <span className="text-[12px] text-slate-400">— родителите виждат бутон „Влез в часа“{L ? ` за ${L.time.split('–')[0]}` : ''}</span>
        </label>
        {isLive && (
          <div className="flex items-center gap-2 mt-2 px-3 py-2 bg-white border border-emerald-200 rounded-xl focus-within:border-emerald-500">
            <PlayCircle size={14} className="text-emerald-600 shrink-0" />
            <input value={meet} onChange={e => setMeet(e.target.value)} placeholder="https://meet.google.com/… (същият линк може за всички часове)"
              aria-label="Линк за срещата" className="flex-1 min-w-0 text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-[220px] px-3 py-2 border border-slate-200 rounded-xl focus-within:border-[#0f2240]">
          <Link2 size={14} className="text-slate-400 shrink-0" />
          <input value={link} onChange={e => setLink(e.target.value)} placeholder="Линк (клип, файл в Drive) — по желание"
            className="flex-1 min-w-0 text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
        </div>
        <input ref={fileRef} type="file" multiple className="hidden"
          onChange={e => { const add = Array.from(e.target.files || []); setFiles(cur => [...cur, ...add.filter(a => !cur.some(c => c.name === a.name && c.size === a.size))].slice(0, 10)); e.target.value = '' }} />
        {files.map((f, i) => (
          <span key={f.name + f.size} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[13px] text-slate-700 max-w-[260px]">
            <Paperclip size={13} /> <span className="truncate">{f.name}</span>
            <button type="button" onClick={() => setFiles(cur => cur.filter((_, j) => j !== i))} className="text-slate-400 hover:text-slate-700"><X size={13} /></button>
          </span>
        ))}
        <button type="button" onClick={() => fileRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240]">
          <Paperclip size={14} /> {files.length ? 'Още файлове' : 'Файлове'}
        </button>
        <button type="button" onClick={() => setPicker(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 text-[13px] text-emerald-800 hover:bg-emerald-50">
          <Library size={14} /> От библиотеката
        </button>
        <button type="button" onClick={publish} disabled={busy}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: '#0f2240' }}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Публикувай
        </button>
      </div>
      {picker && <LibraryPicker onClose={() => setPicker(false)} onPick={pickMaterial} />}
    </div>
  )
}

// ── Лентата с публикациите ──
function Feed({ posts, msgs, names, visits, members, memberById, memberByStudent, targetsOf, live, canPost, meId, isManager, roomId, onChange }: {
  posts: Post[] | null; msgs: Msg[]; names: Record<string, string>; visits: Record<string, string[]>; members: Member[]
  memberById: Record<string, Member>; memberByStudent: Record<string, Member>; targetsOf: (p: Post) => string[]
  live: boolean; canPost: boolean; meId: string; isManager: boolean; roomId: string; onChange: () => void
}) {
  const supabase = createClient()
  const { toast } = useToast()
  const [subj, setSubj] = useState('')
  const [kid, setKid] = useState('')
  const [openSeen, setOpenSeen] = useState<string | null>(null)

  const usedSubjects = useMemo(() => Array.from(new Set((posts || []).map(p => p.subject).filter(Boolean))) as string[], [posts])
  const shown = (posts || []).filter(p => (!subj || p.subject === subj) && (!kid || !p.student_id || p.student_id === kid))

  async function toggleHidden(p: Post) {
    const hide = !p.hidden_at
    if (hide && !await confirmDialog('Да се скрие ли от родителите? В хронологията остава.')) return
    const { error } = await supabase.from('class_room_posts')
      .update(hide ? { hidden_at: new Date().toISOString(), hidden_by: meId } : { hidden_at: null, hidden_by: null }).eq('id', p.id)
    if (error) { toast(error.message, 'error'); return }
    onChange()
  }

  async function openFile(p: Post) {
    let bucket = 'online-room', path = p.file_path
    if (p.material_id) {
      const { data: m } = await supabase.from('materials').select('file_path').eq('id', p.material_id).maybeSingle()
      if (m?.file_path) { bucket = 'materials'; path = m.file_path }
    }
    if (!path) { toast('Файлът вече не е наличен', 'error'); return }
    const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 120)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  async function reply(p: Post, memberId: string, text: string) {
    const { error } = await supabase.from('class_room_messages').insert({ post_id: p.id, room_id: roomId, member_id: memberId, from_parent: false, author_id: meId, kind: 'text', body: text.slice(0, 500) })
    if (error) { toast('Грешка: ' + error.message, 'error'); return false }
    onChange(); return true
  }

  if (posts === null) return <div className="flex justify-center py-8 text-slate-400"><Loader2 className="animate-spin" size={20} /></div>
  if (!posts.length) return <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center text-sm text-slate-400">Още няма публикации.</div>

  return (
    <div className="space-y-3">
      {(usedSubjects.length > 1 || members.length > 1) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {usedSubjects.length > 1 && <>
            <button type="button" onClick={() => setSubj('')} className={`px-2.5 py-1 rounded-full text-[12px] border ${!subj ? 'border-[#0f2240] text-[#0f2240] bg-white' : 'border-slate-200 text-slate-500'}`}>Всички предмети</button>
            {usedSubjects.map(s => (
              <button key={s} type="button" onClick={() => setSubj(s === subj ? '' : s)} className={`px-2.5 py-1 rounded-full text-[12px] border ${subj === s ? 'border-sky-300 bg-sky-50 text-sky-800' : 'border-slate-200 text-slate-500 hover:border-slate-300'}`}>{s}</button>
            ))}
          </>}
          <select value={kid} onChange={e => setKid(e.target.value)} className="ml-auto px-3 py-1 border border-slate-200 rounded-xl text-[12px] text-slate-600 bg-white">
            <option value="">Всички деца</option>
            {members.map(m => <option key={m.studentId} value={m.studentId}>{m.name}</option>)}
          </select>
        </div>
      )}

      {shown.map(p => {
        const t = targetsOf(p)
        const seen = seenBy(p.created_at, t, visits)
        const seenSet = new Set(seen)
        const th = msgs.filter(m => m.post_id === p.id)
        const byMember: Record<string, Msg[]> = {}
        th.forEach(m => { (byMember[m.member_id] = byMember[m.member_id] || []).push(m) })
        const fresh = th.some(m => m.from_parent && !m.read_at && isQuestion(m.kind))
        const forKid = p.student_id ? memberByStudent[p.student_id] : null
        const doneN = new Set(th.filter(m => m.from_parent && m.kind === 'done').map(m => m.member_id)).size
        const joinedN = new Set(th.filter(m => m.from_parent && m.kind === 'joined').map(m => m.member_id)).size
        return (
          <div key={p.id} className={`border rounded-2xl px-5 py-3.5 shadow-[0_1px_4px_rgba(15,34,64,0.06)] ${p.hidden_at ? 'bg-slate-50 border-slate-200 opacity-70' : fresh ? 'bg-white border-amber-300' : forKid ? 'bg-white border-violet-200' : 'bg-white border-slate-200'}`}>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-500 mb-1">
              <span>{when(p.created_at)}</span>
              <span className="text-slate-300">·</span>
              <span>{(p.author_id && names[p.author_id]) || '—'}</span>
              {p.lesson_date && <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{fmt(p.lesson_date).slice(0, 5)}, {perLabel(p.period)}</span>}
              {p.subject && <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-100">{p.subject}</span>}
              {p.live_url && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-100"><Video size={11} /> на живо{joinedN ? ` · влезли ${joinedN}` : ''}</span>}
              {forKid
                ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 text-violet-800 border border-violet-100"><User size={11} /> само за {forKid.name}</span>
                : <span className="inline-flex items-center gap-1 text-slate-400"><Users size={11} /> цялата паралелка</span>}
              {p.hidden_at
                ? <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">скрита {when(p.hidden_at)}{p.hidden_by && names[p.hidden_by] ? ` · ${names[p.hidden_by]}` : ''}</span>
                : <button type="button" onClick={() => setOpenSeen(openSeen === p.id ? null : p.id)}
                    className={`inline-flex items-center gap-1 hover:underline ${seen.length && seen.length === t.length ? 'text-emerald-700' : seen.length ? 'text-slate-600' : 'text-slate-400'}`}>
                    <CircleCheck size={12} /> {forKid ? (seen.length ? 'видяно' : 'още не е видяно') : `видели ${seen.length} от ${t.length}`}
                  </button>}
              {!p.hidden_at && doneN > 0 && <span className="text-emerald-700" title="Родители, отбелязали „Направихме го“">✓ направили {forKid ? '' : `${doneN} от ${t.length}`}</span>}
              {canPost && (p.author_id === meId || isManager) && (
                <button type="button" onClick={() => toggleHidden(p)} title={p.hidden_at ? 'Покажи отново на родителите' : 'Скрий от родителите (остава в хронологията)'}
                  className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                  {p.hidden_at ? <><Eye size={13} /> покажи</> : <><EyeOff size={13} /> скрий</>}
                </button>
              )}
            </div>
            {openSeen === p.id && !forKid && (
              <div className="text-[12px] mb-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-100 leading-relaxed">
                <span className="text-emerald-700">Видели: </span>{seen.map(id => memberById[id]?.name).join(', ') || '—'}
                <br /><span className="text-slate-500">Още не: </span>{t.filter(id => !seenSet.has(id)).map(id => memberById[id]?.name).join(', ') || '—'}
              </div>
            )}
            {p.body && <p className="text-[14px] text-slate-800 whitespace-pre-line leading-relaxed">{p.body}</p>}
            <div className="flex flex-wrap gap-2 mt-1.5">
              {p.live_url && <a href={p.live_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] text-emerald-700 hover:underline max-w-full"><Video size={13} /> <span className="truncate">{p.live_url}</span></a>}
              {p.link_url && <a href={p.link_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] text-sky-700 hover:underline max-w-full"><ExternalLink size={13} /> <span className="truncate">{p.link_url}</span></a>}
              {(p.file_path || p.material_id) && <button type="button" onClick={() => openFile(p)} className="inline-flex items-center gap-1 text-[13px] text-sky-700 hover:underline"><Paperclip size={13} /> {p.file_name || 'файл'}</button>}
            </div>
            {Object.keys(byMember).length > 0 && (
              <div className="mt-2.5 space-y-2">
                {Object.entries(byMember).filter(([, list]) => list.some(m => m.kind !== 'done' && m.kind !== 'joined')).map(([mid, list]) => (
                  <Thread key={mid} who={memberById[mid]?.firstName || '—'} msgs={list.filter(m => m.kind !== 'joined')} names={names} canReply={live && !p.hidden_at} onReply={t => reply(p, mid, t)} />
                ))}
              </div>
            )}
          </div>
        )
      })}
      {!shown.length && <div className="text-center text-sm text-slate-400 py-6">Няма публикации по този филтър.</div>}
    </div>
  )
}

// ── Разговорът с родителя на едно дете под публикацията (вижда го само той) ──
function Thread({ who, msgs, names, canReply, onReply }: { who: string; msgs: Msg[]; names: Record<string, string>; canReply: boolean; onReply: (t: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const hasParent = msgs.some(m => m.from_parent && isQuestion(m.kind))
  return (
    <div className="pl-3 border-l-2 border-slate-100 space-y-1.5">
      <div className="text-[11px] uppercase tracking-widest text-slate-400">Родителят на {who}</div>
      {msgs.map(m => (
        <div key={m.id} className={`text-[13px] px-3 py-2 rounded-xl ${m.from_parent ? (isQuestion(m.kind) ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900') : 'bg-sky-50 text-slate-800'}`}>
          <span className="text-[11.5px] opacity-70">{m.from_parent ? 'Родител' : ((m.author_id && names[m.author_id]) || 'Учител')} · {when(m.created_at)}{m.from_parent && !m.read_at && isQuestion(m.kind) ? ' · ново' : ''}</span>
          <div className="whitespace-pre-line">{[LABEL[m.kind], m.body].filter(Boolean).join(' — ')}</div>
        </div>
      ))}
      {canReply && hasParent && (
        <div className="flex gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0 px-3 py-1.5 border border-slate-200 rounded-xl focus-within:border-[#0f2240]">
            <MessageCircle size={13} className="text-slate-400 shrink-0" />
            <input value={text} onChange={e => setText(e.target.value.slice(0, 500))} placeholder={`Отговор само към родителя на ${who}…`}
              className="flex-1 min-w-0 text-[13px] focus:outline-none" />
          </div>
          <button type="button" disabled={busy || !text.trim()} onClick={async () => { setBusy(true); if (await onReply(text.trim())) setText(''); setBusy(false) }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-white text-[13px] disabled:opacity-50" style={{ backgroundColor: '#0f2240' }}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Отговори
          </button>
        </div>
      )}
    </div>
  )
}

// ── Родители и линкове ──
function Links({ room, members, visits, canManage, live, missing, onStop, onResume, onNew, onSync }: {
  room: Room; members: Member[]; visits: Record<string, string[]>; canManage: boolean; live: boolean; missing: number
  onStop: (m: Member) => void; onResume: (m: Member) => void; onNew: (m: Member) => void; onSync: () => void
}) {
  const { toast } = useToast()
  const [copied, setCopied] = useState<string | null>(null)
  // единственият линк на детето (важи за всички стаи); ако SQL-ът още не е пуснат — старият линк на стаята
  const url = (m: Member) => `${PUBLIC_BASE}/room/${m.link || m.token}`
  const stopped = (m: Member) => (m.link ? m.linkRevoked : !!m.revokedAt)
  const viberText = (m: Member) => linkText(m.firstName, url(m), room.to)

  async function copy(m: Member) {
    try { await navigator.clipboard.writeText(viberText(m)); setCopied(m.id); setTimeout(() => setCopied(null), 2000) }
    catch { toast('Копирайте линка ръчно', 'error') }
  }

  return (
    <div className="space-y-3">
      <div className="bg-sky-50/60 border border-sky-100 rounded-2xl px-4 py-3 text-[13px] text-slate-700 leading-relaxed">
        Всяко дете има <b className="font-medium">един линк</b> — същият за тази стая, за личната ОРЕС стая и за всяка следваща. Родител, който вече го има, не получава нов.
        Изпращайте го <b className="font-medium">лично</b> (Viber, SMS), не в обща група. Ако линк попадне при чужд човек — „Нов линк“ само за това дете.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/rooms/${room.id}/print`} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240] bg-white">
          <QrCode size={14} /> Лист с QR кодове за печат
        </a>
        {canManage && live && missing > 0 && (
          <button type="button" onClick={onSync} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 text-[13px] text-emerald-800 hover:bg-emerald-50">
            <UserPlus size={14} /> Добави новите деца ({missing})
          </button>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm divide-y divide-slate-100">
        {members.map((m, i) => {
          const v = visits[m.id] || []
          return (
            <div key={m.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${i % 2 ? 'bg-slate-50/40' : ''} ${stopped(m) ? 'opacity-60' : ''}`}>
              <div className="min-w-[180px] flex-1">
                <div className="text-[14px] text-slate-800">{m.name}{!m.active && <span className="text-[11px] text-slate-400"> · неактивно</span>}</div>
                <div className="text-[12px] text-slate-500 flex flex-wrap gap-x-3">
                  {m.guardians.length ? m.guardians.map((g, k) => (
                    <span key={k} className="inline-flex items-center gap-1">{g.relation} {g.name}{g.phone && <a href={`tel:${g.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-0.5 text-emerald-800 hover:underline tabular-nums"><Phone size={11} /> {g.phone}</a>}</span>
                  )) : <span className="text-slate-400">няма въведен родител</span>}
                </div>
              </div>
              <div className="text-[12px] text-slate-500 w-40">
                {stopped(m) ? <span className="text-rose-700">линкът е спрян</span>
                  : v.length ? <>отворил {v.length} пъти<br />последно {when(v[v.length - 1])}</> : <span className="text-slate-400">още не е отварял</span>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {!stopped(m) && live && <>
                  <button type="button" onClick={() => copy(m)} title="Копира съобщение с линка"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-700 hover:border-[#0f2240]">
                    {copied === m.id ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} {copied === m.id ? 'Копирано' : 'Копирай'}
                  </button>
                  <a href={`viber://forward?text=${encodeURIComponent(viberText(m))}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-violet-200 text-[12px] text-violet-800 hover:bg-violet-50">
                    <Send size={12} /> Viber
                  </a>
                </>}
                {canManage && live && (stopped(m)
                  ? <>
                      {m.link && <button type="button" onClick={() => onResume(m)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-700 hover:border-[#0f2240]"><RotateCcw size={12} /> Пусни отново</button>}
                      <button type="button" onClick={() => onNew(m)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-700 hover:border-[#0f2240]"><RefreshCw size={12} /> Нов линк</button>
                    </>
                  : <>
                      <button type="button" onClick={() => onNew(m)} title="Нов линк — старият спира" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"><RefreshCw size={13} /></button>
                      <button type="button" onClick={() => onStop(m)} title="Спри линка" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50"><Ban size={13} /></button>
                    </>)}
              </div>
            </div>
          )
        })}
        {!members.length && <div className="px-4 py-8 text-center text-sm text-slate-400">В стаята няма деца.</div>}
      </div>
    </div>
  )
}
