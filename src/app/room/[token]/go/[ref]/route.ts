// „Влез в часа“ — родителят минава оттук към срещата (Meet и др.): записва се „Влязохме в часа на живо“
// (веднъж на ден за час) и браузърът отива на линка на учителя. Без вход — проверява се личният линк.
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveParent, ownPost } from '../../lib'
import { sofiaDayStartISO } from '@/lib/class-rooms'

export const dynamic = 'force-dynamic'

export async function GET(req: Request, { params }: { params: Promise<{ token: string; ref: string }> }) {
  const { token, ref } = await params
  const back = new URL(`/room/${token}`, req.url)
  const db = createAdminClient()
  const ctx = await resolveParent(db, token)
  if (!ctx) return NextResponse.redirect(back)
  const post = await ownPost(db, ctx, decodeURIComponent(ref))
  const url = post?.live_url || ''
  if (!post || !/^https:\/\//i.test(url)) return NextResponse.redirect(back)

  const dayStart = sofiaDayStartISO()
  if (post.src === 'o') {
    const { count } = await db.from('online_room_messages').select('id', { count: 'exact', head: true })
      .eq('post_id', post.id).eq('kind', 'joined').gte('created_at', dayStart)
    if (!count) await db.from('online_room_messages').insert({ post_id: post.id, ores_id: post.oresId, from_parent: true, kind: 'joined', read_at: new Date().toISOString() })
  } else {
    const { count } = await db.from('class_room_messages').select('id', { count: 'exact', head: true })
      .eq('post_id', post.id).eq('member_id', post.memberId).eq('kind', 'joined').gte('created_at', dayStart)
    if (!count) await db.from('class_room_messages').insert({ post_id: post.id, room_id: post.roomId, member_id: post.memberId, from_parent: true, kind: 'joined', read_at: new Date().toISOString() })
  }
  // линкът на родителя не стига до сайта на срещата
  const res = NextResponse.redirect(url)
  res.headers.set('Referrer-Policy', 'no-referrer')
  return res
}
