'use client'
// „Назад“ — връща там, откъдето си дошъл в JORDAN (както бутона на браузъра).
//  • Дошъл си от друга страница на системата → една стъпка назад.
//  • Страницата е отворена в нов раздел от JORDAN → разделът се затваря (връщаш се в първия).
//  • Иначе (отворена направо от отметка/линк) → към `fallback` (по подразбиране началото).
// С `href` бутонът е обикновен линк към конкретно място („Паралелки“, „Към детето“).
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'

export const IN_APP_KEY = 'jordan-in-app'
const cls = 'inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 mb-6'

export function BackButton({ label = 'Назад', href, fallback = '/dashboard' }: { label?: string; href?: string; fallback?: string }) {
  const router = useRouter()
  if (href) return <Link href={href} className={cls}><ArrowLeft size={15} />{label}</Link>

  function back(e: React.MouseEvent<HTMLAnchorElement>) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    const fromApp = document.referrer.startsWith(location.origin)
    let inApp = false
    try { inApp = sessionStorage.getItem(IN_APP_KEY) === '1' } catch {}
    if (history.length > 1 && (inApp || fromApp)) { e.preventDefault(); router.back(); return }
    if (history.length === 1 && fromApp) {
      e.preventDefault()
      window.close()
      setTimeout(() => router.push(fallback), 150)   // браузърът не позволи затваряне
    }
  }
  return <a href={fallback} onClick={back} className={cls}><ArrowLeft size={15} />{label}</a>
}
