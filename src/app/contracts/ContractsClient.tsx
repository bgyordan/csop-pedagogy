'use client'

import { useState, useMemo, useEffect } from 'react'
import * as XLSX from 'xlsx'
import { createClient } from '@/lib/supabase/client'
import { Plus, Search, FileSignature, ChevronLeft, ChevronRight, X, Download, CornerDownRight, RefreshCw, Pencil } from 'lucide-react'
import { Hl, SortHeader, FileAndActions, ChipGroup, EmptyState } from '@/components/registry/RegistryParts'
import { PANEL_WIDTH_CLS } from '@/components/registry/SidePanel'
import { smartMatch } from '@/lib/search'
import {
  CONTRACT_KINDS, kindLabel, basisLabel, termLabel, STATUS_LABEL, contractStatus, effectiveEndOf, todayIso,
  type ContractStatus,
} from '@/lib/contracts'
import ContractForm from './ContractForm'
import ViewContractModal from './ViewContractModal'

type Staff = { id: string; first_name: string; last_name: string }
interface Props {
  contracts: any[]
  canEdit: boolean
  currentUserId: string
  staff: Staff[]
}

// № · Дата · Контрагент · Предмет · Срок/състояние · Файл/действия
const GRID = 'md:grid-cols-[minmax(110px,130px)_92px_minmax(0,1fr)_minmax(0,1.4fr)_170px_150px]'
const PAGE = 25
type SortKey = 'date' | 'counterparty' | 'end'
const fmt = (d?: string | null) => d ? d.split('-').reverse().join('.') : ''
const STATUS_TONE: Record<ContractStatus, { dot: string; text: string; chip: string }> = {
  active: { dot: 'bg-emerald-400', text: 'text-slate-700', chip: '' },
  open: { dot: 'bg-emerald-400', text: 'text-slate-600', chip: '' },
  expiring: { dot: 'bg-amber-400', text: 'text-amber-700', chip: 'bg-amber-50 text-amber-700 border border-amber-200' },
  // срокът е минал — договорът просто е приключил (не е грешка): сиво, не червено. Действието е преди края („Изтичат“).
  expired: { dot: 'bg-slate-300', text: 'text-slate-500', chip: 'bg-slate-100 text-slate-500 border border-slate-200' },
  terminated: { dot: 'bg-slate-300', text: 'text-slate-500', chip: 'bg-slate-100 text-slate-600 border border-slate-200' },
}

export default function ContractsClient({ contracts, canEdit, currentUserId, staff }: Props) {
  const supabase = createClient()
  const today = todayIso()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | 'current' | ContractStatus>('current')
  const [kind, setKind] = useState('')
  const [resp, setResp] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('date')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [viewItem, setViewItem] = useState<any | null>(null)
  const [form, setForm] = useState<{ item?: any; parentId?: string } | null>(null)
  const [pg, setPg] = useState(1)

  const staffName = useMemo(() => new Map(staff.map(s => [s.id, `${s.first_name} ${s.last_name}`])), [staff])

  // анексите — под основния договор; състоянието — по най-късния край на договора и анексите му
  const { tops, annexesOf, info } = useMemo(() => {
    const annexesOf = new Map<string, any[]>()
    contracts.forEach(c => { if (c.parent_id) annexesOf.set(c.parent_id, [...(annexesOf.get(c.parent_id) || []), c]) })
    annexesOf.forEach(l => l.sort((a, b) => String(a.date).localeCompare(String(b.date))))
    const ids = new Set(contracts.map(c => c.id))
    const tops = contracts.filter(c => !c.parent_id || !ids.has(c.parent_id))
    const info = new Map<string, { end: string | null; status: ContractStatus; daysLeft: number | null; noticeBy: string | null }>()
    contracts.forEach(c => {
      const end = c.parent_id ? (c.end_date || null) : effectiveEndOf(c, annexesOf.get(c.id) || [])
      info.set(c.id, { end, ...contractStatus(c, end, today) })
    })
    return { tops, annexesOf, info }
  }, [contracts, today])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tops.length, current: 0, active: 0, open: 0, expiring: 0, expired: 0, terminated: 0 }
    tops.forEach(t => { const s = info.get(t.id)!.status; c[s]++; if (s !== 'expired' && s !== 'terminated') c.current++ })
    return c
  }, [tops, info])

  const view = useMemo(() => {
    const q = search.trim()
    const hit = (c: any) => !q || [c.number, c.counterparty, c.subject, c.counterparty_eik, c.description].some(v => smartMatch(v, q))
    let l = tops.filter(c => {
      const s = info.get(c.id)!.status
      if (status === 'current' && (s === 'expired' || s === 'terminated')) return false
      if (status !== 'all' && status !== 'current' && s !== status) return false
      if (kind && c.kind !== kind) return false
      if (resp && c.responsible_id !== resp) return false
      return hit(c) || (annexesOf.get(c.id) || []).some(hit)
    })
    l = [...l].sort((a, b) => {
      let r = 0
      if (sortKey === 'counterparty') r = String(a.counterparty || '').localeCompare(String(b.counterparty || ''), 'bg')
      else if (sortKey === 'end') r = String(info.get(a.id)!.end || '9999').localeCompare(String(info.get(b.id)!.end || '9999'))
      else r = String(a.date || '').localeCompare(String(b.date || '')) || String(a.number).localeCompare(String(b.number))
      return sortDir === 'asc' ? r : -r
    })
    return l
  }, [tops, info, annexesOf, search, status, kind, resp, sortKey, sortDir])

  useEffect(() => { setPg(1) }, [search, status, kind, resp, sortKey, sortDir])
  const pages = Math.max(1, Math.ceil(view.length / PAGE))
  const rows = view.slice((pg - 1) * PAGE, pg * PAGE)

  const sortValue = `${sortKey}_${sortDir}`
  function onSort(next: string) {
    if (!next) { setSortKey('date'); setSortDir('desc'); return }
    const i = next.lastIndexOf('_')
    setSortKey(next.slice(0, i) as SortKey); setSortDir(next.slice(i + 1) as 'asc' | 'desc')
  }

  async function openFile(path: string) {
    const win = window.open('', '_blank')
    const { data } = await supabase.storage.from('documents').createSignedUrl(path, 120)
    if (data?.signedUrl && win) win.location.href = data.signedUrl
    else if (win) win.close()
  }

  // Регистърът в Excel — каквото е филтрирано (с анексите)
  function exportXlsx() {
    const out: any[] = []
    const line = (c: any, annexTo?: string) => {
      const i = info.get(c.id)!
      out.push({
        '№': c.number, 'Дата': fmt(c.date), 'Анекс към': annexTo || '', 'Вид': kindLabel(c.kind),
        'Контрагент': c.counterparty, 'ЕИК': c.counterparty_eik || '', 'Предмет': c.subject,
        'Стойност без ДДС, €': c.value_net ?? '', 'Стойност с ДДС, €': c.value_gross ?? '', 'Основание': basisLabel(c.basis),
        'Начало': fmt(c.start_date), 'Срок': termLabel(c.term_type) + (c.term_value ? ` ${c.term_value}` : ''),
        'Край': fmt(i.end), 'Автоматично подновяване': c.auto_renew ? 'да' : '', 'Предизвестие, дни': c.notice_days ?? '',
        'Отговорник': c.responsible_id ? staffName.get(c.responsible_id) || '' : '',
        'Състояние': STATUS_LABEL[i.status], 'Прекратен на': fmt(c.terminated_on), 'Причина': c.termination_reason || '',
        'Бележки': c.description || '', 'Файл': c.file_name ? 'да' : 'няма',
      })
    }
    view.forEach(c => { line(c); (annexesOf.get(c.id) || []).forEach(a => line(a, c.number)) })
    const ws = XLSX.utils.json_to_sheet(out)
    ws['!cols'] = Object.keys(out[0] || { a: 1 }).map(k => ({ wch: Math.min(40, Math.max(10, k.length + 2)) }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Договори')
    XLSX.writeFile(wb, `Регистър_договори_${today}.xlsx`)
  }

  // Страничен панел: ↑/↓ и Esc; свежи данни след редакция
  const flat = useMemo(() => view.flatMap(c => [c, ...(annexesOf.get(c.id) || [])]), [view, annexesOf])
  const viewIdx = viewItem ? flat.findIndex(o => o.id === viewItem.id) : -1
  const goPrev = viewIdx > 0 ? () => setViewItem(flat[viewIdx - 1]) : null
  const goNext = viewIdx >= 0 && viewIdx < flat.length - 1 ? () => setViewItem(flat[viewIdx + 1]) : null
  useEffect(() => {
    if (!viewItem) return
    const fresh = contracts.find(o => o.id === viewItem.id)
    if (fresh && fresh !== viewItem) setViewItem(fresh)
  }, [contracts]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!viewItem || form) return
    document.querySelector(`[data-row-id="${viewItem.id}"]`)?.scrollIntoView({ block: 'nearest' })
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return
      if (e.key === 'Escape') setViewItem(null)
      else if (e.key === 'ArrowDown' && goNext) { e.preventDefault(); goNext() }
      else if (e.key === 'ArrowUp' && goPrev) { e.preventDefault(); goPrev() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [viewItem, form, flat]) // eslint-disable-line react-hooks/exhaustive-deps

  function Row({ item, annex }: { item: any; annex?: boolean }) {
    const i = info.get(item.id)!
    const tone = STATUS_TONE[i.status]
    return (
      <div data-row-id={item.id} onClick={() => setViewItem(item)}
        className={`border rounded-xl px-4 py-2.5 min-h-[46px] cursor-pointer transition-all grid grid-cols-1 ${GRID} gap-x-4 gap-y-1 items-center ${annex ? 'ml-6 bg-slate-50/70 border-slate-200/80' : 'bg-white border-slate-200'} hover:border-slate-400 hover:shadow-[0_2px_8px_rgba(15,34,64,0.10)] ${viewItem?.id === item.id ? 'ring-2 ring-[#0f2240]/25 !border-[#0f2240]' : ''}`}>
        <span className="text-[13px] font-medium text-[#0f2240] tabular-nums whitespace-nowrap truncate flex items-center gap-1">
          {annex && <CornerDownRight size={12} className="text-slate-400 shrink-0" />}<Hl text={item.number} q={search} />
        </span>
        <span className="text-[13px] text-slate-600 tabular-nums whitespace-nowrap">{fmt(item.date) || '—'}</span>
        <span className="text-sm text-slate-800 truncate" title={item.counterparty || ''}><Hl text={item.counterparty} q={search} /></span>
        <span className="text-sm text-slate-900 truncate" title={item.subject || ''}>
          {annex && <span className="text-[11px] text-slate-500 mr-1">Анекс:</span>}
          <Hl text={item.subject} q={search} />
          {item.kind && <span className="ml-2 text-[11px] text-slate-400">{kindLabel(item.kind)}</span>}
        </span>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${tone.dot}`} />
          {i.status === 'terminated' ? <span className={`text-[11px] px-1.5 py-0.5 rounded-md ${tone.chip}`}>прекратен {fmt(item.terminated_on)}</span>
            : i.end ? (<>
              <span className={`text-[13px] tabular-nums whitespace-nowrap ${tone.text}`}>{fmt(i.end)}</span>
              {i.status === 'expiring' && <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${tone.chip}`} title={i.noticeBy ? `Предизвестие до ${fmt(i.noticeBy)}` : ''}>{i.daysLeft} д.</span>}
              {item.auto_renew && <span title="Подновява се автоматично"><RefreshCw size={11} className="text-slate-400" /></span>}
            </>) : <span className="text-[12px] text-slate-500 truncate">{termLabel(item.term_type) || '—'}</span>}
        </div>
        <div className="flex items-center justify-end gap-0.5" onClick={e => e.stopPropagation()}>
          <FileAndActions item={item} canEdit={canEdit} canDelete={false}
            onOpenFile={() => openFile(item.file_url)} onEdit={() => setForm({ item })} onDelete={() => {}} />
          {canEdit && <button type="button" onClick={() => setForm({ item })} title="Редактирай"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"><Pencil size={13} /></button>}
        </div>
      </div>
    )
  }

  const SEL = 'text-xs border border-slate-200 rounded-xl px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:border-slate-400'

  return (
    <div className={`space-y-4 transition-[padding] duration-200 ${viewItem ? PANEL_WIDTH_CLS : ''}`}>
      <div className="bg-white border border-slate-200 rounded-2xl p-2 shadow-[0_1px_6px_rgba(15,34,64,0.08)] space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          {canEdit && (
            <button onClick={() => setForm({})}
              className="flex items-center gap-1.5 text-xs font-medium px-4 py-2 rounded-xl border-2 border-[#0f2240] text-[#0f2240] bg-white hover:bg-[#0f2240] hover:text-white transition-all whitespace-nowrap flex-shrink-0">
              <Plus size={14} /> Нов договор
            </button>
          )}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input type="text" placeholder="Търсене по №, контрагент, ЕИК, предмет…" value={search} onChange={e => setSearch(e.target.value)}
              className="pl-8 pr-8 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-slate-400 w-full bg-white" />
            {search && (
              <button type="button" onClick={() => setSearch('')} title="Изчисти"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700"><X size={13} /></button>
            )}
          </div>
          <select value={kind} onChange={e => setKind(e.target.value)} className={SEL} title="Вид">
            <option value="">Всички видове</option>
            {CONTRACT_KINDS.map(k => <option key={k.v} value={k.v}>{k.l}</option>)}
          </select>
          <select value={resp} onChange={e => setResp(e.target.value)} className={SEL} title="Отговорник">
            <option value="">Всички отговорници</option>
            {staff.filter(s => contracts.some(c => c.responsible_id === s.id)).map(s => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
          </select>
          <button onClick={exportXlsx} disabled={!view.length} title="Регистърът (каквото е филтрирано) в Excel"
            className="flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40">
            <Download size={13} /> Excel
          </button>
        </div>
        <ChipGroup value={status} onChange={v => setStatus(v as any)} items={[
          { v: 'current', l: 'Действащи', n: counts.current },
          { v: 'expiring', l: 'Изтичат', n: counts.expiring, tone: 'warn' },
          { v: 'expired', l: 'Приключили', n: counts.expired },
          { v: 'terminated', l: 'Прекратени', n: counts.terminated },
          { v: 'all', l: 'Всички', n: counts.all },
        ]} />
      </div>

      <div className="max-h-[calc(100vh-290px)] overflow-y-auto rounded-xl">
        <div className={`hidden md:grid ${GRID} gap-4 px-4 py-2.5 sticky top-0 z-10 bg-slate-100/95 backdrop-blur border-b border-slate-200`}>
          <SortHeader label="№" sort={sortValue} onSort={onSort} />
          <SortHeader label="Дата" sortKey="date" sort={sortValue} onSort={onSort} />
          <SortHeader label="Контрагент" sortKey="counterparty" sort={sortValue} onSort={onSort} />
          <SortHeader label="Предмет" sort={sortValue} onSort={onSort} />
          <SortHeader label="Край / срок" sortKey="end" sort={sortValue} onSort={onSort} />
          <SortHeader label="Файл" sort={sortValue} onSort={onSort} align="right" />
        </div>
        <div className="space-y-1.5 pt-2">
          {view.length === 0 ? (
            <EmptyState icon={<FileSignature size={20} />} search={search} filter={status !== 'all' ? 'nofile' : ''}
              newLabel="Нов договор" nofileText="Няма договори в тази група."
              onClearSearch={() => setSearch('')} onShowAll={() => { setStatus('all'); setKind(''); setResp('') }}
              onNew={canEdit ? () => setForm({}) : undefined} />
          ) : rows.map(c => (
            <div key={c.id} className="space-y-1">
              <Row item={c} />
              {(annexesOf.get(c.id) || []).map(a => <Row key={a.id} item={a} annex />)}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between px-2">
        <span className="text-[11px] text-slate-500 tabular-nums">
          {view.length === 0 ? '0 договора' : `${(pg - 1) * PAGE + 1}–${Math.min(pg * PAGE, view.length)} от ${view.length} договора`}
        </span>
        {pages > 1 && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-500 mr-1 tabular-nums">стр. {pg} / {pages}</span>
            <button disabled={pg <= 1} onClick={() => setPg(pg - 1)} className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"><ChevronLeft size={14} /></button>
            <button disabled={pg >= pages} onClick={() => setPg(pg + 1)} className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"><ChevronRight size={14} /></button>
          </div>
        )}
      </div>

      {viewItem && (
        <ViewContractModal item={viewItem} info={info.get(viewItem.id) || null}
          parent={viewItem.parent_id ? contracts.find(c => c.id === viewItem.parent_id) || null : null}
          annexes={annexesOf.get(viewItem.id) || []}
          responsibleName={viewItem.responsible_id ? staffName.get(viewItem.responsible_id) || null : null}
          onOpen={c => setViewItem(c)} onClose={() => setViewItem(null)} onPrev={goPrev} onNext={goNext}
          canEdit={canEdit} onEdit={() => setForm({ item: viewItem })}
          onNewAnnex={() => setForm({ parentId: viewItem.parent_id || viewItem.id })} />
      )}
      {form && (
        <ContractForm item={form.item || null} presetParentId={form.parentId || null}
          contracts={contracts} staff={staff} currentUserId={currentUserId} onClose={() => setForm(null)} />
      )}
    </div>
  )
}
