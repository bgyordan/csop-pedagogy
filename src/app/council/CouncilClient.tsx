'use client'
import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import {
  Upload, Download, Trash2, Loader2, Plus, X, Archive, ArchiveRestore, Pencil, Check, ChevronDown, Eye, Search,
  FileArchive, MapPin, Clock, Landmark, CalendarPlus,
} from 'lucide-react'
import { notify, confirmDialog } from '@/components/ui/Toast'
import { smartMatch } from '@/lib/search'
import { BODY_LABEL, BODY_TONE, STATUS_LABEL, type Body, type MeetingStatus } from '@/lib/meetings'
import DateInput from '@/components/ui/DateInput'

// ── типове ─────────────────────────────────────────────────────────────────────
export type CFile = { id: string; name: string; description: string | null; path: string; size: number | null; mime: string; createdAt: string }
export type LinkedMeeting = { id: string; body: Body; no: number | null; extraordinary: boolean; status: MeetingStatus; place: string | null; agenda: { title: string; who: string | null }[] }
export type Group = { id: string; title: string; eventDate: string | null; eventTime: string | null; isArchived: boolean; createdAt: string; meeting: LinkedMeeting | null; files: CFile[] }
export type PlannedMeeting = { id: string; body: Body; no: number | null; extraordinary: boolean; title: string | null; date: string; time: string | null }

// ── вид на заседанието ─────────────────────────────────────────────────────────
type Kind = Body | 'other'
const KINDS: Kind[] = ['ps', 'os', 'ke', 'other']
const KIND_LABEL: Record<Kind, string> = { ...BODY_LABEL, other: 'Друго' }
const KIND_TONE: Record<Kind, { bg: string; fg: string; ring: string; soft: string }> = {
  ...BODY_TONE, other: { bg: '#eef1f5', fg: '#475569', ring: '#dbe1e8', soft: '#f8fafc' },
}
function kindOf(g: Group): Kind {
  if (g.meeting) return g.meeting.body
  const t = g.title.toLowerCase()
  if (/педагогическ|(^|\s)пс(\s|$)/.test(t)) return 'ps'
  if (/общо събрание|(^|\s)ос(\s|$)/.test(t)) return 'os'
  if (/координ|(^|\s)ке(\s|$)/.test(t)) return 'ke'
  return 'other'
}
// насрочените заседания още нямат номер (дава се при провеждането)
const meetingName = (m: { no: number | null; extraordinary: boolean }) =>
  m.no ? `${m.extraordinary ? 'Извънредно заседание' : 'Заседание'} № ${m.no}` : (m.extraordinary ? 'Извънредно заседание' : 'Редовно заседание')
const meetingLink = (m: { no: number | null }) => (m.no ? `Заседание № ${m.no}` : 'Към заседанието')

// ── дати ───────────────────────────────────────────────────────────────────────
const WD = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота']
const WD_SHORT = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const MON = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември']
const MON_SHORT = ['яну', 'фев', 'мар', 'апр', 'май', 'юни', 'юли', 'авг', 'сеп', 'окт', 'ное', 'дек']
const dObj = (iso: string) => new Date(`${iso}T12:00:00`)
const fmtDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')
const longDate = (iso: string) => { const d = dObj(iso); return `${WD[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}` }
const daysUntil = (iso: string, today: string) => Math.round((dObj(iso).getTime() - dObj(today).getTime()) / 86400000)
function untilText(iso: string | null, today: string) {
  if (!iso) return null
  const d = daysUntil(iso, today)
  if (d < 0) return null
  if (d === 0) return 'днес'
  if (d === 1) return 'утре'
  if (d < 7) return `след ${d} дни`
  if (d < 14) return 'следващата седмица'
  return `след ${Math.round(d / 7)} седмици`
}
// учебна година по датата (от 1 септември)
const schoolYearOf = (iso: string) => { const d = dObj(iso); const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1; return `${y}/${String(y + 1).slice(2)}` }

// ── файлове ────────────────────────────────────────────────────────────────────
const BUCKET = 'council-materials'
function fmtSize(b: number | null) { if (!b) return ''; if (b < 1024) return `${b} B`; if (b < 1048576) return `${Math.round(b / 1024)} KB`; return `${(b / 1048576).toFixed(1)} MB` }
function suggestDesc(filename: string): string {
  const n = filename.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return n.charAt(0).toUpperCase() + n.slice(1)
}
function fileKind(f: CFile): { label: string; bg: string; fg: string; preview: boolean } {
  const ext = (f.name.split('.').pop() || '').toLowerCase()
  if (ext === 'pdf' || f.mime === 'application/pdf') return { label: 'PDF', bg: '#fdecec', fg: '#b42318', preview: true }
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return { label: 'DOC', bg: '#e8f0fd', fg: '#1d4ed8', preview: false }
  if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) return { label: 'XLS', bg: '#e7f6ec', fg: '#15803d', preview: false }
  if (['ppt', 'pptx', 'odp'].includes(ext)) return { label: 'PPT', bg: '#fdf0e6', fg: '#c2410c', preview: false }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return { label: 'IMG', bg: '#f1ecfb', fg: '#6d28d9', preview: true }
  return { label: ext.toUpperCase().slice(0, 4) || 'FILE', bg: '#eef1f5', fg: '#475569', preview: false }
}
const docWord = (n: number) => (n === 1 ? 'документ' : 'документа')

// подчертава търсения текст (обикновено съвпадение; латиница/фонетична само филтрира)
function Hi({ text, q }: { text: string; q: string }) {
  const s = q.trim()
  if (!s) return <>{text}</>
  const i = text.toLowerCase().indexOf(s.toLowerCase())
  if (i < 0) return <>{text}</>
  return <>{text.slice(0, i)}<mark className="bg-amber-100 text-inherit rounded px-0.5">{text.slice(i, i + s.length)}</mark>{text.slice(i + s.length)}</>
}

type Tab = 'upcoming' | 'past' | 'archive'

export default function CouncilClient({ groups: initial, canManage, meId, timeOn, today, planned: initialPlanned }: {
  groups: Group[]; canManage: boolean; meId: string; timeOn: boolean; today: string; planned: PlannedMeeting[]
}) {
  const supabase = createClient()
  const [groups, setGroups] = useState<Group[]>(initial)
  const [planned, setPlanned] = useState<PlannedMeeting[]>(initialPlanned)

  // ── подредба ──
  const isUpcoming = (g: Group) => !g.isArchived && (!g.eventDate || g.eventDate >= today)
  const tabOf = (g: Group): Tab => (g.isArchived ? 'archive' : isUpcoming(g) ? 'upcoming' : 'past')
  const upcomingSorted = useMemo(() => groups.filter(isUpcoming)
    .sort((a, b) => (a.eventDate || '9999').localeCompare(b.eventDate || '9999') || a.createdAt.localeCompare(b.createdAt)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [groups, today])
  const hero = upcomingSorted.find(g => g.eventDate) || upcomingSorted[0] || null

  const [tab, setTab] = useState<Tab>(upcomingSorted.length > 1 || !hero ? 'upcoming' : 'past')
  const [q, setQ] = useState('')
  const [kindF, setKindF] = useState<Kind | 'all'>('all')
  const years = useMemo(() => Array.from(new Set(groups.filter(g => g.eventDate).map(g => schoolYearOf(g.eventDate!)))).sort().reverse(), [groups])
  const [yearF, setYearF] = useState<string>('all')
  const [openIds, setOpenIds] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpenIds(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const searching = q.trim().length > 0
  const fileHit = (f: CFile) => smartMatch(`${f.description || ''} ${f.name}`, q.trim())
  const setHit = (g: Group) => smartMatch(`${g.title} ${KIND_LABEL[kindOf(g)]}`, q.trim()) || g.files.some(fileHit) || (g.meeting?.agenda || []).some(a => smartMatch(a.title, q.trim()))

  const inTab = groups.filter(g => tabOf(g) === tab)
  const kindCount = (k: Kind) => (searching ? groups : inTab).filter(g => kindOf(g) === k).length
  const visible = (searching ? groups.filter(setHit) : inTab.filter(g => g.id !== hero?.id || tab !== 'upcoming'))
    .filter(g => kindF === 'all' || kindOf(g) === kindF)
    .filter(g => searching || tab === 'upcoming' || yearF === 'all' || (g.eventDate && schoolYearOf(g.eventDate) === yearF))
    .sort((a, b) => tab === 'upcoming' && !searching
      ? (a.eventDate || '9999').localeCompare(b.eventDate || '9999')
      : (b.eventDate || '').localeCompare(a.eventDate || ''))

  // по месеци — като календар
  const byMonth: { key: string; label: string; list: Group[] }[] = []
  visible.forEach(g => {
    const key = g.eventDate ? g.eventDate.slice(0, 7) : 'none'
    const label = g.eventDate ? `${MON[dObj(g.eventDate).getMonth()]} ${g.eventDate.slice(0, 4)}` : 'Без дата'
    const last = byMonth[byMonth.length - 1]
    if (last && last.key === key) last.list.push(g); else byMonth.push({ key, label, list: [g] })
  })
  const counts = { upcoming: groups.filter(g => tabOf(g) === 'upcoming').length, past: groups.filter(g => tabOf(g) === 'past').length, archive: groups.filter(g => tabOf(g) === 'archive').length }

  // ── нов комплект ──
  const [showNew, setShowNew] = useState(false)
  const [linkTo, setLinkTo] = useState<string | null>(null)      // id на насрочено заседание или null = друго
  const [nKind, setNKind] = useState<Kind>('ps')
  const [nTitle, setNTitle] = useState(KIND_LABEL.ps)
  const [nDate, setNDate] = useState('')
  const [nTime, setNTime] = useState('')
  const [savingSet, setSavingSet] = useState(false)
  function openNew() {
    setShowNew(true); setLinkTo(planned[0]?.id ?? null)
    setNKind('ps'); setNTitle(KIND_LABEL.ps); setNDate(''); setNTime('')
  }
  function pickKind(k: Kind) {
    setNKind(k)
    setNTitle(t => (!t.trim() || KINDS.some(x => KIND_LABEL[x] === t) ? (k === 'other' ? '' : KIND_LABEL[k]) : t))
  }
  async function createSet() {
    const pm = linkTo ? planned.find(p => p.id === linkTo) : null
    const title = pm ? `${BODY_LABEL[pm.body]}${pm.extraordinary ? ' — извънредно' : ''}${pm.title ? ` — ${pm.title}` : ''}` : nTitle.trim()
    if (!title) return
    setSavingSet(true)
    const row: any = { title, event_date: pm ? pm.date : (nDate || null), created_by: meId }
    if (timeOn) row.event_time = pm ? pm.time : (nTime || null)
    const { data, error } = await supabase.from('council_sets').insert(row).select('id, created_at').single()
    if (error || !data) { setSavingSet(false); notify('Комплектът не е създаден: ' + (error?.message || '')); return }
    let meeting: LinkedMeeting | null = null
    if (pm) {
      const { error: e2 } = await supabase.from('mtg_meetings').update({ council_set_id: data.id }).eq('id', pm.id)
      if (e2) notify('Комплектът е създаден, но не е вързан към заседанието: ' + e2.message)
      else {
        meeting = { id: pm.id, body: pm.body, no: pm.no, extraordinary: pm.extraordinary, status: 'planned', place: null, agenda: [] }
        setPlanned(p => p.filter(x => x.id !== pm.id))
      }
    }
    setSavingSet(false)
    const g: Group = { id: data.id, title, eventDate: row.event_date, eventTime: timeOn ? row.event_time : null, isArchived: false, createdAt: data.created_at, meeting, files: [] }
    setGroups(prev => [g, ...prev]); setOpenIds(s => new Set(s).add(g.id)); setShowNew(false); setTab('upcoming')
    notify('Комплектът е създаден — качете документите', 'success')
  }

  // ── редакция на комплект ──
  const [editSet, setEditSet] = useState<string | null>(null)
  const [eTitle, setETitle] = useState(''); const [eDate, setEDate] = useState(''); const [eTime, setETime] = useState('')
  function startEditSet(g: Group) { setEditSet(g.id); setETitle(g.title); setEDate(g.eventDate || ''); setETime(g.eventTime || '') }
  async function saveSet(g: Group) {
    if (!eTitle.trim()) return
    const row: any = { title: eTitle.trim(), event_date: eDate || null }
    if (timeOn) row.event_time = eTime || null
    const { error } = await supabase.from('council_sets').update(row).eq('id', g.id)
    if (error) { notify('Не е записано: ' + error.message); return }
    setGroups(prev => prev.map(x => x.id === g.id ? { ...x, title: eTitle.trim(), eventDate: eDate || null, eventTime: timeOn ? (eTime || null) : x.eventTime } : x))
    setEditSet(null)
  }
  async function toggleArchive(g: Group) {
    const { error } = await supabase.from('council_sets').update({ is_archived: !g.isArchived }).eq('id', g.id)
    if (error) { notify('Не е записано: ' + error.message); return }
    setGroups(prev => prev.map(x => x.id === g.id ? { ...x, isArchived: !x.isArchived } : x))
    notify(g.isArchived ? 'Комплектът е върнат' : 'Комплектът е в архива', 'success')
  }
  async function delSet(g: Group) {
    if (!await confirmDialog(`Да се изтрие ли „${g.title}“ с ${g.files.length} ${docWord(g.files.length)}?`)) return
    if (g.files.length) await supabase.storage.from(BUCKET).remove(g.files.map(f => f.path))
    const { error } = await supabase.from('council_sets').delete().eq('id', g.id)
    if (error) { notify('Не е изтрит: ' + error.message); return }
    setGroups(prev => prev.filter(x => x.id !== g.id))
  }

  // ── файлове ──
  const [uploadingTo, setUploadingTo] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pendingSet = useRef<string | null>(null)
  const [editFile, setEditFile] = useState<string | null>(null)
  const [editDesc, setEditDesc] = useState('')
  const [zipping, setZipping] = useState<string | null>(null)

  function triggerUpload(setId: string) { pendingSet.current = setId; fileRef.current?.click() }
  async function uploadTo(setId: string, list: FileList | File[]) {
    setUploadingTo(setId)
    const added: CFile[] = []
    for (const file of Array.from(list)) {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_')
      const path = `${setId}/${Date.now()}_${safe}`
      const { error } = await supabase.storage.from(BUCKET).upload(path, file)
      if (error) { notify('Не е качен: ' + file.name); continue }
      const { data, error: dbErr } = await supabase.from('council_files')
        .insert({ set_id: setId, name: file.name, description: suggestDesc(file.name), path, size: file.size, mime_type: file.type, uploaded_by: meId })
        .select('id, name, description, path, size, mime_type, created_at').single()
      if (dbErr || !data) { await supabase.storage.from(BUCKET).remove([path]); notify('Не е записан: ' + file.name); continue }
      added.push({ id: data.id, name: data.name, description: data.description, path: data.path, size: data.size, mime: data.mime_type || '', createdAt: data.created_at })
    }
    setGroups(prev => prev.map(g => g.id === setId ? { ...g, files: [...g.files, ...added] } : g))
    setUploadingTo(null); pendingSet.current = null
    if (added.length) notify(`Качени: ${added.length} ${docWord(added.length)}`, 'success')
  }
  async function download(f: CFile) {
    const { data, error } = await supabase.storage.from(BUCKET).download(f.path)
    if (error || !data) { notify('Файлът не може да се изтегли'); return }
    saveBlob(data, f.name)
  }
  function saveBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name
    document.body.appendChild(a); a.click(); document.body.removeChild(a); setTimeout(() => URL.revokeObjectURL(url), 4000)
  }
  // PDF и снимки — направо в браузъра (и от телефон); останалите се изтеглят
  async function openFile(f: CFile) {
    if (!fileKind(f).preview) return download(f)
    const w = window.open('', '_blank')
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.path, 600)
    if (error || !data?.signedUrl) { w?.close(); return download(f) }
    if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl
  }
  async function downloadAll(g: Group) {
    setZipping(g.id)
    try {
      const { zipSync } = await import('fflate')
      const entries: Record<string, Uint8Array> = {}
      const used = new Set<string>()
      for (const [i, f] of g.files.entries()) {
        const { data } = await supabase.storage.from(BUCKET).download(f.path)
        if (!data) continue
        let name = `${String(i + 1).padStart(2, '0')} ${f.name}`
        while (used.has(name)) name = `_${name}`
        used.add(name)
        entries[name] = new Uint8Array(await data.arrayBuffer())
      }
      const got = Object.keys(entries).length
      if (!got) { notify('Файловете не можаха да се изтеглят'); setZipping(null); return }
      if (got < g.files.length) notify(`${g.files.length - got} ${docWord(g.files.length - got)} не можаха да се изтеглят — архивът е без тях`)
      const zip = zipSync(entries, { level: 0 })
      const base = `${KIND_LABEL[kindOf(g)]}${g.eventDate ? ' ' + fmtDate(g.eventDate) : ''}`.replace(/[\\/:*?"<>|]/g, '')
      saveBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${base}.zip`)
    } catch { notify('Архивът не можа да се направи — изтеглете файловете поотделно') }
    setZipping(null)
  }
  async function delFile(setId: string, f: CFile) {
    if (!await confirmDialog(`Да се изтрие ли „${f.description || f.name}“?`)) return
    await supabase.storage.from(BUCKET).remove([f.path])
    await supabase.from('council_files').delete().eq('id', f.id)
    setGroups(prev => prev.map(g => g.id === setId ? { ...g, files: g.files.filter(x => x.id !== f.id) } : g))
  }
  async function saveDesc(setId: string, fileId: string) {
    const { error } = await supabase.from('council_files').update({ description: editDesc }).eq('id', fileId)
    if (error) { notify('Не е записано: ' + error.message); return }
    setGroups(prev => prev.map(g => g.id === setId ? { ...g, files: g.files.map(x => x.id === fileId ? { ...x, description: editDesc } : x) } : g))
    setEditFile(null)
  }

  // ── части (обикновени функции, не компоненти — иначе полетата губят фокуса при писане) ──
  const inp = 'px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-slate-400 focus-visible:ring-2 focus-visible:ring-slate-200'
  const ring = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2240]/30'

  function dateTile(g: Group, big?: boolean) {
    const tone = KIND_TONE[kindOf(g)]
    const past = !isUpcoming(g)
    if (!g.eventDate) return (
      <div className={`${big ? 'w-24 h-28' : 'w-14 h-16'} shrink-0 self-start rounded-2xl border border-dashed border-slate-300 flex items-center justify-center text-[11px] text-slate-400 text-center leading-tight`}>без<br />дата</div>
    )
    const d = dObj(g.eventDate)
    return (
      <div className={`${big ? 'w-24' : 'w-14'} shrink-0 self-start rounded-2xl overflow-hidden bg-white border text-center select-none`} style={{ borderColor: past ? '#e2e8f0' : tone.ring }}>
        <div className={`${big ? 'text-[12px] py-1' : 'text-[10.5px] py-0.5'}`} style={{ background: past ? '#f1f5f9' : tone.bg, color: past ? '#64748b' : tone.fg }}>
          {big ? WD[d.getDay()] : WD_SHORT[d.getDay()]}
        </div>
        <div className={`${big ? 'text-[44px] pt-1' : 'text-[24px] pt-1'} font-light leading-none ${past ? 'text-slate-400' : 'text-slate-800'}`}>{d.getDate()}</div>
        <div className={`${big ? 'text-[13px] pb-2 pt-1' : 'text-[11px] pb-1.5'} text-slate-500`}>{big ? MON[d.getMonth()] : MON_SHORT[d.getMonth()]}</div>
      </div>
    )
  }

  function kindTag(g: Group) {
    const k = kindOf(g), t = KIND_TONE[k]
    return <span className="text-[12px] px-2.5 py-0.5 rounded-full shrink-0" style={{ background: t.bg, color: t.fg }}>{KIND_LABEL[k]}</span>
  }

  // подзаглавие: каквото добавя заглавието освен вида
  const subtitle = (g: Group) => {
    const k = kindOf(g)
    let t = g.title.trim()
    if (t.toLowerCase().startsWith(KIND_LABEL[k].toLowerCase())) t = t.slice(KIND_LABEL[k].length).replace(/^[\s—–-]+/, '')
    return t
  }

  function fileRows(g: Group) {
    const list = searching ? g.files.filter(fileHit) : g.files
    const hidden = g.files.length - list.length
    return (
      <div className="divide-y divide-slate-100">
        {list.map(f => {
          const fk = fileKind(f)
          const editing = editFile === f.id
          return (
            <div key={f.id} className="group flex items-center gap-3 py-2.5">
              <span className="inline-flex items-center justify-center w-10 h-11 rounded-lg shrink-0 text-[10px] tracking-wide" style={{ background: fk.bg, color: fk.fg }}>{fk.label}</span>
              <div className="min-w-0 flex-1">
                {editing ? (
                  <div className="flex items-center gap-2">
                    <input value={editDesc} onChange={e => setEditDesc(e.target.value)} autoFocus aria-label="Описание на документа"
                      onKeyDown={e => { if (e.key === 'Enter') saveDesc(g.id, f.id); if (e.key === 'Escape') setEditFile(null) }}
                      className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-slate-400" />
                    <button onClick={() => saveDesc(g.id, f.id)} className={`p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 ${ring}`} aria-label="Запази"><Check size={15} /></button>
                    <button onClick={() => setEditFile(null)} className={`p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 ${ring}`} aria-label="Отказ"><X size={15} /></button>
                  </div>
                ) : (
                  <button type="button" onClick={() => openFile(f)} className={`block text-left w-full rounded-md ${ring}`}>
                    <span className="block text-[15px] text-slate-800 group-hover:text-[#0f2240] leading-snug"><Hi text={f.description || f.name} q={q} /></span>
                    <span className="block text-[12px] text-slate-400 truncate mt-0.5"><Hi text={f.name} q={q} />{f.size ? `, ${fmtSize(f.size)}` : ''}</span>
                  </button>
                )}
              </div>
              {!editing && (
                <div className="flex items-center gap-0.5 shrink-0">
                  {canManage && <button onClick={() => { setEditFile(f.id); setEditDesc(f.description || '') }} className={`p-1.5 rounded-lg text-slate-400 hover:text-[#0f2240] hover:bg-slate-100 sm:opacity-0 group-hover:opacity-100 focus:opacity-100 ${ring}`} title="Промени описанието"><Pencil size={14} /></button>}
                  {fk.preview && <button onClick={() => openFile(f)} className={`p-1.5 rounded-lg text-slate-400 hover:text-[#0f2240] hover:bg-slate-100 ${ring}`} title="Отвори"><Eye size={16} /></button>}
                  <button onClick={() => download(f)} className={`p-1.5 rounded-lg text-slate-400 hover:text-[#0f2240] hover:bg-slate-100 ${ring}`} title="Изтегли"><Download size={16} /></button>
                  {canManage && <button onClick={() => delFile(g.id, f)} className={`p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 sm:opacity-0 group-hover:opacity-100 focus:opacity-100 ${ring}`} title="Изтрий"><Trash2 size={14} /></button>}
                </div>
              )}
            </div>
          )
        })}
        {!g.files.length && <p className="py-4 text-sm text-slate-400">{canManage ? 'Още няма документи — качете ги отдолу или ги пуснете тук с мишката.' : 'Документите още не са качени.'}</p>}
        {searching && hidden > 0 && <p className="pt-2 text-[12.5px] text-slate-400">и още {hidden} {docWord(hidden)} без съвпадение</p>}
      </div>
    )
  }

  function agenda(m: LinkedMeeting, withLink = true) {
    return (
      <div>
        <div className="flex items-baseline gap-2 mb-2">
          <h3 className="text-[13.5px] text-slate-700">Дневен ред</h3>
          {withLink && <Link href={`/meetings/${m.id}`} className={`ml-auto text-[12.5px] text-[#0f2240] hover:underline rounded ${ring}`}>{meetingLink(m)}</Link>}
        </div>
        {m.agenda.length ? (
          <ol className="space-y-1.5">
            {m.agenda.map((a, i) => (
              <li key={i} className="flex gap-2.5 text-[13.5px] leading-snug">
                <span className="w-5 shrink-0 text-right text-slate-400 tabular-nums">{i + 1}.</span>
                <span className="min-w-0 text-slate-700"><Hi text={a.title} q={q} />{a.who && <span className="block text-[12px] text-slate-400">докладва {a.who}</span>}</span>
              </li>
            ))}
          </ol>
        ) : <p className="text-[13px] text-slate-400">Дневният ред още не е въведен.</p>}
        <p className="mt-3 text-[12px] text-slate-400">{STATUS_LABEL[m.status]}</p>
      </div>
    )
  }

  function toolbox(g: Group) {
    if (!canManage) return null
    if (editSet === g.id) return (
      <div className="flex flex-col sm:flex-row gap-2 mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200">
        <input value={eTitle} onChange={e => setETitle(e.target.value)} placeholder="Заглавие" aria-label="Заглавие" className={`flex-1 ${inp}`} />
        <DateInput value={eDate} onChange={v => setEDate(v)} className="sm:w-44" />
        {timeOn && <input type="time" value={eTime} onChange={e => setETime(e.target.value)} aria-label="Час" className={inp} />}
        <div className="flex gap-1.5">
          <button onClick={() => saveSet(g)} className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-sm text-white hover:opacity-90 ${ring}`} style={{ backgroundColor: '#0f2240' }}><Check size={14} /> Запази</button>
          <button onClick={() => setEditSet(null)} className={`px-3 py-2 rounded-xl text-sm text-slate-500 hover:bg-white ${ring}`}>Отказ</button>
        </div>
      </div>
    )
    return (
      <div className="flex items-center gap-2 mt-4 flex-wrap">
        <button onClick={() => triggerUpload(g.id)} disabled={uploadingTo === g.id}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-dashed border-slate-300 text-sm text-slate-600 hover:border-[#0f2240]/40 hover:bg-slate-50 disabled:opacity-50 ${ring}`}>
          {uploadingTo === g.id ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
          {uploadingTo === g.id ? 'Качване…' : 'Качи документи'}
        </button>
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => startEditSet(g)} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12.5px] text-slate-500 hover:bg-slate-100 ${ring}`}><Pencil size={13} /> Заглавие, дата, час</button>
          <button onClick={() => toggleArchive(g)} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12.5px] text-slate-500 hover:bg-slate-100 ${ring}`}>
            {g.isArchived ? <><ArchiveRestore size={13} /> Върни от архива</> : <><Archive size={13} /> В архива</>}
          </button>
          <button onClick={() => delSet(g)} className={`p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 ${ring}`} title="Изтрий комплекта"><Trash2 size={14} /></button>
        </div>
      </div>
    )
  }

  // тялото на комплект: документи (+ дневен ред вдясно, ако е вързан към заседание)
  function body(g: Group, inHero = false) {
    return (
      <div
        onDragOver={canManage ? e => { e.preventDefault(); setDragOver(g.id) } : undefined}
        onDragLeave={canManage ? () => setDragOver(d => (d === g.id ? null : d)) : undefined}
        onDrop={canManage ? e => { e.preventDefault(); setDragOver(null); if (e.dataTransfer.files?.length) uploadTo(g.id, e.dataTransfer.files) } : undefined}
        className={`rounded-xl transition-colors ${dragOver === g.id ? 'bg-sky-50 outline outline-2 outline-dashed outline-sky-300' : ''}`}>
        <div className={g.meeting ? 'grid md:grid-cols-[minmax(0,1fr)_260px] gap-x-8 gap-y-5' : ''}>
          <div className="min-w-0">
            {g.files.length > 1 && (
              <div className="flex items-center mb-1">
                <span className="text-[13px] text-slate-500">{g.files.length} {docWord(g.files.length)}</span>
                <button onClick={() => downloadAll(g)} disabled={zipping === g.id}
                  className={`ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12.5px] text-slate-500 hover:text-[#0f2240] hover:bg-slate-100 disabled:opacity-50 ${ring}`}>
                  {zipping === g.id ? <Loader2 size={13} className="animate-spin" /> : <FileArchive size={14} />} Изтегли всички
                </button>
              </div>
            )}
            {fileRows(g)}
          </div>
          {g.meeting && <div className="md:border-l md:border-slate-100 md:pl-6">{agenda(g.meeting, !inHero)}</div>}
        </div>
        {toolbox(g)}
      </div>
    )
  }

  function row(g: Group) {
    const open = openIds.has(g.id) || searching
    const sub = subtitle(g)
    const until = untilText(g.eventDate, today)
    return (
      <div className={`rounded-2xl bg-white border transition-shadow ${open ? 'border-slate-300 shadow-[0_6px_20px_rgba(15,34,64,0.07)]' : 'border-slate-200 hover:border-slate-300'}`}>
        <button type="button" onClick={() => toggle(g.id)} aria-expanded={open}
          className={`w-full flex items-center gap-4 p-3 pr-4 text-left rounded-2xl ${ring}`}>
          {dateTile(g)}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              {kindTag(g)}
              {g.meeting?.extraordinary && <span className="text-[12px] text-rose-600">извънредно</span>}
              {until && <span className="text-[12.5px] text-amber-700">{until}</span>}
              {g.isArchived && <span className="text-[12px] text-slate-400">в архива</span>}
            </div>
            <div className="mt-1 text-[15px] text-slate-800 truncate">
              {sub ? <Hi text={sub} q={q} /> : g.meeting?.no ? meetingName(g.meeting) : g.eventDate ? longDate(g.eventDate) : KIND_LABEL[kindOf(g)]}
            </div>
            <div className="text-[12.5px] text-slate-400 mt-0.5">
              {g.eventTime && <span className="mr-3">{g.eventTime} ч.</span>}
              {g.files.length ? `${g.files.length} ${docWord(g.files.length)}` : 'без документи'}
              {g.meeting?.agenda.length ? <span className="ml-3">{g.meeting.agenda.length} т. дневен ред</span> : null}
            </div>
          </div>
          <ChevronDown size={17} className={`text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && <div className="px-4 pb-4 pt-1 sm:pl-[88px]">{body(g)}</div>}
      </div>
    )
  }

  // ── следващото заседание — винаги отворено, най-отгоре ──
  function heroView(g: Group) {
    const k = kindOf(g), tone = KIND_TONE[k]
    const until = untilText(g.eventDate, today)
    const sub = subtitle(g)
    return (
      <section aria-label="Следващо заседание" className="rounded-3xl bg-white border overflow-hidden shadow-[0_10px_30px_rgba(15,34,64,0.08)]" style={{ borderColor: tone.ring }}>
        <div className="p-5 sm:p-6 flex gap-5 sm:gap-6" style={{ background: `linear-gradient(180deg, ${tone.soft}, #fff 70%)` }}>
          {dateTile(g, true)}
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[13px]" style={{ color: tone.fg }}>Следващо заседание</span>
              {until && <span className="text-[12.5px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">{until}</span>}
            </div>
            <h2 className="mt-1 text-[22px] sm:text-[26px] font-light text-slate-800 leading-tight">
              {KIND_LABEL[k]}{g.meeting?.extraordinary ? ', извънредно' : ''}
            </h2>
            {sub && <p className="text-[15px] text-slate-600 mt-0.5">{sub}</p>}
            <div className="flex items-center gap-x-4 gap-y-1 flex-wrap mt-2 text-[13.5px] text-slate-500">
              {g.eventTime && <span className="inline-flex items-center gap-1.5"><Clock size={14} /> {g.eventTime} ч.</span>}
              {g.meeting?.place && <span className="inline-flex items-center gap-1.5"><MapPin size={14} /> {g.meeting.place}</span>}
              {g.meeting && <Link href={`/meetings/${g.meeting.id}`} className={`inline-flex items-center gap-1.5 text-[#0f2240] hover:underline rounded ${ring}`}><Landmark size={14} /> {meetingLink(g.meeting)}</Link>}
            </div>
          </div>
        </div>
        <div className="px-5 sm:px-6 pb-5 sm:pb-6 pt-2">{body(g, true)}</div>
      </section>
    )
  }

  const TABS: { key: Tab; label: string }[] = [
    { key: 'upcoming', label: 'Предстоящи' }, { key: 'past', label: 'Минали' },
    ...(canManage && counts.archive ? [{ key: 'archive' as Tab, label: 'Архив' }] : []),
  ]

  return (
    <div className="space-y-6">
      <input ref={fileRef} type="file" multiple className="hidden" onChange={e => { const s = pendingSet.current; if (s && e.target.files?.length) uploadTo(s, e.target.files); e.target.value = '' }} />

      {/* нов комплект */}
      {canManage && (showNew ? (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center mb-4">
            <h2 className="text-[16px] text-slate-800">Материали за заседание</h2>
            <button onClick={() => setShowNew(false)} className={`ml-auto p-1 rounded-lg text-slate-400 hover:bg-slate-100 ${ring}`} aria-label="Затвори"><X size={17} /></button>
          </div>
          {planned.length > 0 && (
            <div className="mb-4">
              <p className="text-[13px] text-slate-500 mb-2">Насрочени заседания — датата, часът и дневният ред идват от заседанието:</p>
              <div className="grid sm:grid-cols-2 gap-2">
                {planned.map(p => {
                  const t = KIND_TONE[p.body], sel = linkTo === p.id
                  return (
                    <button key={p.id} type="button" onClick={() => setLinkTo(p.id)} aria-pressed={sel}
                      className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-colors ${ring}`}
                      style={sel ? { borderColor: t.fg, background: t.soft } : { borderColor: '#e2e8f0' }}>
                      <span className="text-[12px] px-2 py-0.5 rounded-full shrink-0" style={{ background: t.bg, color: t.fg }}>{BODY_LABEL[p.body]}</span>
                      <span className="min-w-0 text-[13.5px] text-slate-700">{longDate(p.date)}{p.time ? `, ${p.time} ч.` : ''}<span className="block text-[12px] text-slate-400">{meetingName(p)}{p.title ? ` „${p.title}“` : ''}</span></span>
                    </button>
                  )
                })}
                <button type="button" onClick={() => setLinkTo(null)} aria-pressed={linkTo === null}
                  className={`flex items-center gap-2 p-3 rounded-xl border text-left text-[13.5px] ${ring} ${linkTo === null ? 'border-[#0f2240] bg-slate-50 text-slate-800' : 'border-slate-200 text-slate-600'}`}>
                  <CalendarPlus size={15} /> Друго заседание
                </button>
              </div>
            </div>
          )}
          {linkTo === null && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Вид заседание">
                {KINDS.map(k => (
                  <button key={k} type="button" role="radio" aria-checked={nKind === k} onClick={() => pickKind(k)}
                    className={`px-3 py-1.5 rounded-full text-[13px] border transition-colors ${ring}`}
                    style={nKind === k ? { background: KIND_TONE[k].bg, color: KIND_TONE[k].fg, borderColor: KIND_TONE[k].ring } : { borderColor: '#e2e8f0', color: '#475569' }}>
                    {KIND_LABEL[k]}
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input value={nTitle} onChange={e => setNTitle(e.target.value)} placeholder="Заглавие" aria-label="Заглавие" className={`flex-1 ${inp}`} />
                <DateInput value={nDate} onChange={v => setNDate(v)} className="sm:w-44" />
                {timeOn && <input type="time" value={nTime} onChange={e => setNTime(e.target.value)} aria-label="Час" className={inp} />}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setShowNew(false)} className={`px-4 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100 ${ring}`}>Отказ</button>
            <button onClick={createSet} disabled={savingSet || (linkTo === null && !nTitle.trim())}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm disabled:opacity-50 hover:opacity-90 ${ring}`} style={{ backgroundColor: '#0f2240' }}>
              {savingSet ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Създай комплекта
            </button>
          </div>
        </section>
      ) : null)}

      {hero && !searching && heroView(hero)}

      {/* лента: раздели, търсене, филтри */}
      <div className="space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          {!searching && (
            <div className="inline-flex rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Заседания">
              {TABS.map(t => (
                <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                  className={`px-3.5 py-1.5 rounded-lg text-[13.5px] transition-colors ${ring} ${tab === t.key ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                  {t.label} <span className="text-slate-400 tabular-nums">{t.key === 'upcoming' ? Math.max(0, counts.upcoming - (hero ? 1 : 0)) : counts[t.key]}</span>
                </button>
              ))}
            </div>
          )}
          <label className="relative flex-1 min-w-[200px] max-w-sm">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Търси документ, тема, точка от дневния ред…" aria-label="Търсене"
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-[13.5px] focus:outline-none focus:border-slate-400" />
            {searching && <button onClick={() => setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-600" aria-label="Изчисти"><X size={14} /></button>}
          </label>
          {canManage && !showNew && (
            <button onClick={openNew} className={`ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm hover:opacity-90 ${ring}`} style={{ backgroundColor: '#0f2240' }}>
              <Plus size={16} /> Нов комплект
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['all', ...KINDS] as const).filter(k => k === 'all' || kindCount(k) > 0).map(k => {
            const on = kindF === k, t = k === 'all' ? null : KIND_TONE[k]
            return (
              <button key={k} type="button" onClick={() => setKindF(k)} aria-pressed={on}
                className={`px-3 py-1 rounded-full text-[12.5px] border transition-colors ${ring}`}
                style={on ? (t ? { background: t.bg, color: t.fg, borderColor: t.ring } : { background: '#0f2240', color: '#fff', borderColor: '#0f2240' }) : { borderColor: '#e2e8f0', color: '#64748b', background: '#fff' }}>
                {k === 'all' ? 'Всички видове' : `${KIND_LABEL[k]} ${kindCount(k)}`}
              </button>
            )
          })}
          {!searching && tab !== 'upcoming' && years.length > 1 && (
            <select value={yearF} onChange={e => setYearF(e.target.value)} aria-label="Учебна година"
              className="ml-auto px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-600 focus:outline-none focus:border-slate-400">
              <option value="all">Всички години</option>
              {years.map(y => <option key={y} value={y}>{y} уч. г.</option>)}
            </select>
          )}
        </div>
      </div>

      {/* списък по месеци */}
      {byMonth.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center">
          <p className="text-[15px] text-slate-600">
            {searching ? `Нищо не съвпада с „${q.trim()}“.` : tab === 'upcoming' ? (hero ? 'Други предстоящи заседания няма.' : 'Няма материали за предстоящи заседания.') : tab === 'past' ? 'Няма минали заседания с материали.' : 'Архивът е празен.'}
          </p>
          {searching ? <button onClick={() => setQ('')} className={`mt-3 text-sm text-[#0f2240] hover:underline rounded ${ring}`}>Изчисти търсенето</button>
            : canManage && tab === 'upcoming' && !hero && <button onClick={openNew} className={`mt-3 text-sm text-[#0f2240] hover:underline rounded ${ring}`}>Създай комплект за заседание</button>}
        </div>
      ) : (
        <div className="space-y-6">
          {byMonth.map(m => (
            <section key={m.key} aria-label={m.label}>
              <h3 className="text-[13.5px] text-slate-500 mb-2 pl-1 first-letter:uppercase">{m.label}</h3>
              <div className="space-y-2.5">{m.list.map(g => <div key={g.id}>{row(g)}</div>)}</div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
