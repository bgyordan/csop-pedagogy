// Линкове за родителите — предварително, без отворена стая.
// Всяко дете има ЕДИН постоянен линк (student_links). Тук класният го праща на родителя (Viber, копирай, QR)
// и отмята „изпратен“; „отворен“ се записва сам, когато родителят отвори линка.
//  • Класният: своите паралелки. Ръководството: всички (без „Служебна“), изнесените — отделно, накрая.
//  • Учителят ЦОУД: децата от своята ЦОУД група (същите линкове) — праща и отмята „Изпратен“; Нов линк / Спри — не.
//  • Останалите колеги: линкове не пращат — виждат само кратко обяснение.

import { classTeacherNames } from '@/lib/class-teachers'
import { todaySofia } from '@/lib/ores'
import { redirect } from 'next/navigation'
import { actingFor } from '@/lib/acting'
import { createClient } from '@/lib/supabase/server'
import { BackButton } from '@/components/ui/BackButton'
import { coudLabel, isManagerRole } from '@/lib/class-rooms'
import { getStudentLinks, parentUrl } from '@/lib/ores-links'
import LinksClient, { type LinkClass } from './LinksClient'
export const dynamic = 'force-dynamic'

export default async function ParentLinksPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: profile } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!profile || ['secretary', 'support'].includes(profile.role)) redirect('/dashboard')
  const isManager = isManagerRole(profile.role)
  const { data: year } = await supabase.from('academic_years').select('id').eq('is_current', true).single()

  // паралелките: ръководството — всички; класният — своите
  let classQ = supabase.from('classes').select('id, name, outreach_location').eq('academic_year_id', year?.id || '').neq('name', 'Служебна')
  // ЦОУД групите на учителя ЦОУД (ръководството ги вижда през паралелките — децата са същите)
  let myGroups: { id: string; name: string }[] = []
  if (!isManager) {
    const act = (await actingFor(profile.id)).ids
    const [{ data: ct }, { data: cg }] = await Promise.all([
      supabase.from('class_teacher_assignments').select('class_id').in('staff_id', act).eq('academic_year_id', year?.id || ''),
      supabase.from('coud_groups').select('id, name').in('teacher_id', act).eq('academic_year_id', year?.id || ''),
    ])
    myGroups = (cg || []) as any[]
    const ids = Array.from(new Set((ct || []).map((r: any) => r.class_id as string)))
    if (!ids.length && !myGroups.length) {
      return (
        <div className="p-4 md:p-8 max-w-4xl">
          <BackButton fallback="/rooms" />
          <h1 className="text-xl md:text-2xl font-light text-[#0f2240] mt-2">Линкове за родителите</h1>
          <p className="text-sm text-slate-500 mt-3 font-light">Линковете пращат класните ръководители. Ако родител ви пита за линка — насочете го към класния.</p>
        </div>
      )
    }
    classQ = classQ.in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])   // само ЦОУД — без паралелки
  }
  const { data: classes } = await classQ

  // децата (активни) по паралелки и по ЦОУД групи
  const classIds = (classes || []).map((c: any) => c.id as string)
  // класните (с „по образец“) — до името на паралелката
  const teacherOf = await classTeacherNames(supabase, classIds, year?.id || '', todaySofia())
  const [{ data: enr }, { data: cenr }] = await Promise.all([
    classIds.length
      ? supabase.from('student_enrollments').select('class_id, student_id, student:students(first_name, last_name, status)')
          .eq('academic_year_id', year?.id || '').in('class_id', classIds)
      : Promise.resolve({ data: [] as any[] }),
    myGroups.length
      ? supabase.from('coud_enrollments').select('coud_group_id, student_id, student:students(first_name, last_name, status)').in('coud_group_id', myGroups.map(g => g.id))
      : Promise.resolve({ data: [] as any[] }),
  ])
  const kids = ((enr || []) as any[]).filter(e => e.student?.status === 'active')
  const coudKids = ((cenr || []) as any[]).filter(e => e.student?.status === 'active')
  const studentIds = Array.from(new Set([...kids, ...coudKids].map(e => e.student_id as string)))

  // ~200 деца наведнъж правят адреса на заявката твърде дълъг и тя пада мълчаливо — питаме на порции по 60
  const chunks: string[][] = []
  for (let i = 0; i < studentIds.length; i += 60) chunks.push(studentIds.slice(i, i + 60))
  async function inChunks(table: string, cols: string) {
    const res = await Promise.all(chunks.map(ids => supabase.from(table).select(cols).in('student_id', ids)))
    const err = res.find(r => r.error)?.error || null
    return { data: res.flatMap(r => (r.data || []) as any[]), error: err }
  }

  // родителите (име, телефон)
  const { data: guardians } = await inChunks('student_guardians', 'student_id, full_name, relation, phone')
  const gBy: Record<string, { name: string; relation: string; phone: string | null }[]> = {}
  ;(guardians || []).forEach((g: any) => { (gBy[g.student_id] = gBy[g.student_id] || []).push({ name: g.full_name, relation: g.relation, phone: g.phone }) })

  // линковете (липсващите се създават) + изпратен / отворен
  const links = await getStudentLinks(supabase, studentIds)
  const st = await inChunks('student_links', 'student_id, sent_at, sent_by, first_opened_at, last_opened_at, open_count')
  const needsSql = links === null || !!st.error
  const stBy: Record<string, any> = {}
  ;((st.data || []) as any[]).forEach(r => { stBy[r.student_id] = r })
  const senderIds = Array.from(new Set(Object.values(stBy).map((r: any) => r.sent_by).filter(Boolean)))
  const { data: senders } = senderIds.length
    ? await supabase.from('staff_profiles').select('id, first_name, last_name').in('id', senderIds)
    : { data: [] as any[] }
  const senderName: Record<string, string> = {}
  ;(senders || []).forEach((s: any) => { senderName[s.id] = `${s.first_name || ''} ${s.last_name || ''}`.trim() })

  const kidOf = (e: any) => {
    const l = links?.[e.student_id]
    const s = stBy[e.student_id] || {}
    return {
      studentId: e.student_id as string,
      firstName: e.student?.first_name || '',
      name: `${e.student?.first_name || ''} ${e.student?.last_name || ''}`.trim(),
      url: l ? parentUrl(l.token) : null,
      revoked: !!l?.revoked,
      sentAt: (s.sent_at as string) || null,
      sentBy: s.sent_by ? senderName[s.sent_by] || '' : '',
      openedAt: (s.last_opened_at as string) || null,
      openCount: (s.open_count as number) || 0,
      guardians: gBy[e.student_id] || [],
    }
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'bg')
  const list: LinkClass[] = [
    ...((classes || []) as any[]).map(c => ({
      id: c.id, name: c.name, outreach: !!c.outreach_location, coud: false, canLinks: true, teacher: teacherOf[c.id] || '',
      kids: kids.filter(e => e.class_id === c.id).map(kidOf).sort(byName),
    }))
      .sort((a, b) => (Number(a.outreach) - Number(b.outreach)) || a.name.localeCompare(b.name, 'bg', { numeric: true })),
    // ЦОУД групата на учителя: същите линкове; „Нов линк“ / „Спри“ остават за класния и ръководството
    ...myGroups.map(g => ({
      id: g.id, name: coudLabel(g.name), outreach: false, coud: true, canLinks: false,
      kids: Array.from(new Map(coudKids.filter(e => e.coud_group_id === g.id).map(e => [e.student_id, kidOf(e)])).values()).sort(byName),
    })),
  ].filter(c => c.kids.length)

  return (
    <div className="p-4 md:p-8 max-w-5xl">
      <BackButton fallback="/rooms" />
      <div className="mt-2 mb-6">
        <h1 className="text-xl md:text-2xl font-light text-[#0f2240]">Линкове за родителите</h1>
        <p className="text-sm text-slate-500 mt-1 max-w-3xl font-light">
          Всяко дете има <b className="font-medium text-slate-700">един личен линк</b> — същият за всяко обучение от разстояние. Може да се прати предварително:
          докато няма отворена стая, родителят вижда само, че линкът е неговият и да го запази.
          Пращайте го <b className="font-medium text-slate-700">лично</b> на всеки родител, не в обща група. След това отметнете „Изпратен“.
        </p>
      </div>
      {needsSql && (
        <div className="mb-5 bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-2xl px-4 py-3">
          За „Изпратен“ и „Отворен“ пуснете SQL файла 2026-12-14_parent_links_sent.sql{links === null ? ' (и преди него 2026-12-13_ores_v2.sql)' : ''}.
        </div>
      )}
      <LinksClient classes={list} single={!isManager && list.length === 1} canMark={!needsSql} />
      {myGroups.length > 0 && (
        <p className="text-[12.5px] text-slate-500 mt-4 font-light">ЦОУД: линкът е същият като от класния — ако родителят вече го има, не пращайте пак. „Нов линк“ и „Спри“ правят класният и ръководството.</p>
      )}
    </div>
  )
}
