'use client'

// „Добавете на началния екран“ — веднъж, тихо, под името на детето. Иконата отваря точно тази стая
// (собствен manifest за линка), така линкът не се губи във Viber. „Не, благодаря“ я скрива завинаги на този телефон.
//  • Chrome/Android — готовият прозорец на браузъра (бутон „Добави“);
//  • iPhone (Safari) — как става ръчно; вградения браузър на Viber — първо „Отвори в браузъра“.

import { useEffect, useState } from 'react'
import { Smartphone, X } from 'lucide-react'

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

export default function InstallHint({ token, firstName }: { token: string; firstName: string }) {
  const key = `room-hint:${token.slice(0, 8)}`
  const [show, setShow] = useState(false)
  const [how, setHow] = useState<'prompt' | 'ios' | 'inapp' | 'menu'>('menu')
  const [evt, setEvt] = useState<PromptEvent | null>(null)

  useEffect(() => {
    try { if (localStorage.getItem(key)) return } catch { return }
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
    if (standalone) return
    const ua = navigator.userAgent
    if (!/Android|iPhone|iPad|iPod/i.test(ua) && !(ua.includes('Macintosh') && navigator.maxTouchPoints > 1)) return   // само на телефон/таблет
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {})
    if (/Viber|FBAN|FBAV|Instagram|Messenger/i.test(ua)) setHow('inapp')
    else if (/iPhone|iPad|iPod/i.test(ua) || ua.includes('Macintosh')) setHow('ios')
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as PromptEvent); setHow('prompt') }
    window.addEventListener('beforeinstallprompt', onPrompt)
    const t = setTimeout(() => setShow(true), 1500)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); clearTimeout(t) }
  }, [key])

  const hide = () => { setShow(false); try { localStorage.setItem(key, '1') } catch {} }
  if (!show) return null

  return (
    <div className="mt-4 flex items-start gap-3 rounded-[20px] bg-[#EEEDFE]/70 ring-1 ring-[#CECBF6] px-4 py-3 fade-in">
      <Smartphone size={20} className="shrink-0 mt-0.5 text-[#534AB7]" />
      <div className="min-w-0 flex-1 text-[14px] text-[#26215C] leading-snug">
        <div className="text-[15px]">Отваряйте с едно докосване</div>
        <div className="text-[13.5px] text-[#3C3489]/90 mt-0.5">
          {how === 'prompt' ? `Добавете стаята на ${firstName} на началния екран на телефона.`
            : how === 'ios' ? <>Натиснете <b className="font-medium">Сподели</b> (квадратчето със стрелка) → <b className="font-medium">Добави към начален екран</b>.</>
            : how === 'inapp' ? <>Отворете линка в браузъра (менюто <b className="font-medium">⋮</b> → <b className="font-medium">Отвори в браузъра</b>), после го добавете на началния екран.</>
            : <>В менюто на браузъра <b className="font-medium">⋮</b> изберете <b className="font-medium">Добавяне към началния екран</b>.</>}
        </div>
        {how === 'prompt' && evt && (
          <button type="button" onClick={async () => { await evt.prompt(); hide() }}
            className="mt-2 px-4 py-2 rounded-xl bg-[#534AB7] text-white text-[14px] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#CECBF6]">Добави</button>
        )}
      </div>
      <button type="button" onClick={hide} aria-label="Не, благодаря" className="shrink-0 p-1.5 -mr-1.5 -mt-1 rounded-lg text-[#534AB7]/70 hover:text-[#26215C]"><X size={17} /></button>
    </div>
  )
}
