'use server'

// Родителят под публикация: „Направихме го“, „Не разбирам“, „Пратете отново“ или кратък въпрос.
// Без вход — проверява се личният линк и че публикацията е от отворена днес стая на това дете.
// До 20 въпроса на ден, до 500 знака. „Направихме го“ се записва веднъж за публикация.
// В стаята на паралелката въпросът вижда само учителите и този родител.

import { createAdminClient } from '@/lib/supabase/admin'
import { resolveParent, ownPost } from './lib'

const KINDS = ['ok', 'done', 'unclear', 'resend', 'text'] as const
const QUESTIONS = ['unclear', 'resend', 'text']
const LIMIT_MSG = 'Достигнат е лимитът за днес. Свържете се с учителя по телефона.'

export async function sendParentMessage(token: string, ref: string, kind: string, body: string) {
  if (!(KINDS as readonly string[]).includes(kind)) return { error: 'Невалидно съобщение' }
  const text = (body || '').trim().slice(0, 500)
  if (kind === 'text' && !text) return { error: 'Напишете въпроса си' }
  const db = createAdminClient()
  const ctx = await resolveParent(db, token)
  if (!ctx) return { error: 'Стаята не е активна' }
  const post = await ownPost(db, ctx, ref)
  if (!post) return { error: 'Публикацията не е намерена' }
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()

  if (post.src === 'o') {
    if (kind === 'done') {
      const { count } = await db.from('online_room_messages').select('id', { count: 'exact', head: true }).eq('post_id', post.id).eq('from_parent', true).eq('kind', 'done')
      if (count) return { ok: true }
    }
    const { count } = await db.from('online_room_messages').select('id', { count: 'exact', head: true })
      .eq('ores_id', post.oresId).eq('from_parent', true).in('kind', QUESTIONS).gte('created_at', since)
    if (QUESTIONS.includes(kind) && (count || 0) >= 20) return { error: LIMIT_MSG }
    const { error } = await db.from('online_room_messages').insert({ post_id: post.id, ores_id: post.oresId, from_parent: true, kind, body: text || null, read_at: QUESTIONS.includes(kind) ? null : new Date().toISOString() })
    return error ? { error: 'Съобщението не беше изпратено' } : { ok: true }
  }

  if (kind === 'done') {
    const { count } = await db.from('class_room_messages').select('id', { count: 'exact', head: true }).eq('post_id', post.id).eq('member_id', post.memberId).eq('kind', 'done')
    if (count) return { ok: true }
  }
  const { count } = await db.from('class_room_messages').select('id', { count: 'exact', head: true })
    .eq('member_id', post.memberId).eq('from_parent', true).in('kind', QUESTIONS).gte('created_at', since)
  if (QUESTIONS.includes(kind) && (count || 0) >= 20) return { error: LIMIT_MSG }
  // „Направихме го“ не е въпрос — не звъни на учителя като непрочетено
  const { error } = await db.from('class_room_messages').insert({
    post_id: post.id, room_id: post.roomId, member_id: post.memberId, from_parent: true, kind, body: text || null,
    read_at: QUESTIONS.includes(kind) ? null : new Date().toISOString(),
  })
  return error ? { error: 'Съобщението не беше изпратено' } : { ok: true }
}
