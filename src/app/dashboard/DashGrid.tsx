'use client'
// Таблото като в Cloudflare: картите се влачат за подреждане (⋮⋮), смаляват/разширяват (ъгълът или ⇔),
// скриват (×) и връщат („+ Добави карта“). Останалите карти се наместват плавно (FLIP, 220ms).
// На голям екран — две колони (половин / цял ред); на телефон и таблет — една под друга, без влачене.
// Изборът се пази в бисквитки за служителя (ред, размер, скрити) — както досега „Подреди таблото“.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { GripVertical, X, Plus, MoveHorizontal } from 'lucide-react'

export type DashItem = { key: string; label: string; node: ReactNode; strip?: boolean }   // strip — кратка лента (еднаква височина по две)
type Props = {
  items: DashItem[]                     // видимите карти (сървърът вече е махнал скритите)
  order: string[]                       // пълният ред (всички ключове)
  sizes: Record<string, 1 | 2>
  hidden: string[]
  addable: { key: string; label: string; hint?: string }[]   // скритите карти, които може да се върнат
  orderCookie: string; sizeCookie: string; hiddenCookie: string
  readOnly?: boolean                    // „Виж като…“ — без промени
}

const YEAR2 = 60 * 60 * 24 * 365 * 2
const setCookie = (name: string, value: string) => { document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${YEAR2}; samesite=lax` }
const EASE = 'cubic-bezier(0.77, 0, 0.175, 1)'
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function DashGrid({ items, order: initialOrder, sizes: initialSizes, hidden: initialHidden, addable, orderCookie, sizeCookie, hiddenCookie, readOnly = false }: Props) {
  const router = useRouter()
  const [order, setOrder] = useState<string[]>(initialOrder)
  const [sizes, setSizes] = useState(initialSizes)
  const [hidden, setHidden] = useState<string[]>(initialHidden)
  const [dragKey, setDragKey] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [wideScreen, setWideScreen] = useState(false)   // ≥1024px и мишка — може да се влачи
  // появяването ред по ред — само при зареждане (местенето на карта в DOM иначе я „появява“ наново)
  const [intro, setIntro] = useState(true)
  useEffect(() => { const t = setTimeout(() => setIntro(false), 1200); return () => clearTimeout(t) }, [])
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px) and (pointer: fine)')
    const on = () => setWideScreen(mq.matches && !readOnly)
    on(); mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  // нови данни от сървъра (напр. върната карта) → поемаме ги
  useEffect(() => { setHidden(initialHidden) }, [initialHidden.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  const byKey = useMemo(() => Object.fromEntries(items.map(i => [i.key, i])), [items])
  // картите извън списъка с ред (напр. само „Учебни планове“) — накрая
  const visible = [...order, ...items.map(i => i.key).filter(k => !order.includes(k))].filter(k => byKey[k] && !hidden.includes(k))
  // за слушателите на window по време на влачене — винаги актуалният ред
  const visibleRef = useRef(visible)
  visibleRef.current = visible

  // ── FLIP: преди промяна помним къде е всяка карта; след нея ги пускаме от старото място към новото ──
  const els = useRef<Record<string, HTMLDivElement | null>>({})
  const before = useRef<Record<string, DOMRect> | null>(null)
  const drag = useRef<{ key: string; pid: number; dx: number; dy: number; x: number; y: number } | null>(null)
  function snapshot() {
    const m: Record<string, DOMRect> = {}
    Object.entries(els.current).forEach(([k, el]) => { if (el && el.offsetParent) m[k] = el.getBoundingClientRect() })
    before.current = m
  }
  useLayoutEffect(() => {
    const prev = before.current
    before.current = null
    if (!prev || reduced()) { placeDragged(); return }
    Object.entries(els.current).forEach(([k, el]) => {
      if (!el || !prev[k] || k === drag.current?.key) return
      const a = prev[k], b = el.getBoundingClientRect()
      const dx = a.left - b.left, dy = a.top - b.top
      const resized = Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1
      if (!dx && !dy && !resized) return
      el.getAnimations().forEach(x => x.cancel())
      el.animate(
        resized
          ? [{ transform: `translate(${dx}px, ${dy}px)`, width: `${a.width}px`, height: `${a.height}px`, overflow: 'hidden' },
             { transform: 'none', width: `${b.width}px`, height: `${b.height}px`, overflow: 'hidden' }]
          : [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
        { duration: 220, easing: EASE },
      )
    })
    placeDragged()
  })

  // влачената карта следва мишката: базата ѝ се мени при пренареждане → изместването се смята наново
  function placeDragged() {
    const d = drag.current; if (!d) return
    const el = els.current[d.key]; if (!el) return
    el.style.transform = 'none'
    const r = el.getBoundingClientRect()
    el.style.transform = `translate(${d.x - d.dx - r.left}px, ${d.y - d.dy - r.top}px)`
  }

  function saveOrder(next: string[]) {
    // пълният ред: видимите в новия ред, после всички останали в стария
    const full = [...next, ...order.filter(k => !next.includes(k))]
    setCookie(orderCookie, full.join(','))
  }
  function move(key: string, toIndex: number) {
    const vis = visibleRef.current
    const cur = vis.indexOf(key)
    if (cur < 0 || toIndex === cur || toIndex < 0 || toIndex >= vis.length) return
    const next = [...vis]
    visibleRef.current = next
    next.splice(cur, 1); next.splice(toIndex, 0, key)
    snapshot()
    setOrder(o => [...next, ...o.filter(k => !next.includes(k))])
    return next
  }
  const sizesRef = useRef(sizes)
  sizesRef.current = sizes
  function setSize(key: string, s: 1 | 2) {
    if (sizesRef.current[key] === s) return
    snapshot()
    const next = { ...sizesRef.current, [key]: s }
    sizesRef.current = next
    setSizes(next)
    setCookie(sizeCookie, Object.entries(next).map(([k, v]) => `${k}:${v}`).join(','))
  }
  function hide(key: string) {
    snapshot()
    const next = [...hidden, key]
    setHidden(next)
    setCookie(hiddenCookie, next.join(','))
  }
  function unhide(key: string) {
    const next = hidden.filter(k => k !== key)
    setHidden(next); setAddOpen(false)
    setCookie(hiddenCookie, next.join(','))
    // и на края на реда — да се види къде е дошла
    const full = [...order.filter(k => k !== key), key]
    setOrder(full); setCookie(orderCookie, full.join(','))
    router.refresh()   // съдържанието на картата се рисува на сървъра
  }

  // ── влачене ── (слушатели на window: при пренареждане React мести картата в DOM и „захватът“ на мишката се губи)
  function onGripDown(e: React.PointerEvent, key: string) {
    if (!wideScreen || e.button !== 0) return
    const el = els.current[key]; if (!el) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    drag.current = { key, pid: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY }
    setDragKey(key)
    const onMove = (ev: PointerEvent) => {
      const d = drag.current; if (!d || ev.pointerId !== d.pid) return
      d.x = ev.clientX; d.y = ev.clientY
      placeDragged()
      // над коя карта е мишката → влачената застава на нейното място
      // (картите, които още се наместват, не се броят — иначе двете карти се разменят напред-назад)
      const target = document.elementsFromPoint(ev.clientX, ev.clientY)
        .map(n => (n as HTMLElement).closest?.('[data-dash-key]') as HTMLElement | null)
        .find(n => n && n.dataset.dashKey !== d.key && !n.getAnimations().some(a => a.playState === 'running'))?.dataset.dashKey
      if (!target) return
      const ti = visibleRef.current.indexOf(target)
      if (ti >= 0) move(d.key, ti)
    }
    const onUp = (ev: PointerEvent) => {
      const d = drag.current; if (!d || ev.pointerId !== d.pid) return
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp)
      const el2 = els.current[d.key]
      drag.current = null
      setDragKey(null)
      if (el2) {
        const from = el2.style.transform
        el2.style.transform = ''
        if (from && from !== 'none' && !reduced()) el2.animate([{ transform: from }, { transform: 'none' }], { duration: 220, easing: EASE })
      }
      saveOrder(visibleRef.current)
    }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp)
  }
  // клавиатура: ⋮⋮ на фокус + стрелки
  function onGripKey(e: React.KeyboardEvent, key: string) {
    const i = visibleRef.current.indexOf(key)
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); const n = move(key, i - 1); if (n) saveOrder(n) }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); const n = move(key, i + 1); if (n) saveOrder(n) }
  }

  // ── размер: влачене на десния долен ъгъл (по-тясно от ~70% → половин ред; по-широко → цял ред) ──
  function onResizeDown(e: React.PointerEvent, key: string) {
    if (!wideScreen || e.button !== 0) return
    const el = els.current[key], grid = el?.parentElement; if (!el || !grid) return
    e.preventDefault(); e.stopPropagation()
    const left = el.getBoundingClientRect().left, full = grid.getBoundingClientRect().width, pid = e.pointerId
    const onMove = (ev: PointerEvent) => { if (ev.pointerId === pid) setSize(key, ev.clientX - left > full * 0.7 ? 2 : 1) }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp)
  }

  const tool = 'p-1 rounded-md text-slate-400 hover:text-[#0f2240] hover:bg-slate-100'
  return (
    <div className={`grid grid-cols-1 lg:grid-cols-2 grid-flow-row-dense gap-4 dash-grid ${intro ? 'anim-list' : ''}`}>
      {visible.map(k => {
        const it = byKey[k]
        const wide = sizes[k] === 2
        const dragging = dragKey === k
        return (
          <div key={k} ref={el => { els.current[k] = el }} data-dash-key={k}
            className={`dash-item relative ${wide ? 'lg:col-span-2' : ''} ${dragging ? 'z-30 dash-dragging' : ''}`}>
            <div className={`dash-body h-full ${it.strip ? 'dash-strips' : ''}`}>{it.node}</div>
            {/* инструменти на картата — при посочване (на телефон само ×) */}
            {!readOnly && <div className="dash-tools absolute -top-2.5 right-3 z-10 flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-white border border-slate-200 shadow-sm">
              {wideScreen && (
                <button type="button" aria-label={`Премести „${it.label}“ (влачи или стрелки)`} title="Влачи, за да преместиш (или стрелки)"
                  onPointerDown={e => onGripDown(e, k)} onKeyDown={e => onGripKey(e, k)}
                  className={`${tool} cursor-grab active:cursor-grabbing touch-none`}><GripVertical size={14} /></button>
              )}
              {wideScreen && (
                <button type="button" onClick={() => setSize(k, wide ? 1 : 2)} aria-label={wide ? 'Половин ред' : 'Цял ред'} title={wide ? 'Смали до половин ред' : 'Разшири на цял ред'}
                  className={tool}><MoveHorizontal size={14} /></button>
              )}
              <button type="button" onClick={() => hide(k)} aria-label={`Скрий „${it.label}“`} title="Скрий от таблото (връща се с „+ Добави карта“)"
                className={`${tool} hover:!text-rose-600`}><X size={14} /></button>
            </div>}
            {wideScreen && (
              <span role="separator" aria-label="Размер на картата" title="Дръпни, за да смалиш или разшириш"
                onPointerDown={e => onResizeDown(e, k)}
                className="dash-resize absolute bottom-1 right-1 w-4 h-4 cursor-ew-resize touch-none" />
            )}
          </div>
        )
      })}

      {/* празното място: „+ Добави карта“ — скритите се връщат оттук */}
      {!readOnly && addable.filter(a => hidden.includes(a.key)).length > 0 && (
        <div className="relative" style={{ order: 9999 }}>
          <button type="button" onClick={() => setAddOpen(o => !o)}
            className="w-full h-full min-h-[4rem] rounded-2xl border-2 border-dashed border-slate-200 text-slate-400 hover:text-[#0f2240] hover:border-slate-300 hover:bg-white/60 transition-colors flex items-center justify-center gap-2 text-sm">
            <Plus size={18} /> Добави карта
          </button>
          {addOpen && (
            <div className="absolute left-0 top-full mt-2 z-40 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,34,64,0.16)] p-1.5 animate-[popIn_.14s_ease-out]">
              {addable.filter(a => hidden.includes(a.key)).map(a => (
                <button key={a.key} type="button" onClick={() => unhide(a.key)}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50">
                  <div className="text-[13px] text-slate-800">{a.label}</div>
                  {a.hint && <div className="text-[11.5px] text-slate-400">{a.hint}</div>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
