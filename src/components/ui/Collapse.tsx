'use client'
// Плавно разгъване/свиване (250ms, мек старт и край) — без да знаем височината: решетка 0fr → 1fr (.fold в globals.css).
// Докато се свива, показва последното съдържание; след това го маха (не се рендерира скрито).
// Затвореното съдържание е „inert“ — не се стига до него с Tab.
import { useEffect, useRef, useState, type ReactNode } from 'react'

export default function Collapse({ open, children, className = '' }: { open: boolean; children: ReactNode; className?: string }) {
  const last = useRef<ReactNode>(children)
  if (open) last.current = children
  // mounted: съдържанието е в DOM (отворено или докато се свива); shown: data-open (тригерира прехода)
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(open)
  // промяна веднага след зареждане (напр. запомнено „свито“ от localStorage) — без анимация
  const born = useRef(Date.now())
  const instant = Date.now() - born.current < 400
  useEffect(() => {
    if (open) {
      setMounted(true)
      // един кадър със затворено състояние, за да тръгне преходът
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)))
      return () => cancelAnimationFrame(r)
    }
    setShown(false)
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const t = setTimeout(() => setMounted(false), reduced || Date.now() - born.current < 400 ? 0 : 280)
    return () => clearTimeout(t)
  }, [open])
  if (!mounted && !open) return null
  return (
    <div className={`fold ${className}`} data-open={(shown || instant) && open ? 'true' : 'false'} data-instant={instant ? 'true' : undefined}>
      <div inert={!open}>{open ? children : last.current}</div>
    </div>
  )
}
