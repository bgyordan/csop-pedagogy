'use client'

// Страницата на родителя стои отворена по цял ден: на всеки 2 минути (и щом телефонът се отключи) се опреснява —
// „сега“, „Влез в часа“ и новите материали идват сами.
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export default function AutoRefresh({ every = 120 }: { every?: number }) {
  const router = useRouter()
  useEffect(() => {
    let last = Date.now()
    const tick = () => { if (document.visibilityState === 'visible' && Date.now() - last > 30_000) { last = Date.now(); router.refresh() } }
    const id = setInterval(tick, every * 1000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, [router, every])
  return null
}
