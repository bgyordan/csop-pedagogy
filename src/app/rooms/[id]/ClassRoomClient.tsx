'use client'

// Стаята на паралелката (или на ЦОУД групата — без разписание, публикациите са общи) — изгледът на учителя.
//  • „Материали“: нова публикация (за цялата паралелка или само за едно дете, предмет/дейност, указания, линк, файл,
//    материал от библиотеката), лента с публикациите (филтър по предмет и по дете), „видели X от Y“ с имената,
//    въпросите на всеки родител поотделно и отговор само към него.
//  • „По разписание“: часовете на паралелката за деня (общи, ИФО, терапии) — кое е публикувано, кое е на живо,
//    колко родители са отбелязали „Направихме го“; „Публикувай“ отваря формата точно за този час.
//  • Публикация към час: дата + час от разписанието; „Целият ден“ = една публикация за всичките часове на учителя в деня
//    (класният цял ден е с паралелката); „На живо“ = линк за среща (Meet и др.) — родителят влиза с „Влез в часа“.
//  • „Родители и линкове“: ЕДИНСТВЕНИЯТ линк на детето (копирай, Viber), отваряния, спиране/нов линк, лист с QR кодове.
//  • „План“: седмица по седмица за целия период — подготовка напред с „Тема“ и „Покажи на родителя“ (веднага / в деня на
//    часа / друг ден и час). Насроченото родителят не вижда до часа; авторът го поправя, мести или трие, докато не е излязло.
//  • Режим на деня при ОРЕС (ръководството): начало, продължителност на часа, междучасие — часовете се преизчисляват.
//  • Хронология (Word) и Отчет (Excel) — доказателство за периода. Излязлото не се трие и не се променя — само се скрива.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import {
  Loader2, Send, Link2, Paperclip, Copy, Check, MonitorSmartphone, X, ExternalLink, EyeOff, Eye, FileDown, MessageCircle,
  CircleCheck, Square, RotateCcw, Library, Trash2, Users, User, QrCode, Ban, RefreshCw, UserPlus, Phone, CalendarDays,
  Video, FileSpreadsheet, PlayCircle, Sun, CalendarRange, Clock, Pencil, Repeat2, Settings2, Plus,
} from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import DateInput from '@/components/ui/DateInput'
import { LibraryPicker } from '@/app/students/[id]/room/OnlineRoomTab'
import { MSG_LABEL, seenBy } from '@/lib/class-rooms'
import { generateClassRoomChronology } from '@/lib/docx-class-room'
import { closeClassRoom, reopenClassRoom, extendClassRoom, deleteEmptyRoom, syncMembers, stopLink, newLink, setStudentLink, setClassMeet, setRoomRegime } from '../actions'
import { findLesson, lessonKey, parseLessonKey, WHOLE_DAY, myDayLessons, wholeDayKey, type Lesson, type Regime, defaultPublishTime, COUD_PUBLISH_TIME, isoToSofia, regimeText, sofiaToISO, whenText } from '@/lib/ores-day'
import PlanBoard, { type WeekDay } from '@/components/ores/PlanBoard'
import RegimeFields, { regimeFromRoom, regimeToInput } from '@/components/ores/RegimeFields'
import { roomLabel } from '@/lib/class-rooms'
import DayBoard from '@/components/ores/DayBoard'
import LessonSelect from '@/components/ores/LessonSelect'
import { plannedCoverage, weekdaysBetween } from '@/lib/ores-coverage'
import { PERIOD_BY_N } from '@/lib/periods'
import { PUBLIC_BASE, viberText as linkText } from '@/lib/ores-links'
import { generateOresReport } from '@/lib/ores-report'
import { kidsWithForm } from '@/lib/ores-day'
import { Banner, MenuItem, Tabs, DayStream, SideStats, Inbox, Drawer, Avatar, type TabKey } from './RoomShell'

const MAX_MB = 20
const MEET_KEY = 'ores-meet-link'
const isQuestion = (k: string) => k === 'unclear' || k === 'resend' || k === 'text'
const LABEL: Record<string, string> = { ...MSG_LABEL, done: 'Направихме го', joined: 'Влязохме в часа на живо' }
const perLabel = (n: number | null, date?: string | null) => { if (n == null) return date ? 'целия ден' : ''; const p = PERIOD_BY_N[n]; return p ? (p.afternoon ? p.label : `${p.label} час`) : '' }

type Room = { id: string; classId: string; teacher?: string; coud?: boolean; regime?: Regime; regimeReady?: boolean; yearId: string; className: string; from: string; to: string; reason: string | null; closedAt: string | null; toBeforeClose: string | null }
type Member = { id: string; studentId: string; ifo?: boolean; token: string; revokedAt: string | null; link: string | null; linkRevoked: boolean; firstName: string; name: string; active: boolean; guardians: { name: string; relation: string; phone: string | null }[]; sentAt?: string | null }
type Post = { id: string; student_id: string | null; author_id: string | null; subject: string | null; body: string | null; link_url: string | null; file_path: string | null; file_name: string | null; material_id: string | null; created_at: string; hidden_at: string | null; hidden_by: string | null; lesson_date: string | null; period: number | null; live_url: string | null
  publish_at?: string | null; topic?: string | null; batch_id?: string | null }
type Day = { date: string; lessons: Lesson[] }
type Msg = { id: string; post_id: string; member_id: string; from_parent: boolean; author_id: string | null; kind: string; body: string | null; read_at: string | null; created_at: string }

const fmt = (d: string) => d.split('-').reverse().join('.')
// кога родителят вижда публикацията (насрочената — от publish_at) и излязла ли е вече
const shownAt = (p: { created_at: string; publish_at?: string | null }) => p.publish_at && p.publish_at > p.created_at ? p.publish_at : p.created_at
const isOut = (p: { publish_at?: string | null }) => !p.publish_at || Date.parse(p.publish_at) <= Date.now()
// публикациите от едно „Публикувай“ (указания + файлове) — заедно
const batchOf = (p: Post, all: Post[]) => (p.batch_id ? all.filter(x => x.batch_id === p.batch_id) : [p])
const when = (d: string) => new Date(d).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function ClassRoomClient({ room, live, upcoming, meId, isManager, canManage, canLinks, isTherapist, members, missing, subjects, today, days, initialLesson, classMeet }: {
  room: Room; live: boolean; upcoming: boolean; meId: string; isManager: boolean; canManage: boolean
  isTherapist?: boolean   // психолог, логопед, рехабилитатор — пише по подразбиране за едно дете
  canLinks?: boolean   // „Нов линк“ / „Спри“ (в стаята на ЦОУД група — само ръководството; по подразбиране = canManage)
  members: Member[]; missing: number; subjects: string[]; today: string; days: Day[]; initialLesson: string
  classMeet: string | null   // null = полето още го няма в базата
}) {
  const supabase = createClient()
  const router = useRouter()
  const { toast } = useToast()
  const canPost = live || upcoming
  const label = roomLabel({ coud: room.coud, name: room.className })
  const whole = room.coud ? 'цялата група' : 'цялата паралелка'
  const [tab, setTab] = useState<TabKey>('today')
  const [sheet, setSheet] = useState(false)                       // панелът за публикуване
  const [edit, setEdit] = useState<'to' | 'regime' | 'meet' | null>(null)   // управление (от „⋯“)
  const [day, setDay] = useState<string | null>(days[0]?.date || null)      // денят в „Днес“
  const [flash, setFlash] = useState<string | null>(null)        // публикацията, към която се скролва
  const [planReady, setPlanReady] = useState(true)               // SQL-ът за плана (тема, насрочване) е пуснат
  const [weekDays, setWeekDays] = useState<WeekDay[]>([])        // седмицата, избрана в „План“ — за формата
  const [editing, setEditing] = useState<Post[] | null>(null)    // насрочена публикация за поправка
  const [reuse, setReuse] = useState<Post | null>(null)          // „Повтори“ — нова публикация по образеца
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [visits, setVisits] = useState<Record<string, string[]>>({})   // member_id → времена на отваряне
  const [names, setNames] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [lesson, setLesson] = useState(initialLesson)          // към кой час е новата публикация
  // избран час → панелът за публикуване се отваря точно за него
  const pickLesson = (k: string) => { setLesson(k); setSheet(true) }
  // отворено за конкретен час (от „Моят ден“ / „План“) — право към панела
  useEffect(() => { if (initialLesson && (live || upcoming)) setSheet(true) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const closeSheet = useCallback(() => { setSheet(false); setEditing(null); setReuse(null) }, [])
  // „Отвори“ на час → публикацията в лентата отдолу (за кратко се осветява)
  const openPost = (id: string) => {
    setTab('today')
    setTimeout(() => { document.getElementById(`post-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setFlash(id); setTimeout(() => setFlash(null), 2200) }, 60)
  }
  const pickFromPlan = (k: string, wd: WeekDay[]) => { setWeekDays(wd); setEditing(null); pickLesson(k) }
  // дните за формата: близките (по разписание) + седмицата от „План“
  const formDays = useMemo(() => {
    const m = new Map<string, Day>()
    ;[...days, ...weekDays.filter(d => d.school)].forEach(d => { if (!m.has(d.date)) m.set(d.date, { date: d.date, lessons: d.lessons }) })
    return [...m.values()].sort((a, b) => a.date.localeCompare(b.date))
  }, [days, weekDays])
  // Повечето дни класният пуска едни указания за целия ден → формата започва с „Целият ден“ за днес,
  // ако той има поне 2 общи часа днес и още не е публикувал за деня (един път при отваряне — после е по негов избор)
  const autoPicked = useRef(false)
  useEffect(() => {
    if (autoPicked.current || !posts || lesson || !(live || upcoming)) return
    autoPicked.current = true
    const d = days[0]
    if (!d) return
    const mine = myDayLessons(d.lessons, meId, 'class')
    const posted = posts.some(p => !p.hidden_at && p.author_id === meId && p.lesson_date === d.date)
    if (mine.length > 1 && !posted) setLesson(wholeDayKey(d.date, meId))
  }, [posts]) // eslint-disable-line react-hooks/exhaustive-deps
  // линкът за среща: на паралелката (постоянният); иначе — последният ползван в стаята (от който и да е колега)
  const roomMeet = useMemo(() => classMeet || (posts || []).find(p => p.live_url)?.live_url || '', [posts, classMeet])

  const memberById = useMemo(() => Object.fromEntries(members.map(m => [m.id, m])), [members])
  const memberByStudent = useMemo(() => Object.fromEntries(members.map(m => [m.studentId, m])), [members])
  const linkMembers = useMemo(() => members.filter(m => !m.revokedAt), [members])

  const load = useCallback(async () => {
    const COLS = 'id, student_id, author_id, subject, body, link_url, file_path, file_name, material_id, created_at, hidden_at, hidden_by, lesson_date, period, live_url'
    const postsQ = (cols: string) => supabase.from('class_room_posts').select(cols).eq('room_id', room.id).order('created_at', { ascending: false })
    const [ps0, ms, vs] = await Promise.all([
      postsQ(COLS + ', publish_at, topic, batch_id'),
      supabase.from('class_room_messages').select('id, post_id, member_id, from_parent, author_id, kind, body, read_at, created_at').eq('room_id', room.id).order('created_at'),
      supabase.from('class_room_visits').select('member_id, visited_at').eq('room_id', room.id).order('visited_at'),
    ])
    // без SQL файла за плана — без тема и насрочване (всичко останало работи)
    const ps: any = ps0.error ? await postsQ(COLS) : ps0
    setPlanReady(!ps0.error)
    if (ps.error || ms.error) { setErr((ps.error?.message || '').includes('lesson_date') || (ps.error?.message || '').includes('live_url') ? 'Пуснете SQL файла 2026-12-13_ores_v2.sql (часове и „на живо“ в стаите).' : 'Стаите още не са подготвени в базата — пуснете SQL файла 2026-10-17_class_rooms.sql.'); return }
    const P = (ps.data || []) as unknown as Post[]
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
    : linkMembers.filter(m => !m.ifo).map(m => m.id), [memberByStudent, linkMembers])   // ИФО родителите не виждат общото за паралелката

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
        className: room.coud ? label : room.className, from: room.from, to: room.to, reason: room.reason,
        posts: [...posts].filter(isOut).sort((a, b) => shownAt(a).localeCompare(shownAt(b))).map(p => {
          const t = targetsOf(p)
          const seen = seenBy(shownAt(p), t, visits)
          return {
            at: shownAt(p), author: (p.author_id && names[p.author_id]) || '—',
            subject: [p.subject, p.topic ? `тема: ${p.topic}` : '', p.lesson_date ? `${fmt(p.lesson_date)}, ${perLabel(p.period, p.lesson_date)}` : '', p.live_url ? 'на живо' : ''].filter(Boolean).join(' · '),
            target: p.student_id ? (memberByStudent[p.student_id]?.name || 'едно дете') : whole,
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

  async function exportReport() {
    if (!posts) return
    setExporting(true)
    try {
      const end = room.to < today ? room.to : today
      const dates = weekdaysBetween(room.from, end, 80)
      const sofia = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
      const doneBy = (pid: string) => new Set(msgs.filter(m => m.post_id === pid && m.from_parent && m.kind === 'done').map(m => m.member_id))
      // часовете по разписанието за всеки ден от периода и с какво са покрити
      const kids = room.yearId ? await kidsWithForm(supabase, room.yearId, members.filter(m => m.active && !m.revokedAt).map(m => m.studentId)) : []
      const planned = room.yearId && !room.coud ? await plannedCoverage(supabase, { roomKind: 'class', classId: room.classId, yearId: room.yearId, kids, dates, posts: posts.filter(isOut) }) : null
      generateOresReport({
        title: label, from: room.from, to: room.to, dates,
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
        posts: [...posts].filter(p => !p.hidden_at && isOut(p)).sort((a, b) => shownAt(a).localeCompare(shownAt(b))).map(p => {
          const t = targetsOf(p)
          return {
            at: shownAt(p), date: p.lesson_date || sofia(shownAt(p)), lesson: perLabel(p.period, p.lesson_date), subject: p.subject || '',
            author: (p.author_id && names[p.author_id]) || '—', live: !!p.live_url,
            target: p.student_id ? (memberByStudent[p.student_id]?.name || 'едно дете') : whole,
            seen: `${seenBy(shownAt(p), t, visits).length}/${t.length}`, done: `${doneBy(p.id).size}/${t.length}`,
          }
        }),
        lessons: planned?.map(r => ({
          date: r.date, time: r.lesson.time, label: r.lesson.label, subject: r.lesson.subject, teacher: r.lesson.staffName,
          target: r.lesson.studentId ? (memberByStudent[r.lesson.studentId]?.name || 'едно дете') : whole,
          status: r.live ? 'live' as const : r.wholeDay ? 'day' as const : r.covered ? 'post' as const : 'none' as const,
        })),
      })
    } catch { toast('Грешка при отчета', 'error') }
    setExporting(false)
  }

  if (err) return <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-2xl px-4 py-3">{err}</div>

  const unreadTotal = msgs.filter(m => m.from_parent && !m.read_at && isQuestion(m.kind)).length

  const editPost = (b: Post[]) => { setReuse(null); setEditing(b); setLesson(b[0].lesson_date ? (b[0].period == null ? wholeDayKey(b[0].lesson_date, b[0].author_id || meId, b[0].student_id) : `${b[0].lesson_date}|${b[0].period}|${b[0].student_id || ''}|`) : ''); setSheet(true) }
  const reusePost = (p: Post) => { setEditing(null); setReuse(p); setLesson(''); setSheet(true) }
  const reply = async (p: Post, memberId: string, text: string) => {
    const { error } = await supabase.from('class_room_messages').insert({ post_id: p.id, room_id: room.id, member_id: memberId, from_parent: false, author_id: meId, kind: 'text', body: text.slice(0, 500) })
    if (error) { toast('Грешка: ' + error.message, 'error'); return false }
    load(); return true
  }
  const questionsN = new Set(msgs.filter(m => m.from_parent && isQuestion(m.kind)).map(m => `${m.post_id}|${m.member_id}`)).size
  const closedText = room.closedAt ? `затворена ${when(room.closedAt)}` : 'приключила'
  const feedProps = {
    whole, msgs, names, visits, members, memberById, memberByStudent, targetsOf, live, canPost, meId, isManager, roomId: room.id, onChange: load,
    onEdit: editPost, onReuse: reusePost, flash,
  }
  const sheetTitle = editing ? 'Промяна на насрочена публикация' : reuse ? 'Повтори — изберете часа' : 'Нов материал'

  return (
    <div className="space-y-5">
      <Banner title={label} teacher={room.teacher || ''} coud={!!room.coud} from={room.from} to={room.to} reason={room.reason}
        regime={room.regime} live={live} upcoming={upcoming} closedText={closedText} meet={classMeet || null}
        members={members} previewBase={PUBLIC_BASE}
        menu={<>
          <MenuItem icon={exporting ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />} onClick={exportChronology} disabled={exporting}>Хронология (Word)</MenuItem>
          {(posts || []).length > 0 && <MenuItem icon={<FileSpreadsheet size={15} />} onClick={exportReport} disabled={exporting}>Отчет (Excel)</MenuItem>}
          <MenuItem icon={<QrCode size={15} />} onClick={() => { window.location.href = `/rooms/${room.id}/print` }}>Лист с QR кодове</MenuItem>
          {isManager && (live || upcoming) && <>
            <div className="my-1 border-t border-slate-200" />
            {!room.coud && room.regimeReady && <MenuItem icon={<Settings2 size={15} />} onClick={() => setEdit('regime')}>Дневен режим</MenuItem>}
            {!room.coud && classMeet !== null && <MenuItem icon={<Video size={15} />} onClick={() => setEdit('meet')}>{classMeet ? 'Линк за Meet' : 'Добави линк за Meet'}</MenuItem>}
            <MenuItem icon={<CalendarDays size={15} />} onClick={() => setEdit('to')}>Крайна дата</MenuItem>
          </>}
          {isManager && live && <MenuItem icon={<Square size={14} />} danger disabled={busy}
            onClick={async () => await confirmDialog('Да се затвори ли стаята днес? Линковете на родителите спират веднага. Хронологията остава.') && act(() => closeClassRoom(room.id), 'Стаята е затворена')}>Затвори стаята</MenuItem>}
          {isManager && !live && !upcoming && room.closedAt && <MenuItem icon={<RotateCcw size={15} />} disabled={busy}
            onClick={async () => await confirmDialog('Да се отвори ли стаята отново? Линковете ще работят пак.') && act(() => reopenClassRoom(room.id), 'Стаята е отворена отново')}>Отвори отново</MenuItem>}
          {isManager && !(posts || []).length && <MenuItem icon={<Trash2 size={15} />} danger disabled={busy}
            onClick={async () => {
              if (!await confirmDialog('Да се изтрие ли стаята? Само ако е отворена по грешка — в нея няма публикации.')) return
              setBusy(true); const r: any = await deleteEmptyRoom(room.id); setBusy(false)
              if (r?.error) { toast(r.error, 'error'); return }
              toast('Стаята е изтрита'); router.push('/rooms')
            }}>Изтрий (отворена по грешка)</MenuItem>}
        </>} />

      {edit && (
        <Header room={room} busy={busy} classMeet={classMeet} edit={edit} onDone={() => setEdit(null)}
          onRegime={(r: any) => act(() => setRoomRegime(room.id, r), r ? 'Режимът на деня е запазен' : 'Обичайното разписание')}
          onMeet={(url: string) => act(() => setClassMeet(room.classId, url, `/rooms/${room.id}`), url ? 'Линкът за Meet е запазен' : 'Линкът за Meet е махнат')}
          onExtend={(to: string) => act(() => extendClassRoom(room.id, to), 'Крайната дата е променена')} />
      )}

      <div className="flex items-end gap-3">
        <div className="flex-1 min-w-0">
          <Tabs tab={tab} onTab={setTab} items={[
            { k: 'today', label: room.coud ? 'Материали' : 'Днес' },
            ...(canPost ? [{ k: 'plan' as const, label: 'План' }] : []),
            { k: 'questions', label: 'Въпроси', n: unreadTotal || questionsN, alert: unreadTotal > 0 },
            { k: 'people', label: <><span className="sm:hidden">Деца</span><span className="hidden sm:inline">Деца и линкове</span></>, n: linkMembers.length },
          ]} />
        </div>
        {canPost && (
          <button type="button" onClick={() => { setEditing(null); setReuse(null); setSheet(true) }}
            className="shrink-0 mb-1.5 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-violet-600 text-white text-[14px] shadow-sm hover:bg-violet-700 transition-colors">
            <Plus size={16} /> <span className="hidden sm:inline">Материал</span>
          </button>
        )}
      </div>

      {!planReady && <div className="bg-amber-50 border border-amber-300 text-amber-900 text-sm rounded-2xl px-4 py-3">За тема и насрочване пуснете SQL файла 2026-12-15_ores_plan.sql.</div>}

      {tab === 'today' ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px] items-start">
          <div className="min-w-0 space-y-5 order-2 lg:order-1">
            {days.length > 0 && (
              <DayStream days={days} today={today} day={day} onDay={setDay} posts={(posts || []) as any} msgs={msgs} visits={visits} members={members as any}
                meId={meId} canPost={canPost} names={names} targetsOf={targetsOf} coud={!!room.coud}
                onPrepare={pickLesson} onOpenPost={openPost} onEdit={p => editPost(batchOf(p as Post, posts || []))} />
            )}
            <section aria-label="Всички материали">
              <h2 className="text-[13px] text-slate-600 mb-2">{days.length ? 'Всички материали' : 'Материали'}</h2>
              <Feed {...feedProps} posts={posts} />
            </section>
          </div>
          <div className="order-1 lg:order-2 lg:sticky lg:top-4">
            <SideStats days={days} day={day} posts={(posts || []) as any} members={members as any} visits={visits} unread={unreadTotal}
              onQuestions={() => setTab('questions')} meet={classMeet || null} coud={!!room.coud} today={today} />
          </div>
        </div>
      ) : tab === 'plan' ? (
        <>
          <PlanBoard roomId={room.id} from={room.from} to={room.to} today={today} meId={meId} isManager={isManager} coud={!!room.coud}
            posts={posts || []} onPick={pickFromPlan} kidName={sid => memberByStudent[sid]?.name || null} staffName={id => names[id] || ''} />
          <Feed {...feedProps} posts={(posts || []).filter(p => !isOut(p))} scheduledOnly />
        </>
      ) : tab === 'questions' ? (
        <Inbox msgs={msgs} posts={(posts || []) as any} memberById={memberById as any} names={names}
          renderThread={(p, mid, list) => <Thread who={memberById[mid]?.firstName || '—'} msgs={list as Msg[]} names={names} canReply={live && !p.hidden_at} onReply={t => reply(p as Post, mid, t)} />} />
      ) : (
        <Links room={room} members={members} visits={visits} msgs={msgs} canManage={canManage} canLinks={canLinks ?? canManage} live={live || upcoming} missing={missing}
          onStop={async (m) => await confirmDialog(`Да се спре ли линкът на ${m.name}? Родителят няма да може да влиза, докато не го пуснете отново или не дадете нов.`) && act(() => m.link ? setStudentLink(m.studentId, 'stop', `/rooms/${room.id}`) : stopLink(m.id, room.id), 'Линкът е спрян')}
          onResume={async (m) => act(() => setStudentLink(m.studentId, 'resume', `/rooms/${room.id}`), 'Линкът работи отново')}
          onNew={async (m) => await confirmDialog(`Нов линк за ${m.name}? Старият спира да работи навсякъде — изпратете новия на родителя.`) && act(() => m.link ? setStudentLink(m.studentId, 'renew', `/rooms/${room.id}`) : newLink(m.id, room.id), 'Готово — изпратете новия линк')}
          onSync={() => act(() => syncMembers(room.id), 'Новите деца са добавени')} />
      )}

      <Drawer open={sheet && canPost} title={sheetTitle} onClose={closeSheet}>
        <Composer bare isTherapist={!!isTherapist} whole={whole} room={room} roomId={room.id} meId={meId} members={members} subjects={subjects} upcoming={upcoming}
          onDone={() => { load(); setSheet(false) }}
          days={formDays} today={today} lesson={lesson} setLesson={setLesson} roomMeet={roomMeet} planReady={planReady}
          editing={editing} onEditDone={() => setEditing(null)} reuse={reuse} onReuseDone={() => setReuse(null)} planMode={tab === 'plan'} />
      </Drawer>
    </div>
  )
}

// ── Управление (от „⋯“): дневен режим, линк за Meet, крайна дата — панел под шапката ──
function Header({ room, busy, classMeet, edit, onDone, onExtend, onMeet, onRegime }: any) {
  const [reg, setReg] = useState(regimeFromRoom(room.regime))
  const [to, setTo] = useState(room.to)
  const [meetVal, setMeetVal] = useState(classMeet || '')
  const save = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-[13.5px] disabled:opacity-50'
  const cancel = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-[13.5px] text-slate-700 hover:border-slate-500'
  return (
    <div className="bg-white rounded-2xl border border-slate-300 shadow-sm px-5 py-4 space-y-3">
      {edit === 'regime' && <>
        <div className="text-[14px] text-[#0f2240] flex items-center gap-1.5"><Settings2 size={15} className="text-slate-500" /> Дневен режим — часовете, които виждат колегите и родителите</div>
        <RegimeFields value={reg} onChange={setReg} />
        <div className="flex items-center gap-2">
          <button type="button" disabled={busy} onClick={async () => { if (await onRegime(regimeToInput(reg))) onDone() }} className={save} style={{ backgroundColor: '#0f2240' }}><Check size={14} /> Запази</button>
          <button type="button" onClick={onDone} className={cancel}>Отказ</button>
        </div>
      </>}
      {edit === 'meet' && <>
        <div className="text-[14px] text-[#0f2240] flex items-center gap-1.5"><Video size={15} className="text-slate-500" /> Линк за Meet на паралелката</div>
        <input value={meetVal} onChange={e => setMeetVal(e.target.value)} placeholder="https://meet.google.com/…" aria-label="Линк за Meet на паралелката"
          className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-[14px] bg-white hover:border-slate-400 focus:outline-none focus:border-[#0f2240] focus:ring-4 focus:ring-[#0f2240]/10" />
        <div className="flex items-center gap-2">
          <button type="button" disabled={busy || (!!meetVal.trim() && !/^https:\/\//i.test(meetVal.trim()))} onClick={async () => { if (await onMeet(meetVal.trim())) onDone() }} className={save} style={{ backgroundColor: '#0f2240' }}><Check size={14} /> Запази</button>
          <button type="button" onClick={onDone} className={cancel}>Отказ</button>
        </div>
      </>}
      {edit === 'to' && <>
        <div className="text-[14px] text-[#0f2240] flex items-center gap-1.5"><CalendarDays size={15} className="text-slate-500" /> Нова крайна дата</div>
        <div className="flex flex-wrap items-center gap-2">
          <DateInput value={to} onChange={setTo} min={room.from} />
          <button type="button" disabled={busy || !to} onClick={async () => { if (await onExtend(to)) onDone() }} className={save} style={{ backgroundColor: '#0f2240' }}><Check size={14} /> Запази</button>
          <button type="button" onClick={onDone} className={cancel}>Отказ</button>
        </div>
      </>}
    </div>
  )
}

// ── Нова публикация / насрочване / поправка на насрочена ──
// „Покажи на родителя“: веднага · в деня на часа (в началото на деня по режима, иначе 8:30) · друг ден и час.
// Насрочената стои в лилаво; авторът я поправя (тук), мести или трие, докато не е излязла.
type When = 'now' | 'day' | 'custom'
function Composer({ isTherapist, whole, room, roomId, meId, members, subjects, upcoming, onDone, days, today, lesson, setLesson, roomMeet, planReady, editing, onEditDone, reuse, onReuseDone, planMode, bare }: {
  isTherapist: boolean; whole: string; room: Room; roomId: string; meId: string; members: Member[]; subjects: string[]; upcoming: boolean; onDone: () => void
  days: Day[]; today: string; lesson: string; setLesson: (k: string) => void; roomMeet: string; planReady: boolean
  editing: Post[] | null; onEditDone: () => void; reuse: Post | null; onReuseDone: () => void; planMode?: boolean
  bare?: boolean   // в панела отдясно/отдолу — без собствена рамка и заглавие (заглавието е на панела)
}) {
  const supabase = createClient()
  const { toast } = useToast()
  const [target, setTarget] = useState('')            // '' = цялата паралелка, иначе student_id
  // „Само за едно дете“ без избрано дете (терапевтите — по подразбиране; детето се избира)
  const [kidPick, setKidPick] = useState(isTherapist)
  const [subject, setSubject] = useState('')
  const [topic, setTopic] = useState('')
  const [body, setBody] = useState('')
  const [link, setLink] = useState('')
  const [isLive, setIsLive] = useState(false)
  const [meet, setMeet] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [kept, setKept] = useState<Post[]>([])          // при поправка: файловете, които остават
  const [when, setWhen] = useState<When>('now')
  const [cDate, setCDate] = useState(today)
  const [cTime, setCTime] = useState(room.coud ? COUD_PUBLISH_TIME : defaultPublishTime(room.regime))
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // децата; при терапевта — първо неговите (с които има терапия по графика)
  const myKidIds = useMemo(() => new Set(days.flatMap(d => d.lessons).filter(l => l.staffId === meId && l.studentId).map(l => l.studentId as string)), [days, meId])
  const kids = members.filter(m => !m.revokedAt).sort((a, b) => Number(myKidIds.has(b.studentId)) - Number(myKidIds.has(a.studentId)))
  const kidOn = !!target || kidPick
  const allLessons = useMemo(() => days.flatMap(d => d.lessons), [days])
  const L = useMemo(() => findLesson(allLessons, lesson), [lesson, allLessons])
  const K = useMemo(() => parseLessonKey(lesson), [lesson])
  // „Целият ден“ — датата (часът остава празен; публикацията покрива всичките часове на автора в този ден)
  const wholeDate = K && K.period === WHOLE_DAY ? K.date : null
  const wholeN = wholeDate ? (days.find(d => d.date === wholeDate)?.lessons || []).filter(l => l.staffId === meId && !l.studentId).length : 0
  // датата и часът на публикацията — от разписанието или направо от ключа (при поправка на по-далечен час)
  const lessonDate = L?.date || K?.date || null
  const lessonPeriod = L?.period ?? (K && K.period !== WHOLE_DAY ? K.period : null)
  const pubTime = room.coud ? COUD_PUBLISH_TIME : defaultPublishTime(room.regime)   // ЦОУД — от 12:30
  const dayISO = lessonDate ? sofiaToISO(lessonDate, pubTime) : null
  const dayOk = !!dayISO && Date.parse(dayISO) > Date.now()
  const editMode = !!editing

  // избран час → предметът и „за кого“ идват от разписанието; бъдещ час → „в деня на часа“
  useEffect(() => {
    if (!L) return
    if (!editMode) { setSubject(L.kind === 'therapy' ? `Терапия — ${L.staffName}` : L.subject); setTarget(L.studentId || ''); setKidPick(!!L.studentId) }
  }, [L]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (wholeDate && !editMode) { setSubject(''); setTarget(''); setKidPick(false) } }, [wholeDate]) // eslint-disable-line react-hooks/exhaustive-deps
  // по подразбиране: за бъдещ ден — „в деня на часа“; за днес — веднага
  useEffect(() => { if (!editMode) setWhen(planReady && dayOk && !!lessonDate && lessonDate > today ? 'day' : 'now') }, [lesson, planReady]) // eslint-disable-line react-hooks/exhaustive-deps
  // поправка на насрочена: попълва формата
  useEffect(() => {
    if (!editing?.length) return
    const h = editing[0]
    setSubject(h.subject || ''); setTopic(h.topic || ''); setBody(editing.find(p => p.body)?.body || ''); setLink(editing.find(p => p.link_url)?.link_url || '')
    setTarget(h.student_id || ''); setIsLive(!!h.live_url); if (h.live_url) setMeet(h.live_url)
    setKept(editing.filter(p => p.file_path || p.material_id)); setFiles([])
    if (h.publish_at) { const w = isoToSofia(h.publish_at); setCDate(w.date); setCTime(w.time) }
    setWhen(h.publish_at ? 'custom' : 'now')
  }, [editing])
  // „Повтори“: същата подготовка — изберете часа
  useEffect(() => {
    if (!reuse) return
    setSubject(reuse.subject || ''); setTopic(reuse.topic || ''); setBody(reuse.body || ''); setLink(reuse.link_url || ''); setTarget(reuse.student_id || '')
    setFiles([]); setKept([])
  }, [reuse])
  // линкът за срещата: последният ползван в тази стая; иначе — последният на колегата за тази стая / изобщо
  useEffect(() => {
    if (meet) return
    let m = roomMeet
    if (!m) { try { m = localStorage.getItem(`${MEET_KEY}:${roomId}`) || localStorage.getItem(MEET_KEY) || '' } catch {} }
    setMeet(m)
  }, [roomMeet, roomId]) // eslint-disable-line react-hooks/exhaustive-deps

  function reset() {
    setBody(''); setLink(''); setTopic(''); setFiles([]); setKept([]); setIsLive(false)
    if (L || wholeDate || editMode) { setSubject(''); setTarget('') }
    setKidPick(isTherapist)
    setLesson(''); if (fileRef.current) fileRef.current.value = ''
    if (editMode) onEditDone()
    if (reuse) onReuseDone()
  }

  // кога излиза: null = веднага
  function publishAt(): { at: string | null; error?: string } {
    if (!planReady || when === 'now') return { at: null }
    if (when === 'day') return { at: dayOk ? dayISO : null }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cDate) || !/^\d{1,2}:\d{2}$/.test(cTime)) return { at: null, error: 'Изберете ден и час' }
    const iso = sofiaToISO(cDate, cTime)
    if (Date.parse(iso) <= Date.now()) return editMode ? { at: null } : { at: null, error: 'Изберете бъдещ ден и час — или „Веднага“' }
    return { at: iso }
  }

  async function upload(list: File[]) {
    const up: { path: string; name: string }[] = []
    for (const f of list) {
      const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
      const path = `class/${roomId}/${crypto.randomUUID()}.${ext}`
      const r = await supabase.storage.from('online-room').upload(path, f, { contentType: f.type || undefined })
      if (r.error) {
        if (up.length) await supabase.storage.from('online-room').remove(up.map(x => x.path))
        return { error: `Грешка при качване на „${f.name}“: ` + r.error.message }
      }
      up.push({ path, name: f.name })
    }
    return { up }
  }

  async function publish() {
    const url = link.trim()
    const liveUrl = isLive ? meet.trim() : ''
    if (isLive && !/^https:\/\//i.test(liveUrl)) { toast('Поставете линка за срещата (започва с https://)', 'error'); return }
    if (kidOn && !target) { toast('Изберете детето', 'error'); return }
    if (!body.trim() && !url && !files.length && !kept.length && !liveUrl && !topic.trim()) { toast('Напишете тема или указания, добавете линк, файл или линк за среща', 'error'); return }
    if (url && !/^https?:\/\//i.test(url)) { toast('Линкът трябва да започва с http:// или https://', 'error'); return }
    const big = files.find(f => f.size > MAX_MB * 1024 * 1024)
    if (big) { toast(`„${big.name}“ е над ${MAX_MB} MB`, 'error'); return }
    const pa = publishAt()
    if (pa.error) { toast(pa.error, 'error'); return }
    setBusy(true)
    if (liveUrl) { try { localStorage.setItem(MEET_KEY, liveUrl); localStorage.setItem(`${MEET_KEY}:${roomId}`, liveUrl) } catch {} }
    const u = await upload(files)
    if ('error' in u) { setBusy(false); toast(u.error as string, 'error'); return }
    const up = u.up!
    // общите полета; новите (тема, насрочване, партида) — само ако SQL-ът за плана е пуснат
    const common: Record<string, any> = {
      subject: subject.trim() || null, student_id: target || null, lesson_date: lessonDate, period: lessonPeriod,
      ...(planReady ? { topic: topic.trim() || null, publish_at: pa.at } : {}),
    }

    let error: { message: string } | null = null
    if (editMode) {
      // поправка на насрочена партида: първият ред носи указанията; махнатите файлове се трият (родителят не ги е виждал)
      const head = editing![0]
      const batch = head.batch_id || crypto.randomUUID()
      const gone = editing!.filter(p => (p.file_path || p.material_id) && !kept.some(k => k.id === p.id))
      for (const p of editing!) {
        if (gone.some(g => g.id === p.id) && p.id !== head.id) continue
        const patch: Record<string, any> = { ...common, batch_id: batch }
        if (p.id === head.id) Object.assign(patch, { body: body.trim() || null, link_url: url || null, live_url: liveUrl || null })
        if (p.id === head.id && gone.some(g => g.id === head.id)) Object.assign(patch, { file_path: null, file_name: null, material_id: null })
        error = (await supabase.from('class_room_posts').update(patch).eq('id', p.id)).error
        if (error) break
      }
      const del = gone.filter(g => g.id !== head.id)
      if (!error && del.length) error = (await supabase.from('class_room_posts').delete().in('id', del.map(g => g.id))).error
      if (!error) {
        const paths = gone.map(g => g.file_path).filter(Boolean) as string[]
        if (paths.length) await supabase.storage.from('online-room').remove(paths)
        for (let i = up.length - 1; i >= 0 && !error; i--) {
          error = (await supabase.from('class_room_posts').insert({ room_id: roomId, author_id: meId, ...common, batch_id: batch, body: null, link_url: null, file_path: up[i].path, file_name: up[i].name })).error
        }
      }
    } else {
      // първата публикация носи указанията, линка и срещата; всеки следващ файл е отделна публикация точно под нея
      const batch = planReady && up.length > 1 ? crypto.randomUUID() : null
      const rows = (up.length ? up : [null]).map((f, i) => ({
        room_id: roomId, author_id: meId, ...common, ...(batch ? { batch_id: batch } : {}),
        body: i === 0 ? body.trim() || null : null, link_url: i === 0 ? url || null : null,
        file_path: f?.path || null, file_name: f?.name || null, live_url: i === 0 ? liveUrl || null : null,
      }))
      // записват се отзад напред, за да излезе публикацията с указанията най-отгоре (часът го слага базата)
      for (let i = rows.length - 1; i >= 0 && !error; i--) {
        error = (await supabase.from('class_room_posts').insert(rows[i])).error
        if (error) {
          const left = rows.slice(0, i + 1).map(r => r.file_path).filter(Boolean) as string[]
          if (left.length) await supabase.storage.from('online-room').remove(left)
        }
      }
    }
    setBusy(false)
    if (error) {
      const m = error.message
      toast('Грешка: ' + (/publish_at|topic|batch_id/.test(m) ? 'пуснете SQL файла 2026-12-15_ores_plan.sql'
        : /lesson_date|live_url/.test(m) ? 'пуснете SQL файла 2026-12-13_ores_v2.sql'
        : /видяна от родителите/.test(m) ? 'публикацията вече излезе — може само да се скрие' : m), 'error')
      return
    }
    const sched = pa.at && Date.parse(pa.at) > Date.now()
    reset()
    toast(editMode ? (sched ? `Запазено — излиза ${whenText(pa.at!, today)}` : 'Запазено и публикувано')
      : sched ? `Насрочено — родителите ще го видят ${whenText(pa.at!, today)}`
      : liveUrl ? 'Часът на живо е публикуван — родителите ще видят „Влез в часа“'
      : wholeDate ? `Публикувано за целия ден${wholeN ? ` — покрива часовете ви (${wholeN})` : ''}`
      : target ? 'Публикувано — вижда го само родителят на детето' : `Публикувано за ${whole}`)
    onDone()
  }

  async function pickMaterial(m: any) {
    if (kidOn && !target) { toast('Изберете детето', 'error'); return }
    const pa = publishAt()
    if (pa.error) { toast(pa.error, 'error'); return }
    const { error } = await supabase.from('class_room_posts').insert({
      room_id: roomId, student_id: target || null, author_id: meId, subject: subject.trim() || null,
      body: body.trim() || [m.title, m.description].filter(Boolean).join(' — '), link_url: null,
      file_path: null, file_name: m.file_name, material_id: m.id, lesson_date: lessonDate, period: lessonPeriod,
      ...(planReady ? { topic: topic.trim() || null, publish_at: pa.at } : {}),
    })
    if (error) { toast('Грешка: ' + error.message, 'error'); return }
    setBody(''); setTopic(''); setPicker(false); setLesson('')
    toast(pa.at ? `Насрочено — излиза ${whenText(pa.at, today)}` : 'Материалът е публикуван')
    onDone()
  }

  const forKid = kids.find(k => k.studentId === target)
  const pa = planReady ? publishAt() : { at: null }
  const willSchedule = !!pa.at
  const title = editMode ? 'Промяна на насрочена публикация' : reuse ? 'Повтори — изберете часа' : planMode ? 'Подготви' : 'Нова публикация'
  return (
    <div className={bare ? 'bg-white rounded-2xl border border-slate-300' : `bg-white rounded-2xl border shadow-sm ${editMode ? 'border-violet-300' : forKid ? 'border-violet-300' : 'border-slate-300'}`}>
      <div className={`flex flex-wrap items-center gap-2 px-5 pt-3.5 pb-2.5 border-b border-slate-300 ${bare && !upcoming ? 'hidden' : ''}`}>
        {editMode ? <Pencil size={15} className="text-violet-600" /> : reuse ? <Repeat2 size={15} className="text-violet-600" /> : <Send size={15} className="text-sky-600" />}
        <span className="text-[14px] text-[#0f2240]">{title}</span>
        {upcoming && !editMode && <span className="text-[12px] text-violet-700">· стаята още не е започнала — родителите ще виждат от първия ден</span>}
        {(editMode || reuse) && (
          <button type="button" onClick={reset} className="ml-auto inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-800"><X size={13} /> отказ</button>
        )}
      </div>
      <div className="px-5 py-4 space-y-3">
        {/* към кой час */}
        {allLessons.length > 0 && <div className="text-[12.5px] text-slate-700 -mb-1.5">За кой час</div>}
        {allLessons.length > 0 && (
          <LessonSelect id={`lesson-pick-${planMode ? 'plan' : 'posts'}`} days={days} today={today} meId={meId} roomKind="class" value={L ? lessonKey(L) : wholeDate ? lesson : ''} onChange={setLesson}
            kidName={sid => members.find(m => m.studentId === sid)?.name || null} />
        )}
        {!L && K && !wholeDate && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-800 text-[13px]">
            <CalendarDays size={13} /> За {dayLabelShort(K.date, today)}, {perLabel(K.period, K.date)}
            <button type="button" onClick={() => setLesson('')} aria-label="Махни часа" className="text-slate-500 hover:text-slate-900"><X size={13} /></button>
          </div>
        )}
        {!allLessons.length && wholeDate && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-sky-50 text-sky-900 text-[13px]">
            <Sun size={13} /> За {dayLabelShort(wholeDate, today)}
            <button type="button" onClick={() => setLesson('')} aria-label="Махни деня" className="text-sky-700/70 hover:text-sky-900"><X size={13} /></button>
          </div>
        )}
        {wholeDate && allLessons.length > 0 && (
          <p className="flex items-center gap-1.5 text-[12.5px] text-sky-800 -mt-1"><Sun size={13} /> Една публикация за всичките ви часове с паралелката в този ден ({wholeN}). Родителите я виждат най-отгоре.</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {/* за кого: плъзгащ превключвател „Цялата паралелка | Едно дете“ */}
          <div className="flex items-center p-1 bg-slate-50 border border-slate-300 rounded-xl">
            <button type="button" onClick={() => { setTarget(''); setKidPick(false) }} disabled={!!L?.studentId}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] transition-all disabled:opacity-40 ${!kidOn ? 'bg-white text-[#0f2240] shadow-sm ring-1 ring-slate-400' : 'text-slate-500'}`}>
              <Users size={13} /> {whole.charAt(0).toUpperCase() + whole.slice(1)}
            </button>
            <button type="button" onClick={() => { setKidPick(true); if (!target && !isTherapist) setTarget(kids[0]?.studentId || '') }} disabled={!kids.length || (!!L && !L.studentId)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] transition-all disabled:opacity-40 ${kidOn ? 'bg-white text-violet-800 shadow-sm ring-1 ring-violet-200' : 'text-slate-500'}`}>
              <User size={13} /> Само за едно дете
            </button>
          </div>
          {kidOn && (
            <select value={target} onChange={e => setTarget(e.target.value)} disabled={!!L?.studentId} aria-label="Детето"
              className={`px-3 py-1.5 border rounded-xl text-[13px] focus:outline-none ${target ? 'border-violet-200 text-violet-900 bg-violet-50/50' : 'border-amber-300 text-amber-900 bg-amber-50/60'}`}>
              {!target && <option value="">— изберете детето —</option>}
              {kids.map(k => <option key={k.studentId} value={k.studentId}>{k.name}{myKidIds.has(k.studentId) ? ' · при мен' : ''}</option>)}
            </select>
          )}
          <input value={subject} onChange={e => setSubject(e.target.value)} list="class-room-subjects" placeholder="Предмет / дейност"
            className="flex-1 min-w-[180px] px-3 py-1.5 border border-slate-300 rounded-xl text-[13px] hover:border-slate-400 focus:outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
          <datalist id="class-room-subjects">{subjects.map(s => <option key={s} value={s} />)}</datalist>
        </div>
        {planReady && <div className="text-[12.5px] text-slate-700 -mb-1.5">Тема на урока</div>}
        {planReady && (
          <input value={topic} onChange={e => setTopic(e.target.value.slice(0, 160))} placeholder="напр. „Звук и буква Ш“"
            aria-label="Тема на урока"
            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-[15px] text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus:outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
        )}
        <div className="text-[12.5px] text-slate-700 -mb-1.5">{forKid ? `Указания за родителя на ${forKid.firstName}` : 'Указания за родителите'}</div>
        <textarea value={body} onChange={e => setBody(e.target.value)} rows={bare ? 5 : 3}
          placeholder={isLive ? 'Какво да приготвят за часа (по желание)…' : wholeDate ? 'Задачите за деня — по ред, с колко време за всяка…' : forKid ? `Указания само за родителя на ${forKid.firstName}…` : 'Указания за родителите — какво да направят, как, колко време…'}
          className="w-full px-3 py-2 border border-slate-300 rounded-xl text-[14px] text-slate-800 placeholder:text-slate-400 hover:border-slate-400 focus:outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100 resize-y" />
        {/* час на живо — рядко; по подразбиране свито */}
        {isLive ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2.5">
            <div className="flex items-center gap-2 text-[13.5px] text-slate-700">
              <Video size={15} className="text-emerald-700" /> Час на живо
              <span className="text-[12px] text-slate-500">— родителите виждат бутон „Влез в часа“{L ? ` за ${L.time.split('–')[0]}` : wholeDate ? ' през целия ден' : ''}</span>
              <button type="button" onClick={() => setIsLive(false)} aria-label="Без час на живо" className="ml-auto p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white"><X size={14} /></button>
            </div>
            <div className="flex items-center gap-2 mt-2 px-3 py-2 bg-white border border-emerald-200 rounded-xl focus-within:border-emerald-500">
              <PlayCircle size={14} className="text-emerald-600 shrink-0" />
              <input value={meet} onChange={e => setMeet(e.target.value)} placeholder="https://meet.google.com/… (линкът на паралелката)"
                aria-label="Линк за срещата" className="flex-1 min-w-0 text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
            </div>
            {meet && meet === roomMeet && <p className="text-[11.5px] text-emerald-800/80 mt-1.5">Линкът на паралелката.</p>}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-[220px] px-3 py-2 border border-slate-300 rounded-xl focus-within:border-[#0f2240]">
            <Link2 size={14} className="text-slate-400 shrink-0" />
            <input value={link} onChange={e => setLink(e.target.value)} placeholder="Линк (клип, файл в Drive) — по желание"
              className="flex-1 min-w-0 text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
          </div>
          <input ref={fileRef} type="file" multiple className="hidden"
            onChange={e => { const add = Array.from(e.target.files || []); setFiles(cur => [...cur, ...add.filter(a => !cur.some(c => c.name === a.name && c.size === a.size))].slice(0, 10)); e.target.value = '' }} />
          {kept.map(p => (
            <span key={p.id} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-50 border border-violet-200 text-[13px] text-violet-900 max-w-[260px]">
              <Paperclip size={13} /> <span className="truncate">{p.file_name || 'файл'}</span>
              <button type="button" onClick={() => setKept(cur => cur.filter(x => x.id !== p.id))} aria-label="Махни файла" className="text-violet-500 hover:text-violet-900"><X size={13} /></button>
            </span>
          ))}
          {files.map((f, i) => (
            <span key={f.name + f.size} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-[13px] text-slate-700 max-w-[260px]">
              <Paperclip size={13} /> <span className="truncate">{f.name}</span>
              <button type="button" onClick={() => setFiles(cur => cur.filter((_, j) => j !== i))} aria-label="Махни файла" className="text-slate-400 hover:text-slate-700"><X size={13} /></button>
            </span>
          ))}
          <button type="button" onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240]">
            <Paperclip size={14} /> {files.length || kept.length ? 'Още файлове' : 'Файлове'}
          </button>
          {!isLive && (
            <button type="button" onClick={() => setIsLive(true)} title="Рядко — когато часът е по видео (Meet)"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] text-slate-500 hover:text-emerald-800 hover:bg-emerald-50">
              <Video size={14} /> На живо
            </button>
          )}
          {!editMode && (
            <button type="button" onClick={() => setPicker(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 text-[13px] text-emerald-800 hover:bg-emerald-50">
              <Library size={14} /> От библиотеката
            </button>
          )}
        </div>
      </div>
      {/* кога родителят го вижда + бутонът */}
      <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-t border-slate-300 bg-slate-50 rounded-b-2xl">
        {planReady && (
          <>
            <span className="text-[12.5px] text-slate-500">Покажи на родителя</span>
            <div role="radiogroup" aria-label="Кога родителят вижда публикацията" className="inline-flex gap-0.5 p-0.5 rounded-xl bg-white border border-slate-300 text-[12.5px]">
              {([
                ['now', 'Веднага', true],
                ['day', `В деня на часа · ${pubTime.replace(/^0/, '')}`, dayOk],
                ['custom', 'Друг ден и час', true],
              ] as const).filter(([, , ok]) => ok).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={when === v} onClick={() => setWhen(v)}
                  className={`px-3 py-1.5 rounded-[10px] transition-colors ${when === v ? (v === 'now' ? 'bg-slate-800 text-white' : 'bg-violet-600 text-white') : 'text-slate-600 hover:text-slate-900'}`}>{l}</button>
              ))}
            </div>
            {when === 'custom' && (
              <div className="inline-flex items-center gap-1.5">
                <DateInput value={cDate} onChange={setCDate} min={today} />
                <input type="time" value={cTime} onChange={e => setCTime(e.target.value)} aria-label="Час"
                  className="px-2.5 py-1.5 border border-slate-300 rounded-xl text-[13px] bg-white hover:border-slate-400 focus:outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-100" />
              </div>
            )}
          </>
        )}
        <button type="button" onClick={publish} disabled={busy}
          className={`ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm hover:opacity-90 disabled:opacity-50 ${willSchedule ? 'bg-violet-600' : ''}`}
          style={willSchedule ? undefined : { backgroundColor: '#0f2240' }}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : willSchedule ? <Clock size={15} /> : editMode ? <Check size={15} /> : <Send size={15} />}
          {editMode ? (willSchedule ? 'Запази' : 'Запази и публикувай') : willSchedule ? `Насрочи · ${whenText(pa.at!, today)}` : 'Публикувай'}
        </button>
      </div>
      {picker && <LibraryPicker onClose={() => setPicker(false)} onPick={pickMaterial} />}
    </div>
  )
}

const dayLabelShort = (d: string, today: string) => {
  if (d === today) return 'днес'
  const w = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'][new Date(`${d}T12:00:00Z`).getUTCDay()]
  return `${w} ${d.slice(8, 10)}.${d.slice(5, 7)}`
}

// ── Лентата с публикациите ──
function Feed({ whole, posts, msgs, names, visits, members, memberById, memberByStudent, targetsOf, live, canPost, meId, isManager, roomId, onChange, onEdit, onReuse, scheduledOnly, flash }: {
  whole: string; posts: Post[] | null; msgs: Msg[]; names: Record<string, string>; visits: Record<string, string[]>; members: Member[]
  memberById: Record<string, Member>; memberByStudent: Record<string, Member>; targetsOf: (p: Post) => string[]
  live: boolean; canPost: boolean; meId: string; isManager: boolean; roomId: string; onChange: () => void
  onEdit?: (batch: Post[]) => void; onReuse?: (p: Post) => void
  scheduledOnly?: boolean   // в „План“ — само насрочените
  flash?: string | null     // осветената публикация (дошли от „Отвори“ на час)
}) {
  const supabase = createClient()
  const { toast } = useToast()
  const [subj, setSubj] = useState('')
  const [kid, setKid] = useState('')
  const [openSeen, setOpenSeen] = useState<string | null>(null)

  const usedSubjects = useMemo(() => Array.from(new Set((posts || []).map(p => p.subject).filter(Boolean))) as string[], [posts])
  const today = useMemo(() => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' }), [])
  const [openSched, setOpenSched] = useState(true)
  const filtered = (posts || []).filter(p => (!subj || p.subject === subj) && (!kid || !p.student_id || p.student_id === kid))
  // насрочените — отделно, по реда на излизане; излезлите — по времето, в което родителят ги вижда
  const sched = filtered.filter(p => !isOut(p)).sort((a, b) => (a.publish_at || '').localeCompare(b.publish_at || ''))
  const shown = scheduledOnly ? [] : filtered.filter(isOut).sort((a, b) => shownAt(b).localeCompare(shownAt(a)))

  async function removeScheduled(p: Post) {
    const b = batchOf(p, posts || [])
    if (!await confirmDialog(b.length > 1 ? `Да се изтрие ли насрочената публикация (${b.length} части)? Родителите не са я виждали.` : 'Да се изтрие ли насрочената публикация? Родителите не са я виждали.')) return
    const { error } = await supabase.from('class_room_posts').delete().in('id', b.map(x => x.id))
    if (error) { toast(error.message.includes('policy') || error.message.includes('row-level') ? 'Вече е излязла — може само да се скрие' : error.message, 'error'); return }
    const paths = b.map(x => x.file_path).filter(Boolean) as string[]
    if (paths.length) await supabase.storage.from('online-room').remove(paths)
    toast('Насрочената публикация е изтрита')
    onChange()
  }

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
  if (scheduledOnly && !posts.length) return null
  if (!posts.length) return <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center text-sm text-slate-400">Още няма публикации.</div>

  // насрочена публикация — компактен ред: кога излиза, за кой час, тема; поправи / изтрий (само авторът)
  const schedRow = (p: Post) => {
    const forKid = p.student_id ? memberByStudent[p.student_id] : null
    const own = p.author_id === meId
    const head = !p.batch_id || batchOf(p, posts)[0].id === p.id
    if (!head) return null
    const parts = batchOf(p, posts)
    return (
      <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
        <span className="inline-flex items-center gap-1 text-[12.5px] text-violet-800 tabular-nums min-w-[120px]"><Clock size={13} /> {whenText(p.publish_at!, today)}</span>
        <div className="flex-1 min-w-[200px]">
          <div className="text-[13.5px] text-slate-800 truncate">
            {p.topic || p.subject || (p.body || '').split('\n')[0] || p.file_name || 'Публикация'}
          </div>
          <div className="text-[12px] text-slate-500 truncate">
            {[p.lesson_date ? `${fmt(p.lesson_date).slice(0, 5)}, ${perLabel(p.period, p.lesson_date)}` : '', p.topic && p.subject ? p.subject : '',
              forKid ? `само за ${forKid.name}` : '', parts.length > 1 ? `${parts.length - 1} файла` : p.file_name ? '1 файл' : '', !own ? (p.author_id && names[p.author_id]) || '' : ''].filter(Boolean).join(' · ')}
          </div>
        </div>
        {own && canPost && (
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => onEdit?.(parts)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12.5px] text-violet-800 hover:bg-violet-50"><Pencil size={13} /> Промени</button>
            <button type="button" onClick={() => removeScheduled(p)} aria-label="Изтрий насрочената" title="Изтрий — родителите не са я виждали" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50"><Trash2 size={13} /></button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {sched.length > 0 && (
        <section className="bg-white rounded-2xl border border-violet-300" aria-label="Насрочени публикации">
          <button type="button" onClick={() => setOpenSched(o => !o)} aria-expanded={openSched}
            className="w-full flex items-center gap-2 px-4 py-2.5 text-left">
            <Clock size={15} className="text-violet-600" />
            <span className="text-[14px] text-[#0f2240]">Насрочени</span>
            <span className="text-[12px] px-2 py-0.5 rounded-full bg-violet-50 text-violet-800 tabular-nums">{sched.filter(p => !p.batch_id || batchOf(p, posts)[0].id === p.id).length}</span>
            <span className="text-[12px] text-slate-500">— родителите още не ги виждат</span>
            <span className="ml-auto text-[12px] text-slate-400">{openSched ? 'скрий' : 'покажи'}</span>
          </button>
          {openSched && <div className="divide-y divide-slate-200 border-t border-violet-200">{sched.map(schedRow)}</div>}
        </section>
      )}
      {!scheduledOnly && (usedSubjects.length > 1 || members.length > 1) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {usedSubjects.length > 1 && <>
            <button type="button" onClick={() => setSubj('')} className={`px-2.5 py-1 rounded-full text-[12px] border ${!subj ? 'border-[#0f2240] text-[#0f2240] bg-white' : 'border-slate-300 text-slate-600'}`}>Всички предмети</button>
            {usedSubjects.map(s => (
              <button key={s} type="button" onClick={() => setSubj(s === subj ? '' : s)} className={`px-2.5 py-1 rounded-full text-[12px] border ${subj === s ? 'border-sky-300 bg-sky-50 text-sky-800' : 'border-slate-300 text-slate-600 hover:border-slate-300'}`}>{s}</button>
            ))}
          </>}
          <select value={kid} onChange={e => setKid(e.target.value)} className="ml-auto px-3 py-1.5 border border-slate-300 rounded-xl text-[12.5px] text-slate-700 bg-white">
            <option value="">Всички деца</option>
            {members.map(m => <option key={m.studentId} value={m.studentId}>{m.name}</option>)}
          </select>
        </div>
      )}

      {shown.map(p => {
        const t = targetsOf(p)
        const seen = seenBy(shownAt(p), t, visits)
        const seenSet = new Set(seen)
        const th = msgs.filter(m => m.post_id === p.id)
        const byMember: Record<string, Msg[]> = {}
        th.forEach(m => { (byMember[m.member_id] = byMember[m.member_id] || []).push(m) })
        const fresh = th.some(m => m.from_parent && !m.read_at && isQuestion(m.kind))
        const forKid = p.student_id ? memberByStudent[p.student_id] : null
        const doneN = new Set(th.filter(m => m.from_parent && m.kind === 'done').map(m => m.member_id)).size
        const joinedN = new Set(th.filter(m => m.from_parent && m.kind === 'joined').map(m => m.member_id)).size
        const showReuse = canPost && p.author_id === meId && !p.hidden_at && !!onReuse && (!p.batch_id || batchOf(p, posts)[0].id === p.id)
        return (
          <div key={p.id} id={`post-${p.id}`} className={`scroll-mt-24 border rounded-2xl px-5 py-4 transition-shadow duration-500 ${flash === p.id ? 'ring-4 ring-violet-200 border-violet-500' : ''} ${p.hidden_at ? 'bg-slate-50 border-slate-300 opacity-70' : fresh ? 'bg-white border-emerald-400' : forKid ? 'bg-white border-violet-300' : 'bg-white border-slate-300'}`}>
            {/* кой и кога + действията */}
            <div className="flex items-center gap-2.5">
              <Avatar name={(p.author_id && names[p.author_id]) || '—'} size={34} />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] text-slate-900 truncate">{(p.author_id && names[p.author_id]) || '—'}</div>
                <div className="text-[12px] text-slate-500">{when(shownAt(p))}{p.hidden_at ? <span className="text-slate-600"> · скрита {when(p.hidden_at)}{p.hidden_by && names[p.hidden_by] ? ` · ${names[p.hidden_by]}` : ''}</span> : null}</div>
              </div>
              {showReuse && (
                <button type="button" onClick={() => onReuse(p)} title="Нова публикация по този образец — за друг час"
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-600 hover:text-violet-800 hover:border-violet-400">
                  <Repeat2 size={13} /> <span className="hidden sm:inline">повтори</span>
                </button>
              )}
              {canPost && (p.author_id === meId || isManager) && (
                <button type="button" onClick={() => toggleHidden(p)} title={p.hidden_at ? 'Покажи отново на родителите' : 'Скрий от родителите (остава в хронологията)'}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-600 hover:text-slate-900 hover:border-slate-500">
                  {p.hidden_at ? <><Eye size={13} /> <span className="hidden sm:inline">покажи</span></> : <><EyeOff size={13} /> <span className="hidden sm:inline">скрий</span></>}
                </button>
              )}
            </div>
            {/* за кой час, предмет, за кого */}
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-[12px]">
              {p.lesson_date && <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${p.period == null ? 'bg-sky-50 border-sky-300 text-sky-800' : 'bg-slate-50 border-slate-300 text-slate-700'}`}>{p.period == null && <Sun size={11} />}{fmt(p.lesson_date).slice(0, 5)}, {perLabel(p.period, p.lesson_date)}</span>}
              {p.subject && <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-300">{p.subject}</span>}
              {p.live_url && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300"><Video size={11} /> на живо{joinedN ? ` · влезли ${joinedN}` : ''}</span>}
              {forKid
                ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 text-violet-800 border border-violet-300"><User size={11} /> само за {forKid.name}</span>
                : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-slate-300 text-slate-600"><Users size={11} /> {whole}</span>}
            </div>
            {p.topic && <p className="text-[16px] text-[#0f2240] leading-snug mt-1 mb-0.5">{p.topic}</p>}
            {p.body && <p className="text-[14px] text-slate-800 whitespace-pre-line leading-relaxed">{p.body}</p>}
            <div className="flex flex-wrap gap-2 mt-1.5">
              {p.live_url && <a href={p.live_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] text-emerald-700 hover:underline max-w-full"><Video size={13} /> <span className="truncate">{p.live_url}</span></a>}
              {p.link_url && <a href={p.link_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] text-sky-700 hover:underline max-w-full"><ExternalLink size={13} /> <span className="truncate">{p.link_url}</span></a>}
              {(p.file_path || p.material_id) && <button type="button" onClick={() => openFile(p)} className="inline-flex items-center gap-1 text-[13px] text-sky-700 hover:underline"><Paperclip size={13} /> {p.file_name || 'файл'}</button>}
            </div>
            {!p.hidden_at && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 pt-2.5 border-t border-slate-200 text-[12.5px]">
                <button type="button" onClick={() => setOpenSeen(openSeen === p.id ? null : p.id)}
                  className={`inline-flex items-center gap-1 hover:underline ${seen.length && seen.length === t.length ? 'text-emerald-700' : seen.length ? 'text-slate-700' : 'text-slate-500'}`}>
                  <Eye size={13} /> {forKid ? (seen.length ? 'видяно' : 'още не е видяно') : `видели ${seen.length} от ${t.length}`}
                </button>
                <span className={`inline-flex items-center gap-1 ${doneN ? 'text-emerald-700' : 'text-slate-500'}`} title="Родители, отбелязали „Направихме го“"><CircleCheck size={13} /> {forKid ? (doneN ? 'направено' : 'още не е направено') : `направили ${doneN} от ${t.length}`}</span>
              </div>
            )}
            {openSeen === p.id && !forKid && (
              <div className="text-[12.5px] my-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 leading-relaxed">
                <span className="text-emerald-700">Видели: </span>{seen.map(id => memberById[id]?.name).join(', ') || '—'}
                <br /><span className="text-slate-500">Още не: </span>{t.filter(id => !seenSet.has(id)).map(id => memberById[id]?.name).join(', ') || '—'}
              </div>
            )}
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
      {!scheduledOnly && !shown.length && <div className="text-center text-sm text-slate-400 py-6">{sched.length ? 'Още нищо не е излязло — всичко е насрочено.' : 'Няма публикации по този филтър.'}</div>}
    </div>
  )
}

// ── Разговорът с родителя на едно дете под публикацията (вижда го само той) ──
function Thread({ who, msgs, names, canReply, onReply }: { who: string; msgs: Msg[]; names: Record<string, string>; canReply: boolean; onReply: (t: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const hasParent = msgs.some(m => m.from_parent && isQuestion(m.kind))
  return (
    <div className="pl-3 border-l-2 border-slate-300 space-y-1.5">
      <div className="text-[11px] uppercase tracking-widest text-slate-400">Родителят на {who}</div>
      {msgs.map(m => (
        <div key={m.id} className={`text-[13px] px-3 py-2 rounded-xl ${m.from_parent ? (isQuestion(m.kind) ? 'bg-amber-50 border border-amber-300 text-amber-950' : 'bg-emerald-50 border border-emerald-300 text-emerald-950') : 'bg-sky-50 border border-sky-300 text-slate-800'}`}>
          <span className="text-[11.5px] opacity-70">{m.from_parent ? 'Родител' : ((m.author_id && names[m.author_id]) || 'Учител')} · {when(m.created_at)}{m.from_parent && !m.read_at && isQuestion(m.kind) ? ' · ново' : ''}</span>
          <div className="whitespace-pre-line">{[LABEL[m.kind], m.body].filter(Boolean).join(' — ')}</div>
        </div>
      ))}
      {canReply && hasParent && (
        <div className="flex gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-xl hover:border-slate-400 focus-within:border-violet-500 focus-within:ring-4 focus-within:ring-violet-100">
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
function Links({ room, members, visits, msgs, canManage, canLinks, live, missing, onStop, onResume, onNew, onSync }: {
  room: Room; members: Member[]; visits: Record<string, string[]>; msgs: Msg[]; canManage: boolean; canLinks: boolean; live: boolean; missing: number
  onStop: (m: Member) => void; onResume: (m: Member) => void; onNew: (m: Member) => void; onSync: () => void
}) {
  const { toast } = useToast()
  const [copied, setCopied] = useState<string | null>(null)
  // единственият линк на детето (важи за всички стаи); ако SQL-ът още не е пуснат — старият линк на стаята
  const url = (m: Member) => `${PUBLIC_BASE}/room/${m.link || m.token}`
  const stopped = (m: Member) => (m.link ? m.linkRevoked : !!m.revokedAt)
  const viberText = (m: Member) => linkText(m.firstName, url(m), room.to)

  async function copy(m: Member) {
    try { await navigator.clipboard.writeText(url(m)); setCopied(m.id); setTimeout(() => setCopied(null), 2000) }
    catch { toast('Копирайте линка ръчно', 'error') }
  }

  return (
    <div className="space-y-3">
      <div className="bg-sky-50 border border-sky-300 rounded-2xl px-4 py-3 text-[13px] text-slate-700 leading-relaxed">
        Всяко дете има <b className="font-medium">един линк</b> — същият за тази стая, за личната ОРЕС стая и за всяка следваща. Родител, който вече го има, не получава нов.
        Изпращайте го <b className="font-medium">лично</b> (Viber, SMS), не в обща група. Ако линк попадне при чужд човек — „Нов линк“ само за това дете.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/rooms/${room.id}/print`}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240] bg-white">
          <QrCode size={14} /> Лист с QR кодове за печат
        </a>
        {canManage && live && missing > 0 && (
          <button type="button" onClick={onSync} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 text-[13px] text-emerald-800 hover:bg-emerald-50">
            <UserPlus size={14} /> Добави новите деца ({missing})
          </button>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-300 overflow-hidden divide-y divide-slate-200">
        {members.map(m => {
          const v = visits[m.id] || []
          const doneN = new Set(msgs.filter(x => x.member_id === m.id && x.from_parent && x.kind === 'done').map(x => x.post_id)).size
          return (
            <div key={m.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${stopped(m) ? 'opacity-60' : ''}`}>
              <Avatar name={m.name} size={36} />
              <div className="min-w-[180px] flex-1">
                <div className="text-[14.5px] text-slate-900 flex flex-wrap items-center gap-1.5">{m.name}
                  {m.ifo && <span className="text-[11px] px-1.5 py-px rounded-md border border-violet-300 text-violet-800">ИФО</span>}
                  {!m.active && <span className="text-[11px] text-slate-400">неактивно</span>}
                </div>
                <div className="text-[12px] text-slate-500 flex flex-wrap gap-x-3">
                  {m.guardians.length ? m.guardians.map((g, k) => (
                    <span key={k} className="inline-flex items-center gap-1">{g.relation} {g.name}{g.phone && <a href={`tel:${g.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-0.5 text-emerald-800 hover:underline tabular-nums"><Phone size={11} /> {g.phone}</a>}</span>
                  )) : <span className="text-slate-400">няма въведен родител</span>}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[12px] w-full sm:w-auto sm:max-w-[300px]">
                {stopped(m) ? <span className="px-2 py-0.5 rounded-full border border-rose-300 bg-rose-50 text-rose-800">линкът е спрян</span> : <>
                  {m.sentAt !== undefined && <span className={`px-2 py-0.5 rounded-full border ${m.sentAt ? 'border-violet-300 bg-violet-50 text-violet-800' : 'border-amber-300 bg-amber-50 text-amber-800'}`}>{m.sentAt ? 'изпратен' : 'не е изпратен'}</span>}
                  <span className={`px-2 py-0.5 rounded-full border ${v.length ? 'border-sky-300 bg-sky-50 text-sky-800' : 'border-slate-300 text-slate-500'}`} title={v.length ? `последно ${when(v[v.length - 1])}` : ''}>{v.length ? `влизал ${v.length} пъти · ${when(v[v.length - 1])}` : 'не е влизал'}</span>
                  {doneN > 0 && <span className="px-2 py-0.5 rounded-full border border-emerald-300 bg-emerald-50 text-emerald-800">направени {doneN}</span>}
                </>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {!stopped(m) && live && <>
                  <button type="button" onClick={() => copy(m)} title="Копира само линка"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-[12px] text-slate-700 hover:border-[#0f2240]">
                    {copied === m.id ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} {copied === m.id ? 'Копирано' : 'Копирай'}
                  </button>
                  <a href={`viber://forward?text=${encodeURIComponent(viberText(m))}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-violet-200 text-[12px] text-violet-800 hover:bg-violet-50">
                    <Send size={12} /> Viber
                  </a>
                </>}
                {canLinks && live && (stopped(m)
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
