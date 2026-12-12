'use client'
// Лента „ЕИС е обновена“: отворена страница от старата версия вика функции, които новата вече няма →
// записът се „върти“ без край. Затова на няколко минути (и при връщане към раздела) питаме сървъра коя е
// версията; ако е друга — молим за презареждане. Без досадни прозорци: само лента горе.
import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'

const EVERY_MS = 3 * 60 * 1000

export default function UpdateBanner() {
  const first = useRef<string | null>(null)
  const [stale, setStale] = useState(false)
  useEffect(() => {
    let off = false
    async function check() {
      try {
        const r = await fetch('/api/version', { cache: 'no-store' })
        if (!r.ok) return
        const { id } = await r.json()
        if (!id || off) return
        if (first.current === null) first.current = id
        else if (id !== first.current) setStale(true)
      } catch { /* няма връзка — пак след малко */ }
    }
    check()
    const t = setInterval(check, EVERY_MS)
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    return () => { off = true; clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [])
  if (!stale) return null
  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[200] flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-[#0f2240] text-white text-sm shadow-[0_8px_24px_rgba(15,34,64,0.35)] print:hidden">
      <span>JORDAN е обновен — презаредете страницата, за да записвате без грешки.</span>
      <button type="button" onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white text-[#0f2240] text-xs font-medium hover:bg-slate-100">
        <RefreshCw size={13} /> Презареди
      </button>
    </div>
  )
}
