'use client'
import { useState } from 'react'
import { BookPlus, Check, Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { insertNumberedOrder } from '@/lib/delo-seq'
import { notify, confirmDialog } from '@/components/ui/Toast'

// „Впиши в регистъра“ до полето за номер на заповед в модулите (ЦОУД, план за контрол…):
// вместо номерът да се пише на ръка (и да липсва в Книгата за заповеди), заповедта се вписва
// с поредния номер — същият механизъм като „Нова заповед“ (без двоен номер).
export default function RegisterOrderButton({ dateIso, title, nomenclature = null, source, onRegistered, disabled }: {
  dateIso: string
  title: string
  nomenclature?: string | null
  source: string                      // откъде е създадена — за описанието в регистъра
  onRegistered: (r: { id: string; seq: number; number: string }) => void
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  async function register() {
    const d = dateIso.split('-').reverse().join('.')
    if (!(await confirmDialog(`Заповедта „${title}“ ще се впише в Книгата за заповеди с нов пореден номер, с дата ${d} г.`))) return
    setBusy(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const { data: me } = user
      ? await supabase.from('staff_profiles').select('id').eq('user_id', user.id).maybeSingle()
      : { data: null }
    const res = await insertNumberedOrder(supabase, dateIso, {
      title, nomenclature_item: nomenclature, description: `Създадена от JORDAN — ${source}`, created_by: me?.id || null,
    })
    setBusy(false)
    if ('error' in res) { notify('Не се вписа: ' + res.error); return }
    setDone(res.number)
    onRegistered(res)
    notify(`Вписана в Книгата за заповеди с № ${res.number}`, 'success')
  }

  if (done) return (
    <span className="inline-flex items-center gap-1 text-[12px] text-emerald-700"><Check size={13} /> Вписана: № {done}</span>
  )
  return (
    <button type="button" onClick={register} disabled={busy || disabled || !title.trim() || !dateIso}
      title="Вписва заповедта в Книгата за заповеди с поредния номер и го попълва тук"
      className="inline-flex items-center gap-1.5 text-[12px] text-sky-700 hover:underline disabled:opacity-40 disabled:no-underline">
      {busy ? <Loader2 size={13} className="animate-spin" /> : <BookPlus size={13} />} Впиши в регистъра
    </button>
  )
}
