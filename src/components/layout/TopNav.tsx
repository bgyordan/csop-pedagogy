'use client'
import Link from 'next/link'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'

// Менюто горе (по избор, само на компютър): същите групи като в страничното меню — като падащи менюта.
// Каквото не се побира в ширината, отива в „Още“. Страниците не се пипат — само това и Sidebar.tsx.
export type TopEntry = {
  key: string
  label: string
  icon: React.ReactNode
  href?: string
  children?: { href: string; label: string; icon: React.ReactNode }[]
}

const isOn = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + '/')
const btn = 'flex-shrink-0 sb-font uppercase tracking-[0.05em] text-[12px] flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-[6px] transition-colors'
const btnOff = 'border-transparent text-[#1f3d63] hover:border-[rgba(15,34,64,0.38)] hover:text-[#0f2240]'
const btnOn = 'sb-active bg-[rgba(15,34,64,0.08)] border-[rgba(15,34,64,0.28)] text-[#0f2240]'
const panel = 'absolute top-full mt-1.5 z-50 min-w-[240px] max-h-[75vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,34,64,0.14)] p-1.5'

export default function TopNav({ entries, pathname, logo, right }: {
  entries: TopEntry[]
  pathname: string
  logo: React.ReactNode
  right: React.ReactNode
}) {
  const [open, setOpen] = useState<string | null>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(entries.length)

  // колко групи се побират; останалите — в „Още“
  useLayoutEffect(() => {
    const nav = navRef.current, m = measureRef.current
    if (!nav || !m) return
    const calc = () => {
      const avail = nav.clientWidth
      if (!avail) return   // менюто горе не е включено (скрито)
      const ws = Array.from(m.children).map(c => (c as HTMLElement).offsetWidth + 4)
      const more = 84
      let sum = 0, n = 0
      for (let i = 0; i < ws.length; i++) {
        const needMore = i < ws.length - 1 ? more : 0
        if (sum + ws[i] + needMore > avail) break
        sum += ws[i]; n++
      }
      setFit(n)
    }
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(nav)
    return () => ro.disconnect()
  }, [entries.length])

  useEffect(() => { setOpen(null) }, [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const shown = entries.slice(0, fit)
  const rest = entries.slice(fit)
  const active = (e: TopEntry) => e.href ? isOn(pathname, e.href) : !!e.children?.some(k => isOn(pathname, k.href))

  const KidLink = ({ k }: { k: { href: string; label: string; icon: React.ReactNode } }) => (
    <Link href={k.href} onClick={() => setOpen(null)}
      className={cn('flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition-colors',
        isOn(pathname, k.href) ? 'bg-slate-100 text-[#0f2240] font-medium' : 'text-slate-700 hover:bg-slate-50 hover:text-[#0f2240]')}>
      <span className="sb-ico flex-shrink-0 text-[#6b8db0]">{k.icon}</span>
      <span className="flex-1">{k.label}</span>
    </Link>
  )

  return (
    <div className="eis-topnav sticky top-0 z-40 w-full h-14 items-center gap-3 px-4"
      style={{ backgroundColor: 'var(--sb-bg)', borderBottom: '1px solid var(--sb-line)' }}>
      {logo}

      {/* групите */}
      <div ref={navRef} className="relative flex-1 min-w-0 flex items-center gap-1">
        {open && <div className="fixed inset-0 z-40" onClick={() => setOpen(null)} />}
        {shown.map(e => e.href ? (
          <Link key={e.key} href={e.href} className={cn(btn, active(e) ? btnOn : btnOff)}>
            <span className="sb-ico">{e.icon}</span>{e.label}
          </Link>
        ) : (
          <div key={e.key} className="relative flex-shrink-0">
            <button type="button" onClick={() => setOpen(open === e.key ? null : e.key)} aria-expanded={open === e.key}
              className={cn(btn, active(e) || open === e.key ? btnOn : btnOff, 'relative z-50')}>
              <span className="sb-ico">{e.icon}</span>{e.label}
              <ChevronDown size={13} className={cn('text-[#6b8db0] transition-transform', open === e.key && 'rotate-180')} />
            </button>
            {open === e.key && (
              <div className={cn(panel, 'left-0')}>
                {e.children!.map(k => <KidLink key={k.href} k={k} />)}
              </div>
            )}
          </div>
        ))}
        {rest.length > 0 && (
          <div className="relative flex-shrink-0">
            <button type="button" onClick={() => setOpen(open === '#more' ? null : '#more')} aria-expanded={open === '#more'}
              className={cn(btn, rest.some(active) || open === '#more' ? btnOn : btnOff, 'relative z-50')}>
              <MoreHorizontal size={15} /> Още
            </button>
            {open === '#more' && (
              <div className={cn(panel, 'right-0 min-w-[260px]')}>
                {rest.map((e, i) => e.href ? (
                  <KidLink key={e.key} k={{ href: e.href, label: e.label, icon: e.icon }} />
                ) : (
                  <div key={e.key} className={cn(i > 0 && 'mt-1.5 pt-1.5 border-t border-slate-100')}>
                    <div className="sb-font uppercase px-3 pt-1 pb-1 text-[10.5px] tracking-[0.08em] text-[#6b8db0]">{e.label}</div>
                    {e.children!.map(k => <KidLink key={k.href} k={k} />)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* невидим ред за мерене на ширините */}
        <div aria-hidden className="absolute inset-0 overflow-hidden invisible pointer-events-none">
          <div ref={measureRef} className="flex w-max items-center gap-1">
            {entries.map(e => (
              <span key={e.key} className={cn(btn, btnOff, 'flex-shrink-0')}>
                <span className="sb-ico">{e.icon}</span>{e.label}{!e.href && <ChevronDown size={13} />}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 flex-shrink-0">{right}</div>
    </div>
  )
}
