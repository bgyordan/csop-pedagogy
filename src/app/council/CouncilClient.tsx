'use client'
import { useState, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  Upload, Download, Trash2, Loader2, Plus, X, Archive, ArchiveRestore, Pencil, Check, ChevronDown, Eye,
} from 'lucide-react'
import { BODY_LABEL, BODY_TONE, type Body } from '@/lib/meetings'
import { notify, confirmDialog } from '@/components/ui/Toast'

type CFile = { id: string; name: string; description: string | null; path: string; size: number | null; mime: string; createdAt: string }
type Group = { id: string; title: string; eventDate: string | null; eventTime: string | null; isArchived: boolean; body: string | null; files: CFile[] }

// Видът на заседанието, заради което са материалите: от вързаното заседание, иначе от заглавието
type Kind = Body | 'other'
const KINDS: Kind[] = ['ps', 'os', 'ke', 'other']
const KIND_LABEL: Record<Kind, string> = { ...BODY_LABEL, other: 'Друго' }
const KIND_TONE: Record<Kind, { bg: string; fg: string; ring: string; soft: string }> = { ...BODY_TONE, other: { bg: '#eef1f5', fg: '#475569', ring: '#dbe1e8', soft: '#f8fafc' } }
function kindOf(g: Group): Kind {
  if (g.body === 'ps' || g.body === 'os' || g.body === 'ke') return g.body
  const t = g.title.toLowerCase()
  if (/педагогическ|\bпс\b/.test(t)) return 'ps'
  if (/общо събрание|\bос\b/.test(t)) return 'os'
  if (/координ|\bке\b/.test(t)) return 'ke'
  return 'other'
}
const WD = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота']

const BUCKET = 'council-materials'
function fmtDate(d: string | null) { return d ? d.split('-').reverse().join('.') : '' }
function fmtSize(b: number | null) { if (!b) return ''; if (b < 1024) return `${b} B`; if (b < 1048576) return `${Math.round(b / 1024)} KB`; return `${(b / 1048576).toFixed(1)} MB` }
// предложение за описание от името на файла
function suggestDesc(filename: string): string {
  let n = filename.replace(/\.[a-z0-9]+$/i, '')
  n = n.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return n.charAt(0).toUpperCase() + n.slice(1)
}
function todayIso() {
  const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Sofia' }))
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}
// „днес“ / „утре“ / „след 3 дни“ / „приключил“
function whenBadge(eventDate: string | null, today: string): { text: string; cls: string } | null {
  if (!eventDate) return null
  const days = Math.round((new Date(eventDate + 'T00:00').getTime() - new Date(today + 'T00:00').getTime()) / 86400000)
  if (days < 0) return { text: 'приключил', cls: 'bg-slate-100 text-slate-500 border-slate-200' }
  if (days === 0) return { text: 'днес', cls: 'bg-rose-50 text-rose-600 border-rose-100' }
  if (days === 1) return { text: 'утре', cls: 'bg-amber-50 text-amber-700 border-amber-100' }
  return { text: `след ${days} дни`, cls: 'bg-sky-50 text-sky-700 border-sky-100' }
}
// вид на файла → етикет и мек цвят
function fileKind(f: CFile): { label: string; bg: string; fg: string; preview: boolean } {
  const ext = (f.name.split('.').pop() || '').toLowerCase()
  if (ext === 'pdf' || f.mime === 'application/pdf') return { label: 'PDF', bg: '#fdecec', fg: '#b42318', preview: true }
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return { label: 'DOC', bg: '#e8f0fd', fg: '#1d4ed8', preview: false }
  if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) return { label: 'XLS', bg: '#e7f6ec', fg: '#15803d', preview: false }
  if (['ppt', 'pptx', 'odp'].includes(ext)) return { label: 'PPT', bg: '#fdf0e6', fg: '#c2410c', preview: false }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return { label: 'IMG', bg: '#f1ecfb', fg: '#6d28d9', preview: true }
  return { label: ext.toUpperCase().slice(0, 4) || 'FILE', bg: '#eef1f5', fg: '#475569', preview: false }
}

export default function CouncilClient({ groups: initial, canManage, meId, timeOn }: {
  groups: Group[]; canManage: boolean; meId: string; timeOn: boolean
}) {
  const supabase = createClient()
  const today = todayIso()
  const [groups, setGroups] = useState<Group[]>(initial)
  const isPast = (g: Group) => g.isArchived || (!!g.eventDate && g.eventDate < today)
  const upcomingAll = groups.filter(g => !isPast(g))
    .sort((a, b) => (a.eventDate || '9999').localeCompare(b.eventDate || '9999'))
  const pastAll = groups.filter(isPast)
    .sort((a, b) => (b.eventDate || '').localeCompare(a.eventDate || ''))
  // най-близкото заседание е отворено
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(upcomingAll.slice(0, 1).map(g => g.id)))
  const toggle = (id: string) => setOpenIds(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [pastOpen, setPastOpen] = useState(false)
  const [kindFilter, setKindFilter] = useState<Kind | 'all'>('all')
  const kindsPresent = KINDS.filter(k => groups.some(g => kindOf(g) === k))
  const byKind = (g: Group) => kindFilter === 'all' || kindOf(g) === kindFilter
  const upcoming = upcomingAll.filter(byKind)
  const past = pastAll.filter(byKind)

  // нов комплект: вид → заглавието се попълва само (може да се допише)
  const [showNew, setShowNew] = useState(false)
  const [nKind, setNKind] = useState<Kind>('ps')
  const [nTitle, setNTitle] = useState(KIND_LABEL.ps)
  const [nDate, setNDate] = useState('')
  const [nTime, setNTime] = useState('')
  const [savingSet, setSavingSet] = useState(false)
  function pickKind(k: Kind) {
    setNKind(k)
    setNTitle(t => (!t.trim() || KINDS.some(x => KIND_LABEL[x] === t) ? (k === 'other' ? '' : KIND_LABEL[k]) : t))
  }
  // редакция на комплект (заглавие, дата, час)
  const [editSet, setEditSet] = useState<string | null>(null)
  const [eTitle, setETitle] = useState('')
  const [eDate, setEDate] = useState('')
  const [eTime, setETime] = useState('')

  // качване
  const [uploadingTo, setUploadingTo] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pendingSet = useRef<string | null>(null)

  // редакция описание
  const [editFile, setEditFile] = useState<string | null>(null)
  const [editDesc, setEditDesc] = useState('')

  async function createSet() {
    if (!nTitle.trim()) return
    setSavingSet(true)
    const row: any = { title: nTitle.trim(), event_date: nDate || null, created_by: meId }
    if (timeOn) row.event_time = nTime || null
    const { data, error } = await supabase.from('council_sets').insert(row).select('id, title, event_date, is_archived').single()
    setSavingSet(false)
    if (error || !data) { notify('Грешка при създаване'); return }
    const g: Group = { id: data.id, title: data.title, eventDate: data.event_date, eventTime: timeOn ? (nTime || null) : null, isArchived: false, body: nKind === 'other' ? null : nKind, files: [] }
    setGroups(prev => [g, ...prev]); setOpenIds(s => new Set(s).add(g.id)); setShowNew(false)
    setNKind('ps'); setNTitle(KIND_LABEL.ps); setNDate(''); setNTime('')
  }

  function startEditSet(g: Group) { setEditSet(g.id); setETitle(g.title); setEDate(g.eventDate || ''); setETime(g.eventTime || '') }
  async function saveSet(g: Group) {
    if (!eTitle.trim()) return
    const row: any = { title: eTitle.trim(), event_date: eDate || null }
    if (timeOn) row.event_time = eTime || null
    const { error } = await supabase.from('council_sets').update(row).eq('id', g.id)
    if (error) { notify('Грешка при запис'); return }
    setGroups(prev => prev.map(x => x.id === g.id ? { ...x, title: eTitle.trim(), eventDate: eDate || null, eventTime: timeOn ? (eTime || null) : x.eventTime } : x))
    setEditSet(null)
  }

  function triggerUpload(setId: string) { pendingSet.current = setId; fileRef.current?.click() }
  async function onFiles(list: FileList) {
    const setId = pendingSet.current; if (!setId) return
    setUploadingTo(setId)
    const added: CFile[] = []
    for (const file of Array.from(list)) {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_')
      const path = `${setId}/${Date.now()}_${safe}`
      const { error } = await supabase.storage.from(BUCKET).upload(path, file)
      if (error) { notify('Грешка при качване: ' + file.name); continue }
      const { data, error: dbErr } = await supabase.from('council_files')
        .insert({ set_id: setId, name: file.name, description: suggestDesc(file.name), path, size: file.size, mime_type: file.type, uploaded_by: meId })
        .select('id, name, description, path, size, mime_type, created_at').single()
      if (dbErr || !data) { await supabase.storage.from(BUCKET).remove([path]); notify('Грешка при запис: ' + file.name); continue }
      added.push({ id: data.id, name: data.name, description: data.description, path: data.path, size: data.size, mime: data.mime_type || '', createdAt: data.created_at })
    }
    setGroups(prev => prev.map(g => g.id === setId ? { ...g, files: [...g.files, ...added] } : g))
    setUploadingTo(null); pendingSet.current = null
  }

  async function download(f: CFile) {
    const { data, error } = await supabase.storage.from(BUCKET).download(f.path)
    if (error || !data) { notify('Файлът не може да се изтегли'); return }
    const url = URL.createObjectURL(data); const a = document.createElement('a'); a.href = url; a.download = f.name
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url)
  }
  // PDF и снимки — направо в браузъра (удобно и от телефон); останалите се изтеглят
  async function openFile(f: CFile) {
    if (!fileKind(f).preview) return download(f)
    const w = window.open('', '_blank')
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.path, 600)
    if (error || !data?.signedUrl) { w?.close(); return download(f) }
    if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl
  }
  async function delFile(setId: string, f: CFile) {
    if (!await confirmDialog(`Изтрий „${f.description || f.name}“?`)) return
    await supabase.storage.from(BUCKET).remove([f.path])
    await supabase.from('council_files').delete().eq('id', f.id)
    setGroups(prev => prev.map(g => g.id === setId ? { ...g, files: g.files.filter(x => x.id !== f.id) } : g))
  }
  async function saveDesc(setId: string, fileId: string) {
    await supabase.from('council_files').update({ description: editDesc }).eq('id', fileId)
    setGroups(prev => prev.map(g => g.id === setId ? { ...g, files: g.files.map(x => x.id === fileId ? { ...x, description: editDesc } : x) } : g))
    setEditFile(null)
  }
  async function toggleArchive(g: Group) {
    await supabase.from('council_sets').update({ is_archived: !g.isArchived }).eq('id', g.id)
    setGroups(prev => prev.map(x => x.id === g.id ? { ...x, isArchived: !x.isArchived } : x))
  }
  async function delSet(g: Group) {
    if (!await confirmDialog(`Изтрий целия комплект „${g.title}“ и файловете му?`)) return
    if (g.files.length) await supabase.storage.from(BUCKET).remove(g.files.map(f => f.path))
    await supabase.from('council_sets').delete().eq('id', g.id)
    setGroups(prev => prev.filter(x => x.id !== g.id))
  }

  const inp = 'px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-slate-400'

  // обикновена функция, не компонент — иначе при писане в полетата картата се рисува наново и губи фокуса
  function renderCard(g: Group) {
    const k = kindOf(g)
    const tone = KIND_TONE[k]
    const open = openIds.has(g.id)
    const badge = isPast(g) ? null : whenBadge(g.eventDate, today)
    const sub = g.title.trim() !== KIND_LABEL[k] ? g.title : ''
    const wd = g.eventDate ? WD[new Date(g.eventDate + 'T12:00').getDay()] : ''
    return (
      <div className={`bg-white rounded-2xl border shadow-[0_1px_4px_rgba(15,34,64,0.06)] overflow-hidden transition-all ${isPast(g) ? 'border-slate-200' : open ? 'border-slate-300 shadow-[0_4px_16px_rgba(15,34,64,0.08)]' : 'border-slate-200 hover:border-slate-300'}`}
        style={{ borderLeft: `4px solid ${isPast(g) ? '#cbd5e1' : tone.fg}` }}>
        <button onClick={() => toggle(g.id)} className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[12px] font-medium px-2.5 py-0.5 rounded-full" style={{ background: isPast(g) ? '#f1f5f9' : tone.bg, color: isPast(g) ? '#64748b' : tone.fg }}>{KIND_LABEL[k]}</span>
              {g.eventDate
                ? <span className="text-[15px] text-slate-800">{fmtDate(g.eventDate)} <span className="text-slate-400 text-sm">{wd}</span>{g.eventTime ? <span className="text-slate-500 text-sm"> · {g.eventTime} ч.</span> : ''}</span>
                : <span className="text-sm text-slate-400">без дата</span>}
              {badge && <span className={`text-[11px] px-2 py-0.5 rounded-full border ${badge.cls}`}>{badge.text}</span>}
              {g.isArchived && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">архивиран</span>}
            </div>
            <div className="text-[13px] text-slate-500 mt-0.5 truncate">
              {sub && <span className="text-slate-700">{sub} · </span>}
              {g.files.length ? `${g.files.length} ${g.files.length === 1 ? 'документ' : 'документа'}` : 'още няма документи'}
            </div>
          </div>
          <ChevronDown size={16} className={`text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <div className="px-4 pb-4 pt-1 space-y-1.5">
            {canManage && editSet === g.id && (
              <div className="flex flex-col sm:flex-row gap-2 p-3 mb-2 rounded-xl bg-slate-50 border border-slate-200">
                <input value={eTitle} onChange={e => setETitle(e.target.value)} placeholder="Заглавие" className={`flex-1 ${inp}`} />
                <input type="date" value={eDate} onChange={e => setEDate(e.target.value)} className={inp} />
                {timeOn && <input type="time" value={eTime} onChange={e => setETime(e.target.value)} className={inp} />}
                <div className="flex gap-1.5">
                  <button onClick={() => saveSet(g)} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-sm text-white hover:opacity-90" style={{ backgroundColor: '#0f2240' }}><Check size={14} /> Запази</button>
                  <button onClick={() => setEditSet(null)} className="px-3 py-2 rounded-xl text-sm text-slate-500 hover:bg-white">Отказ</button>
                </div>
              </div>
            )}
            {g.files.map((f, i) => {
              const fk = fileKind(f)
              return (
                <div key={f.id} onClick={() => editFile !== f.id && openFile(f)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl group transition-colors ${editFile === f.id ? 'bg-slate-50' : 'cursor-pointer hover:bg-slate-50'}`}>
                  <span className="w-6 text-right text-[13px] text-slate-400 tabular-nums shrink-0">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    {editFile === f.id ? (
                      <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
                        <input value={editDesc} onChange={e => setEditDesc(e.target.value)} autoFocus
                          onKeyDown={e => { if (e.key === 'Enter') saveDesc(g.id, f.id); if (e.key === 'Escape') setEditFile(null) }}
                          className="flex-1 px-2 py-1 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-slate-400" />
                        <button onClick={() => saveDesc(g.id, f.id)} className="text-emerald-600 hover:text-emerald-700"><Check size={15} /></button>
                        <button onClick={() => setEditFile(null)} className="text-slate-400 hover:text-slate-600"><X size={15} /></button>
                      </div>
                    ) : (
                      <>
                        <div className="text-[14.5px] text-slate-800 group-hover:text-[#0f2240]">{f.description || f.name}</div>
                        <div className="text-[11.5px] text-slate-400 truncate">
                          <span className="font-medium" style={{ color: fk.fg }}>{fk.label}</span> · {f.name}{f.size ? ` · ${fmtSize(f.size)}` : ''} · качен {fmtDate(f.createdAt.slice(0, 10))}
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0" onClick={e => e.stopPropagation()}>
                    {editFile !== f.id && canManage && (
                      <button onClick={() => { setEditFile(f.id); setEditDesc(f.description || '') }} className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2240] opacity-0 group-hover:opacity-100" title="Редактирай описанието"><Pencil size={13} /></button>
                    )}
                    {fk.preview && <button onClick={() => openFile(f)} className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2240] hover:bg-white" title="Отвори"><Eye size={15} /></button>}
                    <button onClick={() => download(f)} className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2240] hover:bg-white" title="Изтегли"><Download size={15} /></button>
                    {canManage && <button onClick={() => delFile(g.id, f)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 opacity-0 group-hover:opacity-100" title="Изтрий"><Trash2 size={14} /></button>}
                  </div>
                </div>
              )
            })}
            {!g.files.length && <p className="text-sm text-slate-400 px-3 py-2">Още няма качени документи.</p>}

            {canManage && (
              <div className="flex items-center gap-2 pt-2 mt-1 border-t border-slate-100 flex-wrap">
                <button onClick={() => triggerUpload(g.id)} disabled={uploadingTo === g.id}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border-2 border-dashed border-slate-300 text-sm text-slate-500 hover:border-blue-400 hover:bg-slate-50 disabled:opacity-50">
                  {uploadingTo === g.id ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                  {uploadingTo === g.id ? 'Качване…' : 'Качи документи'}
                </button>
                <div className="ml-auto flex items-center gap-1.5">
                  <button onClick={() => startEditSet(g)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-slate-500 hover:bg-slate-100"><Pencil size={13} /> Заглавие, дата и час</button>
                  <button onClick={() => toggleArchive(g)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-slate-500 hover:bg-slate-100">
                    {g.isArchived ? <><ArchiveRestore size={13} /> Възстанови</> : <><Archive size={13} /> Архивирай</>}
                  </button>
                  <button onClick={() => delSet(g)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="Изтрий комплекта"><Trash2 size={14} /></button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        {kindsPresent.length > 1 && (
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-[13px]">
            {(['all', ...kindsPresent] as const).map(k => (
              <button key={k} type="button" onClick={() => setKindFilter(k)}
                className={`px-3 py-1.5 rounded-lg ${kindFilter === k ? 'bg-[#0f2240] text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
                {k === 'all' ? 'Всички' : KIND_LABEL[k]}
              </button>
            ))}
          </div>
        )}
        {canManage && !showNew && (
          <button onClick={() => setShowNew(true)}
            className="ml-auto inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-sm font-medium hover:opacity-90" style={{ backgroundColor: '#0f2240' }}>
            <Plus size={16} /> Нов комплект
          </button>
        )}
      </div>

      {canManage && showNew && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">Материали за заседание</h3>
            <button onClick={() => setShowNew(false)} className="text-slate-400 hover:text-slate-600"><X size={16} /></button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {KINDS.map(k => (
              <button key={k} type="button" onClick={() => pickKind(k)}
                className="px-3 py-1.5 rounded-full text-[13px] border transition-colors"
                style={nKind === k ? { background: KIND_TONE[k].bg, color: KIND_TONE[k].fg, borderColor: KIND_TONE[k].ring } : { borderColor: '#e2e8f0', color: '#475569' }}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input value={nTitle} onChange={e => setNTitle(e.target.value)} placeholder="Заглавие" className={`flex-1 ${inp}`} />
            <input type="date" value={nDate} onChange={e => setNDate(e.target.value)} title="Дата на заседанието" className={inp} />
            {timeOn && <input type="time" value={nTime} onChange={e => setNTime(e.target.value)} title="Час" className={inp} />}
            <button onClick={createSet} disabled={savingSet || !nTitle.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-sm font-medium disabled:opacity-50 hover:opacity-90" style={{ backgroundColor: '#0f2240' }}>
              {savingSet ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Създай
            </button>
          </div>
        </div>
      )}

      <input ref={fileRef} type="file" multiple className="hidden" onChange={e => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = '' }} />

      {upcoming.length === 0 && (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center text-sm text-slate-400">Няма материали за предстоящи заседания.</div>
      )}
      {upcoming.map(g => <div key={g.id}>{renderCard(g)}</div>)}

      {past.length > 0 && (
        <div className="pt-2">
          <button onClick={() => setPastOpen(o => !o)} className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700">
            <ChevronDown size={15} className={`transition-transform ${pastOpen ? 'rotate-180' : ''}`} /> Минали заседания ({past.length})
          </button>
          {pastOpen && <div className="space-y-3 mt-3">{past.map(g => <div key={g.id}>{renderCard(g)}</div>)}</div>}
        </div>
      )}
    </div>
  )
}
