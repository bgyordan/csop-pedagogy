// Общо за страницата на родителя: личният линк → детето → всичко, което е отворено за него днес.
// ЕДИН линк на дете (student_links.token). Старите линкове от стаите (class_room_members.token,
// student_ores.room_token) продължават да работят, докато не се даде нов линк („Нов линк“ ги спира).
import { regimeOf, type Regime } from '@/lib/ores-day'
import type { SupabaseClient } from '@supabase/supabase-js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const MSG_LABEL: Record<string, string> = {
  ok: 'Разбрахме',
  done: 'Направихме го',
  joined: 'Влязохме в часа на живо',
  unclear: 'Не разбирам — моля, обяснете',
  resend: 'Моля, изпратете материала отново',
  text: '',
}

export function todaySofia() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })   // YYYY-MM-DD
}

export type ParentRoom = { roomId: string; memberId: string; from_date: string; to_date: string; reason: string | null; className: string; coud: boolean; regime: Regime }
export type ParentOres = { id: string; from_date: string; to_date: string | null }
export type ParentCtx = { studentId: string; firstName: string; classRooms: ParentRoom[]; ores: ParentOres | null }

// Линкът → детето (null = линкът не важи: грешен, спрян или заменен с нов)
async function studentOfToken(db: SupabaseClient, token: string): Promise<string | null> {
  if (!UUID.test(token) || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null
  let studentId: string | null = null
  const link = await db.from('student_links').select('student_id, revoked_at').eq('token', token).maybeSingle()
  if (!link.error && link.data) {
    if (link.data.revoked_at) return null
    return link.data.student_id
  }
  // стар линк от стая на паралелката или от личната ОРЕС стая
  const { data: m } = await db.from('class_room_members').select('student_id, revoked_at').eq('token', token).maybeSingle()
  if (m) { if (m.revoked_at) return null; studentId = m.student_id }
  else {
    const { data: o } = await db.from('student_ores').select('student_id').eq('room_token', token).maybeSingle()
    if (o) studentId = o.student_id
  }
  if (studentId && !link.error) {
    // детето вече има постоянен линк: старият важи, докато не е даден нов и линкът не е спрян
    const { data: l2 } = await db.from('student_links').select('revoked_at, legacy_off').eq('student_id', studentId).maybeSingle()
    if (l2 && (l2.revoked_at || l2.legacy_off)) return null
  }
  return studentId
}

// Състоянието на линка: отворено днес (ctx), предстои (от коя дата), приключило (до коя дата),
// готов (линкът е пратен предварително, още нищо не е отваряно) или невалиден (null)
export type ParentState =
  | { kind: 'open'; ctx: ParentCtx }
  | { kind: 'upcoming'; firstName: string; from: string }
  | { kind: 'ended'; firstName: string; to: string }
  | { kind: 'idle'; firstName: string }

// preview — „Виж като родител“ от стаята: предстоящата стая се показва, все едно вече е отворена
export async function parentState(db: SupabaseClient, token: string, opts: { preview?: boolean } = {}): Promise<ParentState | null> {
  const studentId = await studentOfToken(db, token)
  if (!studentId) return null
  const { data: st } = await db.from('students').select('first_name, status').eq('id', studentId).maybeSingle()
  if (!st || st.status !== 'active') return null
  const today = todaySofia()

  // стаите на детето — на паралелката и на ЦОУД групата (без SQL файла за ЦОУД — само на паралелката)
  const memQ = (cols: string) => db.from('class_room_members').select(cols).eq('student_id', studentId).is('revoked_at', null)
  const [memR, { data: ores }] = await Promise.all([
    memQ('id, room_id, revoked_at, room:class_rooms(*, class:classes(name), coud:coud_groups(name))'),
    db.from('student_ores').select('id, from_date, to_date, room_closed_at').eq('student_id', studentId),
  ])
  const { data: mem } = memR.error
    ? await memQ('id, room_id, revoked_at, room:class_rooms(*, class:classes(name))')
    : memR
  const rooms = ((mem || []) as any[]).filter(m => m.room)
  const classRooms: ParentRoom[] = rooms
    .filter(m => !m.room.closed_at && (m.room.from_date <= today || opts.preview) && m.room.to_date >= today)
    .map(m => ({ roomId: m.room_id, memberId: m.id, from_date: m.room.from_date, to_date: m.room.to_date, reason: m.room.reason || null, className: m.room.coud_group_id ? (m.room.coud?.name || '') : (m.room.class?.name || ''), coud: !!m.room.coud_group_id, regime: regimeOf(m.room) }))
  const o = (ores || []).find((x: any) => !x.room_closed_at && (x.from_date <= today || opts.preview) && (!x.to_date || x.to_date >= today))
  if (classRooms.length || o) {
    return { kind: 'open', ctx: { studentId, firstName: st.first_name, classRooms, ores: o ? { id: o.id, from_date: o.from_date, to_date: o.to_date } : null } }
  }
  // предстои: линкът е изпратен преди началото (напр. в петък за понеделник)
  const starts = [
    ...rooms.filter(m => !m.room.closed_at && m.room.from_date > today).map(m => m.room.from_date as string),
    ...((ores || []) as any[]).filter(x => !x.room_closed_at && x.from_date > today).map(x => x.from_date as string),
  ].sort()
  if (starts.length) return { kind: 'upcoming', firstName: st.first_name, from: starts[0] }
  const ends = [
    ...rooms.map(m => (m.room.closed_at ? sofiaOf(m.room.closed_at) : m.room.to_date) as string),
    ...((ores || []) as any[]).map(x => (x.room_closed_at ? sofiaOf(x.room_closed_at) : x.to_date) as string | null).filter(Boolean) as string[],
  ].filter(d => d <= today).sort()
  if (ends.length) return { kind: 'ended', firstName: st.first_name, to: ends[ends.length - 1] }
  // линкът е валиден, но още не е имало стая — пратен е предварително
  return { kind: 'idle', firstName: st.first_name }
}

// Отварянето на постоянния линк (student_links) — записва се при всяко състояние, най-много веднъж на 10 минути.
// Без SQL файла 2026-12-14_parent_links_sent.sql колоните ги няма — тогава нищо не се записва.
export async function recordLinkOpen(db: SupabaseClient, token: string) {
  if (!UUID.test(token)) return
  const { data, error } = await db.from('student_links').select('student_id, first_opened_at, last_opened_at, open_count').eq('token', token).maybeSingle()
  if (error || !data) return
  const now = Date.now()
  if (data.last_opened_at && now - Date.parse(data.last_opened_at) < 10 * 60 * 1000) return
  const iso = new Date(now).toISOString()
  await db.from('student_links').update({ first_opened_at: data.first_opened_at || iso, last_opened_at: iso, open_count: (data.open_count || 0) + 1 }).eq('student_id', data.student_id)
}
const sofiaOf = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })

// Линкът → детето и отворените за него днес стаи; null = линкът не важи или днес няма нищо отворено
export async function resolveParent(db: SupabaseClient, token: string): Promise<ParentCtx | null> {
  const s = await parentState(db, token)
  return s?.kind === 'open' ? s.ctx : null
}

// Публикацията (c:<id> от стаята на паралелката или o:<id> от личната стая) принадлежи ли на тези стаи и детето
export async function ownPost(db: SupabaseClient, ctx: ParentCtx, ref: string) {
  const [src, id] = (ref || '').split(':')
  if (!UUID.test(id || '')) return null
  if (src === 'o' && ctx.ores) {
    const { data } = await db.from('online_room_posts').select('id, live_url').eq('id', id).eq('ores_id', ctx.ores.id).is('hidden_at', null).maybeSingle()
    return data ? { src: 'o' as const, id, live_url: (data as any).live_url as string | null, oresId: ctx.ores.id } : null
  }
  if (src === 'c' && ctx.classRooms.length) {
    const { data } = await db.from('class_room_posts').select('id, room_id, student_id, live_url').eq('id', id).is('hidden_at', null)
      .in('room_id', ctx.classRooms.map(r => r.roomId)).maybeSingle()
    if (!data || ((data as any).student_id && (data as any).student_id !== ctx.studentId)) return null
    const room = ctx.classRooms.find(r => r.roomId === (data as any).room_id)!
    return { src: 'c' as const, id, live_url: (data as any).live_url as string | null, roomId: room.roomId, memberId: room.memberId }
  }
  return null
}
