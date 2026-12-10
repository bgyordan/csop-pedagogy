import type { Config } from 'tailwindcss'
import animate from 'tailwindcss-animate'

// Цветовете са CSS променливи (src/app/theme-colors.css), за да работи тъмната тема без да се пипат страниците:
// t- = текст/икони, b- = фонове, l- = линии и рамки. В светлата тема стойностите са стандартните на Tailwind.
const HUES = ['slate', 'gray', 'zinc', 'neutral', 'stone', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose']
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`
const pal = (set: 't' | 'b' | 'l') =>
  Object.fromEntries(HUES.map(h => [h, Object.fromEntries(SHADES.map(s => [s, v(`${set}-${h}-${s}`)]))]))

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        ...pal('t'),
        navy: {
          DEFAULT: '#0f2240',
          mid: '#1a3560',
          light: '#2d4a7a',
        },
        gold: {
          DEFAULT: '#c9a84c',
          light: '#e8c97a',
        },
      },
      backgroundColor: { ...pal('b'), white: v('b-white') },
      gradientColorStops: { ...pal('b'), white: v('b-white') },
      borderColor: { ...pal('l'), white: v('l-white'), DEFAULT: v('l-gray-200') },
      ringColor: { ...pal('l') },
      ringOffsetColor: { white: v('b-white') },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
      },
    },
  },
  // animate-in / fade-in / zoom-in / slide-in-from-* — бяха в 64 страници, но без добавката не правеха нищо
  plugins: [animate],
}

export default config
