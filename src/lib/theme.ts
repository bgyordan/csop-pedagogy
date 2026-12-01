// Тема: светла / тъмна — лична, на това устройство (бутонът ☀/🌙 в менюто).
// Всичко е атрибут на <html data-theme> + CSS (theme-colors.css и края на globals.css).
export type Theme = 'light' | 'dark'
export const THEME_KEY = 'eis-theme'

export function readTheme(): Theme {
  try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light' } catch { return 'light' }
}

export function setTheme(t: Theme) {
  try { localStorage.setItem(THEME_KEY, t) } catch { /* без памет — важи до презареждане */ }
  document.documentElement.dataset.theme = t
}

// Пуска се в <head> преди първото изрисуване — без „примигване“ от светло към тъмно.
// Старите настройки „Изглед“ (стъклен изглед) вече ги няма — чистим ги.
export const THEME_BOOT_SCRIPT = `try{document.documentElement.dataset.theme=localStorage.getItem('${THEME_KEY}')==='dark'?'dark':'light';localStorage.removeItem('eis-view')}catch(_){}`
