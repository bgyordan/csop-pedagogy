import Link from 'next/link'
import { Info } from 'lucide-react'

// Вместо тихо връщане на таблото: казва защо страницата не се показва и какво да се направи.
export default function NoticePage({ title, children, back = '/dashboard', backLabel = 'Към таблото' }: {
  title: string
  children?: React.ReactNode
  back?: string
  backLabel?: string
}) {
  return (
    <div className="p-4 md:p-8 max-w-2xl mx-auto">
      <div className="rounded-2xl border border-sky-200 bg-sky-50 px-5 py-4 text-sky-900">
        <div className="flex items-start gap-3">
          <Info size={18} className="mt-0.5 shrink-0 text-sky-600" />
          <div className="min-w-0">
            <h1 className="font-semibold text-[15px]">{title}</h1>
            {children && <div className="mt-1 text-sm text-sky-800 space-y-1">{children}</div>}
            <Link href={back} className="mt-3 inline-block text-sm font-medium text-sky-700 hover:underline">{backLabel} →</Link>
          </div>
        </div>
      </div>
    </div>
  )
}
