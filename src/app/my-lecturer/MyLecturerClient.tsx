'use client'
// „Моите лекторски“ — подредено по това, за което колегата идва:
//  1) „Сега замествате“ — само ако има текущо/предстоящо заместване (камбанката води тук): кого, кои дни,
//     и паспортите на децата на отсъстващия — за да знае с кого влиза;
//  2) декларациите за периода — един бутон, един файл; какво влиза (и часовете над норматив по заповед),
//     „Редакция“, махнатото при проверката, „Приета“.
// Отделният списък „Подадени декларации“ (с изтриване) е махнат: валидна е подписаната хартия, а проверката
// се вижда в самата карта на периода.
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { UserX, IdCard } from 'lucide-react'
import type { MySubRow } from '@/lib/my-substitutions'
import { sofiaTodayIso } from '@/lib/declaration-periods'
import MyDeclarationsCard from '@/components/lecturer/MyDeclarationsCard'

type Slot = { id: string; day: number; period: number; subject: string; holderType?: string; holderLabel: string; dateFrom: string; dateTo: string; orderNumber: string }
function fmt(d: string) { return d ? d.split('-').reverse().join('.') : '' }
// дати на заместването: при няколко заместника — само моите дни
const datesOf = (r: MySubRow) => r.myDays || (r.dateFrom === r.dateTo ? fmt(r.dateFrom) : r.dateTo >= '2099-01-01' ? `от ${fmt(r.dateFrom)}` : `${fmt(r.dateFrom)} – ${fmt(r.dateTo)}`)

export default function MyLecturerClient({ subs }: {
  teacherName: string; position: string; slots: Slot[]; subs: MySubRow[]
  /** „Заповед № 80/10.10.2025г.“ — от регистъра (над норматив / ИФО) */
  orderOver?: string; orderIfo?: string
  isSpeech?: boolean
  rate?: number
}) {
  const router = useRouter()
  const today = sofiaTodayIso()
  const currentSubs = subs.filter(r => r.dateTo >= today).sort((a, b) => a.dateFrom.localeCompare(b.dateFrom))
  const sectionHead = 'flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2'

  return (
    <div className="space-y-5">
      {/* Сега замествате — само когато има */}
      {currentSubs.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className={sectionHead}><UserX size={14} /> Замествате — сега и предстоящи</div>
          <div className="space-y-2">
            {currentSubs.map(r => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/40">
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-slate-800">{r.absentName}{r.bsch && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100">НП</span>}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{datesOf(r)}</div>
                </div>
                {r.absentId && (
                  <Link href={`/passports?staff=${r.absentId}`} target="_blank" title="Паспортите на децата, с които работи отсъстващият колега — за да знаете с кого влизате"
                    className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-300 text-[12px] text-slate-700 hover:border-[#0f2240] bg-white">
                    <IdCard size={13} /> Децата — паспорти
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Декларациите за периода — един бутон, един файл (над норматив + ИФО + заместване) */}
      <MyDeclarationsCard onDone={() => router.refresh()} />

    </div>
  )
}
