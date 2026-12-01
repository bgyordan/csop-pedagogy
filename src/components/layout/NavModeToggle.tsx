'use client'
import { PanelLeft, PanelTop } from 'lucide-react'
import { setNav, type NavMode } from '@/lib/theme'

// Менюто отляво ⇄ горе (само на компютър). Помни се на това устройство.
// В страничното меню бутончето води „горе“, в горната лента — „отляво“ (виждат се само в своя режим).
export default function NavModeToggle({ to, className = '', size = 17 }: { to: NavMode; className?: string; size?: number }) {
  const label = to === 'top' ? 'Менюто горе' : 'Менюто отляво'
  return (
    <button type="button" onClick={() => setNav(to)} title={label} aria-label={label} className={className}>
      {to === 'top' ? <PanelTop size={size} /> : <PanelLeft size={size} />}
    </button>
  )
}
