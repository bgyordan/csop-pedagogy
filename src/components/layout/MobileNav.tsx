'use client'

// Мобилният изглед на ДЖОРДАН (само на телефон, < 768px):
//  • долна лента — 4 раздела според ролята + „Още“ (по Material Design: 3–5 основни раздела; по Teams: 4 + „Още“);
//  • „Още“ — лист отдолу: търсене, Любими, Скоро отваряни, Всичко (по групи), профил, тема, изход и
//    превключвателят „Мобилен изглед“ (изкл. → старото меню ☰ отгоре);
//  • на тежките страници (таблици, разписания) — тънка бележка „По-удобно е на компютър“, без да се блокира нищо.
// Изборът се помни в браузъра (за всеки телефон поотделно). На компютър нищо не се променя.

import Link from 'next/link'
import { useEffect, useState, cloneElement, isValidElement } from 'react'
import { MoreHorizontal, Search, Star, Clock, ChevronDown, X, LogOut, IdCard, Smartphone, Monitor } from 'lucide-react'
import { useRecent, type NavEntry } from './nav-memory'

const KEY = 'eis-mobile-nav'
const EVT = 'eis-mobile-nav'

// включен ли е мобилният изглед (по подразбиране — да); <html data-mnav="1"> за CSS-а (отстъп отдолу и др.)
export function useMobileNav() {
  const [on, setOn] = useState(true)
  useEffect(() => {
    const sync = () => {
      let v = true
      try { v = localStorage.getItem(KEY) !== '0' } catch {}
      setOn(v)
      document.documentElement.dataset.mnav = v ? '1' : '0'
    }
    sync()
    window.addEventListener(EVT, sync)
    window.addEventListener('storage', sync)
    return () => { window.removeEventListener(EVT, sync); window.removeEventListener('storage', sync) }
  }, [])
  const set = (v: boolean) => { try { localStorage.setItem(KEY, v ? '1' : '0') } catch {}; window.dispatchEvent(new Event(EVT)) }
  return { on, set }
}

export type MobileTab = { href: string; label: string; icon: React.ReactNode }
export type MobileGroup = { label: string; icon: React.ReactNode; items: { href: string; label: string; icon: React.ReactNode }[] }

// страници с големи таблици / редактори — на телефон работят, но е по-удобно на компютър
const HEAVY = ['/schedules', '/schedule-plan', '/lecturer', '/lecturer-check', '/lecturer-schedule', '/reports', '/orders/generator', '/mon-export',
  '/admin/tasks', '/admin/eplr-schedule', '/admin/eplr-assignment', '/school-calendar', '/duties', '/evaluation', '/control', '/attestation', '/absences']

const icon16 = (n: React.ReactNode, size = 20) => (isValidElement(n) ? cloneElement(n as React.ReactElement<any>, { size }) : n)

export default function MobileNav({ tabs, groups, favorites, iconOf, pathname, userName, userSub, onSearch, onLogout, extra }: {
  tabs: MobileTab[]; groups: MobileGroup[]; favorites: NavEntry[]; iconOf: (href: string) => React.ReactNode
  pathname: string; userName: string; userSub: string
  onSearch: () => void; onLogout: () => void
  extra?: React.ReactNode   // тема и др. — в листа „Още“
}) {
  const { on, set } = useMobileNav()
  const { recent } = useRecent()
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [hintOff, setHintOff] = useState(false)
  useEffect(() => { setMore(false) }, [pathname])
  useEffect(() => {
    if (!more) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMore(false) }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [more])
  // бележката „на компютър“ — веднъж за страница в тази сесия
  const heavy = HEAVY.some(h => pathname === h || pathname.startsWith(h + '/'))
  useEffect(() => { try { setHintOff(sessionStorage.getItem(`mhint:${pathname}`) === '1') } catch {} }, [pathname])

  if (!on) return null
  const active = (href: string) => (href === '/dashboard' ? pathname === '/dashboard' : pathname === href || pathname.startsWith(href + '/'))
  const inTabs = tabs.some(t => active(t.href))
  const recentShown = recent.filter(r => !tabs.some(t => t.href === r.href)).slice(0, 6)

  return (
    <>
      {heavy && !hintOff && !more && (
        <div className="md:hidden fixed inset-x-3 z-30 flex items-center gap-2 rounded-xl border border-slate-300 bg-white/95 backdrop-blur px-3 py-2 text-[12.5px] text-slate-700 shadow-sm"
          style={{ bottom: 'calc(var(--mnav-h, 0px) + 8px)' }}>
          <Monitor size={15} className="shrink-0 text-slate-500" />
          <span className="flex-1">Тази страница е по-удобна на компютър.</span>
          <button type="button" aria-label="Скрий" onClick={() => { setHintOff(true); try { sessionStorage.setItem(`mhint:${pathname}`, '1') } catch {} }}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700"><X size={14} /></button>
        </div>
      )}

      {/* долната лента */}
      <nav aria-label="Основно меню" className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-300 bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5">
          {tabs.map(t => {
            const a = active(t.href)
            return (
              <Link key={t.href} href={t.href} aria-current={a ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 h-[60px] text-[10.5px] leading-tight ${a ? 'text-[#0f2240]' : 'text-slate-500'}`}>
                <span className={`flex items-center justify-center w-12 h-7 rounded-full transition-colors ${a ? 'bg-sky-100 text-[#0f2240]' : ''}`}>{icon16(t.icon)}</span>
                <span className="max-w-full px-0.5 truncate">{t.label}</span>
              </Link>
            )
          })}
          <button type="button" onClick={() => setMore(true)} aria-expanded={more}
            className={`flex flex-col items-center justify-center gap-0.5 h-[60px] text-[10.5px] ${more || !inTabs ? 'text-[#0f2240]' : 'text-slate-500'}`}>
            <span className={`flex items-center justify-center w-12 h-7 rounded-full ${more || !inTabs ? 'bg-sky-100' : ''}`}><MoreHorizontal size={20} /></span>
            Още
          </button>
        </div>
      </nav>

      {/* „Още“ */}
      {more && (
        <div className="md:hidden fixed inset-0 z-[55]" role="dialog" aria-modal="true" aria-label="Още">
          <div className="absolute inset-0 bg-slate-900/40 fade-in" onClick={() => setMore(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[88vh] flex flex-col bg-slate-50 rounded-t-3xl border-t border-slate-300 shadow-[0_-10px_40px_rgba(15,34,64,0.22)] sheet-up">
            <div className="pt-2.5 pb-1 flex justify-center" aria-hidden><span className="w-10 h-1.5 rounded-full bg-slate-300" /></div>
            <div className="flex items-center gap-3 px-4 pb-3 border-b border-slate-300">
              <span className="w-10 h-10 rounded-full flex items-center justify-center text-[14px] bg-sky-100 text-[#0f2240] border border-sky-300">{userName.charAt(0)}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] text-[#0f2240] truncate">{userName}</div>
                <div className="text-[12px] text-slate-500 truncate">{userSub}</div>
              </div>
              <button type="button" onClick={() => setMore(false)} aria-label="Затвори" className="p-2 rounded-xl border border-slate-300 bg-white text-slate-600"><X size={17} /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
              <button type="button" onClick={() => { setMore(false); onSearch() }}
                className="w-full flex items-center gap-2.5 px-4 py-3 rounded-2xl border border-slate-300 bg-white text-[14.5px] text-slate-500">
                <Search size={17} /> Търси страница, ученик, служител…
              </button>

              {favorites.length > 0 && (
                <section>
                  <h3 className="flex items-center gap-1.5 text-[12.5px] text-slate-600 mb-2"><Star size={13} className="text-amber-500" fill="currentColor" /> Любими</h3>
                  <div className="grid grid-cols-3 gap-2">
                    {favorites.map(f => (
                      <Link key={f.href} href={f.href} className="flex flex-col items-center gap-1.5 px-2 py-3 rounded-2xl border border-slate-300 bg-white text-center text-[12px] text-slate-800">
                        <span className="text-[#0f2240]">{icon16(iconOf(f.href), 20)}</span>
                        <span className="leading-tight line-clamp-2">{f.label}</span>
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              {recentShown.length > 0 && (
                <section>
                  <h3 className="flex items-center gap-1.5 text-[12.5px] text-slate-600 mb-2"><Clock size={13} /> Скоро отваряни</h3>
                  <div className="rounded-2xl border border-slate-300 bg-white divide-y divide-slate-200 overflow-hidden">
                    {recentShown.map(r => (
                      <Link key={r.href} href={r.href} className="flex items-center gap-3 px-4 py-3 text-[14px] text-slate-800">
                        <span className="text-slate-500">{icon16(iconOf(r.href), 18)}</span> <span className="truncate">{r.label}</span>
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              <section>
                <h3 className="text-[12.5px] text-slate-600 mb-2">Всичко</h3>
                <div className="rounded-2xl border border-slate-300 bg-white divide-y divide-slate-200 overflow-hidden">
                  {groups.map(g => g.items.length === 1 && g.items[0].label === g.label ? (
                    <Link key={g.label} href={g.items[0].href} className="flex items-center gap-3 px-4 py-3 text-[14.5px] text-slate-800">
                      <span className="text-slate-500">{icon16(g.icon, 18)}</span> {g.label}
                    </Link>
                  ) : (
                    <div key={g.label}>
                      <button type="button" onClick={() => setOpen(o => (o === g.label ? null : g.label))} aria-expanded={open === g.label}
                        className="w-full flex items-center gap-3 px-4 py-3 text-[14.5px] text-slate-800">
                        <span className="text-slate-500">{icon16(g.icon, 18)}</span>
                        <span className="flex-1 text-left">{g.label}</span>
                        <span className="text-[12px] text-slate-400 tabular-nums">{g.items.length}</span>
                        <ChevronDown size={16} className={`text-slate-400 transition-transform ${open === g.label ? 'rotate-180' : ''}`} />
                      </button>
                      {open === g.label && (
                        <div className="pb-2 bg-slate-50/70">
                          {g.items.map(it => (
                            <Link key={it.href} href={it.href} className={`flex items-center gap-3 pl-12 pr-4 py-2.5 text-[14px] ${active(it.href) ? 'text-[#0f2240] font-medium' : 'text-slate-700'}`}>
                              <span className="text-slate-400">{icon16(it.icon, 16)}</span> {it.label}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-slate-300 bg-white divide-y divide-slate-200 overflow-hidden">
                <Link href="/profile" className="flex items-center gap-3 px-4 py-3 text-[14.5px] text-slate-800"><IdCard size={18} className="text-slate-500" /> Моят профил</Link>
                {extra}
                <div className="flex items-center gap-3 px-4 py-3">
                  <Smartphone size={18} className="text-slate-500" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14.5px] text-slate-800">Мобилен изглед</span>
                    <span className="block text-[12px] text-slate-500">Лента долу. Изключен — менюто ☰ горе, както на компютър.</span>
                  </span>
                  <button type="button" role="switch" aria-checked={on} onClick={() => { set(false); setMore(false) }}
                    className={`relative w-11 h-6 rounded-full transition-colors ${on ? 'bg-[#0f2240]' : 'bg-slate-300'}`}>
                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
                  </button>
                </div>
                <button type="button" onClick={onLogout} className="w-full flex items-center gap-3 px-4 py-3 text-[14.5px] text-rose-700"><LogOut size={18} /> Изход</button>
              </section>
              <div className="h-2" />
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// превключвателят за старото меню (☰): „Мобилен изглед“ отново
export function MobileNavSwitchOn({ className }: { className?: string }) {
  const { on, set } = useMobileNav()
  if (on) return null
  return (
    <button type="button" onClick={() => set(true)} className={className}>
      <Smartphone size={14} /> Мобилен изглед (лента долу)
    </button>
  )
}
