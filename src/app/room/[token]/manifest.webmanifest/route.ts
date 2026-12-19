// „Добави на началния екран“ за родителя: иконата отваря ТАЗИ стая (личния линк), не системата за учителите.
// Без него телефонът взима общия manifest (start_url /dashboard) и иконата води към вход за учители.
import { createAdminClient } from '@/lib/supabase/admin'
import { parentState } from '../lib'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const path = `/room/${encodeURIComponent(token)}`
  let first = ''
  try {
    const s = await parentState(createAdminClient(), token)
    if (s) first = s.kind === 'open' ? s.ctx.firstName : s.firstName
  } catch {}
  const body = {
    name: first ? `${first} — онлайн стая · ЦСОП Варна` : 'Онлайн стая · ЦСОП Варна',
    short_name: first ? `${first} · ЦСОП` : 'Онлайн стая',
    description: 'Часовете и материалите от учителите в ЦСОП Варна',
    lang: 'bg', id: path, start_url: path, scope: path, display: 'standalone',
    background_color: '#F3F6F9', theme_color: '#F3F6F9',
    icons: [{ src: '/csop-varna-logo.jpg', sizes: '512x512', type: 'image/jpeg', purpose: 'any' }],
  }
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' },
  })
}
