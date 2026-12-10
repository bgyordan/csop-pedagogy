'use client'
// Лекторски — два екрана с табове вместо пет отделни страници:
//  • „Над норматив“ (планиране в началото на годината): Разпределение · График · По учебен план
//  • „Отчитане“ (всеки месец): Отчитане · Отчет НП (МОН)
// Табовете са връзки към съществуващите адреси — правата си остават по страница (виждат се само позволените).
import Link from 'next/link'
import { usePathname } from 'next/navigation'

type Who = { role?: string | null; position?: string | null }
type Tab = { href: string; label: string; can: (p: Who) => boolean }
const MGMT = (p: Who) => ['admin', 'zdud', 'director'].includes(p.role || '')
const MGMT_SEC = (p: Who) => MGMT(p) || p.role === 'secretary'
// като canSeeLecturerReport (lib/curriculum): управата и техническият секретар, без ЗАС
const canSeeLecturerReport = (p: Who) => MGMT(p) ||
  (p.role === 'secretary' && /секретар|деловод/i.test(p.position || '') && !/ЗАС|завеждащ/i.test(p.position || ''))

const GROUPS: Record<'plan' | 'check', { title: string; tabs: Tab[] }> = {
  plan: {
    title: 'Над норматив',
    tabs: [
      { href: '/lecturer', label: 'Разпределение и заповеди', can: MGMT },
      { href: '/lecturer-schedule', label: 'График по месеци', can: MGMT_SEC },
      { href: '/reports/lecturer-plan', label: 'По учебен план', can: p => canSeeLecturerReport(p) },
    ],
  },
  check: {
    title: 'Отчитане',
    tabs: [
      { href: '/lecturer-check', label: 'Декларации и проверка', can: MGMT_SEC },
      { href: '/mon-export', label: 'Отчет НП (МОН)', can: MGMT },
    ],
  },
}

export default function LecturerNav({ group, role, position }: { group: 'plan' | 'check'; role?: string | null; position?: string | null }) {
  const pathname = usePathname()
  const g = GROUPS[group]
  const tabs = g.tabs.filter(t => t.can({ role, position }))
  if (tabs.length < 2) return null
  return (
    <nav className="flex p-1 rounded-2xl bg-slate-100 w-full sm:w-fit mb-6 overflow-x-auto print:hidden" aria-label={`Лекторски — ${g.title}`}>
      {tabs.map(t => {
        const on = pathname === t.href || pathname.startsWith(t.href + '/')
        return (
          <Link key={t.href} href={t.href}
            className={`flex-1 sm:flex-none whitespace-nowrap px-5 py-2 rounded-xl text-sm text-center transition ${on ? 'bg-white shadow-sm text-[#0f2240] font-medium' : 'text-slate-500 hover:text-slate-700'}`}>
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}
