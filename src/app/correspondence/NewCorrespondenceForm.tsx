'use client'
import React, { useState, useRef, useEffect, useMemo } from 'react'
import { smartMatch } from '@/lib/search'
import { canSubstitute, canBeSubstituted } from '@/lib/pedagogues'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { generateNpLeaveOrder } from '@/lib/docx-substitution'
import { saveKtParts } from '@/app/substitutions/actions'
import KtPartsEditor, { ktPartsError } from '@/components/KtPartsEditor'
import { ktLabel, type KtPart } from '@/lib/kt'
import { FileDrop, useFormKeys, KeysHint } from '@/components/registry/FormParts'
import { X, Loader2, User, GraduationCap, ChevronDown, ArrowDownLeft, ArrowUpRight, Zap, ClipboardList, FileText } from 'lucide-react'
import { notify, confirmDialog } from '@/components/ui/Toast'
import { inst } from '@/lib/institution'
// Деловодна година: 15.09 – 14.09 следващата
function deloYearBounds(ref: Date): { start: string; end: string } {
  const y = ref.getFullYear()
  const m = ref.getMonth() + 1
  const d = ref.getDate()
  const afterStart = m > 9 || (m === 9 && d >= 15)
  const startYear = afterStart ? y : y - 1
  const iso = (yy: number, mm: number, dd: number) =>
    `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  return { start: iso(startYear, 9, 15), end: iso(startYear + 1, 9, 14) }
}
async function nextSeqCorr(supabase: any, direction: string, start: string, end: string): Promise<number> {
  const { data } = await supabase.from('correspondence')
    .select('seq').eq('direction', direction).gte('date', start).lte('date', end)
    .order('seq', { ascending: false, nullsFirst: false }).limit(1)
  const maxSeq = data && data[0] && typeof data[0].seq === 'number' ? data[0].seq : 0
  return maxSeq + 1
}
// Пореден номер за заповеди (РД) за деловодната година
async function nextSeqOrders(supabase: any, start: string, end: string): Promise<number> {
  const { data } = await supabase.from('orders')
    .select('seq').gte('date', start).lte('date', end)
    .order('seq', { ascending: false, nullsFirst: false }).limit(1)
  const maxSeq = data && data[0] && typeof data[0].seq === 'number' ? data[0].seq : 0
  return maxSeq + 1
}
// Бързи сценарии
const QUICK_SCENARIOS: Record<string, {
  label: string
  icon: 'staff' | 'student'
  index: string
  template: string
  directions: ('incoming' | 'outgoing')[]
  dossierDocType?: string
}> = {
  vacation: { label: 'Отпуск', icon: 'staff', index: 'ЛС-02', template: 'Заявление за отпуск', directions: ['incoming'] },
  vacation_np: { label: 'НП отпуск', icon: 'staff', index: 'ЛС-02', template: 'НП „Без свободен час" – заявление за отпуск', directions: ['incoming'] },
  enrollment: { label: 'Прием', icon: 'student', index: 'УВД-09', template: 'Заявление за прием на {name}', directions: ['incoming'], dossierDocType: 'enrollment_application' },
  coud: { label: 'ЦОУД', icon: 'student', index: 'УВД-12', template: 'Молба за ЦОУД на {name}', directions: ['incoming'], dossierDocType: 'coud_application' },
}
const EXTERNAL_SUGGESTIONS = [
  'МОН — Министерство на образованието и науката',
  'РУО — Варна', 'Община Варна', 'РЦПППО — Варна',
  'Агенция за социално подпомагане', 'РЗОК — Варна',
  'НОИ — Варна', 'Дирекция "Социално подпомагане"',
]
type Direction = 'incoming' | 'outgoing'
interface NomenclatureItem {
  id: string
  section_code: string
  item_code: string
  name: string
  retention_years: string
  quick_incoming?: boolean
  quick_outgoing?: boolean
}
interface Props {
  totalCount: number
  currentUserId: string
  students: { id: string; first_name: string; last_name: string }[]
  staff: { id: string; first_name: string; last_name: string; role?: string | null; teaching?: boolean }[]
  nomenclature: NomenclatureItem[]
  direction: Direction
  /** Попълване на резервиран номер: същата форма със сценариите, но записът се обновява (номерът и датата остават) */
  reserved?: any
  onClose: () => void
  onSaved: () => void
}

// Реюзабъл комбо за избор на човек (търсене + списък)
function PersonCombo({ people, value, onChange, placeholder, excludeId }: {
  people: { id: string; first_name: string; last_name: string }[]
  value: string
  onChange: (id: string) => void
  placeholder: string
  excludeId?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [q, setQ] = React.useState('')
  const selected = people.find(p => p.id === value)
  const list = people
    .filter(p => p.id !== excludeId)
    .filter(p => smartMatch(`${p.first_name} ${p.last_name}`, q))
    .sort((a, b) => a.first_name.localeCompare(b.first_name, 'bg'))
    .slice(0, 40)
  return (
    <div className="relative">
      <input type="text"
        value={selected ? `${selected.first_name} ${selected.last_name}` : q}
        onChange={e => { setQ(e.target.value); onChange(''); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        className="input w-full" />
      {selected && (
        <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { onChange(''); setQ('') }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"><X size={14} /></button>
      )}
      {open && !selected && (
        <div className="absolute z-30 mt-1 w-full max-h-52 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg">
          {list.map(p => (
            <button key={p.id} type="button" onMouseDown={e => e.preventDefault()}
              onClick={() => { onChange(p.id); setOpen(false); setQ('') }}
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-slate-50 text-slate-700">
              {p.first_name} {p.last_name}
            </button>
          ))}
          {list.length === 0 && <div className="px-3 py-2 text-xs text-slate-400">Няма съвпадение</div>}
        </div>
      )}
    </div>
  )
}

export default function NewCorrespondenceForm({
  totalCount, currentUserId, students, staff, nomenclature, direction, reserved, onClose, onSaved
}: Props) {
  const router = useRouter()
  const supabase = createClient()
  const descRef = useRef<HTMLTextAreaElement>(null)
  const [saving, setSaving] = useState(false)
  const [saveAction, setSaveAction] = useState<'save_close' | 'save_new'>('save_close')
  const rootRef = useRef<HTMLDivElement>(null)
  useFormKeys(rootRef, onClose)
  const [scenario, setScenario] = useState<string | null>(null)
  const [folderIndex, setFolderIndex] = useState('')
  const [docDate, setDocDate] = useState(reserved?.date || new Date().toISOString().split('T')[0])
  // подсказки за „От кого“ / „До кого“: колегите (по име) + институциите
  const personSuggestions = useMemo<string[]>(() => [
    ...staff.map(x => `${x.first_name} ${x.last_name}`).sort((a, b) => a.localeCompare(b, 'bg')),
    ...EXTERNAL_SUGGESTIONS,
  ], [staff])
  const [fromWhom, setFromWhom] = useState('')
  const [toWhom, setToWhom] = useState('')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState<string>(reserved?.description || '')
  const [studentId, setStudentId] = useState('')
  // „+ Нов ученик“ при прием — детето се създава направо от деловодството
  const [extraStudents, setExtraStudents] = useState<{ id: string; first_name: string; last_name: string }[]>([])
  const allStudents = [...students, ...extraStudents]
  const [showNewStud, setShowNewStud] = useState(false)
  const [ns, setNs] = useState({ first: '', middle: '', last: '', birth: '', parent: '', relation: 'майка', phone: '' })
  const [nsSaving, setNsSaving] = useState(false)
  // Защита от двойно добавяне: докато се пишат име и фамилия — търсим вече съществуващи деца
  // (всички години, вкл. архивирани). Съвпадение по име+фамилия+дата на раждане → не се създава ново.
  type Dup = { id: string; first_name: string; middle_name: string | null; last_name: string; birth_date: string | null; status: string | null; cls: string }
  const [dups, setDups] = useState<Dup[]>([])
  const normName = (x: string) => x.trim().replace(/\s+/g, ' ').toLowerCase()
  useEffect(() => {
    const f = normName(ns.first), l = normName(ns.last)
    if (!showNewStud || f.length < 2 || l.length < 2) { setDups([]); return }
    const esc = (x: string) => x.replace(/[%_\\]/g, m => '\\' + m)
    const t = setTimeout(async () => {
      const sel = 'id, first_name, middle_name, last_name, birth_date, status, student_enrollments(academic_year_id, class:classes(name))'
      const qs = [supabase.from('students').select(sel).ilike('first_name', esc(f)).ilike('last_name', esc(l)).limit(10)]
      // и същата фамилия + същата дата (напр. „Ники“ / „Николай“)
      if (ns.birth) qs.push(supabase.from('students').select(sel).ilike('last_name', esc(l)).eq('birth_date', ns.birth).limit(10))
      const res = await Promise.all(qs)
      const seen = new Set<string>()
      const out: Dup[] = []
      res.forEach(r => (r.data || []).forEach((x: any) => {
        if (seen.has(x.id)) return
        seen.add(x.id)
        const enr = (x.student_enrollments || []).slice(-1)[0]
        out.push({ id: x.id, first_name: x.first_name, middle_name: x.middle_name, last_name: x.last_name, birth_date: x.birth_date, status: x.status, cls: enr?.class?.name || '' })
      }))
      setDups(out)
    }, 300)
    return () => clearTimeout(t)
  }, [ns.first, ns.last, ns.birth, showNewStud]) // eslint-disable-line react-hooks/exhaustive-deps
  const exactDup = dups.find(d => normName(d.first_name) === normName(ns.first) && normName(d.last_name) === normName(ns.last) && !!ns.birth && d.birth_date === ns.birth)
  function pickExisting(d: Dup) {
    const st = { id: d.id, first_name: d.first_name, last_name: d.last_name }
    if (!allStudents.some(x => x.id === d.id)) setExtraStudents(prev => [...prev, st])
    setShowNewStud(false)
    setDups([])
    setNs({ first: '', middle: '', last: '', birth: '', parent: '', relation: 'майка', phone: '' })
    handleStudentSelect(d.id, st)
  }
  const [staffId, setStaffId] = useState('')
  const [guardians, setGuardians] = useState<{ full_name: string; relation: string }[]>([])
  const [uploadedFile, setUploadedFile] = useState<File | null>(null)
  const [nomSearch, setNomSearch] = useState('')
  const [showAllNom, setShowAllNom] = useState(false)
  const [addToDossier, setAddToDossier] = useState(true)
  const [createOrder, setCreateOrder] = useState(false)
    const [ktArticle, setKtArticle] = useState('155')
  // отпуск по няколко члена (само при „Период“) — напр. 2 дни чл. 155 + 2 дни чл. 160
  const [ktParts, setKtParts] = useState<KtPart[]>([])
  // Заместване (само сценарий отпуск, опционално)
  const [substituteId, setSubstituteId] = useState('')
  const [subFrom, setSubFrom] = useState('')
  const [subTo, setSubTo] = useState('')
  // Отпуск в НЯКОЛКО ПЕРИОДА по едно заявление (напр. 02–04.11 и 07–10.11; един ден = от и до еднакви) —
  // по един ред в „Отсъствия и замествания“ за всеки период, свързани с leave_group (един заместник, една заповед)
  const [separateDays, setSeparateDays] = useState(false)
  const [leaveRanges, setLeaveRanges] = useState<{ from: string; to: string }[]>([])
  const [rFrom, setRFrom] = useState('')
  const [rTo, setRTo] = useState('')
  const leavePeriods: { from: string; to: string }[] = separateDays
    ? [...leaveRanges].sort((a, b) => a.from.localeCompare(b.from))
    : (subFrom && subTo ? [{ from: subFrom, to: subTo }] : [])
  function addRange() {
    const f = rFrom, t = rTo || rFrom
    if (!f) return
    if (t < f) { notify('„До“ е преди „от“.'); return }
    if (leaveRanges.some(r => f <= r.to && t >= r.from)) { notify('Периодът се застъпва с вече добавен.'); return }
    setLeaveRanges(prev => [...prev, { from: f, to: t }]); setRFrom(''); setRTo('')
  }
  const leaveFirst = leavePeriods[0]?.from || ''
  const leaveLast = leavePeriods[leavePeriods.length - 1]?.to || ''
  const fmtD = (d: string) => d.split('-').reverse().join('.')
  const leaveLabel = separateDays
    ? leavePeriods.map(p => p.from === p.to ? fmtD(p.from) : `${fmtD(p.from)}–${fmtD(p.to)}`).join(', ')
    : (subFrom && subTo ? `${fmtD(subFrom)}–${fmtD(subTo)}` : '')
  const currentYear = new Date().getFullYear()
  const activeScenario = scenario ? QUICK_SCENARIOS[scenario] : null
    const isVacation = scenario === 'vacation' || scenario === 'vacation_np'
  const isNp = scenario === 'vacation_np'
  const selectedNomItem = nomenclature.find(n => n.item_code === folderIndex)
  const [nextNumVal, setNextNumVal] = useState<number | null>(null)
  useEffect(() => {
    const { start, end } = deloYearBounds(new Date(docDate))
    nextSeqCorr(supabase, direction, start, end).then(setNextNumVal)
  }, [docDate, direction])
  const nextNum = nextNumVal !== null ? String(nextNumVal).padStart(3, '0') : '???'
  const nextNumPreview = `${nextNum}/${docDate.split('-').reverse().join('.')}г.`
  const dirLabel = direction === 'incoming' ? 'Входящ' : 'Изходящ'
  const dirIcon = direction === 'incoming' ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />
  useEffect(() => {
    if (descRef.current) {
      descRef.current.style.height = 'auto'
      descRef.current.style.height = descRef.current.scrollHeight + 'px'
    }
  }, [description])
  const filteredNom = nomenclature.filter(n =>
    !nomSearch || smartMatch(n.item_code, nomSearch) || smartMatch(n.name, nomSearch)
  )
  const nomBySection = filteredNom.reduce((acc, item) => {
    if (!acc[item.section_code]) acc[item.section_code] = []
    acc[item.section_code].push(item)
    return acc
  }, {} as Record<string, NomenclatureItem[]>)
  // Бързи индекси от настройките
  const quickCodes = nomenclature
    .filter(n => direction === 'incoming' ? n.quick_incoming : n.quick_outgoing)
    .map(n => n.item_code)
  // Сценарии валидни за тази посока
  const availableScenarios = Object.entries(QUICK_SCENARIOS)
    .filter(([_, s]) => s.directions.includes(direction))
  function selectScenario(key: string) {
    if (scenario === key) {
      // Изключване
      setScenario(null)
      setFolderIndex('')
      setSubject('')
      setFromWhom('')
      setToWhom('')
      setStudentId('')
      setStaffId('')
      setGuardians([])
      return
    }
    const s = QUICK_SCENARIOS[key]
    setScenario(key)
    setFolderIndex(s.index)
    setSubject('')
    setFromWhom('')
    setToWhom('')
    setStudentId('')
    setStaffId('')
    setGuardians([])
    setCreateOrder(false)
  }
  // отсъстващият може ли да бъде заместван (учител / възпитател или всеки с часове — разписание / ИЧ / план)
  const absentCanBeSubstituted = canBeSubstituted(staff.find(x => x.id === staffId))
  // всеки отпуск влиза в регистъра „Отсъствия и замествания“ → вижда се в „Днес отсъстват“;
  // от помощния персонал — само помощниците на учителя (с тях класните планират деня), не хигиенистите и др.
  const absentProfile: any = staff.find(x => x.id === staffId)
  const absentRole = absentProfile?.role
  const absentIsAssistant = absentRole === 'support' && String(absentProfile?.position || '').toLowerCase().includes('помощник')
  const absentInRegister = !!staffId && (absentRole !== 'support' || absentIsAssistant)
  function handleStaffSelect(id: string) {
    setStaffId(id)
    const s = staff.find(x => x.id === id)
    if (s && activeScenario) {
      setSubject(activeScenario.template)
      setFromWhom(`${s.first_name} ${s.last_name}`)
    }
  }
  async function createIntakeStudent() {
    if (!ns.first.trim() || !ns.last.trim() || !ns.birth) return
    if (nsSaving) return
    // същото име, фамилия и дата на раждане → това е същото дете, не се създава ново
    if (exactDup) { notify('Това дете вече е в системата — изберете го от списъка „Вече има…“.'); return }
    if (dups.length > 0 && !(await confirmDialog(
      `В системата вече има ${dups.length === 1 ? 'дете' : 'деца'} с това име (с друга дата на раждане). Сигурни ли сте, че е друго дете?`,
      { title: 'Възможно е детето вече да е въведено', confirmLabel: 'Да, друго дете е' },
    ))) return
    setNsSaving(true)
    const { data: year } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
    const { data: st, error } = await supabase.from('students').insert({
      first_name: ns.first.trim(), middle_name: ns.middle.trim() || null, last_name: ns.last.trim(),
      birth_date: ns.birth, status: 'active', is_new: true,
    }).select('id, first_name, last_name').single()
    if (error || !st) { setNsSaving(false); notify('Грешка при добавяне на ученика: ' + (error?.message || '')); return }
    // временно в Служебна паралелка — класът се определя по-късно
    if (year) {
      const { data: sl } = await supabase.from('classes').select('id').eq('academic_year_id', year.id).ilike('name', 'служебна').limit(1).maybeSingle()
      if (sl) await supabase.from('student_enrollments').insert({ student_id: st.id, class_id: sl.id, academic_year_id: year.id })
    }
    if (ns.parent.trim()) {
      await supabase.from('student_guardians').insert({ student_id: st.id, full_name: ns.parent.trim(), relation: ns.relation, phone: ns.phone.trim() || null })
    }
    setExtraStudents(prev => [...prev, st])
    setShowNewStud(false)
    setNs({ first: '', middle: '', last: '', birth: '', parent: '', relation: 'майка', phone: '' })
    setNsSaving(false)
    await handleStudentSelect(st.id, st)
  }

  async function handleStudentSelect(id: string, justCreated?: { id: string; first_name: string; last_name: string }) {
    setStudentId(id)
    setFromWhom('')
    const s = justCreated || allStudents.find(x => x.id === id)
    if (s && activeScenario) {
      setSubject(activeScenario.template.replace('{name}', `${s.first_name} ${s.last_name}`))
    }
    // Зареди родителите на ученика
    const { data } = await supabase.from('student_guardians')
      .select('full_name, relation').eq('student_id', id).order('relation')
    setGuardians(data || [])
    // Ако има само един родител — налей го автоматично
    if (data && data.length === 1) {
      setFromWhom(data[0].full_name)
    }
  }
  // Заявление по НП (Приложение № 1), попълнено със служителя, вида отпуск и периода
  async function downloadNpApplication() {
    const p = staff.find(x => x.id === staffId)
    const { data: prof } = await supabase.from('staff_profiles').select('position').eq('id', staffId).maybeSingle()
    const { generateNpLeaveApplication } = await import('@/lib/docx-substitution')
    const { NP_LEAVE_KIND, leaveDaysInfo } = await import('@/lib/np-leave')
    const info = leaveDaysInfo(leaveFirst, leaveLast)
    await generateNpLeaveApplication({
      name: p ? `${p.first_name} ${p.last_name}` : fromWhom, position: prof?.position || '',
      leaveKind: NP_LEAVE_KIND[ktArticle] || '', days: separateDays ? (leavePeriods.reduce((a, p) => a + (leaveDaysInfo(p.from, p.to).days || 0), 0) || null) : info.days || null,
      forYear: (leaveFirst || docDate).slice(0, 4), dateFrom: leaveFirst, dateTo: leaveLast, reason: '',
      backOn: info.backOn, inNumber: reserved?.number, inDate: docDate, signedOn: docDate,
    })
  }

  // частите важат само при отпуск за период (не при отделни дни)
  const partsUsed: KtPart[] = isVacation && !separateDays ? ktParts : []

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!subject) { notify('Моля попълнете темата.'); return }
    if (partsUsed.length > 0) { const kErr = ktPartsError(partsUsed, subFrom, subTo); if (kErr) { notify(kErr); return } }
    if (isVacation && absentInRegister && leavePeriods.length === 0) { notify(separateDays ? 'Моля добавете поне един ден на отпуска.' : 'Моля попълнете периода на отпуска (от – до).'); return }
    setSaving(true)
    const { start: dStart, end: dEnd } = deloYearBounds(new Date(docDate))
    // Резервиран номер: номерът и поредността остават същите, записът се обновява
    const seq = reserved ? reserved.seq : await nextSeqCorr(supabase, direction, dStart, dEnd)
    const num = String(seq).padStart(3, '0')
    const docNumber = reserved ? reserved.number : `${num}/${docDate.split('-').reverse().join('.')}г.`
    let fileUrl = '', fileName = ''
    if (uploadedFile) {
      const ext = uploadedFile.name.split('.').pop()
      const filePath = `correspondence/${currentYear}/${direction}/${Date.now()}.${ext}`
      const { error: uploadError } = await supabase.storage.from('documents').upload(filePath, uploadedFile, { upsert: true })
      if (!uploadError) { fileUrl = filePath; fileName = uploadedFile.name }
    }
    const row = {
      number: docNumber,
      date: docDate,
      direction,
      nomenclature_item: folderIndex || null,
      from_whom: fromWhom || null,
      to_whom: toWhom || null,
      subject,
      description: (isVacation && substituteId && leaveLabel)
        ? `Заместник: ${(staff.find(x => x.id === substituteId)?.first_name || '')} ${(staff.find(x => x.id === substituteId)?.last_name || '')}, ${leaveLabel}${description ? ' · ' + description : ''}`.trim()
        : (isVacation && separateDays && leaveLabel)
          ? `Отпуск в периоди: ${leaveLabel}${description ? ' · ' + description : ''}`
          : (description || null),
      file_url: fileUrl || null,
      file_name: fileName || null,
      student_id: studentId || null,
      staff_id: staffId || null,
      created_by: currentUserId,
      status: 'active',
      seq,
    }
    const { data: savedDoc, error } = reserved
      ? await supabase.from('correspondence').update({ ...row, created_by: undefined, is_reserved: false }).eq('id', reserved.id).select('id').maybeSingle()
      : await supabase.from('correspondence').insert(row).select('id').maybeSingle()
    if (error) { notify(`Грешка: ${error.message}`); setSaving(false); return }
    const docId: string | null = (savedDoc as any)?.id || reserved?.id || null

    // Автоматична заповед за отпуск (сценарий vacation, отметка включена)
    if (isVacation && createOrder) {
      try {
        const oSeq = await nextSeqOrders(supabase, dStart, dEnd)
        const oNum = String(oSeq).padStart(3, '0')
        const orderNumber = `${oNum}/${docDate.split('-').reverse().join('.')}г.`
        await supabase.from('orders').insert({
          number: orderNumber,
          date: docDate,
          title: `Заповед за отпуск на ${fromWhom || ''}`.trim(),
          nomenclature_item: 'РД-10',
          description: `Издадена въз основа на Вх. ${docNumber} · Отпуск по ${ktLabel(ktArticle, partsUsed)} КТ${separateDays && leavePeriods.length > 1 ? ` · периоди: ${leaveLabel}` : ''}`,
                    file_url: fileUrl || null,
          file_name: fileName || null,
                    created_by: currentUserId,
          seq: oSeq,
        })
        if (isNp) {
          try {
            await generateNpLeaveOrder({
              orderNumber, absentName: fromWhom || '', absentPosition: '',
                            ktArticle, ktParts: partsUsed, dateFrom: leaveFirst || docDate, dateTo: leaveLast || docDate, workDays: 0,
              periods: separateDays && leavePeriods.length > 1 ? leavePeriods : undefined,
              leaveRef: `Заявление вх. № ${docNumber}`, zdudName: inst().zdud,
            })
          } catch (_) {}
        }
      } catch (_) { /* заповедта не бива да блокира деловодството */ }
    }

// Отпуск → регистър „Отсъствия и замествания“: ВИНАГИ (с или без заместник), за да се вижда кой отсъства.
    // Специалистите се водят „не се замества“; НП — само за учители и възпитатели.
    if ((isVacation && absentInRegister && leavePeriods.length > 0) || (isNp && absentCanBeSubstituted)) {
      try {
        // няколко периода → по един ред за всеки период (свързани с leave_group); иначе един ред
        const all = leavePeriods.length > 0 ? leavePeriods : [{ from: docDate, to: docDate }]
        // без втори запис за дни, за които вече има заместване на същия служител (иначе часовете се удвояват)
        const { data: existing } = staffId
          ? await supabase.from('substitutions').select('date_from, date_to').eq('absent_staff_id', staffId)
              .lte('date_from', all.reduce((a, p) => p.to > a ? p.to : a, all[0].to)).gte('date_to', all.reduce((a, p) => p.from < a ? p.from : a, all[0].from))
          : { data: [] as any[] }
        const periods = all.filter(p => !(existing || []).some((e: any) => p.from <= e.date_to && p.to >= e.date_from))
        if (periods.length > 0) {
          // crypto.randomUUID липсва при отваряне без https (напр. по IP адрес) — тогава ръчно
          const uuid = () => (typeof crypto !== 'undefined' && (crypto as any).randomUUID) ? (crypto as any).randomUUID()
            : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16) })
          const group = periods.length > 1 ? uuid() : null
          // период изцяло в неучебни дни (ваканция, празници) → само отсъствие: без заместник и без заповед
          const lo = periods.reduce((a, p) => p.from < a ? p.from : a, periods[0].from)
          const hi = periods.reduce((a, p) => p.to > a ? p.to : a, periods[0].to)
          const { data: cal } = await supabase.from('academic_calendar_days').select('date, is_school_day').gte('date', lo).lte('date', hi)
          const holiday = (p: { from: string; to: string }) => {
            const inR = (cal || []).filter((d: any) => d.date >= p.from && d.date <= p.to)
            return inR.length > 0 && !inR.some((d: any) => d.is_school_day)
          }
          const mk = (withGroup: boolean) => periods.map(p => ({
          ...(withGroup && group ? { leave_group: group } : {}),
          absent_staff_id: staffId || null,
          kt_article: ktArticle,
          substitute_staff_id: absentCanBeSubstituted && !holiday(p) ? (substituteId || null) : null,
          no_order_needed: holiday(p),
          date_from: p.from,
          date_to: p.to,
          reason: 'vacation',
          bsch_eligible: isNp && absentCanBeSubstituted,
          leave_order_date: docDate,
          created_by: currentUserId,
        }))
          let insRes: any = await supabase.from('substitutions').insert(mk(true)).select('id')
          // преди SQL файла 2026-11-06_substitutions_leave_group.sql — без връзката между периодите
          if (insRes.error && group && /leave_group/.test(insRes.error.message || '')) insRes = await supabase.from('substitutions').insert(mk(false)).select('id')
          if (insRes.error) throw new Error(insRes.error.message)
          const ins = insRes.data
          // връзка към молбата (преди SQL файла 2026-12-08_substitutions_correspondence_link.sql — тихо се пропуска)
          if (docId && ins?.length) await supabase.from('substitutions').update({ correspondence_id: docId }).in('id', ins.map((x: any) => x.id))
          // части с друг член — към записа за периода
          if (partsUsed.length > 0 && ins?.length === 1) await saveKtParts(ins[0].id, partsUsed)
        }
      } catch (e: any) {
        // документът и заповедта вече са записани — само казваме ясно, че отсъствието не влезе
        notify(`Документът е заведен, но отсъствието НЕ се записа в „Отсъствия и замествания“ (${e?.message || 'грешка'}). Въведете го там с „+ Ново отсъствие“.`)
      }
    }

    // Прикачване към досието на ученика (заявление за прием / ЦОУД)
    if (uploadedFile && studentId && activeScenario?.icon === 'student' && activeScenario.dossierDocType && addToDossier) {
      try {
        const ext = uploadedFile.name.split('.').pop()
        const dossierPath = `${studentId}/${Date.now()}_delo.${ext}`
        const { error: dossierUploadErr } = await supabase.storage
          .from('student-dossiers').upload(dossierPath, uploadedFile)
        if (!dossierUploadErr) {
          await supabase.from('student_attachments').insert({
            student_id: studentId,
            file_name: uploadedFile.name,
            file_path: dossierPath,
            file_size: uploadedFile.size,
            doc_type: activeScenario.dossierDocType,
            uploaded_by: currentUserId,
            valid_until_year: null,
          })
        }
      } catch (_) { /* прикачването към досието не бива да блокира деловодството */ }
    }

    setSaving(false)
    router.refresh()
    if (saveAction === 'save_new') {
      setScenario(null); setFolderIndex('')
      setSeparateDays(false); setLeaveRanges([]); setRFrom(''); setRTo('')
      setDocDate(new Date().toISOString().split('T')[0])
      setFromWhom(''); setToWhom(''); setSubject(''); setDescription('')
      setStudentId(''); setStaffId(''); setUploadedFile(null)
      setGuardians([])
      setNomSearch(''); setShowAllNom(false)
      setAddToDossier(true)
      setCreateOrder(false)
    } else {
      onSaved()
    }
  }
  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
           <div ref={rootRef} className="bg-white rounded-3xl border border-slate-200/80 max-w-4xl w-full shadow-2xl flex flex-col" style={{ maxHeight: '92vh' }}>
        {/* Хедър */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 flex-shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 border border-slate-200 px-2.5 py-1 rounded-lg bg-slate-50">
                {dirIcon}{dirLabel}
              </span>
              <h3 className="text-[11px] text-slate-500 uppercase tracking-widest">Деловодно вписване</h3>
            </div>
            <p className="text-lg font-medium text-[#0f2240] tabular-nums leading-tight mt-1.5 flex items-center gap-2">{reserved ? reserved.number : nextNumPreview}{reserved && <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">попълване на резервиран номер</span>}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 hover:bg-slate-100 rounded-xl text-slate-400 transition-colors">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid md:grid-cols-[1.2fr_1fr] gap-6">
          <div className="space-y-4 min-w-0">
            {/* Бързо регистриране */}
            {availableScenarios.length > 0 && (
              <div>
                <h4 className="text-[11px] font-semibold text-[#0f2240] uppercase tracking-widest flex items-center gap-2 mb-2.5"><Zap size={12} /><span>Бързо регистриране</span><span className="flex-1 h-px bg-slate-200" /></h4>
                <div className="flex flex-wrap gap-1">
                  {availableScenarios.map(([key, s]) => (
                    <button key={key} type="button" onClick={() => selectScenario(key)}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border whitespace-nowrap transition-all ${
                        scenario === key
                          ? 'bg-[#0f2240] text-white border-[#0f2240]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}>
                      {s.icon === 'staff' ? <User size={11} /> : <GraduationCap size={11} />}
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <h4 className="text-[11px] font-semibold text-[#0f2240] uppercase tracking-widest flex items-center gap-2"><span>Данни</span><span className="flex-1 h-px bg-slate-200" /></h4>
            {/* Дата */}
            <div>
              <label className="block text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5">Дата *</label>
              <input type="date" value={docDate} onChange={e => setDocDate(e.target.value)} required disabled={!!reserved}
                title={reserved ? 'Датата е част от резервирания номер' : undefined} className="input w-44 text-xs disabled:opacity-70" />
            </div>
            {/* Сценарий: служител */}
            {activeScenario?.icon === 'staff' && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <label className="block text-[11px] font-medium text-slate-600 uppercase tracking-wider flex items-center gap-1">
                  <User size={11} /> Служител *
                </label>
                <PersonCombo people={staff} value={staffId} onChange={handleStaffSelect} placeholder="Служител — търси по име…" />
                {subject && <div className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2">{subject}</div>}
                               {/* Вид отпуск / член от КТ */}
                {isVacation && (
                  <div className="pt-1">
                    <label className="block text-[11px] text-slate-500 mb-1">Вид отпуск / член от КТ</label>
                    <select value={ktArticle} onChange={e => setKtArticle(e.target.value)}
                      className="input text-xs cursor-pointer">
                      <option value="155">чл. 155 и чл. 156 – платен годишен отпуск</option>
                      <option value="157">чл. 157 – отпуск при събития (брак, кръводаряване и др.)</option>
                      <option value="159">чл. 159 – отпуск за обучение</option>
                      <option value="160">чл. 160 – неплатен отпуск</option>
                      <option value="162">чл. 162 – временна неработоспособност (болничен)</option>
                      <option value="168">чл. 168 – отглеждане на дете</option>
                      <option value="169">чл. 169 – осиновяване</option>
                      <option value="170">чл. 170 – граждански/обществени задължения</option>
                      <option value="176">чл. 176 – по други причини</option>
                    </select>
                  </div>
                )}
                {/* Автоматична заповед за отпуск */}
                {isVacation && (
                  <label className="flex items-start gap-2 pt-1 cursor-pointer select-none">
                    <input type="checkbox" checked={createOrder} onChange={e => setCreateOrder(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-[#0f2240] mt-0.5" />
                    <span className="text-[11px] text-slate-600 leading-snug">
                      Създай и <strong>заповед за отпуск</strong> (РД-10) с общия файл
                    </span>
                  </label>
                )}
                {/* НП: заявлението по Приложение № 1 — попълнено, за подпис (различно от общото) */}
                {isNp && staffId && (
                  <button type="button" onClick={downloadNpApplication}
                    className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-700 hover:border-[#0f2240]">
                    <FileText size={12} /> Заявление по НП (Прил. 1) — Word за подпис
                  </button>
                )}
                {/* Период на отпуска — винаги (от него зависи „Днес отсъстват“) */}
                {isVacation && absentInRegister && (
                  <div className="pt-2 mt-1 border-t border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="text-[11px] font-medium text-slate-600 uppercase tracking-wider">{separateDays ? 'Периоди на отпуска *' : 'Период на отпуска *'}</div>
                      <div className="flex rounded-full bg-slate-100 p-0.5 text-[10px]">
                        <button type="button" onClick={() => setSeparateDays(false)}
                          className={`px-2 py-0.5 rounded-full transition ${!separateDays ? 'bg-white shadow-sm text-[#0f2240]' : 'text-slate-500'}`}>Период</button>
                        <button type="button" onClick={() => setSeparateDays(true)}
                          className={`px-2 py-0.5 rounded-full transition ${separateDays ? 'bg-white shadow-sm text-[#0f2240]' : 'text-slate-500'}`}>Няколко периода</button>
                      </div>
                    </div>
                    {separateDays ? (
                      <div className="space-y-1.5">
                        <div className="flex items-end gap-2">
                          <div className="flex-1">
                            <label className="block text-[10px] text-slate-400 mb-0.5">От</label>
                            <input type="date" value={rFrom} onChange={e => { setRFrom(e.target.value); if (rTo && e.target.value > rTo) setRTo('') }} className="input w-full text-xs" />
                          </div>
                          <div className="flex-1">
                            <label className="block text-[10px] text-slate-400 mb-0.5">До (за един ден — празно)</label>
                            <input type="date" value={rTo} min={rFrom || undefined} onChange={e => setRTo(e.target.value)} className="input w-full text-xs" />
                          </div>
                          <button type="button" disabled={!rFrom} onClick={addRange}
                            className="text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 text-[#0f2240] hover:bg-slate-50 disabled:opacity-40">+ Добави</button>
                        </div>
                        {leaveRanges.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {[...leaveRanges].sort((a, b) => a.from.localeCompare(b.from)).map(r => (
                              <span key={r.from} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                {r.from === r.to ? fmtD(r.from) : `${fmtD(r.from)} – ${fmtD(r.to)}`}
                                <button type="button" onClick={() => setLeaveRanges(prev => prev.filter(x => x.from !== r.from))} className="text-slate-400 hover:text-red-500">×</button>
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-400">Всеки период — свой ред в „Отсъствия и замествания“; заместникът и заповедта за заместване са общи.</div>
                      </div>
                    ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <label className="block text-[10px] text-slate-400 mb-0.5">От</label>
                        <input type="date" value={subFrom} onChange={e => { setSubFrom(e.target.value); if (subTo && e.target.value > subTo) setSubTo('') }} className="input w-full text-xs" />
                      </div>
                      <div className="flex-1">
                        <label className="block text-[10px] text-slate-400 mb-0.5">До</label>
                        <input type="date" value={subTo} min={subFrom || undefined} onChange={e => setSubTo(e.target.value)} className="input w-full text-xs" />
                      </div>
                    </div>
                    )}
                    {!separateDays && (
                      <KtPartsEditor parts={ktParts} onChange={setKtParts} from={subFrom} to={subTo} base={ktArticle} />
                    )}
                    {!absentCanBeSubstituted && (
                      <div className="text-[11px] text-slate-500">Не се замества — колегите ще го видят в „Днес отсъстват“.</div>
                    )}
                  </div>
                )}
                {/* Заместник (по избор) — само за учители и възпитатели */}
                {isVacation && absentCanBeSubstituted && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-slate-600 uppercase tracking-wider">Заместник (по избор)</div>
                    <PersonCombo people={staff.filter(s => canSubstitute(s.role))} value={substituteId} excludeId={staffId}
                      onChange={(id) => setSubstituteId(id)}
                      placeholder="Заместник — търси по име…" />
                    <div className="text-[10px] text-slate-400">Ако още няма — остави празно, после се задава в „Отсъствия и замествания“.</div>
                  </div>
                )}
              </div>
            )}
            {/* Сценарий: ученик */}
            {activeScenario?.icon === 'student' && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <label className="block text-[11px] font-medium text-slate-600 uppercase tracking-wider flex items-center gap-1">
                  <GraduationCap size={11} /> Ученик *
                </label>
                <PersonCombo people={allStudents} value={studentId} onChange={(id) => id ? handleStudentSelect(id) : setStudentId('')} placeholder="Ученик — търси по име…" />
                {scenario === 'enrollment' && !studentId && !showNewStud && (
                  <button type="button" onClick={() => setShowNewStud(true)}
                    className="text-[12px] text-[#0f2240] hover:underline">+ Нов ученик (още го няма в системата)</button>
                )}
                {scenario === 'enrollment' && !studentId && showNewStud && (
                  <div className="reveal-panel space-y-2">
                    <div className="grid grid-cols-3 gap-1.5">
                      <input value={ns.first} onChange={e => setNs({ ...ns, first: e.target.value })} placeholder="Име *" className="input text-xs" />
                      <input value={ns.middle} onChange={e => setNs({ ...ns, middle: e.target.value })} placeholder="Презиме" className="input text-xs" />
                      <input value={ns.last} onChange={e => setNs({ ...ns, last: e.target.value })} placeholder="Фамилия *" className="input text-xs" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label className="text-[11px] text-slate-500 shrink-0">Роден(а) *</label>
                      <input type="date" value={ns.birth} onChange={e => setNs({ ...ns, birth: e.target.value })} className="input text-xs w-40" />
                    </div>
                    <div className="grid grid-cols-[1fr_110px] gap-1.5">
                      <input value={ns.parent} onChange={e => setNs({ ...ns, parent: e.target.value })} placeholder="Родител — име и фамилия" className="input text-xs" />
                      <select value={ns.relation} onChange={e => setNs({ ...ns, relation: e.target.value })} className="input text-xs cursor-pointer">
                        {['майка', 'баща', 'настойник', 'баба', 'дядо', 'приемен родител', 'друг'].map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    <input value={ns.phone} onChange={e => setNs({ ...ns, phone: e.target.value })} placeholder="Телефон на родителя" className="input text-xs w-full" />
                    {dups.length > 0 && (
                      <div className={`rounded-lg border px-2.5 py-2 space-y-1 ${exactDup ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
                        <div className={`text-[11px] font-medium ${exactDup ? 'text-amber-800' : 'text-slate-600'}`}>
                          {exactDup ? 'Това дете вече е в системата — изберете го:' : 'Вече има дете с това име — не е ли то?'}
                        </div>
                        {dups.map(d => (
                          <div key={d.id} className="flex items-center gap-2 text-[11px]">
                            <span className="min-w-0 truncate text-slate-800">{d.first_name}{d.middle_name ? ` ${d.middle_name}` : ''} {d.last_name}</span>
                            <span className="text-slate-500 shrink-0">{d.birth_date ? d.birth_date.split('-').reverse().join('.') : '—'}</span>
                            {d.cls && <span className="text-slate-400 shrink-0">{d.cls}</span>}
                            {d.status === 'archived' && <span className="text-[10px] px-1.5 rounded-full border border-slate-300 text-slate-500 shrink-0">архив</span>}
                            <button type="button" onClick={() => pickExisting(d)}
                              className="ml-auto shrink-0 px-2 py-0.5 rounded-md border border-[#0f2240]/30 text-[#0f2240] bg-white hover:bg-slate-50">Това е — избери</button>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-[10px] text-slate-400">Детето влиза като „ново“ в Служебна паралелка. Останалото (паралелка, форма, училище, ЕПЛР) се попълва после.</p>
                    <div className="flex justify-end gap-1.5">
                      <button type="button" onClick={() => setShowNewStud(false)} className="px-2.5 py-1 rounded-lg text-[11px] border border-slate-200 text-slate-600 hover:bg-slate-50">Отказ</button>
                      <button type="button" onClick={createIntakeStudent} disabled={nsSaving || !!exactDup || !ns.first.trim() || !ns.last.trim() || !ns.birth}
                        title={exactDup ? 'Детето вече е в системата — изберете го отгоре' : undefined}
                        className="px-3 py-1 rounded-lg text-[11px] text-white disabled:opacity-50" style={{ backgroundColor: '#0f2240' }}>
                        {nsSaving ? 'Добавяне…' : 'Добави ученика'}
                      </button>
                    </div>
                  </div>
                )}
                {studentId && (
                  <>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5 pt-1">От кого (родител/настойник) *</label>
                    <input type="text" list="guardian-list" value={fromWhom} onChange={e => setFromWhom(e.target.value)} required
                      className="input w-full" />
                    <datalist id="guardian-list">
                      {guardians.map((g, i) => (
                        <option key={i} value={g.full_name}>{g.relation}</option>
                      ))}
                    </datalist>
                    {guardians.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {guardians.map((g, i) => (
                          <button key={i} type="button" onClick={() => setFromWhom(g.full_name)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] border transition-all ${
                              fromWhom === g.full_name ? 'bg-[#0f2240] text-white border-[#0f2240]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}>
                            {g.full_name} <span className="opacity-60">({g.relation})</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {guardians.length === 0 && (
                      <p className="text-[11px] text-slate-400">Няма записани родители за този ученик — въведете ръчно.</p>
                    )}
                  </>
                )}
                {subject && <div className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2">{subject}</div>}
                {/* Прикачи към досие */}
                {uploadedFile && (
                  <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                    <input type="checkbox" checked={addToDossier} onChange={e => setAddToDossier(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-[#0f2240]" />
                    <span className="text-[11px] text-slate-600">Прикачи файла и към <strong>досието</strong> на ученика</span>
                  </label>
                )}
              </div>
            )}
            {/* Стандартни полета */}
            {!activeScenario && (
              <div className="space-y-3">
                {direction === 'incoming' ? (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5">От кого *</label>
                    <input autoFocus type="text" list="from-list" value={fromWhom} onChange={e => setFromWhom(e.target.value)}
                      required placeholder="институция или лице" className="input w-full" />
                    <datalist id="from-list">{personSuggestions.map(s => <option key={s} value={s} />)}</datalist>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5">До кого *</label>
                    <input autoFocus type="text" list="to-list" value={toWhom} onChange={e => setToWhom(e.target.value)}
                      required placeholder="институция или лице" className="input w-full" />
                    <datalist id="to-list">{personSuggestions.map(s => <option key={s} value={s} />)}</datalist>
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5">Относно *</label>
                  <input type="text" value={subject} onChange={e => setSubject(e.target.value)}
                    required placeholder="кратко съдържание" className="input w-full" />
                </div>
              </div>
            )}
            {activeScenario && !subject && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5">Относно *</label>
                <input type="text" value={subject} onChange={e => setSubject(e.target.value)}
                  required className="input w-full" />
              </div>
            )}
          </div>
          <div className="space-y-4 min-w-0 md:border-l md:border-slate-200 md:pl-6">
            {/* Бележки */}
            <h4 className="text-[11px] font-semibold text-[#0f2240] uppercase tracking-widest flex items-center gap-2"><span>Бележка</span><span className="flex-1 h-px bg-slate-200" /></h4>
            <textarea ref={descRef} rows={1} value={description} onChange={e => setDescription(e.target.value)}
              placeholder="по желание"
              className="input w-full resize-none overflow-hidden min-h-[72px]" />
            {/* Архивен индекс */}
            <div>
              <h4 className="text-[11px] font-semibold text-[#0f2240] uppercase tracking-widest flex items-center gap-2 mb-2.5"><span>Архивен индекс</span>{activeScenario && <span className="normal-case tracking-normal font-normal text-slate-400">зададен автоматично</span>}<span className="flex-1 h-px bg-slate-200" /></h4>
              {activeScenario ? (
                selectedNomItem && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs w-fit">
                    <span className="font-medium text-[#0f2240]">{folderIndex}</span>
                    <span className="text-slate-500 truncate">{selectedNomItem.name}</span>
                  </div>
                )
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {quickCodes.map(code => {
                      const item = nomenclature.find(n => n.item_code === code)
                      if (!item) return null
                      return (
                        <button key={code} type="button" onClick={() => setFolderIndex(folderIndex === code ? '' : code)} title={item.name}
                          className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                            folderIndex === code ? 'bg-[#0f2240] text-white border-[#0f2240]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}>
                          {code}
                        </button>
                      )
                    })}
                    <button type="button" onClick={() => setShowAllNom(!showAllNom)}
                      className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${showAllNom ? 'bg-slate-200 border-slate-300' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}`}>
                      <ChevronDown size={12} className={`transition-transform ${showAllNom ? 'rotate-180' : ''}`} />
                      Всички...
                    </button>
                  </div>
                  {showAllNom && (
                    <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2 mb-2">
                      <input autoFocus placeholder="Търси по код или наименование..."
                        value={nomSearch} onChange={e => setNomSearch(e.target.value)}
                        className="input w-full text-xs" />
                      <div className="max-h-36 overflow-y-auto space-y-2">
                        {Object.entries(nomBySection).map(([section, items]) => (
                          <div key={section}>
                            <div className="text-[10px] font-medium text-slate-400 uppercase px-2 mb-1">{section}</div>
                            {items.map(item => (
                              <button key={item.item_code} type="button"
                                onClick={() => { setFolderIndex(item.item_code); setShowAllNom(false); setNomSearch('') }}
                                className={`w-full text-left px-3 py-1.5 rounded-lg text-xs transition-colors ${
                                  folderIndex === item.item_code ? 'bg-[#0f2240] text-white' : 'hover:bg-white text-slate-700'
                                }`}>
                                <span className="font-medium">{item.item_code}</span>
                                <span className="ml-2 opacity-70">{item.name}</span>
                              </button>
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {selectedNomItem && !activeScenario && (
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs w-fit">
                      <span className="font-medium text-[#0f2240]">{folderIndex}</span>
                      <span className="text-slate-500 truncate">{selectedNomItem.name}</span>
                    </div>
                  )}
                </>
              )}
            </div>
            <div>
              <h4 className="text-[11px] font-semibold text-[#0f2240] uppercase tracking-widest flex items-center gap-2"><span>Файл</span><span className="flex-1 h-px bg-slate-200" /></h4>
              <div className="mt-3"><FileDrop file={uploadedFile} onFile={setUploadedFile} /></div>
            </div>
          </div>
          </div>
          </div>
          {/* Бутони */}
          <div className="flex gap-2 justify-end items-center px-6 py-4 border-t border-slate-100 flex-shrink-0 bg-white rounded-b-3xl">
            <KeysHint submitLabel="регистрира" />
            <button type="button" onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium transition-colors">
              Отказ
            </button>
            {!reserved && <button type="submit" disabled={saving} onClick={() => setSaveAction('save_new')}
              className="px-4 py-2 border border-[#0f2240] text-[#0f2240] rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 hover:bg-slate-50 transition-colors">
              {saving && saveAction === 'save_new' && <Loader2 size={12} className="animate-spin" />}
              Регистрирай и нов
            </button>}
            <button type="submit" disabled={saving} data-primary onClick={() => setSaveAction('save_close')}
              className="px-5 py-2 text-white rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 shadow-sm hover:opacity-90 transition-opacity"
              style={{ backgroundColor: '#0f2240' }}>
              {saving && saveAction === 'save_close' && <Loader2 size={12} className="animate-spin" />}
              {saving ? 'Записване…' : reserved ? 'Запиши в резервирания номер' : direction === 'incoming' ? 'Регистрирай входящ' : 'Регистрирай изходящ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
