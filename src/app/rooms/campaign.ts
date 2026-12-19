// „Кампания“ — общият поглед на ръководството върху онлайн обучението: всички текущи и предстоящи стаи на едно място.
// За всяка стая: паралелката (или ЦОУД групата), класният / учителят ЦОУД, децата, линковете (изпратени / отворени),
// подготвеното за избрания ден (часове с материал от часовете по разписание; ЦОУД — публикации за деня), въпросите.
// Подредба: паралелките по номер → изнесените → ЦОУД групите по номер.
import type { SupabaseClient } from '@supabase/supabase-js'
import { classLabel, coudLabel } from '@/lib/class-rooms'
import { regimeOf, regimeText, schoolDaysFrom } from '@/lib/ores-day'
import { oresLessonsToday } from '@/lib/ores-today'
import { classTeacherNames } from '@/lib/class-teachers'
import { sofiaDayStartISO } from '@/lib/class-rooms'

export type CampaignRow = {
  id: string; kind: 'class' | 'coud'; name: string; short: string; outreach: string | null
  teacher: string | null; from: string; to: string; reason: string | null; upcoming: boolean
  kids: number; sent: number; opened: number
  today: number; now: number                                   // родители, отворили линка днес / в последните 15 минути
  planned: number | null; covered: number; live: number   // за избрания ден; ЦОУД — planned = null, covered = публикации
  unread: number
}
export type Campaign = {
  rows: CampaignRow[]; from: string; to: string; reasons: string[]; regime: string
  started: boolean
  days: string[]; day: string | null
  uniq: { kids: number; sent: number; opened: number; today: number; now: number }   // по деца (детето в паралелка и в ЦОУД — веднъж)
}

const chunk = <T,>(a: T[], n = 60) => { const out: T[][] = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out }

export async function loadCampaign(supabase: SupabaseClient, p: {
  yearId: string; today: string; askedDay?: string
  rooms: any[]                                     // текущите и предстоящите (незатворени) стаи
  className: Record<string, string>; outreach: Record<string, string | null>
  coudGroups: { id: string; name: string; teacher_id: string | null }[]
  todayCoverage?: { room: { kind: string; id: string }; planned: number; covered: number; live: number }[]   // вече сметнатото за днес (без втори път)
}): Promise<Campaign | null> {
  const rooms = p.rooms
  if (!rooms.length) return null
  const ids = rooms.map(r => r.id)
  const from = rooms.map(r => r.from_date).sort()[0] as string
  const to = rooms.map(r => r.to_date).sort().pop() as string

  // учебните дни на кампанията; избраният ден — поисканият, днес, първият напред или последният
  const days = await schoolDaysFrom(supabase, from, to, 15)
  const day = p.askedDay && days.includes(p.askedDay) ? p.askedDay
    : days.includes(p.today) ? p.today : days.find(d => d > p.today) || days[days.length - 1] || null

  const classIds = Array.from(new Set(rooms.map(r => r.class_id).filter(Boolean))) as string[]
  const coudRoomIds = rooms.filter(r => r.coud_group_id).map(r => r.id)
  const [{ data: full }, ctNames, { data: mem }, { data: msgs }, coudPosts, cov] = await Promise.all([
    supabase.from('class_rooms').select('*').in('id', ids),
    classTeacherNames(supabase, classIds, p.yearId, p.today),
    Promise.all(chunk(ids, 40).map(c => supabase.from('class_room_members').select('room_id, student_id').in('room_id', c).is('revoked_at', null)))
      .then(rs => ({ data: rs.flatMap(r => (r.data || []) as any[]) })),
    supabase.from('class_room_messages').select('room_id').in('room_id', ids).eq('from_parent', true).is('read_at', null).in('kind', ['unclear', 'resend', 'text']),
    day && coudRoomIds.length
      ? supabase.from('class_room_posts').select('room_id').in('room_id', coudRoomIds).eq('lesson_date', day).is('hidden_at', null)
      : Promise.resolve({ data: [] as any[] }),
    day === p.today && p.todayCoverage ? Promise.resolve({ coverage: p.todayCoverage }) : day ? oresLessonsToday(supabase, { yearId: p.yearId, today: day }) : Promise.resolve(null),
  ])

  // имената на класните и учителите ЦОУД
  const staffIds = Array.from(new Set(p.coudGroups.map(g => g.teacher_id).filter(Boolean))) as string[]
  const { data: staff } = staffIds.length ? await supabase.from('staff_profiles').select('id, first_name, last_name').in('id', staffIds) : { data: [] as any[] }
  const sName: Record<string, string> = {}
  ;((staff || []) as any[]).forEach(s => { sName[s.id] = `${s.first_name || ''} ${s.last_name || ''}`.trim() })
  const coudBy: Record<string, { name: string; teacher: string | null }> = {}
  p.coudGroups.forEach(g => { coudBy[g.id] = { name: g.name, teacher: g.teacher_id ? sName[g.teacher_id] || null : null } })

  // децата и линковете им (изпратен / отворен)
  const kidsBy: Record<string, string[]> = {}
  ;((mem || []) as any[]).forEach(m => { (kidsBy[m.room_id] ||= []).push(m.student_id) })
  const allKids = Array.from(new Set(Object.values(kidsBy).flat()))
  const linkRes = await Promise.all(chunk(allKids).map(c => supabase.from('student_links').select('student_id, sent_at, first_opened_at, last_opened_at, revoked_at').in('student_id', c)))
  // днес = отворен от началото на деня (София); сега = в последните 15 минути (отварянето се записва най-много веднъж на 10 мин.)
  const dayStart = Date.parse(sofiaDayStartISO(p.today))
  const nowFrom = Date.now() - 15 * 60 * 1000
  const link: Record<string, { sent: boolean; opened: boolean; today: boolean; now: boolean }> = {}
  linkRes.forEach(r => ((r.data || []) as any[]).forEach(l => {
    if (l.revoked_at) return
    const last = l.last_opened_at ? Date.parse(l.last_opened_at) : 0
    link[l.student_id] = { sent: !!l.sent_at, opened: !!l.first_opened_at, today: last >= dayStart, now: last >= nowFrom }
  }))

  const unread: Record<string, number> = {}
  ;((msgs || []) as any[]).forEach(m => { unread[m.room_id] = (unread[m.room_id] || 0) + 1 })
  const coudN: Record<string, number> = {}
  ;(((coudPosts as any).data || []) as any[]).forEach(x => { coudN[x.room_id] = (coudN[x.room_id] || 0) + 1 })
  const covBy: Record<string, { planned: number; covered: number; live: number }> = {}
  ;(cov?.coverage || []).forEach(c => { if (c.room.kind === 'class') covBy[c.room.id] = c })

  const rows: CampaignRow[] = rooms.map(r => {
    const kids = kidsBy[r.id] || []
    const coud = !!r.coud_group_id
    const raw = coud ? coudBy[r.coud_group_id]?.name || '' : p.className[r.class_id] || ''
    const c = covBy[r.id]
    return {
      id: r.id, kind: coud ? 'coud' : 'class', name: coud ? coudLabel(raw) : classLabel(raw),
      short: raw.replace(/^паралелка\s*/i, '').replace(/^цоуд\s*[·-]?\s*/i, '') || raw,
      outreach: coud ? null : p.outreach[r.class_id] || null,
      teacher: coud ? coudBy[r.coud_group_id]?.teacher || null : ctNames[r.class_id] || null,
      from: r.from_date, to: r.to_date, reason: r.reason || null, upcoming: r.from_date > p.today,
      kids: kids.length, sent: kids.filter(k => link[k]?.sent).length, opened: kids.filter(k => link[k]?.opened).length,
      today: kids.filter(k => link[k]?.today).length, now: kids.filter(k => link[k]?.now).length,
      planned: coud ? null : day && day >= r.from_date && day <= r.to_date ? c?.planned ?? 0 : null,
      covered: coud ? coudN[r.id] || 0 : c?.covered || 0, live: c?.live || 0,
      unread: unread[r.id] || 0,
    }
  })
  // паралелките по номер → изнесените → ЦОУД
  const rank = (r: CampaignRow) => (r.kind === 'coud' ? 2 : r.outreach ? 1 : 0)
  rows.sort((a, b) => rank(a) - rank(b) || a.short.localeCompare(b.short, 'bg', { numeric: true }))

  const regimes = Array.from(new Set(((full || []) as any[]).filter(r => r.class_id).map(r => regimeText(regimeOf(r)))))
  return {
    rows, from, to, day, days, started: from <= p.today,
    uniq: {
      kids: allKids.length, sent: allKids.filter(k => link[k]?.sent).length, opened: allKids.filter(k => link[k]?.opened).length,
      today: allKids.filter(k => link[k]?.today).length, now: allKids.filter(k => link[k]?.now).length,
    },
    reasons: Array.from(new Set(rooms.map(r => r.reason).filter(Boolean))) as string[],
    regime: regimes.length === 1 ? regimes[0] : regimes.length ? 'различен по стаи' : '',
  }
}
