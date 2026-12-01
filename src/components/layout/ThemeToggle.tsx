'use client'
import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { readTheme, setTheme, type Theme } from '@/lib/theme'

// Едно бутонче: светла ⇄ тъмна тема. Помни се на това устройство.
export default function ThemeToggle({ className = '', size = 17 }: { className?: string; size?: number }) {
  const [t, setT] = useState<Theme>('light')
  useEffect(() => { setT(readTheme()) }, [])
  const next: Theme = t === 'dark' ? 'light' : 'dark'
  const label = t === 'dark' ? 'Светла тема' : 'Тъмна тема'
  return (
    <button type="button" onClick={() => { setTheme(next); setT(next) }} title={label} aria-label={label} className={className}>
      {t === 'dark' ? <Sun size={size} /> : <Moon size={size} />}
    </button>
  )
}
