// Генерира src/app/theme-colors.css — цветовете на Tailwind като CSS променливи, за светлата и тъмната тема.
// Пуска се на ръка САМО ако се сменят тъмните цветове:  node scripts/theme-colors.mjs
// Три набора: t- (текст, икони, рамки на фокус), b- (фонове), l- (линии/рамки).
// В тъмната тема: фоновете 50–300 стават тъмни оттенъци, текстът 600–900 става светъл; плътните 500+ фонове остават.
import colors from 'tailwindcss/colors.js'
import { writeFileSync } from 'node:fs'

export const HUES = ['slate', 'gray', 'zinc', 'neutral', 'stone', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose']
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const NEUTRAL = ['slate', 'gray', 'zinc', 'neutral', 'stone']

const SURFACE = '#151e2d'   // картите (bg-white)
const LINE = '#2b384d'

const hex = h => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) }
const trip = h => hex(h).join(' ')
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return A.map((x, i) => Math.round(x * t + B[i] * (1 - t))).join(' ') }

const darkNeutral = {
  t: { 50: '#0f172a', 100: '#1e293b', 200: '#334155', 300: '#475569', 400: '#7c8aa3', 500: '#94a3b8', 600: '#a9b5c6', 700: '#c2ccda', 800: '#dae1eb', 900: '#edf1f6', 950: '#f8fafc' },
  b: { 50: '#1a2436', 100: '#202b3e', 200: '#2a3649', 300: '#36435a', 400: '#4a5870', 500: '#64748b', 600: '#56657d', 700: '#46546b', 800: '#344158', 900: '#26324a', 950: '#1a2438' },
  l: { 50: '#1c2739', 100: '#222e41', 200: LINE, 300: '#3a4862', 400: '#52607a', 500: '#64748b', 600: '#56657d', 700: '#46546b', 800: '#344158', 900: '#26324a', 950: '#1a2438' },
}
const T_MAP = { 50: 950, 100: 900, 200: 800, 300: 700, 400: 400, 500: 400, 600: 400, 700: 300, 800: 200, 900: 100, 950: 50 }
const B_MIX = { 50: 0.12, 100: 0.18, 200: 0.28, 300: 0.40 }
const L_MIX = { 50: 0.14, 100: 0.20, 200: 0.30, 300: 0.42, 400: 0.60 }

const light = [], dark = []
for (const h of HUES) {
  const P = colors[h]
  for (const s of SHADES) {
    for (const set of ['t', 'b', 'l']) light.push(`--${set}-${h}-${s}: ${trip(P[s])};`)
    if (NEUTRAL.includes(h)) {
      for (const set of ['t', 'b', 'l']) dark.push(`--${set}-${h}-${s}: ${trip(darkNeutral[set][s])};`)
    } else {
      dark.push(`--t-${h}-${s}: ${trip(P[T_MAP[s]])};`)
      dark.push(`--b-${h}-${s}: ${s in B_MIX ? mix(P[500], SURFACE, B_MIX[s]) : trip(P[s])};`)
      dark.push(`--l-${h}-${s}: ${s in L_MIX ? mix(P[500], SURFACE, L_MIX[s]) : trip(P[s])};`)
    }
  }
}
light.push('--b-white: 255 255 255;', '--l-white: 255 255 255;')
dark.push(`--b-white: ${trip(SURFACE)};`, `--l-white: ${trip(LINE)};`)

const css = `/* ГЕНЕРИРАН ФАЙЛ — не се пипа на ръка. Източник: scripts/theme-colors.mjs */
:root {
  ${light.join('\n  ')}
}
@media screen {
  html[data-theme="dark"] {
    ${dark.join('\n    ')}
  }
}
`
writeFileSync(new URL('../src/app/theme-colors.css', import.meta.url), css)
console.log('theme-colors.css:', light.length, 'променливи')
