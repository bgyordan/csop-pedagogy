'use client'
import { useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { createClient } from '@/lib/supabase/client'
import { smartMatch } from '@/lib/search'
import { useToast } from '@/components/ui/Toast'
import { Upload, Search, Loader2, EyeOff, Eye, Check, X, Cake, Flower2 } from 'lucide-react'
import { FEASTS, feastsForName, nextNameDay, type NdOverride } from '@/lib/namedays'

export interface BdStaff {
  id: string; first: string; middle: string; last: string; label: string
  day: number | null; month: number | null; hidden: boolean
  nd: NdOverride | null      // поправка на имения ден; null — автоматично по името
}

const MONTHS = ['Януари', 'Февруари', 'Март', 'Април', 'Май', 'Юни', 'Юли', 'Август', 'Септември', 'Октомври', 'Ноември', 'Декември']
const pad = (n: number) => String(n).padStart(2, '0')
const norm = (s: string) => s.toLowerCase().replace(/ѝ/g, 'и').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim()
const fullName = (s: BdStaff) => [s.first, s.middle, s.last].filter(Boolean).join(' ')

// „дд.мм“ (или „д.м“, „дд/мм“) → {day, month}; празно → null; грешно → 'bad'
function parseDM(v: string): { day: number; month: number } | null | 'bad' {
  const t = v.trim()
  if (!t) return null
  const m = t.match(/^(\d{1,2})[.\/\-\s](\d{1,2})\.?$/)
  if (!m) return 'bad'
  const day = +m[1], month = +m[2]
  if (month < 1 || month > 12 || day < 1 || day > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]) return 'bad'
  return { day, month }
}

// дата от справката: текст „1965-01-29T…“, „29.01.1965“, Date или число (Excel)
function dateDM(v: any): { day: number; month: number } | null {
  if (v == null || v === '') return null
  if (v instanceof Date && !isNaN(v.getTime())) return { day: v.getDate(), month: v.getMonth() + 1 }
  if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? { day: d.d, month: d.m } : null }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return { day: +m[3], month: +m[2] }
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/)
  if (m) return { day: +m[1], month: +m[2] }
  return null
}
// ЕГН → ден и месец (месец +20 за родени преди 1900, +40 — след 2000). Самото ЕГН не се пази никъде.
function egnDM(v: any): { day: number; month: number } | null {
  const s = String(v ?? '').replace(/\D/g, '')
  if (s.length !== 10) return null
  let month = +s.slice(2, 4)
  if (month > 40) month -= 40; else if (month > 20) month -= 20
  const day = +s.slice(4, 6)
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { day, month } : null
}

type Preview = { matched: { staff: BdStaff; day: number; month: number }[]; unmatched: string[] }

export default function BirthdaysClient({ staff: initial, canEditNd = true }: { staff: BdStaff[]; canEditNd?: boolean }) {
  const supabase = createClient()
  const { toast } = useToast()
  const [staff, setStaff] = useState(initial)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})   // въвеждане „дд.мм“ по колега
  const [preview, setPreview] = useState<Preview | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<'bd' | 'nd'>('bd')              // по рождени / по имени дни
  const [ndDraft, setNdDraft] = useState<Record<string, string>>({})  // „своя дата“ на имения ден, докато се пише

  // имен ден: null → автоматично (редът се трие), иначе друг празник / своя дата / не празнува
  const saveNd = async (s: BdStaff, o: NdOverride | null) => {
    const { error } = o
      ? await supabase.from('staff_namedays').upsert({ staff_id: s.id, ...o, updated_at: new Date().toISOString() })
      : await supabase.from('staff_namedays').delete().eq('staff_id', s.id)
    if (error) { toast(error.message, 'error'); return false }
    setStaff(p => p.map(x => x.id === s.id ? { ...x, nd: o } : x))
    return true
  }
  const onNdSelect = async (s: BdStaff, v: string) => {
    if (v === 'date') { setNdDraft(p => ({ ...p, [s.id]: s.nd?.day ? `${pad(s.nd.day)}.${pad(s.nd.month!)}` : '' })); return }
    setNdDraft(p => { const n = { ...p }; delete n[s.id]; return n })
    const o: NdOverride | null = v === '' ? null : v === 'off' ? { feast: null, day: null, month: null, off: true } : { feast: v, day: null, month: null, off: false }
    if (await saveNd(s, o)) toast(v === 'off' ? `${s.first} ${s.last} — не празнува имен ден` : 'Имен ден записан')
  }
  const commitNdDate = async (s: BdStaff) => {
    const v = ndDraft[s.id]
    if (v === undefined) return
    const dm = parseDM(v)
    if (dm === 'bad') { toast('Датата е във вид дд.мм — напр. 17.12', 'error'); return }
    if (!dm) return   // празно — остава отворено, нищо не се пише
    if (await saveNd(s, { feast: null, day: dm.day, month: dm.month, off: false })) toast(`${s.first} ${s.last} — имен ден ${pad(dm.day)}.${pad(dm.month)}`)
    setNdDraft(p => { const n = { ...p }; delete n[s.id]; return n })
  }

  const save = async (s: BdStaff, dm: { day: number; month: number } | null, hidden = s.hidden) => {
    const { error } = dm
      ? await supabase.from('staff_birthdays').upsert({ staff_id: s.id, day: dm.day, month: dm.month, hidden, updated_at: new Date().toISOString() })
      : await supabase.from('staff_birthdays').delete().eq('staff_id', s.id)
    if (error) { toast(error.message, 'error'); return false }
    setStaff(p => p.map(x => x.id === s.id ? { ...x, day: dm?.day ?? null, month: dm?.month ?? null, hidden: dm ? hidden : false } : x))
    return true
  }

  const commitDraft = async (s: BdStaff) => {
    const v = draft[s.id]
    if (v === undefined) return
    const dm = parseDM(v)
    if (dm === 'bad') { toast('Датата е във вид дд.мм — напр. 29.01', 'error'); return }
    const same = dm ? dm.day === s.day && dm.month === s.month : s.day == null
    if (!same && await save(s, dm)) toast(dm ? `${s.first} ${s.last} — ${pad(dm.day)}.${pad(dm.month)}` : 'Датата е махната')
    setDraft(p => { const n = { ...p }; delete n[s.id]; return n })
  }

  // ── зареждане от справката „Персонал“ на НЕИСПУО (Дата на раждане / ЕГН · Име · Фамилия) ──
  async function onFile(f: File) {
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true })
      const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' })
      const head = (rows[0] || []).map((h: any) => norm(String(h)))
      const col = (...names: string[]) => head.findIndex((h: string) => names.some(n => h === n || h.startsWith(n)))
      const cDate = col('дата на раждане', 'рождена дата'), cEgn = col('егн'), cFirst = col('име'), cLast = col('фамилия')
      const cFull = cFirst < 0 ? col('имена', 'трите имена', 'име, презиме и фамилия') : -1
      if ((cDate < 0 && cEgn < 0) || (cFirst < 0 && cFull < 0)) { toast('Не намирам колони „Дата на раждане“ (или „ЕГН“) и „Име“/„Фамилия“', 'error'); return }

      const byFirstLast = new Map<string, BdStaff[]>()
      staff.forEach(s => { const k = norm(`${s.first} ${s.last}`); byFirstLast.set(k, [...(byFirstLast.get(k) || []), s]) })
      const matched: Preview['matched'] = [], unmatched: string[] = []
      const seen = new Set<string>()
      rows.slice(1).forEach(r => {
        const parts = cFull >= 0 ? String(r[cFull]).trim().split(/\s+/) : [String(r[cFirst]).trim(), String(r[cLast]).trim()]
        const first = parts[0] || '', last = parts[parts.length - 1] || ''
        if (!first) return
        const dm = (cDate >= 0 ? dateDM(r[cDate]) : null) || (cEgn >= 0 ? egnDM(r[cEgn]) : null)
        const label = `${first} ${last}`.trim()
        if (!dm) { unmatched.push(`${label} (без дата)`); return }
        let hit = byFirstLast.get(norm(`${first} ${last}`)) || []
        // двойна фамилия („Иванова-Петрова“) — опит само по първата част
        if (!hit.length && last.includes('-')) hit = byFirstLast.get(norm(`${first} ${last.split('-')[0]}`)) || []
        if (hit.length !== 1) { unmatched.push(hit.length > 1 ? `${label} (повече от един колега)` : label); return }
        if (seen.has(hit[0].id)) return
        seen.add(hit[0].id)
        matched.push({ staff: hit[0], ...dm })
      })
      setPreview({ matched, unmatched })
    } catch (e: any) {
      toast('Файлът не може да се прочете: ' + (e?.message || e), 'error')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function applyPreview() {
    if (!preview) return
    setBusy(true)
    const now = new Date().toISOString()
    const { error } = await supabase.from('staff_birthdays').upsert(
      preview.matched.map(m => ({ staff_id: m.staff.id, day: m.day, month: m.month, hidden: m.staff.hidden, updated_at: now })))
    setBusy(false)
    if (error) { toast(error.message, 'error'); return }
    const by = new Map(preview.matched.map(m => [m.staff.id, m]))
    setStaff(p => p.map(s => by.has(s.id) ? { ...s, day: by.get(s.id)!.day, month: by.get(s.id)!.month } : s))
    toast(`Записани ${preview.matched.length} рождени дни`)
    setPreview(null)
  }

  // следващият имен ден на всеки колега (подвижните празници — за съответната година)
  const ndNext = useMemo(() => new Map(staff.map(s => [s.id, nextNameDay(s.first, s.nd)])), [staff])

  // ── по месеци, от текущия нататък; без дата — най-долу ──
  const groups = useMemo(() => {
    const cur = new Date().getMonth() + 1
    const list = staff.filter(s => !q || smartMatch(fullName(s), q))
    const dm = (s: BdStaff) => view === 'bd'
      ? (s.month != null ? { day: s.day!, month: s.month } : null)
      : (ndNext.get(s.id) || null)
    const out: { title: string; rows: BdStaff[] }[] = []
    for (let i = 0; i < 12; i++) {
      const m = ((cur - 1 + i) % 12) + 1
      const rows = list.filter(s => dm(s)?.month === m).sort((a, b) => (dm(a)!.day - dm(b)!.day) || a.first.localeCompare(b.first, 'bg'))
      if (rows.length) out.push({ title: MONTHS[m - 1], rows })
    }
    const none = list.filter(s => !dm(s))
    if (none.length) out.push({ title: view === 'bd' ? 'Без дата' : 'Без имен ден', rows: none })
    return out
  }, [staff, q, view, ndNext])
  const filled = staff.filter(s => s.month != null).length
  const ndFilled = staff.filter(s => ndNext.get(s.id)).length

  // клетка „имен ден“: падащо меню (автоматично / друг празник / своя дата / не празнува) + поле за своя дата
  const nameDayCell = (s: BdStaff) => {
    const mine = feastsForName(s.first)
    const nx = ndNext.get(s.id)
    const dmOf = (key: string) => { const n = nextNameDay(s.first, { feast: key, day: null, month: null, off: false }); return n ? ` ${pad(n.day)}.${pad(n.month)}` : '' }
    const editing = ndDraft[s.id] !== undefined
    const value = editing ? 'date' : !s.nd ? '' : s.nd.off ? 'off' : s.nd.day ? 'date' : (s.nd.feast || '')
    const others = FEASTS.filter(f => !mine.includes(f))
    return (
      <div className="flex items-center gap-1.5 w-full sm:w-auto">
        <Flower2 size={13} className={`shrink-0 ${nx ? 'text-emerald-500' : 'text-slate-300'}`} />
        <select value={value} disabled={!canEditNd} onChange={e => onNdSelect(s, e.target.value)}
          title={nx ? `${nx.title} — ${pad(nx.day)}.${pad(nx.month)}` : 'Няма имен ден'}
          className={`w-full sm:w-56 px-2 py-1 border border-slate-200 rounded-lg text-[12.5px] bg-white focus:outline-none focus:border-[#0f2240] ${!s.nd && !mine.length ? 'text-slate-400' : 'text-slate-700'} disabled:opacity-60`}>
          <option value="">{mine.length ? `по името: ${mine[0].title}${dmOf(mine[0].key)}` : '— името не е в календара —'}</option>
          {mine.length > 1 && (
            <optgroup label="Друг празник за името">
              {mine.slice(1).map(f => <option key={f.key} value={f.key}>{f.title}{dmOf(f.key)}</option>)}
            </optgroup>
          )}
          <optgroup label="Всички празници">
            {others.map(f => <option key={f.key} value={f.key}>{f.title}{dmOf(f.key)}</option>)}
          </optgroup>
          <option value="date">своя дата…</option>
          <option value="off">не празнува</option>
        </select>
        {value === 'date' && (
          <input value={ndDraft[s.id] ?? (s.nd?.day ? `${pad(s.nd.day)}.${pad(s.nd.month!)}` : '')} placeholder="дд.мм" inputMode="numeric" autoFocus={editing}
            onChange={e => setNdDraft(p => ({ ...p, [s.id]: e.target.value }))}
            onBlur={() => commitNdDate(s)}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
            className="w-16 px-2 py-1 border border-slate-200 rounded-lg text-sm text-center tabular-nums focus:outline-none focus:border-[#0f2240]" />
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Търси колега…"
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-sm bg-white focus:outline-none focus:border-[#0f2240]" />
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-[12.5px]">
          <button onClick={() => setView('bd')} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg ${view === 'bd' ? 'bg-[#0f2240] text-white' : 'text-slate-600'}`}>
            <Cake size={13} /> по рождени дни
          </button>
          <button onClick={() => setView('nd')} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg ${view === 'nd' ? 'bg-[#0f2240] text-white' : 'text-slate-600'}`}>
            <Flower2 size={13} /> по имени дни
          </button>
        </div>
        <span className="text-[12px] text-slate-500">{view === 'bd' ? `${filled} от ${staff.length} с дата` : `${ndFilled} от ${staff.length} с имен ден`}</span>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => e.target.files?.[0] && onFile(e.target.files[0])} />
        <button onClick={() => fileRef.current?.click()} title="Справката „Персонал“ от НЕИСПУО (Дата на раждане или ЕГН, Име, Фамилия)"
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm text-[#0f2240] hover:border-[#0f2240]">
          <Upload size={14} /> Зареди от НЕИСПУО
        </button>
      </div>

      {preview && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 space-y-2">
          <div className="text-sm text-slate-800">
            Разпознати <b className="font-semibold">{preview.matched.length}</b> колеги
            {preview.unmatched.length > 0 && <> · без съвпадение <b className="font-semibold">{preview.unmatched.length}</b></>}
          </div>
          {preview.unmatched.length > 0 && (
            <details className="text-[12.5px] text-slate-600">
              <summary className="cursor-pointer text-slate-500">кои не са разпознати (въведете ги на ръка)</summary>
              <div className="mt-1 flex flex-wrap gap-1">{preview.unmatched.map((u, i) => <span key={i} className="px-1.5 py-0.5 rounded-md bg-white border border-slate-200">{u}</span>)}</div>
            </details>
          )}
          <p className="text-[12px] text-slate-500">Записват се само денят и месецът. Вече въведените се заменят с данните от файла.</p>
          <div className="flex gap-2 pt-1">
            <button onClick={applyPreview} disabled={busy || !preview.matched.length}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f2240] text-white text-sm disabled:opacity-50">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Запиши {preview.matched.length}
            </button>
            <button onClick={() => setPreview(null)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-600">
              <X size={14} /> Отказ
            </button>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {groups.map(g => (
          <div key={g.title} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-100 text-[11px] uppercase tracking-wider text-slate-500">{g.title}</div>
            <div className="divide-y divide-slate-50">
              {g.rows.map(s => {
                const v = draft[s.id] ?? (s.day ? `${pad(s.day)}.${pad(s.month!)}` : '')
                return (
                  <div key={s.id} className={`flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 px-4 py-2 ${s.hidden ? 'opacity-60' : ''}`}>
                    <div className="flex-1 min-w-[140px]">
                      <div className="text-sm text-slate-800 truncate">{s.first} {s.last}</div>
                      <div className="text-[11.5px] text-slate-400 truncate">{s.label}</div>
                    </div>
                    <input value={v} placeholder="дд.мм" inputMode="numeric"
                      onChange={e => setDraft(p => ({ ...p, [s.id]: e.target.value }))}
                      onBlur={() => commitDraft(s)}
                      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                      className="w-20 px-2 py-1 border border-slate-200 rounded-lg text-sm text-center tabular-nums focus:outline-none focus:border-[#0f2240]" />
                    <button disabled={s.day == null} onClick={() => save(s, { day: s.day!, month: s.month! }, !s.hidden)}
                      title={s.hidden ? 'Скрит от таблото — покажи' : 'Не показвай на таблото (колегата не желае)'}
                      className={`p-1.5 rounded-lg border ${s.hidden ? 'border-slate-300 text-slate-600' : 'border-transparent text-slate-300 hover:text-slate-600'} disabled:invisible`}>
                      {s.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    {nameDayCell(s)}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
