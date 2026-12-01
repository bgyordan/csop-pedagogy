// Лични настройки на вида, на това устройство (бутончетата долу в менюто):
//  • тема — светла / тъмна  → <html data-theme>  (CSS: theme-colors.css и края на globals.css)
//  • меню — отляво / горе   → <html data-nav>    (на компютър; на телефон менюто е винаги ☰)
export type Theme = 'light' | 'dark'
export type NavMode = 'side' | 'top'
export const THEME_KEY = 'eis-theme'
export const NAV_KEY = 'eis-nav'
export const THEME_EVENT = 'eis-theme-change'

export function readTheme(): Theme {
  try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light' } catch { return 'light' }
}

export function setTheme(t: Theme) {
  try { localStorage.setItem(THEME_KEY, t) } catch { /* без памет — важи до презареждане */ }
  document.documentElement.dataset.theme = t
  window.dispatchEvent(new Event(THEME_EVENT))   // другите бутончета (меню отляво / горе / телефон) да се обновят
}

export function readNav(): NavMode {
  try { return localStorage.getItem(NAV_KEY) === 'top' ? 'top' : 'side' } catch { return 'side' }
}

export function setNav(n: NavMode) {
  try { localStorage.setItem(NAV_KEY, n) } catch { /* без памет — важи до презареждане */ }
  document.documentElement.dataset.nav = n
}

// Пуска се в <head> преди първото изрисуване — без „примигване“.
// Старите настройки „Изглед“ (стъклен изглед) вече ги няма — чистим ги.
export const THEME_BOOT_SCRIPT = `try{var e=document.documentElement,s=localStorage;e.dataset.theme=s.getItem('${THEME_KEY}')==='dark'?'dark':'light';e.dataset.nav=s.getItem('${NAV_KEY}')==='top'?'top':'side';s.removeItem('eis-view')}catch(_){}`
