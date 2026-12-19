'use client'

// Таб „Онлайн стая“ в досието.
//  • Детето не е на ОРЕС → обяснение + „Започни ОРЕС“ (за управата).
//  • Активен ОРЕС → ЕДИНСТВЕНИЯТ линк на детето (същият като за стаята на паралелката), нова публикация към час от
//    разписанието на детето (или общ материал), „Час на живо“ с линк за среща, броят на часовете на живо за месеца
//    (при индивидуален ОРЕС — поне 10 на месец), публикациите с „видяно“ / „направихме го“ и въпросите на родителя.
//  • Минали ОРЕС периоди → само преглед. Нищо не се трие — публикация може само да се скрие от родителя.
//  • „По разписание“ — часовете на детето за деня и какво е публикувано; „Целият ден“ покрива всичките часове на учителя.
//  • „Хронология“ → Word, „Отчет“ → Excel за целия период (доказателство за ОРЕС).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createPortal } from 'react-dom'
import { createClient } from '@/lib/supabase/client'
import { Loader2, Send, Link2, Paperclip, Copy, Check, MonitorSmartphone, X, ExternalLink, EyeOff, Eye, FileDown, Play, MessageCircle, CircleCheck, Square, RotateCcw, Library, Search, Trash2, Video, PlayCircle, Sun, FileSpreadsheet } from 'lucide-react'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { generateOresChronology } from '@/lib/docx-ores'
import { isOresActive, todaySofia } from '@/lib/ores'
import { deleteTestOres } from './actions'
import { childProgram, schoolDaysFrom, lessonKey, parseLessonKey, findLesson, WHOLE_DAY, wholeDayKey, type Lesson } from '@/lib/ores-day'
import DayBoard from '@/components/ores/DayBoard'
import LessonSelect from '@/components/ores/LessonSelect'
import DateInput from '@/components/ui/DateInput'
import { generateOresReport } from '@/lib/ores-report'
import { plannedCoverage, weekdaysBetween } from '@/lib/ores-coverage'
import { PERIOD_BY_N } from '@/lib/periods'
import { getStudentLinks, PUBLIC_BASE, viberText } from '@/lib/ores-links'

const MAX_MB = 20
const MEET_KEY = 'ores-meet-link'
const MSG_LABEL: Record<string, string> = { ok: 'Разбрахме', done: 'Направихме го', joined: 'Влязохме в часа на живо', unclear: 'Не разбирам — моля, обяснете', resend: 'Моля, изпратете материала отново', text: '' }
const isQuestion = (k: string) => k === 'unclear' || k === 'resend' || k === 'text'
const perLabel = (n: number | null, date?: string | null) => { if (n == null) return date ? 'целия ден' : ''; const p = PERIOD_BY_N[n]; return p ? (p.afternoon ? p.label : `${p.label} час`) : '' }

export type OresRow = { id: string; from_date: string; to_date: string | null; reason: string | null; room_token?: string | null; room_closed_at?: string | null; to_date_before_close?: string | null }
type Post = { id: string; author_id: string | null; body: string | null; link_url: string | null; file_path: string | null; file_name: string | null; created_at: string; hidden_at: string | null; hidden_by: string | null; material_id: string | null; subject: string | null; lesson_date: string | null; period: number | null; live_url: string | null }
type Msg = { id: string; post_id: string; from_parent: boolean; author_id: string | null; kind: string; body: string | null; read_at: string | null; created_at: string }

const fmt = (d: string) => d.split('-').reverse().join('.')
const when = (d: string) => new Date(d).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function OnlineRoomTab({ studentId, studentName, oresList, meId, isManager, canStart, isAdmin = false }: {
  studentId: string; studentName: string; oresList: OresRow[]; meId: string; isManager: boolean; canStart: boolean; isAdmin?: boolean
}) {
  const today = todaySofia()
  const isActive = (o: OresRow) => isOresActive(o, today)
  const periods = useMemo(() => [...oresList].filter(o => o.room_token).sort((a, b) => b.from_date.localeCompare(a.from_date)), [oresList])
  const active = periods.find(isActive) || null
  const [selId, setSelId] = useState<string | null>(active?.id || periods[0]?.id || null)
  const sel = periods.find(p => p.id === selId) || null

  return (
    <div className="space-y-4">
      {!active && <StartOres studentId={studentId} canStart={canStart} hasPast={periods.length > 0} />}

      {periods.length > 1 && (
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
          {periods.map(p => (
            <button key={p.id} type="button" onClick={() => setSelId(p.id)}
              className={`px-3 py-1.5 rounded-lg text-[13px] transition-all ${p.id === selId ? 'bg-white text-[#0f2240] shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700'}`}>
              {fmt(p.from_date)} – {p.to_date ? fmt(p.to_date) : '…'}{isActive(p) ? ' · сега' : ''}
            </button>
          ))}
        </div>
      )}

      {sel && <Room key={sel.id} studentId={studentId} studentName={studentName} ores={sel} live={isActive(sel)} meId={meId} isManager={isManager} isAdmin={isAdmin} />}
    </div>
  )
}

// ── Детето не е на ОРЕС: обяснение и бутон за започване ──
function StartOres({ studentId, canStart, hasPast }: { studentId: string; canStart: boolean; hasPast: boolean }) {
  const supabase = createClient()
  const router = useRouter()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' }))
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  async function start() {
    if (!from) return
    if (to && to < from) { toast('Крайната дата е преди началната', 'error'); return }
    setBusy(true)
    const { error } = await supabase.from('student_ores').insert({ student_id: studentId, from_date: from, to_date: to || null, reason: reason.trim() || null })
    setBusy(false)
    if (error) { toast('Грешка: ' + error.message, 'error'); return }
    toast('ОРЕС е започнат — стаята е отворена')
    router.refresh()
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <MonitorSmartphone size={18} className="text-slate-400" />
        <div className="flex-1 min-w-[220px]">
          <p className="text-sm text-slate-800">Детето не е на обучение от разстояние (ОРЕС).</p>
          <p className="text-[12.5px] text-slate-500">Щом се започне ОРЕС, тук се отваря онлайн стаята — материали и указания за родителя по личен линк.{hasPast ? ' По-долу са минали периоди.' : ''}</p>
        </div>
        {canStart && !open && (
          <button type="button" onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm hover:opacity-90" style={{ backgroundColor: '#0f2240' }}>
            <Play size={14} /> Започни ОРЕС
          </button>
        )}
        {!canStart && <span className="text-[12px] text-slate-400">ОРЕС се започва от ръководството.</span>}
      </div>
      {open && (
        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-end gap-3">
          <label className="text-[12px] text-slate-500">От<div className="mt-1"><DateInput value={from} onChange={setFrom} /></div></label>
          <label className="text-[12px] text-slate-500">До (по желание)<div className="mt-1"><DateInput value={to} onChange={setTo} min={from} /></div></label>
          <label className="text-[12px] text-slate-500 flex-1 min-w-[200px]">Основание (по желание)<input value={reason} onChange={e => setReason(e.target.value)} placeholder="напр. заявление на родителя, медицински причини" className="block w-full mt-1 px-3 py-2 border border-slate-200 rounded-xl text-sm" /></label>
          <button type="button" onClick={start} disabled={busy || !from || (!!to && to < from)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: '#0f2240' }}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Започни
          </button>
          <button type="button" onClick={() => setOpen(false)} aria-label="Затвори" className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"><X size={16} /></button>
          {to && to < from && <p role="alert" className="basis-full text-[12.5px] text-rose-700">Крайната дата е преди началната.</p>}
        </div>
      )}
    </div>
  )
}

// ── Стаята за един ОРЕС период ──
function Room({ studentId, studentName, ores, live, meId, isManager, isAdmin }: {
  studentId: string; studentName: string; ores: OresRow; live: boolean; meId: string; isManager: boolean; isAdmin: boolean
}) {
  const supabase = createClient()
  const router = useRouter()
  const { toast } = useToast()
  const [closing, setClosing] = useState(false)
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [visits, setVisits] = useState<string[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [body, setBody] = useState('')
  const [link, setLink] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [picker, setPicker] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const [token, setToken] = useState<string | null | undefined>(undefined)   // единственият линк на детето
  const parentUrl = `${PUBLIC_BASE}/room/${token || ores.room_token}`
  const [days, setDays] = useState<{ date: string; lessons: Lesson[] }[]>([])
  const sp = useSearchParams()
  const [lesson, setLesson] = useState(() => (live ? sp.get('l') || '' : ''))
  const [isLive, setIsLive] = useState(false)
  const [meet, setMeet] = useState('')
  const allLessons = useMemo(() => days.flatMap(d => d.lessons), [days])
  const L = useMemo(() => findLesson(allLessons, lesson), [lesson, allLessons])
  const wholeDate = useMemo(() => { const k = parseLessonKey(lesson); return k && k.period === WHOLE_DAY ? k.date : null }, [lesson])
  const wholeN = wholeDate ? (days.find(d => d.date === wholeDate)?.lessons || []).filter(l => l.staffId === meId).length : 0
  const [yearId, setYearId] = useState('')

  // линкът и часовете на детето по разписанието (днес и следващите учебни дни от периода)
  useEffect(() => {
    if (!live) return
    let off = false
    ;(async () => {
      const links = await getStudentLinks(supabase, [studentId])
      if (!off) setToken(links?.[studentId] && !links[studentId].revoked ? links[studentId].token : null)
      const { data: y } = await supabase.from('academic_years').select('id').eq('is_current', true).maybeSingle()
      if (!y?.id) return
      if (!off) setYearId(y.id)
      const t = todaySofia()
      const end = ores.to_date || new Date(Date.parse(`${t}T12:00:00Z`) + 21 * 86400000).toISOString().slice(0, 10)
      const dates = await schoolDaysFrom(supabase, t, end, 3)
      const list = await Promise.all(dates.map(async date => ({ date, lessons: await childProgram(supabase, { studentId, yearId: y.id, date }) })))
      if (!off) setDays(list)
    })()
    return () => { off = true }
  }, [live, studentId, ores.to_date]) // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    const [ps, ms, vs] = await Promise.all([
      supabase.from('online_room_posts').select('id, author_id, body, link_url, file_path, file_name, created_at, hidden_at, hidden_by, material_id, subject, lesson_date, period, live_url')
        .eq('ores_id', ores.id).order('created_at', { ascending: false }),
      supabase.from('online_room_messages').select('id, post_id, from_parent, author_id, kind, body, read_at, created_at').eq('ores_id', ores.id).order('created_at'),
      supabase.from('online_room_visits').select('visited_at').eq('ores_id', ores.id).order('visited_at'),
    ])
    if (ps.error || ms.error) { setErr((ps.error?.message || '').includes('lesson_date') || (ps.error?.message || '').includes('live_url') || (ps.error?.message || '').includes('subject') ? 'Пуснете SQL файла 2026-12-13_ores_v2.sql (часове и „на живо“ в стаите).' : 'Онлайн стаята още не е подготвена в базата — пуснете SQL файловете 2026-10-11_online_room*.sql.'); return }
    setPosts((ps.data || []) as Post[])
    setMsgs((ms.data || []) as Msg[])
    setVisits((vs.data || []).map((v: any) => v.visited_at))
    const ids = Array.from(new Set([...(ps.data || []), ...(ms.data || [])].flatMap((p: any) => [p.author_id, p.hidden_by]).filter(Boolean))) as string[]
    if (ids.length) {
      const { data: st } = await supabase.from('staff_profiles').select('id, first_name, last_name').in('id', ids)
      const n: Record<string, string> = {}
      ;(st || []).forEach((s: any) => { n[s.id] = `${s.first_name} ${s.last_name}` })
      setNames(n)
    }
    // въпросите на родителя — отбелязани като прочетени (за картата на таблото)
    const unread = (ms.data || []).filter((m: any) => m.from_parent && !m.read_at && isQuestion(m.kind)).map((m: any) => m.id)
    if (unread.length) await supabase.from('online_room_messages').update({ read_at: new Date().toISOString() }).in('id', unread)
  }, [ores.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load() }, [load])

  // линкът за среща: последният ползван в тази стая; иначе — последният на колегата
  const roomMeet = useMemo(() => (posts || []).find(p => p.live_url)?.live_url || '', [posts])
  useEffect(() => {
    if (meet) return
    let m = roomMeet
    if (!m) { try { m = localStorage.getItem(`${MEET_KEY}:${ores.id}`) || localStorage.getItem(MEET_KEY) || '' } catch {} }
    setMeet(m)
  }, [roomMeet, ores.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // повечето дни — едни указания за целия ден: формата започва с „Целият ден“, ако колегата има поне 2 часа с детето днес
  const autoPicked = useRef(false)
  useEffect(() => {
    if (autoPicked.current || !posts || !days.length || lesson || !live) return
    autoPicked.current = true
    const d = days[0]
    const mine = d.lessons.filter(l => l.staffId === meId)
    const posted = posts.some(p => !p.hidden_at && p.author_id === meId && p.lesson_date === d.date)
    if (mine.length > 1 && !posted) setLesson(wholeDayKey(d.date, meId))
  }, [posts, days]) // eslint-disable-line react-hooks/exhaustive-deps

  // първото отваряне на линка след публикуването = „видяно от родителя“
  const seenAt = (p: Post) => visits.find(v => v >= p.created_at) || null

  async function copyLink() {
    try { await navigator.clipboard.writeText(parentUrl); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { toast('Копирайте линка ръчно', 'error') }
  }

  async function publish() {
    const url = link.trim()
    const liveUrl = isLive ? meet.trim() : ''
    if (isLive && !/^https:\/\//i.test(liveUrl)) { toast('Поставете линка за срещата (започва с https://)', 'error'); return }
    if (!body.trim() && !url && !files.length && !liveUrl) { toast('Напишете указания, добавете линк, файл или линк за среща', 'error'); return }
    if (liveUrl) { try { localStorage.setItem(MEET_KEY, liveUrl); localStorage.setItem(`${MEET_KEY}:${ores.id}`, liveUrl) } catch {} }
    if (url && !/^https?:\/\//i.test(url)) { toast('Линкът трябва да започва с http:// или https://', 'error'); return }
    const big = files.find(f => f.size > MAX_MB * 1024 * 1024)
    if (big) { toast(`„${big.name}“ е над ${MAX_MB} MB`, 'error'); return }
    setBusy(true)
    // няколко файла наведнъж: качват се всички; при грешка вече качените се махат и нищо не се публикува
    const up: { path: string; name: string }[] = []
    for (const f of files) {
      const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
      const path = `${ores.id}/${crypto.randomUUID()}.${ext}`
      const r = await supabase.storage.from('online-room').upload(path, f, { contentType: f.type || undefined })
      if (r.error) {
        if (up.length) await supabase.storage.from('online-room').remove(up.map(x => x.path))
        setBusy(false); toast(`Грешка при качване на „${f.name}“: ` + r.error.message, 'error'); return
      }
      up.push({ path, name: f.name })
    }
    // първата публикация носи указанията и линка; всеки следващ файл е отделна публикация точно под нея
    const rows = (up.length ? up : [null]).map((u, i) => ({
      ores_id: ores.id, student_id: studentId, author_id: meId,
      body: i === 0 ? body.trim() || null : null, link_url: i === 0 ? url || null : null,
      file_path: u?.path || null, file_name: u?.name || null,
      subject: L ? (L.kind === 'therapy' ? `Терапия — ${L.staffName}` : L.subject) : wholeDate ? 'За целия ден' : null,
      lesson_date: L?.date || wholeDate || null, period: L?.period || null, live_url: i === 0 ? liveUrl || null : null,
    }))
    // записват се отзад напред, за да излезе публикацията с указанията най-отгоре (часът го слага базата)
    let error: { message: string } | null = null
    for (let i = rows.length - 1; i >= 0 && !error; i--) {
      error = (await supabase.from('online_room_posts').insert(rows[i])).error
      if (error) {
        const left = rows.slice(0, i + 1).map(r => r.file_path).filter(Boolean) as string[]
        if (left.length) await supabase.storage.from('online-room').remove(left)
      }
    }
    setBusy(false)
    if (error) { toast('Грешка: ' + (error.message.includes('lesson_date') || error.message.includes('live_url') ? 'пуснете SQL файла 2026-12-13_ores_v2.sql' : error.message), 'error'); return }
    setBody(''); setLink(''); setFiles([]); setIsLive(false); setLesson(''); if (fileRef.current) fileRef.current.value = ''
    toast(liveUrl ? 'Часът на живо е публикуван — родителят ще види „Влез в часа“' : wholeDate ? `Публикувано за целия ден — покрива часовете ви (${wholeN})` : 'Публикувано — родителят ще го види по линка')
    load()
  }

  // материал от библиотеката → публикация (указанията от полето, ако има, иначе описанието на материала)
  async function pickMaterial(m: any) {
    const { error } = await supabase.from('online_room_posts').insert({
      ores_id: ores.id, student_id: studentId, author_id: meId,
      body: body.trim() || [m.title, m.description].filter(Boolean).join(' — '), link_url: null,
      file_path: null, file_name: m.file_name, material_id: m.id,
      subject: L ? (L.kind === 'therapy' ? `Терапия — ${L.staffName}` : L.subject) : wholeDate ? 'За целия ден' : null, lesson_date: L?.date || wholeDate || null, period: L?.period || null,
    })
    if (error) { toast('Грешка: ' + error.message, 'error'); return }
    setBody(''); setPicker(false); setLesson('')
    toast('Материалът е публикуван за родителя')
    load()
  }

  async function toggleHidden(p: Post) {
    const hide = !p.hidden_at
    if (hide && !await confirmDialog('Да се скрие ли от родителя? В хронологията остава.')) return
    const { error } = await supabase.from('online_room_posts')
      .update(hide ? { hidden_at: new Date().toISOString(), hidden_by: meId } : { hidden_at: null, hidden_by: null }).eq('id', p.id)
    if (error) { toast(error.message, 'error'); return }
    load()
  }

  async function reply(postId: string, text: string) {
    const { error } = await supabase.from('online_room_messages').insert({ post_id: postId, ores_id: ores.id, from_parent: false, author_id: meId, kind: 'text', body: text.slice(0, 500) })
    if (error) { toast('Грешка: ' + error.message, 'error'); return false }
    load(); return true
  }

  async function openFile(p: Post) {
    let bucket = 'online-room', path = p.file_path
    if (p.material_id) {   // материал от библиотеката — файлът е в кофата materials
      const { data: m } = await supabase.from('materials').select('file_path').eq('id', p.material_id).maybeSingle()
      if (m?.file_path) { bucket = 'materials'; path = m.file_path }
    }
    if (!path) { toast('Файлът вече не е наличен', 'error'); return }
    const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 120)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  // „Приключи ОРЕС“ — крайна дата днес, линкът спира веднага; „Отвори отново“ връща предишната крайна дата
  async function closeRoom() {
    if (!await confirmDialog('Да се приключи ли ОРЕС днес? Линкът на родителя спира веднага. Хронологията остава.')) return
    setClosing(true)
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
    const { error } = await supabase.from('student_ores').update({
      room_closed_at: new Date().toISOString(), room_closed_by: meId || null,
      to_date_before_close: ores.to_date, to_date: !ores.to_date || ores.to_date > today ? today : ores.to_date,
    }).eq('id', ores.id)
    setClosing(false)
    if (error) { toast('Грешка: ' + error.message, 'error'); return }
    toast('ОРЕС е приключен — стаята е затворена')
    router.refresh()
  }
  async function reopenRoom() {
    if (!await confirmDialog('Да се отвори ли стаята отново? Линкът на родителя ще работи пак.')) return
    setClosing(true)
    const { error } = await supabase.from('student_ores').update({
      room_closed_at: null, room_closed_by: null, to_date: ores.to_date_before_close ?? null, to_date_before_close: null,
    }).eq('id', ores.id)
    setClosing(false)
    if (error) { toast('Грешка: ' + error.message, 'error'); return }
    toast('Стаята е отворена отново')
    router.refresh()
  }

  // само за администратор: тестов ОРЕС се маха изцяло (истинските се приключват, не се трият)
  async function removeTest() {
    const period = `${fmt(ores.from_date)}${ores.to_date ? ` – ${fmt(ores.to_date)}` : ''}`
    if (!await confirmDialog(`Изтриване на ТЕСТОВ ОРЕС на ${studentName} (${period})?\n\nТрият се и всички публикации, въпроси на родителя и файлове в стаята. Не може да се върне.\n\nЗа истински ОРЕС използвайте „Приключи ОРЕС“.`)) return
    setClosing(true)
    const res = await deleteTestOres(ores.id)
    setClosing(false)
    if (res.error) { toast(res.error, 'error'); return }
    toast('Тестовият ОРЕС е изтрит')
    router.refresh()
  }

  async function exportChronology() {
    if (!posts) return
    setExporting(true)
    try {
      await generateOresChronology({
        studentName, from: ores.from_date, to: ores.to_date, reason: ores.reason,
        visits: visits.length,
        posts: [...posts].reverse().map(p => ({
          at: p.created_at, author: (p.author_id && names[p.author_id]) || '—',
          body: [p.lesson_date ? `[${fmt(p.lesson_date)}, ${perLabel(p.period, p.lesson_date)}${p.subject ? `, ${p.subject}` : ''}${p.live_url ? ', на живо' : ''}]` : '', p.body || ''].filter(Boolean).join(' '),
          link: [p.link_url, p.live_url ? `среща: ${p.live_url}` : ''].filter(Boolean).join(' · '), file: p.file_name || '',
          seen: seenAt(p), hidden: p.hidden_at ? `скрита от родителя ${when(p.hidden_at)}${p.hidden_by && names[p.hidden_by] ? ` (${names[p.hidden_by]})` : ''}` : '',
          thread: msgs.filter(m => m.post_id === p.id).map(m => ({
            at: m.created_at, who: m.from_parent ? 'Родител' : ((m.author_id && names[m.author_id]) || 'Учител'),
            text: [MSG_LABEL[m.kind], m.body].filter(Boolean).join(' — '),
          })),
        })),
      })
    } catch { toast('Грешка при генериране', 'error') }
    setExporting(false)
  }

  // Отчет (Excel): участието по дни, часовете по разписание и с какво са покрити, по учител, публикациите
  async function exportReport() {
    if (!posts) return
    setExporting(true)
    try {
      const t = todaySofia()
      const end = ores.to_date && ores.to_date < t ? ores.to_date : t
      const dates = weekdaysBetween(ores.from_date, end, 120)
      const sofia = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
      const byDay: Record<string, { opened: boolean; done: number; joined: number; questions: number }> = {}
      dates.forEach(x => { byDay[x] = { opened: false, done: 0, joined: 0, questions: 0 } })
      visits.forEach(v => { const x = byDay[sofia(v)]; if (x) x.opened = true })
      msgs.filter(m => m.from_parent).forEach(m => {
        const x = byDay[sofia(m.created_at)]; if (!x) return
        if (m.kind === 'done') x.done++; else if (m.kind === 'joined') x.joined++; else if (isQuestion(m.kind)) x.questions++
      })
      const planned = yearId ? await plannedCoverage(supabase, { roomKind: 'ores', studentId, yearId, dates, posts }) : null
      generateOresReport({
        title: studentName, from: ores.from_date, to: ores.to_date || end, dates,
        kids: [{ name: studentName, byDay }],
        posts: [...posts].filter(p => !p.hidden_at).reverse().map(p => ({
          at: p.created_at, date: p.lesson_date || sofia(p.created_at), lesson: perLabel(p.period, p.lesson_date), subject: p.subject || '',
          author: (p.author_id && names[p.author_id]) || '—', live: !!p.live_url, target: studentName,
          seen: seenAt(p) ? '1/1' : '0/1', done: msgs.some(m => m.post_id === p.id && m.from_parent && m.kind === 'done') ? '1/1' : '0/1',
        })),
        lessons: planned?.map(r => ({
          date: r.date, time: r.lesson.time, label: r.lesson.label, subject: r.lesson.subject, teacher: r.lesson.staffName, target: studentName,
          status: r.live ? 'live' as const : r.wholeDay ? 'day' as const : r.covered ? 'post' as const : 'none' as const,
        })),
      })
    } catch { toast('Грешка при отчета', 'error') }
    setExporting(false)
  }

  if (err) return <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-2xl px-4 py-3">{err}</div>

  return (
    <div className="space-y-4">
      {/* Периодът, линкът за родителя и хронологията */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-5 py-4">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <MonitorSmartphone size={16} className={live ? 'text-sky-600' : 'text-slate-400'} />
          <span className="text-sm text-slate-800">ОРЕС от {fmt(ores.from_date)}{ores.to_date ? ` до ${fmt(ores.to_date)}` : ''}</span>
          {live ? <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">стаята е отворена</span>
                : <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">{ores.room_closed_at ? `приключен на ${when(ores.room_closed_at)}` : 'приключил'} — само преглед</span>}
          <span className="text-[12px] text-slate-500">· родителят е отварял линка {visits.length} пъти</span>
          <button type="button" onClick={exportChronology} disabled={exporting || !posts}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240] disabled:opacity-50">
            {exporting ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />} Хронология
          </button>
          {(posts || []).length > 0 && (
            <button type="button" onClick={exportReport} disabled={exporting} title="Excel: участие по дни, часовете по разписание и с какво са покрити, по учител"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240] disabled:opacity-50">
              <FileSpreadsheet size={13} /> Отчет
            </button>
          )}
          {isManager && live && (
            <button type="button" onClick={closeRoom} disabled={closing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 text-[13px] text-rose-700 hover:bg-rose-50 disabled:opacity-50">
              {closing ? <Loader2 size={13} className="animate-spin" /> : <Square size={12} />} Приключи ОРЕС
            </button>
          )}
          {isManager && !live && ores.room_closed_at && (
            <button type="button" onClick={reopenRoom} disabled={closing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240] disabled:opacity-50">
              {closing ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Отвори отново
            </button>
          )}
          {isAdmin && (
            <button type="button" onClick={removeTest} disabled={closing} title="Само за тестови записи — изтрива ОРЕС и цялата стая"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] text-slate-400 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-50">
              <Trash2 size={13} /> Изтрий като тестов
            </button>
          )}
        </div>
        {live && <>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-0 truncate text-[13px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-700">{parentUrl}</code>
            <button type="button" onClick={copyLink}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-[13px] text-slate-700 hover:border-[#0f2240]">
              {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />} {copied ? 'Копирано' : 'Копирай'}
            </button>
          </div>
          <p className="text-[11.5px] text-slate-400 mt-2">Това е единственият линк на детето — същият и за стаята на паралелката. „Копирай“ взима готово съобщение за Viber. Спира да работи, когато ОРЕС приключи.</p>
          {(() => {
            // часовете на живо за текущия месец (уникални ден + час) — при индивидуален ОРЕС поне 10 на месец
            const month = todaySofia().slice(0, 7)
            const n = new Set((posts || []).filter(p => !p.hidden_at && p.live_url && (p.lesson_date || p.created_at).slice(0, 7) === month).map(p => `${p.lesson_date || p.created_at.slice(0, 10)}|${p.period || p.id}`)).size
            return (
              <div className="mt-3 flex items-center gap-3">
                <Video size={15} className={n >= 10 ? 'text-emerald-600' : 'text-slate-400'} />
                <span className="text-[13px] text-slate-700">Часове на живо този месец: <b className="font-medium tabular-nums">{n}</b> от поне 10</span>
                <span className="flex-1 max-w-[180px] h-1.5 rounded-full bg-slate-100 overflow-hidden"><span className={`block h-full ${n >= 10 ? 'bg-emerald-500' : 'bg-sky-400'}`} style={{ width: `${Math.min(100, n * 10)}%` }} /></span>
              </div>
            )
          })()}
        </>}
      </div>

      {live && days.length > 0 && (
        <DayBoard days={days} today={todaySofia()} posts={posts || []} meId={meId} roomKind="ores"
          staffName={id => names[id] || ''}
          onPick={k => { setLesson(k); setTimeout(() => composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }}
          stats={list => {
            const ids = new Set(list.map(p => p.id))
            const has = (k: string) => msgs.some(m => m.from_parent && m.kind === k && ids.has(m.post_id)) ? 1 : 0
            return { done: has('done'), joined: has('joined'), of: 1 }
          }} />
      )}

      {/* Нова публикация — само докато стаята е отворена */}
      {live && (
        <div ref={composerRef} className="scroll-mt-4 bg-white rounded-2xl border border-slate-200 shadow-sm px-5 py-4 space-y-3">
          {allLessons.length > 0 && (
            <LessonSelect id="ores-lesson" days={days} today={todaySofia()} meId={meId} roomKind="ores" value={L ? lessonKey(L) : wholeDate ? lesson : ''} onChange={setLesson} />
          )}
          {wholeDate && <p className="flex items-center gap-1.5 text-[12.5px] text-sky-800 -mt-1"><Sun size={13} /> Една публикация за всичките ви часове с детето в този ден ({wholeN}).</p>}
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={3} placeholder={isLive ? 'Какво да приготвят за часа (по желание)…' : 'Указания за родителя — какво да направят днес, как, колко време…'}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#0f2240] resize-y" />
          {isLive && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2.5">
              <div className="flex items-center gap-2 text-[13.5px] text-slate-700">
                <Video size={15} className="text-emerald-700" /> Час на живо
                <span className="text-[12px] text-slate-500">— родителят вижда бутон „Влез в часа“{L ? ` за ${L.time.split('–')[0]}` : wholeDate ? ' през целия ден' : ''}</span>
                <button type="button" onClick={() => setIsLive(false)} aria-label="Без час на живо" className="ml-auto p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white"><X size={14} /></button>
              </div>
              <div className="flex items-center gap-2 mt-2 px-3 py-2 bg-white border border-emerald-200 rounded-xl focus-within:border-emerald-500">
                <PlayCircle size={14} className="text-emerald-600 shrink-0" />
                <input value={meet} onChange={e => setMeet(e.target.value)} placeholder="https://meet.google.com/…" aria-label="Линк за срещата"
                  className="flex-1 min-w-0 text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
              </div>
            </div>
          )}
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
            {!isLive && (
              <button type="button" onClick={() => setIsLive(true)} title="Рядко — когато часът е по видео (Meet)"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] text-slate-500 hover:text-emerald-800 hover:bg-emerald-50">
                <Video size={14} /> На живо
              </button>
            )}
            <button type="button" onClick={() => setPicker(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 text-[13px] text-emerald-800 hover:bg-emerald-50">
              <Library size={14} /> От библиотеката
            </button>
            <button type="button" onClick={publish} disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: '#0f2240' }}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Публикувай
            </button>
          </div>
        </div>
      )}

      {picker && <LibraryPicker onClose={() => setPicker(false)} onPick={pickMaterial} />}

      {/* Публикациите — най-новите горе */}
      {posts === null ? (
        <div className="flex justify-center py-8 text-slate-400"><Loader2 className="animate-spin" size={20} /></div>
      ) : posts.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center text-sm text-slate-400">Още няма публикации.</div>
      ) : (
        <div className="space-y-2">
          {posts.map(p => {
            const seen = seenAt(p)
            const th = msgs.filter(m => m.post_id === p.id)
            const fresh = th.some(m => m.from_parent && !m.read_at && isQuestion(m.kind))
            const doneP = th.some(m => m.from_parent && m.kind === 'done')
            const joinedP = th.some(m => m.from_parent && m.kind === 'joined')
            return (
              <div key={p.id} className={`border rounded-2xl px-5 py-3.5 shadow-[0_1px_4px_rgba(15,34,64,0.06)] ${p.hidden_at ? 'bg-slate-50 border-slate-200 opacity-70' : fresh ? 'bg-white border-amber-300' : 'bg-white border-slate-200'}`}>
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-500 mb-1">
                  <span>{when(p.created_at)}</span>
                  <span className="text-slate-300">·</span>
                  <span>{(p.author_id && names[p.author_id]) || '—'}</span>
                  {p.lesson_date && <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full ${p.period == null ? 'bg-sky-50 text-sky-800' : 'bg-slate-100 text-slate-700'}`}>{p.period == null && <Sun size={11} />}{fmt(p.lesson_date).slice(0, 5)}, {perLabel(p.period, p.lesson_date)}</span>}
                  {p.subject && <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-100">{p.subject}</span>}
                  {p.live_url && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-100"><Video size={11} /> на живо{joinedP ? ' · влязоха' : ''}</span>}
                  {doneP && <span className="text-emerald-700">✓ направиха го</span>}
                  {p.hidden_at
                    ? <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">скрита от родителя {when(p.hidden_at)}{p.hidden_by && names[p.hidden_by] ? ` · ${names[p.hidden_by]}` : ''}</span>
                    : seen ? <span className="inline-flex items-center gap-1 text-emerald-700"><CircleCheck size={12} /> видяно {when(seen)}</span>
                    : <span className="text-slate-400">още не е видяно</span>}
                  {live && (p.author_id === meId || isManager) && (
                    <button type="button" onClick={() => toggleHidden(p)} title={p.hidden_at ? 'Покажи отново на родителя' : 'Скрий от родителя (остава в хронологията)'}
                      className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                      {p.hidden_at ? <><Eye size={13} /> покажи</> : <><EyeOff size={13} /> скрий</>}
                    </button>
                  )}
                </div>
                {p.body && <p className="text-[14px] text-slate-800 whitespace-pre-line leading-relaxed">{p.body}</p>}
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {p.live_url && <a href={p.live_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] text-emerald-700 hover:underline max-w-full"><Video size={13} /> <span className="truncate">{p.live_url}</span></a>}
                  {p.link_url && <a href={p.link_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] text-sky-700 hover:underline max-w-full"><ExternalLink size={13} /> <span className="truncate">{p.link_url}</span></a>}
                  {(p.file_path || p.material_id) && <button type="button" onClick={() => openFile(p)} className="inline-flex items-center gap-1 text-[13px] text-sky-700 hover:underline"><Paperclip size={13} /> {p.file_name || 'файл'}</button>}
                </div>
                <Thread msgs={th.filter(m => m.kind !== 'done' && m.kind !== 'joined')} names={names} canReply={live && !p.hidden_at} onReply={t => reply(p.id, t)} />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── „От библиотеката“: само материали от източници, разрешени за родители и неизтекли ──
export function LibraryPicker({ onPick, onClose }: { onPick: (m: any) => Promise<void>; onClose: () => void }) {
  const supabase = createClient()
  const [list, setList] = useState<any[] | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    (async () => {
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
      const { data } = await supabase.from('materials').select('id, title, description, file_name, source:material_sources(allow_parents, valid_until)').order('title')
      setList((data || []).filter((m: any) => m.source?.allow_parents && (!m.source.valid_until || m.source.valid_until >= today)))
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = (list || []).filter(m => !q || `${m.title} ${m.description || ''}`.toLowerCase().includes(q.toLowerCase()))
  // Esc затваря
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  // Прозорецът отива направо в <body> — над панела за публикуване, на целия екран (иначе остава смачкан вътре в панела)
  if (typeof document === 'undefined') return null
  return createPortal(
    <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm overflow-y-auto fade-in" onClick={onClose} role="dialog" aria-modal="true" aria-label="Добави от библиотеката">
      <div className="max-w-xl mx-auto mt-0 md:my-12 bg-white md:rounded-3xl border border-slate-300 shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-6 py-3.5 border-b border-slate-300">
          <Library size={17} className="text-emerald-700" />
          <h2 className="text-base font-medium text-[#0f2240] flex-1">Добави от библиотеката</h2>
          <button type="button" onClick={onClose} aria-label="Затвори" className="p-2 rounded-xl border border-slate-300 text-slate-600 hover:text-slate-900 hover:bg-slate-50"><X size={17} /></button>
        </div>
        <div className="px-6 py-4 space-y-3">
          <div className="flex items-center gap-2 px-3 py-2.5 bg-white border border-slate-300 rounded-xl hover:border-slate-400 focus-within:border-emerald-600 focus-within:ring-4 focus-within:ring-emerald-100">
            <Search size={15} className="text-slate-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Търси материал…" autoFocus className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
          </div>
          {list === null ? <div className="flex justify-center py-6 text-slate-400"><Loader2 className="animate-spin" size={18} /></div>
            : shown.length === 0 ? <p className="text-[13px] text-slate-400 py-4 text-center">Няма материали, които може да се дават на родители.</p>
            : <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-200 border border-slate-300 rounded-xl">
                {shown.map(m => (
                  <button key={m.id} type="button" disabled={!!busy} onClick={async () => { setBusy(m.id); await onPick(m); setBusy(null) }}
                    className="w-full text-left px-4 py-3 hover:bg-emerald-50/60 disabled:opacity-50 flex items-center gap-2">
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] text-slate-800 truncate">{m.title}</span>
                      {m.description && <span className="block text-[12px] text-slate-500 truncate">{m.description}</span>}
                    </span>
                    {busy === m.id && <Loader2 size={14} className="animate-spin text-slate-400" />}
                  </button>
                ))}
              </div>}
          <p className="text-[12px] text-slate-500">Показват се само материалите, които може да се дават на родители.</p>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ── Нишката под публикацията: въпросите на родителя и отговорите ──
function Thread({ msgs, names, canReply, onReply }: { msgs: Msg[]; names: Record<string, string>; canReply: boolean; onReply: (t: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const hasParent = msgs.some(m => m.from_parent && isQuestion(m.kind))
  if (!msgs.length && !canReply) return null
  return (
    <div className="mt-2.5 space-y-1.5">
      {msgs.map(m => (
        <div key={m.id} className={`text-[13px] px-3 py-2 rounded-xl ${m.from_parent ? (isQuestion(m.kind) ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900') : 'bg-sky-50 text-slate-800'}`}>
          <span className="text-[11.5px] opacity-70">{m.from_parent ? 'Родител' : ((m.author_id && names[m.author_id]) || 'Учител')} · {when(m.created_at)}{m.from_parent && !m.read_at && isQuestion(m.kind) ? ' · ново' : ''}</span>
          <div className="whitespace-pre-line">{[MSG_LABEL[m.kind], m.body].filter(Boolean).join(' — ')}</div>
        </div>
      ))}
      {canReply && hasParent && (
        <div className="flex gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0 px-3 py-1.5 border border-slate-200 rounded-xl focus-within:border-[#0f2240]">
            <MessageCircle size={13} className="text-slate-400 shrink-0" />
            <input value={text} onChange={e => setText(e.target.value.slice(0, 500))} placeholder="Отговор към родителя…"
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
