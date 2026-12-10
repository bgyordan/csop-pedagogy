'use client'
// Бутон „Подреди таблото“ — цвят на горната лента, подсказка как се подреждат картите (направо на таблото) и „По подразбиране“.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { SlidersHorizontal, Check } from 'lucide-react'
import { notify } from '@/components/ui/Toast'
import type { DashWidget } from '@/lib/dashboard-prefs'
import { HERO_THEMES } from './hero-themes'

export default function DashboardCustomize({ cookieName, orderCookieName, order: initialOrder, widgets, hidden, heroCookieName, heroKey, onDark = false }: {
  cookieName: string; orderCookieName: string; order: string[]; widgets: DashWidget[]; hidden: string[]; heroCookieName: string; heroKey: string; onDark?: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [hero, setHero] = useState(heroKey)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  function pickHero(k: string) {
    setHero(k)
    document.cookie = `${heroCookieName}=${k}; path=/; max-age=${60 * 60 * 24 * 365 * 2}; samesite=lax`
    router.refresh()
  }
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)}
        className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl border ${onDark ? 'bg-white/15 border-white/25 text-white hover:bg-white/25' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'}`}>
        <SlidersHorizontal size={13} /> Подреди таблото
      </button>
      {open && (
        <div className="absolute left-0 md:left-auto md:right-0 top-full mt-2 z-40 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white text-slate-700 shadow-[0_8px_24px_rgba(15,34,64,0.16)] p-2">
          <div className="px-2.5 pt-1.5 pb-1 text-[12px] font-medium text-slate-600">Цвят на горната лента</div>
          <div className="flex flex-wrap gap-2 px-2.5 pb-2.5 border-b border-slate-100 mb-1">
            {HERO_THEMES.map(t => (
              <button key={t.key} type="button" onClick={() => pickHero(t.key)} title={t.label} aria-label={t.label} aria-pressed={hero === t.key}
                className={`w-8 h-8 rounded-full ${t.swatch} flex items-center justify-center ${hero === t.key ? 'ring-2 ring-offset-2 ring-[#0f2240]' : 'hover:scale-110'} transition`}>
                {hero === t.key && <Check size={14} className={t.dark ? 'text-white' : 'text-teal-800'} />}
              </button>
            ))}
          </div>
          <div className="px-2.5 pt-2 pb-2 text-[12px] text-slate-500 leading-relaxed">
            Картите се подреждат направо на таблото: посочи карта — <b className="font-medium text-slate-700">⋮⋮</b> влачи на друго място,
            <b className="font-medium text-slate-700"> ⇔</b> (или долният десен ъгъл) — половин / цял ред, <b className="font-medium text-slate-700">×</b> — скрий.
            Скритите се връщат с „+ Добави карта“ в края. Пази се за вас, на това устройство.
          </div>
          <div className="flex justify-between items-center px-2.5 pt-2 pb-1 border-t border-slate-100 mt-1">
            <button type="button" onClick={() => { document.cookie = `${cookieName}=; path=/; max-age=0`; document.cookie = `${orderCookieName}=; path=/; max-age=0`; document.cookie = `${orderCookieName.replace('_order_', '_size_')}=; path=/; max-age=0`; document.cookie = `${heroCookieName}=; path=/; max-age=0`; setHero(HERO_THEMES[0].key); setOpen(false); router.refresh(); notify('Върнато е подреждането по подразбиране', 'success') }}
              className="text-[12px] text-slate-500 hover:text-[#0f2240]">По подразбиране</button>
            <button type="button" onClick={() => setOpen(false)} className="text-[12px] px-3 py-1 rounded-lg bg-[#0f2240] text-white">Готово</button>
          </div>
        </div>
      )}
    </div>
  )
}
