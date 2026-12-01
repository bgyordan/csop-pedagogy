'use client'
import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { readTheme, setTheme, THEME_EVENT, type Theme } from '@/lib/theme'

// Едно бутонче: светла ⇄ тъмна тема. Помни се на това устройство.
// Бутончетата са няколко (меню отляво, горе, телефон) — всички следят една и съща настройка.
export default function ThemeToggle({ className = '', size = 17 }: { className?: string; size?: number }) {
  const [t, setT] = useState<Theme>('light')
  useEffect(() => {
    const sync = () => setT(readTheme())
    sync()
    window.addEventListener(THEME_EVENT, sync)
    return () => window.removeEventListener(THEME_EVENT, sync)
  }, [])
  const label = t === 'dark' ? 'Светла тема' : 'Тъмна тема'
  return (
    <button type="button" onClick={() => setTheme(readTheme() === 'dark' ? 'light' : 'dark')} title={label} aria-label={label} className={className}>
      {t === 'dark' ? <Sun size={size} /> : <Moon size={size} />}
    </button>
  )
}
