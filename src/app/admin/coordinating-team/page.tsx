'use client'

// Координиращ екип — състав за годината, табло (какво чака екипа), заседания през модула „Заседания“
// (дневен ред, присъствие, решения с отговорник и срок, протокол), папка в Drive, план и доклад, архив по години.
import { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { smartMatch } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'
import { BackButton } from '@/components/ui/BackButton'
import { useToast, confirmDialog } from '@/components/ui/Toast'
import { getFullName } from '@/lib/utils'
import { Plus, X, Star, Calendar, Download, Pencil, Check, FolderOpen, Loader2, UserPlus, Users, Gavel, ChevronRight, History } from 'lucide-react'
import { generateCommitteeProtocol } from '@/lib/docx-generator'
import { KE_PRESETS, STATUS_LABEL as MTG_STATUS, STATUS_TONE as MTG_TONE, TASK_LABEL, TASK_TONE, dmy } from '@/lib/meetings'
import CoordinatingDocs from './CoordinatingDocs'
import { openTeamFolder } from './actions'

type Person = { first_name: string; middle_name?: string; last_name: string; role: string; position?: string }
interface TeamMember { id: string; staff_id: string; role_in_team: string | null; staff: Person }
interface StaffMember extends Person { id: string }
interface OldSession { id: string; session_date: string; agenda: string | null; protocol: string | null; decisions: string | null; deadline: string | null }
type Year = { id: string; name: string; is_current: boolean }

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор', director: 'Директор', zdud: 'ЗДУД', coordinator: 'Координатор', psychologist: 'Психолог',
  speech_therapist: 'Логопед', rehabilitator: 'Рехабилитатор', class_teacher: 'Класен ръководител',
}
const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })

function PersonCombo({ people, value, onChange, placeholder }: { people: StaffMember[]; value: string; onChange: (id: string) => void; placeholder: string }) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState('')
  const selected = people.find(p => p.id === value)
  const list = people.filter(p => smartMatch(getFullName(p), q)).slice(0, 40)
  return (
    <div className="relative">
      <input type="text" value={selected ? getFullName(selected) : q}
        onChange={e => { setQ(e.target.value); onChange(''); setOpen(true) }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 200)}
        placeholder={placeholder} className="input text-sm w-full" />
      {selected && <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { onChange(''); setQ('') }} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"><X size={14} /></button>}
      {open && !selected && (
        <div className="absolute z-30 mt-1 w-full max-h-52 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg">
          {list.map(p => <button key={p.id} type="button" onMouseDown={e => e.preventDefault()} onClick={() => { onChange(p.id); setOpen(false); setQ('') }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-slate-50 text-slate-700">{getFullName(p)} <span className="text-xs text-slate-400">· {ROLE_LABELS[p.role] || p.role}</span></button>)}
          {list.length === 0 && <div className="px-3 py-2 text-sm text-slate-400">Няма съвпадение</div>}
        </div>
      )}
    </div>
  )
}

export default function CoordinatingTeamPage() {
  const supabase = createClient()
  const router = useRouter()
  const { toast } = useToast()

  const [years, setYears] = useState<Year[]>([])
  const [yearId, setYearId] = useState('')
  const [me, setMe] = useState<{ id: string; role: string; is_coordinator: boolean } | null>(null)
  const [members, setMembers] = useState<TeamMember[]>([])
  const [allStaff, setAllStaff] = useState<StaffMember[]>([])
  const [meetings, setMeetings] = useState<any[]>([])
  const [openDecisions, setOpenDecisions] = useState<any[]>([])
  const [oldSessions, setOldSessions] = useState<OldSession[]>([])
  const [newKids, setNewKids] = useState<any[]>([])
  const [noTeam, setNoTeam] = useState<any[]>([])
  const [docKinds, setDocKinds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [mtgReady, setMtgReady] = useState(true)

  // състав
  const [showMemberForm, setShowMemberForm] = useState(false)
  const [selectedStaff, setSelectedStaff] = useState('')
  const [roleInTeam, setRoleInTeam] = useState('')
  const [savingMember, setSavingMember] = useState(false)
  const [editMemberId, setEditMemberId] = useState<string | null>(null)
  const [editRole, setEditRole] = useState('')
  // ново заседание
  const [showNew, setShowNew] = useState(false)
  const [nDate, setNDate] = useState(todayIso())
  const [nTime, setNTime] = useState('')
  const [nPlace, setNPlace] = useState('')
  const [nPreset, setNPreset] = useState(1)
  const [creating, setCreating] = useState(false)
  const [folderBusy, setFolderBusy] = useState(false)
  const [showOld, setShowOld] = useState(false)

  const year = years.find(y => y.id === yearId)
  const isCurrent = !!year?.is_current
  const isMgmt = ['admin', 'zdud', 'director'].includes(me?.role || '')
  const isMember = !!me && members.some(m => m.staff_id === me.id)
  const canEditTeam = isMgmt && isCurrent
  const canLead = isMgmt || !!me?.is_coordinator || isMember

  useEffect(() => { init() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (yearId) loadYear(yearId) }, [yearId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function init() {
    const { data: { user } } = await supabase.auth.getUser()
    const [{ data: meRow }, { data: ys }, { data: staffData }] = await Promise.all([
      user ? supabase.from('staff_profiles').select('id, role, is_coordinator').eq('user_id', user.id).single() : Promise.resolve({ data: null }),
      supabase.from('academic_years').select('id, name, is_current').order('start_date', { ascending: false }),
      supabase.from('staff_profiles').select('id, first_name, middle_name, last_name, role, position').eq('is_active', true).order('last_name'),
    ])
    setMe(meRow as any)
    setYears((ys || []) as Year[])
    setAllStaff((staffData || []) as StaffMember[])
    const cur = (ys || []).find((y: any) => y.is_current) || (ys || [])[0]
    if (cur) setYearId(cur.id); else setLoading(false)
  }

  async function loadYear(yid: string) {
    setLoading(true)
    const isCur = years.find(y => y.id === yid)?.is_current
    const [{ data: teamData }, mtg, { data: old }, { data: docs }] = await Promise.all([
      supabase.from('coordinating_team').select('*, staff:staff_profiles(first_name, middle_name, last_name, role, position)')
        .eq('academic_year_id', yid).order('created_at'),
      supabase.from('mtg_meetings').select('id, meeting_no, meeting_date, start_time, title, status').eq('body', 'ke').eq('academic_year_id', yid)
        .order('meeting_date', { ascending: false }),
      supabase.from('coordinating_team_sessions').select('*').eq('academic_year_id', yid).order('session_date'),
      supabase.from('coordinating_team_documents').select('doc_type').eq('academic_year_id', yid),
    ])
    setMembers((teamData || []) as TeamMember[])
    setMtgReady(!mtg.error)
    setMeetings(mtg.data || [])
    setOldSessions((old || []) as OldSession[])
    setDocKinds(new Set((docs || []).map((d: any) => d.doc_type)))

    // решенията на екипа, които още не са приключени
    const { data: decs } = await supabase.from('mtg_decisions')
      .select('id, text, due_date, task_status, responsible_id, meeting:mtg_meetings!inner(id, body, meeting_no, meeting_date, status, academic_year_id)')
      .eq('meeting.body', 'ke').eq('meeting.status', 'final').eq('meeting.academic_year_id', yid)
      .in('task_status', ['open', 'reported', 'not_done']).neq('outcome', 'rejected').neq('kind', 'noted')
      .order('due_date', { ascending: true, nullsFirst: false })
    setOpenDecisions(decs || [])

    // табло — само за текущата година: нови деца без оценка и деца без ЕПЛР екип
    if (isCur) {
      const [{ data: kids }, { data: enr }, { data: teams }] = await Promise.all([
        supabase.from('students').select('id, first_name, last_name, created_at').eq('status', 'active').eq('is_new', true).order('created_at'),
        supabase.from('student_enrollments').select('student_id, student:students!inner(id, first_name, last_name, status), class:classes(name)')
          .eq('academic_year_id', yid).eq('student.status', 'active'),
        supabase.from('eplr_teams').select('student_id, psychologist_id, speech_therapist_id, rehabilitator_id, class_teacher_id').eq('academic_year_id', yid),
      ])
      setNewKids(kids || [])
      const withTeam = new Set((teams || []).filter((t: any) => t.psychologist_id || t.speech_therapist_id || t.rehabilitator_id || t.class_teacher_id).map((t: any) => t.student_id))
      setNoTeam((enr || []).filter((e: any) => !withTeam.has(e.student_id) && !/служебна/i.test(e.class?.name || ''))
        .map((e: any) => ({ ...e.student, className: e.class?.name || '' }))
        .sort((a: any, b: any) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, 'bg')))
    } else { setNewKids([]); setNoTeam([]) }
    setLoading(false)
  }

  const availableStaff = allStaff.filter(s => !members.find(m => m.staff_id === s.id))
  const nameOf = useMemo(() => new Map(allStaff.map(s => [s.id, `${s.first_name} ${s.last_name}`])), [allStaff])
  const today = todayIso()

  async function handleAddMember() {
    if (!selectedStaff) { toast('Избери служител', 'error'); return }
    setSavingMember(true)
    const { data, error } = await supabase.from('coordinating_team')
      .insert({ staff_id: selectedStaff, academic_year_id: yearId, role_in_team: roleInTeam || null })
      .select('*, staff:staff_profiles(first_name, middle_name, last_name, role, position)').single()
    if (error) { toast('Грешка при добавяне', 'error'); setSavingMember(false); return }
    await supabase.from('staff_profiles').update({ is_coordinator: true }).eq('id', selectedStaff)
    setMembers(prev => [...prev, data as TeamMember])
    setSelectedStaff(''); setRoleInTeam(''); setShowMemberForm(false); setSavingMember(false)
    toast('Членът е добавен в координиращия екип')
  }
  async function handleRemoveMember(member: TeamMember) {
    if (!await confirmDialog(`Премахни ${getFullName(member.staff)} от координиращия екип?`)) return
    const { error } = await supabase.from('coordinating_team').delete().eq('id', member.id)
    if (error) { toast('Грешка', 'error'); return }
    await supabase.from('staff_profiles').update({ is_coordinator: false }).eq('id', member.staff_id)
    setMembers(prev => prev.filter(m => m.id !== member.id))
    toast('Членът е премахнат от координиращия екип')
  }
  async function saveEditMember(member: TeamMember) {
    const { error } = await supabase.from('coordinating_team').update({ role_in_team: editRole.trim() || null }).eq('id', member.id)
    if (error) { toast('Грешка', 'error'); return }
    setMembers(prev => prev.map(m => m.id === member.id ? { ...m, role_in_team: editRole.trim() || null } : m))
    setEditMemberId(null); toast('Ролята е обновена')
  }

  // Ново заседание: в модула „Заседания“ (вид „Координиращ екип“) с готов дневен ред и членовете като присъстващи
  async function createMeeting() {
    if (!me) return
    setCreating(true)
    const preset = KE_PRESETS[nPreset]
    const lead = members.find(m => /председ|ръковод/i.test(m.role_in_team || ''))
    const secretary = members.find(m => /секретар|протокол/i.test(m.role_in_team || ''))
    const { data: m, error } = await supabase.from('mtg_meetings').insert({
      body: 'ke', academic_year_id: yearId, meeting_date: nDate, start_time: nTime || null, place: nPlace.trim() || null,
      title: preset ? preset.label : null, kind: 'regular', quorum_rule: 'half',
      chair_id: lead?.staff_id || me.id, secretary_id: secretary?.staff_id || null,
    }).select('id').single()
    if (error || !m) {
      setCreating(false)
      toast(/body_check|violates check/i.test(error?.message || '') ? 'Пуснете SQL файла 2026-12-10_coordinating_team_meetings.sql' : (error?.message || 'Грешка'), 'error')
      return
    }
    const its = preset?.items || []
    if (its.length) await supabase.from('mtg_items').insert(its.map((t, i) => ({ meeting_id: m.id, sort: i, title: t })))
    if (members.length) await supabase.from('mtg_attendance').insert(members.map((p, i) => ({ meeting_id: m.id, staff_id: p.staff_id, role: 'member', status: 'present', sort: i })))
    setCreating(false)
    router.push(`/meetings/${m.id}`)
  }

  async function folder() {
    setFolderBusy(true)
    const win = window.open('', '_blank')
    const r = await openTeamFolder(yearId)
    setFolderBusy(false)
    if (r.url && win) win.location.href = r.url
    else { win?.close(); toast(r.error || 'Папката не се отвори', 'error') }
  }

  async function oldProtocol(s: OldSession, idx: number) {
    await generateCommitteeProtocol({ name: 'Координиращ екип' }, s, members.map(m => ({ staff: m.staff, role: m.role_in_team })), idx + 1, year?.name || '')
  }

  const overdue = openDecisions.filter(d => d.due_date && d.due_date < today).length

  return (
    <div className="p-4 md:p-8 max-w-5xl">
      <BackButton />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold text-slate-800">Координиращ екип</h1>
          <div className="mt-1 flex items-center gap-2 text-sm text-slate-500">
            <History size={14} />
            <select value={yearId} onChange={e => setYearId(e.target.value)} className="bg-transparent text-slate-600 focus:outline-none">
              {years.map(y => <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (текуща)' : ''}</option>)}
            </select>
          </div>
        </div>
        {canLead && (
          <button onClick={folder} disabled={folderBusy || !yearId}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {folderBusy ? <Loader2 size={14} className="animate-spin" /> : <FolderOpen size={14} />} Папка в Drive
          </button>
        )}
      </div>

      {loading ? (
        <div className="card text-center py-12 text-slate-400 text-sm">Зареждане...</div>
      ) : (
        <div className="space-y-6">
          {/* ── ТАБЛО ── */}
          {isCurrent && (
            <div className="grid sm:grid-cols-3 gap-3">
              <DashCard icon={<UserPlus size={16} />} tone="amber" title="Нови деца без оценка" count={newKids.length}
                list={newKids.slice(0, 6).map(k => ({ id: k.id, label: `${k.first_name} ${k.last_name}`, href: `/students/${k.id}` }))}
                more={newKids.length > 6 ? newKids.length - 6 : 0} empty="Няма нови деца" />
              <DashCard icon={<Users size={16} />} tone="rose" title="Без ЕПЛР екип" count={noTeam.length}
                list={noTeam.slice(0, 6).map(k => ({ id: k.id, label: `${k.first_name} ${k.last_name}`, hint: k.className, href: `/students/${k.id}` }))}
                more={noTeam.length > 6 ? noTeam.length - 6 : 0} moreHref="/admin/eplr-assignment" empty="Всички деца имат екип" />
              <DashCard icon={<Gavel size={16} />} tone={overdue ? 'rose' : 'sky'} title={overdue ? `Решения — ${overdue} просрочени` : 'Неприключени решения'} count={openDecisions.length}
                list={openDecisions.slice(0, 6).map(d => ({ id: d.id, label: d.text || '—', hint: [d.responsible_id ? nameOf.get(d.responsible_id) : '', d.due_date ? `до ${dmy(d.due_date)}` : ''].filter(Boolean).join(' · '), href: `/meetings/${d.meeting.id}` }))}
                more={openDecisions.length > 6 ? openDecisions.length - 6 : 0} moreHref="/meetings?b=ke" empty="Няма неприключени решения" />
            </div>
          )}

          <div className="grid lg:grid-cols-[1fr_1.15fr] gap-6 items-start">
            {/* ── ЧЛЕНОВЕ ── */}
            <div className="card">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Star size={16} className="text-indigo-500" />
                  <h2 className="font-medium text-slate-700 text-sm">Членове ({members.length})</h2>
                </div>
                {canEditTeam && !showMemberForm && (
                  <button onClick={() => setShowMemberForm(true)} className="text-xs text-slate-400 hover:text-slate-700 flex items-center gap-1"><Plus size={12} /> Добави</button>
                )}
              </div>
              {showMemberForm && (
                <div className="mb-4 p-3 bg-indigo-50 rounded-lg space-y-2">
                  <PersonCombo people={availableStaff} value={selectedStaff} onChange={setSelectedStaff} placeholder="Търси служител по име..." />
                  <input className="input text-sm w-full" placeholder="Роля в екипа (Ръководител, Секретар...)" value={roleInTeam} onChange={e => setRoleInTeam(e.target.value)} />
                  <p className="text-xs text-indigo-600">Служителят запазва основната си роля и получава правата на координатор. „Ръководител“ води заседанията, „Секретар“ пише протокола.</p>
                  <div className="flex gap-2">
                    <button onClick={handleAddMember} disabled={savingMember} className="flex-1 py-1.5 rounded-lg text-xs font-medium text-white" style={{ backgroundColor: '#0f2240' }}>
                      {savingMember ? 'Запазване...' : 'Добави'}
                    </button>
                    <button onClick={() => { setShowMemberForm(false); setSelectedStaff(''); setRoleInTeam('') }} className="px-3 py-1.5 rounded-lg text-xs border border-slate-200 hover:bg-slate-100">Отказ</button>
                  </div>
                </div>
              )}
              {members.length === 0 ? <p className="text-sm text-slate-400">Няма определени членове</p> : (
                <div className="space-y-1">
                  {members.map(member => (
                    <div key={member.id} className="flex items-center justify-between gap-3 p-2 rounded-lg hover:bg-slate-50">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 text-xs font-bold flex-shrink-0">
                          {member.staff.first_name?.charAt(0)}{member.staff.last_name?.charAt(0)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-slate-800 truncate">{getFullName(member.staff)}</div>
                          {editMemberId === member.id ? (
                            <input autoFocus value={editRole} onChange={e => setEditRole(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveEditMember(member) }}
                              placeholder="Роля в екипа" className="mt-1 w-full text-xs rounded-md border border-slate-300 px-2 py-1 focus:outline-none focus:border-indigo-400" />
                          ) : (
                            <div className="text-xs text-slate-400">
                              {member.role_in_team && <span className="text-indigo-600 font-medium">{member.role_in_team} · </span>}
                              {member.staff.position || ROLE_LABELS[member.staff.role] || member.staff.role}
                            </div>
                          )}
                        </div>
                      </div>
                      {canEditTeam && (editMemberId === member.id ? (
                        <div className="flex gap-1 flex-shrink-0">
                          <button onClick={() => saveEditMember(member)} title="Запази" className="p-1.5 rounded-lg text-emerald-500 hover:bg-emerald-50"><Check size={14} /></button>
                          <button onClick={() => setEditMemberId(null)} title="Отказ" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={14} /></button>
                        </div>
                      ) : (
                        <div className="flex gap-1 flex-shrink-0">
                          <button onClick={() => { setEditMemberId(member.id); setEditRole(member.role_in_team || '') }} title="Редактирай ролята" className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"><Pencil size={14} /></button>
                          <button onClick={() => handleRemoveMember(member)} title="Премахни" className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50"><X size={14} /></button>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ── ЗАСЕДАНИЯ ── */}
            <div className="card">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Calendar size={16} className="text-slate-400" />
                  <h2 className="font-medium text-slate-700 text-sm">Заседания ({meetings.length})</h2>
                </div>
                {canLead && !showNew && mtgReady && (
                  <button onClick={() => setShowNew(true)} className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1"><Plus size={12} /> Ново заседание</button>
                )}
              </div>
              {!mtgReady && <p className="text-xs text-amber-700 mb-3">Пуснете SQL файла 2026-12-10_coordinating_team_meetings.sql, за да се водят заседанията с решения и протокол.</p>}

              {showNew && (
                <div className="mb-4 p-3 bg-slate-50 rounded-xl space-y-3 border border-slate-200">
                  <div className="grid grid-cols-3 gap-2">
                    <div><label className="label">Дата</label><input type="date" className="input" value={nDate} onChange={e => setNDate(e.target.value)} /></div>
                    <div><label className="label">Час</label><input type="time" className="input" value={nTime} onChange={e => setNTime(e.target.value)} /></div>
                    <div><label className="label">Място</label><input className="input" value={nPlace} onChange={e => setNPlace(e.target.value)} placeholder="напр. каб. 305" /></div>
                  </div>
                  <div>
                    <label className="label">Дневен ред</label>
                    <div className="flex flex-wrap gap-1.5">
                      {KE_PRESETS.map((p, i) => (
                        <button key={p.label} type="button" onClick={() => setNPreset(i)}
                          className={`px-2.5 py-1 rounded-lg text-xs border ${nPreset === i ? 'bg-[#0f2240] text-white border-[#0f2240]' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'}`}>{p.label}</button>
                      ))}
                      <button type="button" onClick={() => setNPreset(-1)}
                        className={`px-2.5 py-1 rounded-lg text-xs border ${nPreset === -1 ? 'bg-[#0f2240] text-white border-[#0f2240]' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'}`}>Празен</button>
                    </div>
                    {nPreset >= 0 && <ol className="mt-2 text-xs text-slate-500 list-decimal pl-5 space-y-0.5">{KE_PRESETS[nPreset].items.map(t => <li key={t}>{t}</li>)}</ol>}
                  </div>
                  <p className="text-xs text-slate-500">Членовете на екипа се добавят като присъстващи; всичко се променя в заседанието.</p>
                  <div className="flex gap-2">
                    <button onClick={createMeeting} disabled={creating || !nDate} className="flex-1 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-60" style={{ backgroundColor: '#0f2240' }}>
                      {creating ? 'Създаване…' : 'Създай и отвори'}
                    </button>
                    <button onClick={() => setShowNew(false)} className="px-4 py-2 rounded-lg text-sm border border-slate-200 hover:bg-slate-100">Отказ</button>
                  </div>
                </div>
              )}

              {meetings.length === 0 && !showNew ? <p className="text-sm text-slate-400">Няма заседания за годината</p> : (
                <div className="space-y-1.5">
                  {meetings.map(m => (
                    <Link key={m.id} href={`/meetings/${m.id}`} className="flex items-center gap-3 px-3 py-2 rounded-xl border border-slate-200 hover:border-slate-400 bg-white">
                      <span className="inline-flex flex-col items-center justify-center w-11 h-11 rounded-xl shrink-0 text-center bg-teal-50 text-teal-700">
                        <span className="text-[10px] font-semibold">КЕ</span>
                        <span className="text-[13px] font-semibold tabular-nums leading-none">{m.meeting_no ? `№${m.meeting_no}` : '—'}</span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-slate-800 truncate">{m.title || 'Заседание на координиращия екип'}</div>
                        <div className="text-xs text-slate-500 tabular-nums">{dmy(m.meeting_date)}{m.start_time ? `, ${String(m.start_time).slice(0, 5)} ч.` : ''}</div>
                      </div>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border shrink-0 ${MTG_TONE[m.status as keyof typeof MTG_TONE] || ''}`}>{MTG_STATUS[m.status as keyof typeof MTG_STATUS] || m.status}</span>
                      <ChevronRight size={14} className="text-slate-300 shrink-0" />
                    </Link>
                  ))}
                </div>
              )}

              {openDecisions.length > 0 && !isCurrent && (
                <div className="mt-4 space-y-1">
                  <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Неприключени решения</div>
                  {openDecisions.map(d => (
                    <div key={d.id} className="flex items-center gap-2 text-xs text-slate-600">
                      <span className={`px-1.5 rounded-full ${TASK_TONE[d.task_status as keyof typeof TASK_TONE]}`}>{TASK_LABEL[d.task_status as keyof typeof TASK_LABEL]}</span>
                      <span className="truncate">{d.text}</span>
                    </div>
                  ))}
                </div>
              )}

              {oldSessions.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <button onClick={() => setShowOld(v => !v)} className="text-xs text-slate-500 hover:text-slate-800">
                    {showOld ? '▾' : '▸'} Записи отпреди ({oldSessions.length}) — стар вид, само за преглед
                  </button>
                  {showOld && (
                    <div className="mt-2 space-y-2">
                      {oldSessions.map((s, idx) => (
                        <div key={s.id} className="rounded-xl border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
                          <div className="flex items-center justify-between">
                            <b className="text-slate-800">Заседание № {idx + 1} · {dmy(s.session_date)}</b>
                            <button onClick={() => oldProtocol(s, idx)} className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800"><Download size={12} /> Протокол</button>
                          </div>
                          {s.agenda && <p><span className="text-slate-400">Дневен ред:</span> {s.agenda}</p>}
                          {s.decisions && <p><span className="text-slate-400">Решения:</span> {s.decisions}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── ПЛАН, ДОКЛАД И ДОКУМЕНТИ ── */}
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2 text-xs">
              <span className={`px-2.5 py-1 rounded-full border ${docKinds.has('work_plan') ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                План за работа: {docKinds.has('work_plan') ? 'качен' : 'няма'}
              </span>
              <span className={`px-2.5 py-1 rounded-full border ${docKinds.has('annual_report') ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                Годишен доклад: {docKinds.has('annual_report') ? 'качен' : 'няма'}
              </span>
            </div>
            {yearId && <CoordinatingDocs academicYearId={yearId} />}
          </div>
        </div>
      )}
    </div>
  )
}

function DashCard({ icon, tone, title, count, list, more, moreHref, empty }: {
  icon: React.ReactNode; tone: 'amber' | 'rose' | 'sky'; title: string; count: number
  list: { id: string; label: string; hint?: string; href: string }[]; more: number; moreHref?: string; empty: string
}) {
  const T = { amber: 'text-amber-700 bg-amber-50', rose: 'text-rose-700 bg-rose-50', sky: 'text-sky-700 bg-sky-50' }[tone]
  return (
    <div className="card !p-4">
      <div className="flex items-center gap-2 mb-2">
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${count ? T : 'bg-slate-50 text-slate-400'}`}>{icon}</span>
        <span className="text-sm font-medium text-slate-700 flex-1">{title}</span>
        <span className={`text-lg font-semibold tabular-nums ${count ? '' : 'text-slate-300'}`}>{count}</span>
      </div>
      {count === 0 ? <p className="text-xs text-slate-400">{empty}</p> : (
        <ul className="space-y-0.5">
          {list.map(x => (
            <li key={x.id}><Link href={x.href} className="flex items-baseline gap-1.5 text-xs text-slate-700 hover:text-[#0f2240] hover:underline">
              <span className="truncate">{x.label}</span>{x.hint && <span className="text-slate-400 shrink-0 truncate max-w-[45%]">{x.hint}</span>}
            </Link></li>
          ))}
          {more > 0 && (moreHref
            ? <li><Link href={moreHref} className="text-xs text-sky-700 hover:underline">+ още {more}</Link></li>
            : <li className="text-xs text-slate-400">+ още {more}</li>)}
        </ul>
      )}
    </div>
  )
}
