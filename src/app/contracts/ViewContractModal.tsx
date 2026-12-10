'use client'

import { createClient } from '@/lib/supabase/client'
import { AlertTriangle, ExternalLink, Paperclip, Pencil, FilePlus2, CornerDownRight, RefreshCw, Ban } from 'lucide-react'
import { SidePanel, PanelField, FilePreview } from '@/components/registry/SidePanel'
import { notify } from '@/components/ui/Toast'
import { kindLabel, basisLabel, termLabel, eur, STATUS_LABEL, type ContractStatus } from '@/lib/contracts'

interface Props {
  item: any
  info: { end: string | null; status: ContractStatus; daysLeft: number | null; noticeBy: string | null } | null
  parent: any | null
  annexes: any[]
  responsibleName: string | null
  onOpen: (c: any) => void
  onClose: () => void
  onPrev?: (() => void) | null
  onNext?: (() => void) | null
  canEdit?: boolean
  onEdit?: () => void
  onNewAnnex?: () => void
}

const fmt = (d?: string | null) => d ? d.split('-').reverse().join('.') : '—'

// Преглед на договор — страничен панел (списъкът остава видим)
export default function ViewContractModal({ item, info, parent, annexes, responsibleName, onOpen, onClose, onPrev, onNext, canEdit = false, onEdit, onNewAnnex }: Props) {
  const supabase = createClient()

  async function handleOpen() {
    const win = window.open('', '_blank')
    const { data } = await supabase.storage.from('documents').createSignedUrl(item.file_url, 120)
    if (data?.signedUrl && win) win.location.href = data.signedUrl
    else { if (win) win.close(); notify('Грешка при отваряне на файла') }
  }

  const term = termLabel(item.term_type) + (item.term_value ? ` · ${item.term_value} ${item.term_type === 'days' ? 'дни' : 'мес.'}` : '')
  const extendedByAnnex = !item.parent_id && info?.end && item.end_date && info.end > item.end_date

  return (
    <SidePanel kind={item.parent_id ? 'Анекс' : 'Договор'} number={item.number} date={item.date}
      onClose={onClose} onPrev={onPrev} onNext={onNext}
      footer={canEdit ? (
        <div className="ml-auto flex gap-2">
          {onNewAnnex && (
            <button type="button" onClick={onNewAnnex}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50">
              <FilePlus2 size={13} /> Нов анекс
            </button>
          )}
          {onEdit && (
            <button type="button" onClick={onEdit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50">
              <Pencil size={13} /> Редактирай
            </button>
          )}
        </div>
      ) : undefined}>

      {parent && (
        <button type="button" onClick={() => onOpen(parent)}
          className="w-full text-left text-sm px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-400">
          <span className="text-slate-500">Анекс към </span><b className="text-[#0f2240]">{parent.number}</b>
          <span className="text-slate-500"> · {parent.subject}</span>
        </button>
      )}

      <PanelField label="Контрагент">{item.counterparty || '—'}{item.counterparty_eik && <span className="text-slate-500 text-sm"> · ЕИК {item.counterparty_eik}</span>}</PanelField>
      <PanelField label="Предмет" strong>{item.subject || '—'}</PanelField>

      <div className="grid grid-cols-2 gap-4">
        {item.kind && <PanelField label="Вид">{kindLabel(item.kind)}</PanelField>}
        {item.basis && <PanelField label="Основание">{basisLabel(item.basis)}</PanelField>}
        {(item.value_net != null || item.value_gross != null) && (
          <PanelField label="Стойност">
            <span className="tabular-nums">{item.value_net != null ? `${eur(item.value_net)} без ДДС` : ''}{item.value_net != null && item.value_gross != null ? ' · ' : ''}{item.value_gross != null ? `${eur(item.value_gross)} с ДДС` : ''}</span>
          </PanelField>
        )}
        {responsibleName && <PanelField label="Отговорник">{responsibleName}</PanelField>}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <PanelField label="Начало"><span className="tabular-nums">{fmt(item.start_date)}</span></PanelField>
        <PanelField label="Край"><span className="tabular-nums">{info?.end ? fmt(info.end) : (termLabel(item.term_type) || '—')}</span></PanelField>
        {item.term_type && item.term_type !== 'until_date' && <PanelField label="Срок">{term}</PanelField>}
        {info && <PanelField label="Състояние">{STATUS_LABEL[info.status]}</PanelField>}
      </div>
      {extendedByAnnex && <div className="text-sm text-slate-600">Срокът е удължен с анекс (по договора: {fmt(item.end_date)}).</div>}
      {(item.auto_renew || item.notice_days) && (
        <div className="flex items-center gap-2 text-sm text-slate-700">
          {item.auto_renew && <><RefreshCw size={14} className="text-slate-500" /> Подновява се автоматично.</>}
          {item.notice_days ? <> Предизвестие {item.notice_days} дни{info?.noticeBy ? ` — до ${fmt(info.noticeBy)}` : ''}.</> : null}
        </div>
      )}

      {info && (info.status === 'expiring' || info.status === 'expired') && (
        <div className={`flex items-center gap-2 text-sm px-4 py-3 rounded-xl border ${info.status === 'expired' ? 'bg-slate-50 text-slate-600 border-slate-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
          {info.status === 'expiring' && <AlertTriangle size={15} />}
          {info.status === 'expired' ? `Приключил преди ${Math.abs(info.daysLeft || 0)} дни` : `Изтича след ${info.daysLeft} дни`}
          {info.status === 'expiring' && info.noticeBy && ` · предизвестие до ${fmt(info.noticeBy)}`}
        </div>
      )}
      {item.terminated_on && (
        <div className="flex items-center gap-2 text-sm px-4 py-3 rounded-xl border bg-slate-50 text-slate-700 border-slate-200">
          <Ban size={15} /> Прекратен на {fmt(item.terminated_on)}{item.termination_reason ? ` — ${item.termination_reason}` : ''}
        </div>
      )}

      {annexes.length > 0 && (
        <div>
          <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">Анекси ({annexes.length})</div>
          <div className="space-y-1">
            {annexes.map(a => (
              <button key={a.id} type="button" onClick={() => onOpen(a)}
                className="w-full text-left flex items-center gap-2 text-sm px-3 py-2 rounded-xl border border-slate-200 hover:border-slate-400">
                <CornerDownRight size={13} className="text-slate-400 shrink-0" />
                <b className="text-[#0f2240] tabular-nums">{a.number}</b>
                <span className="text-slate-500 tabular-nums">{fmt(a.date)}</span>
                <span className="text-slate-700 truncate">{a.subject}</span>
                {a.end_date && <span className="ml-auto text-slate-500 tabular-nums shrink-0">до {fmt(a.end_date)}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {item.description && <PanelField label="Бележки">{item.description}</PanelField>}

      <div>
        <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">Файл</div>
        {item.file_url ? (<>
          <button type="button" onClick={handleOpen}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-slate-300 hover:border-[#0f2240] hover:bg-slate-50 transition-colors text-left">
            <Paperclip size={16} className="text-[#0f2240] flex-shrink-0" />
            <span className="text-sm text-slate-800 truncate flex-1">{item.file_name || 'Прикачен файл'}</span>
            <ExternalLink size={14} className="text-slate-400 flex-shrink-0" />
          </button>
          <div className="mt-2"><FilePreview path={item.file_url} name={item.file_name} /></div>
        </>) : (
          <button type="button" onClick={canEdit && onEdit ? onEdit : undefined} disabled={!canEdit || !onEdit}
            className="w-full flex items-center gap-2 px-4 py-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 text-sm text-left enabled:hover:bg-amber-100 transition-colors">
            <Paperclip size={15} /> Няма прикачен файл{canEdit && onEdit ? ' — натисни, за да го качиш' : ''}
          </button>
        )}
      </div>
    </SidePanel>
  )
}
