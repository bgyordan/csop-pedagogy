'use server'
// Камбанката в менюто: нещата, които чакат ТОЗИ човек — събрани от няколко модула.
// Всеки източник е отделен и защитен: ако модулът още няма таблици (SQL файлът не е пуснат)
// или човекът няма достъп, просто не дава нищо, без да събаря останалите.
import { createClient } from '@/lib/supabase/server'
import { canSubstitute } from '@/lib/pedagogues'
import { isOpenEnd } from '@/lib/open-end'
import { iupPeriod, inIup, IUP_CLOSE_DAY } from '@/lib/iup-period'
import { declarationPeriods } from '@/lib/declaration-periods'
import { actingFor } from '@/lib/acting'
import { classLabel } from '@/lib/class-rooms'

export type Notice = {
  key: string                       // устойчив ключ — по него се помни „видяно“
  tone: 'rose' | 'amber' | 'blue'   // просрочено / скоро / за сведение
  title: string
  hint?: string
  href: string
}

const sofiaToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Sofia' })
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const dm = (iso: string) => iso.slice(5, 10).split('-').reverse().join('.')
const span = (a: string, b: string) => a === b ? dm(a) : isOpenEnd(b) ? `от ${dm(a)}` : `${dm(a)} – ${dm(b)}`
const dueTone = (due: string | null, today: string): Notice['tone'] => due && due < today ? 'rose' : 'amber'

export async function getNotifications(): Promise<Notice[]> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).maybeSingle()
  if (!me) return []
  const today = sofiaToday()
  const isMgmt = ['admin', 'zdud', 'director'].includes(me.role)
  const canSubs = isMgmt || me.role === 'secretary'

  const safe = async (fn: () => Promise<Notice[]>): Promise<Notice[]> => { try { return await fn() } catch { return [] } }

  const parts: Notice[][] = await Promise.all([
    // 1. Нови материали за предстоящо заседание („За съгласуване“) — звъни веднъж за всеки нов документ
    safe(async () => {
      const { data: sets, error } = await supabase.from('council_sets').select('id, title, event_date')
        .eq('is_archived', false).or(`event_date.is.null,event_date.gte.${today}`)
      if (error || !sets?.length) return []
      const { data: files } = await supabase.from('council_files').select('set_id, created_at').in('set_id', sets.map((s: any) => s.id))
      const last: Record<string, number> = {}
      ;(files || []).forEach((f: any) => { last[f.set_id] = Math.max(last[f.set_id] || 0, Date.parse(f.created_at) || 0) })
      return sets.filter((s: any) => last[s.id]).map((s: any) => ({
        key: `council:${s.id}:${last[s.id]}`, tone: 'blue' as const,
        title: `За съгласуване: ${s.title}`,
        hint: s.event_date ? `заседание на ${dm(s.event_date)}` : 'нови документи',
        href: '/council',
      }))
    }),
    // 2. Констативни протоколи, с които трябва да се запозная
    safe(async () => {
      const { data, error } = await supabase.from('control_check_staff')
        .select('check_id, check:control_checks!inner(status, subject)')
        .eq('staff_id', me.id).is('acked_at', null).eq('check.status', 'signed')
      if (error) return []
      return (data || []).map((p: any) => ({
        key: `ctl-ack:${p.check_id}`, tone: 'blue' as const,
        title: 'Констативен протокол за запознаване',
        hint: p.check?.subject || undefined, href: `/control/${p.check_id}`,
      }))
    }),
    // 3. Мои препоръки от контролната дейност — със срок до 7 дни или просрочени
    safe(async () => {
      const { data, error } = await supabase.from('control_recommendations')
        .select('id, check_id, due_date, check:control_checks!control_recommendations_check_id_fkey!inner(status)')
        .eq('responsible_id', me.id).eq('check.status', 'signed').in('status', ['open', 'not_done'])
        .lte('due_date', addDays(today, 7))
      if (error) return []
      return (data || []).map((r: any) => ({
        key: `ctl-rec:${r.id}:${r.due_date}`, tone: dueTone(r.due_date, today),
        title: r.due_date < today ? 'Препоръка с изтекъл срок' : 'Препоръка със срок',
        hint: `до ${dm(r.due_date)} — отчетете изпълнението`, href: `/control/${r.check_id}`,
      }))
    }),
    // 4. Решения на ПС / общото събрание, за които отговарям
    safe(async () => {
      const { data, error } = await supabase.from('mtg_decisions')
        .select('id, due_date, task_status, meeting:mtg_meetings!inner(status)')
        .eq('responsible_id', me.id).in('task_status', ['open', 'not_done']).eq('meeting.status', 'final')
      if (error) return []
      return (data || []).filter((d: any) => !d.due_date || d.due_date <= addDays(today, 14)).map((d: any) => ({
        key: `mtg-dec:${d.id}:${d.due_date || ''}`, tone: d.due_date ? dueTone(d.due_date, today) : 'blue' as const,
        title: d.due_date && d.due_date < today ? 'Решение с изтекъл срок за изпълнение' : 'Решение за изпълнение',
        hint: d.due_date ? `срок ${dm(d.due_date)}` : 'ПС / общо събрание', href: '/meetings',
      }))
    }),
    // 5. Замествам колега — днес и в следващите 7 дни
    safe(async () => {
      const hi = addDays(today, 7)
      const { data: as } = await supabase.from('substitution_assignments')
        .select('substitution_id, date_from, date_to').eq('substitute_staff_id', me.id).lte('date_from', hi).gte('date_to', today)
      const mine: Record<string, { from: string; to: string }> = {}
      ;(as || []).forEach((a: any) => {
        const c = mine[a.substitution_id]
        mine[a.substitution_id] = c ? { from: a.date_from < c.from ? a.date_from : c.from, to: a.date_to > c.to ? a.date_to : c.to } : { from: a.date_from, to: a.date_to }
      })
      const { data: subs, error } = await supabase.from('substitutions')
        .select('id, date_from, date_to, substitute_staff_id, absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name)')
        .lte('date_from', hi).gte('date_to', today)
      if (error) return []
      // при разпределение по дни важат само моите редове
      const { data: split } = subs?.length
        ? await supabase.from('substitution_assignments').select('substitution_id').in('substitution_id', subs.map((s: any) => s.id))
        : { data: [] as any[] }
      const isSplit = new Set((split || []).map((a: any) => a.substitution_id))
      return (subs || []).flatMap((s: any) => {
        const r = isSplit.has(s.id) ? mine[s.id] : (s.substitute_staff_id === me.id ? { from: s.date_from, to: s.date_to } : null)
        if (!r) return []
        const from = r.from < today ? today : r.from
        return [{
          key: `sub-me:${s.id}:${r.from}:${r.to}`, tone: (from === today ? 'amber' : 'blue') as Notice['tone'],
          title: `Замествате ${s.absent ? `${s.absent.first_name} ${s.absent.last_name}` : 'колега'}`,
          hint: from === today && r.to === today ? 'днес' : span(from, r.to), href: '/my-lecturer',
        }]
      })
    }),
    // 6. Управата и деловодството: отсъствия на учители без заместник (текущи и до 7 дни напред)
    safe(async () => {
      if (!canSubs) return []
      const { data: subs, error } = await supabase.from('substitutions')
        .select('id, date_from, date_to, absent:staff_profiles!substitutions_absent_staff_id_fkey(first_name, last_name, role)')
        .is('substitute_staff_id', null).lte('date_from', addDays(today, 7)).gte('date_to', today)
      if (error || !subs?.length) return []
      const { data: asg } = await supabase.from('substitution_assignments').select('substitution_id').in('substitution_id', subs.map((s: any) => s.id))
      const has = new Set((asg || []).map((a: any) => a.substitution_id))
      // „По споразумение“ — покрито с доп. споразумение, не чака заместник (колоната може още да липсва)
      const { data: ctr } = await supabase.from('substitutions').select('id').in('id', subs.map((s: any) => s.id)).eq('cover_type', 'contract')
      for (const c of ctr || []) has.add((c as any).id)
      return subs.filter((s: any) => !has.has(s.id) && s.absent && canSubstitute(s.absent.role)).map((s: any) => ({
        key: `sub-none:${s.id}`, tone: (s.date_from <= today ? 'rose' : 'amber') as Notice['tone'],
        title: `Без заместник: ${s.absent.first_name} ${s.absent.last_name}`,
        hint: span(s.date_from, s.date_to), href: '/substitutions',
      }))
    }),
    // 7. Екипът на Координационния съвет: нови случаи в дневника, които още никой не е поел
    safe(async () => {
      const { data: council, error: e0 } = await supabase.rpc('incident_is_council')
      if (e0 || !council) return []
      const { data, error } = await supabase.from('incident_cases').select('id, number, kind, level, occurred_on')
        .eq('status', 'new').order('occurred_on', { ascending: false }).limit(10)
      if (error || !data?.length) return []
      return data.map((c: any) => ({
        key: `incident-new:${c.id}`, tone: (c.level === 3 ? 'rose' : 'amber') as Notice['tone'],
        title: `Нов случай № ${c.number} в дневника`,
        hint: `${c.kind === 'bullying' ? 'тормоз' : 'поведение'}${c.level === 3 ? ', най-тежко ниво' : ''} · ${dm(c.occurred_on)}`,
        href: `/incidents?open=${c.id}`,
      }))
    }),
    // 7б. Съветът: случаи, отворени над 14 дни, и случаи от II/III ниво без уведомени родители (над 2 дни)
    safe(async () => {
      const { data: council, error: e0 } = await supabase.rpc('incident_is_council')
      if (e0 || !council) return []
      const { data, error } = await supabase.from('incident_cases').select('id, number, kind, level, occurred_on, parents_notified')
        .neq('status', 'closed').order('occurred_on').limit(200)
      if (error || !data?.length) return []
      const ago = (d: string) => Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(d + 'T12:00:00Z')) / 86400000)
      const out: Notice[] = []
      const stale = data.filter((c: any) => ago(c.occurred_on) > 14)
      if (stale.length) out.push({
        key: `incident-stale:${stale.length}:${stale[0].id}`, tone: 'amber',
        title: stale.length === 1 ? `Случай № ${stale[0].number} е отворен над 14 дни` : `${stale.length} случая са отворени над 14 дни`,
        hint: 'приключете ги или опишете мерките', href: stale.length === 1 ? `/incidents?open=${stale[0].id}` : '/incidents',
      })
      data.filter((c: any) => !c.parents_notified && (c.level || 0) >= 2 && ago(c.occurred_on) > 2).slice(0, 5).forEach((c: any) => out.push({
        key: `incident-parents:${c.id}`, tone: (c.level === 3 ? 'rose' : 'amber') as Notice['tone'],
        title: `Случай № ${c.number}: родителите не са уведомени`,
        hint: `${c.kind === 'bullying' ? 'тормоз' : 'поведение'} · ${dm(c.occurred_on)}`, href: `/incidents?open=${c.id}`,
      }))
      return out
    }),
    // 8. Класният: ИУП отчетът за прозореца (27-ми – 8-ми) още не е въведен
    safe(async () => {
      const P = iupPeriod()
      if (!P.open) return []
      const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
      if (!cy) return []
      const { data: cta } = await supabase.from('class_teacher_assignments').select('class_id, class:classes(name)')
        .in('staff_id', (await actingFor(me.id)).ids).eq('academic_year_id', cy.id)   // „по образец“ — и паралелката на титуляря
      const mine = (cta || []).filter((c: any) => inIup(c.class?.name))
      if (!mine.length) return []
      const { data: done } = await supabase.from('monthly_absences').select('class_id, month, year')
        .in('class_id', mine.map((c: any) => c.class_id)).in('month', P.months.map(m => m.month))
      const has = new Set((done || []).map((d: any) => `${d.class_id}:${d.year}-${d.month}`))
      const lastDay = Number(today.slice(8, 10)) === IUP_CLOSE_DAY
      return mine.flatMap((c: any) => P.months.filter(m => !has.has(`${c.class_id}:${m.year}-${m.month}`)).map(m => ({
        key: `iup:${c.class_id}:${m.year}-${m.month}`, tone: (lastDay ? 'rose' : 'amber') as Notice['tone'],
        title: `ИУП отчет: пар. ${c.class?.name || ''} — ${m.label}`,
        hint: lastDay ? 'последен ден днес' : `до ${IUP_CLOSE_DAY}-о число`,
        href: `/absences/${c.class_id}/${m.month}`,
      })))
    }),
    // 9. Всеки с лекторски за периода (над норматив / ИФО, замествания, работилници): седмицата за генериране
    //    е сега, а още не е генерирал декларациите си (дневникът; за над норматив — и подадената в системата)
    safe(async () => {
      const p = declarationPeriods('over', today).find(x => x.genOpen)
      if (!p) return []
      const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).single()
      const [{ count: slots }, { count: subs }, { count: asg }, { count: ws }] = await Promise.all([
        supabase.from('lecturer_slots').select('id', { count: 'exact', head: true }).eq('staff_id', me.id).eq('academic_year_id', cy?.id)
          .lte('date_from', p.to).gte('date_to', p.from),
        // замествания с лекторски: по НП или платени (не вътрешни „в рамките на нормата“)
        supabase.from('substitutions').select('id', { count: 'exact', head: true }).eq('substitute_staff_id', me.id)
          .lte('date_from', p.to).gte('date_to', p.from).or('bsch_eligible.eq.true,over_norm.eq.true'),
        supabase.from('substitution_assignments').select('id', { count: 'exact', head: true }).eq('substitute_staff_id', me.id)
          .lte('date_from', p.to).gte('date_to', p.from),
        supabase.from('parent_workshops').select('id', { count: 'exact', head: true }).eq('staff_id', me.id).gte('date', p.from).lte('date', p.to),
      ])
      if (!slots && !subs && !asg && !ws) return []
      const [{ data: log }, { data: decl }] = await Promise.all([
        supabase.from('lecturer_decl_log').select('id').eq('staff_id', me.id).gte('period_from', p.from).lte('period_to', p.to).limit(1),
        supabase.from('lecturer_declarations').select('id').eq('staff_id', me.id).lte('period_from', p.to).gte('period_to', p.from).limit(1),
      ])
      if ((log || []).length || (decl || []).length) return []
      return [{
        key: `decl:${p.from}`, tone: (today === p.closesOn ? 'rose' : 'amber') as Notice['tone'],
        title: `Декларации лекторски: ${p.label}`,
        hint: `генерират се до ${dm(p.closesOn)}`, href: ws && !slots && !subs && !asg ? '/my-workshops' : '/my-lecturer',
      }]
    }),
    // 10. Подалият сигнал за сградата: има отговор/нов статус, който още не е видял
    safe(async () => {
      const { data, error } = await supabase.from('facility_issues').select('id, room, status, updated_at, reporter_seen_at')
        .eq('reporter_id', me.id).neq('status', 'new').order('updated_at', { ascending: false }).limit(20)
      if (error) return []
      const L: Record<string, string> = { accepted: 'приет', done: 'свършено', cannot: 'не може да се направи' }
      return (data || []).filter((i: any) => !i.reporter_seen_at || i.reporter_seen_at < i.updated_at).map((i: any) => ({
        key: `fac:${i.id}:${i.status}:${i.updated_at}`, tone: 'blue' as const,
        title: `Сигнал „${i.room}“: ${L[i.status] || i.status}`, hint: 'вижте отговора', href: '/facilities',
      }))
    }),
    // 11. Учителят: родител е писал в онлайн стаята по негова публикация (непрочетено)
    safe(async () => {
      const { data, error } = await supabase.from('online_room_messages')
        .select('id, created_at, post:online_room_posts!inner(student_id, author_id, student:students(first_name, last_name))')
        .eq('from_parent', true).is('read_at', null).in('kind', ['unclear', 'resend', 'text']).eq('post.author_id', me.id).order('created_at', { ascending: false }).limit(20)
      if (error || !data?.length) return []
      const byKid = new Map<string, any>()
      data.forEach((m: any) => { if (!byKid.has(m.post.student_id)) byKid.set(m.post.student_id, m) })
      return [...byKid.values()].map((m: any) => ({
        key: `room:${m.id}`, tone: 'blue' as const,
        title: `Родител писа в онлайн стаята${m.post.student ? ` — ${m.post.student.first_name} ${m.post.student.last_name}` : ''}`,
        hint: dm(String(m.created_at).slice(0, 10)), href: `/students/${m.post.student_id}?tab=room`,
      }))
    }),
    // 11б. Учителят: родител пита в стаята на паралелката по негова публикация (непрочетено) — по стая
    safe(async () => {
      const { data, error } = await supabase.from('class_room_messages')
        .select('id, room_id, created_at, post:class_room_posts!inner(author_id), room:class_rooms(class:classes(name))')
        .eq('from_parent', true).is('read_at', null).in('kind', ['unclear', 'resend', 'text']).eq('post.author_id', me.id)
        .order('created_at', { ascending: false }).limit(50)
      if (error || !data?.length) return []
      const byRoom = new Map<string, { m: any; n: number }>()
      data.forEach((m: any) => { const x = byRoom.get(m.room_id); if (x) x.n++; else byRoom.set(m.room_id, { m, n: 1 }) })
      return [...byRoom.values()].map(({ m, n }) => ({
        key: `croom:${m.id}`, tone: 'blue' as const,
        title: `${n === 1 ? 'Въпрос' : `${n} въпроса`} от родители — ${m.room?.class?.name ? classLabel(m.room.class.name) : 'ЦОУД'}`,
        hint: dm(String(m.created_at).slice(0, 10)), href: `/rooms/${m.room_id}`,
      }))
    }),
    // 12. Деловодството и управата: файлове от училища, които чакат разпределяне („Обмен“)
    safe(async () => {
      if (!canSubs) return []
      const { data, error } = await supabase.from('school_files').select('id, created_at').eq('status', 'inbox')
        .order('created_at', { ascending: false }).limit(50)
      if (error || !data?.length) return []
      return [{
        key: `exchange:${data[0].id}`, tone: 'blue' as const,
        title: data.length === 1 ? '1 файл от училище чака разпределяне' : `${data.length} файла от училища чакат разпределяне`,
        hint: 'Обмен с училища', href: '/exchange',
      }]
    }),
    // 13. Договори: изтичат или наближава последният ден за предизвестие — за отговорника и деловодството/управата
    safe(async () => {
      const { data, error } = await supabase.from('contracts')
        .select('id, number, counterparty, subject, end_date, parent_id, responsible_id, notice_days, remind_days, auto_renew, terminated_on, term_type')
        .is('terminated_on', null).not('end_date', 'is', null)
      if (error || !data?.length) return []          // без SQL файла 2026-12-10_contracts_fields.sql — нищо
      // действащият край на основния договор — най-късният с анексите му
      const endOf = new Map<string, string>()
      data.forEach((c: any) => {
        const k = c.parent_id || c.id
        if (!endOf.get(k) || c.end_date > endOf.get(k)!) endOf.set(k, c.end_date)
      })
      const days = (to: string) => Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86400000)
      // известие — само за основния договор; анекс без действащ основен (прекратен или изтрит) не звъни сам
      return data.filter((c: any) => !c.parent_id && (canSubs || c.responsible_id === me.id)).flatMap((c: any) => {
        const end = endOf.get(c.id) || c.end_date
        if (end < today) return []
        const remind = c.remind_days ?? 30
        if (remind === 0) return []     // „просто изтича“ — без известие
        const left = days(end)
        const noticeBy = c.notice_days ? (() => { const d = new Date(end + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - c.notice_days); return d.toISOString().slice(0, 10) })() : null
        const toNotice = noticeBy ? days(noticeBy) : null
        const who = `${c.number} · ${c.counterparty}`
        if (toNotice !== null && toNotice >= 0 && toNotice <= remind) return [{
          key: `contract-notice:${c.id}:${noticeBy}`, tone: (toNotice <= 7 ? 'rose' : 'amber') as Notice['tone'],
          title: `Договор ${who}: предизвестие до ${dm(noticeBy!)}`,
          hint: c.auto_renew ? 'иначе се подновява автоматично' : `изтича на ${dm(end)}`, href: '/contracts',
        }]
        if (left <= remind) return [{
          key: `contract-end:${c.id}:${end}`, tone: (left <= 7 ? 'rose' : 'amber') as Notice['tone'],
          title: `Договор ${who} изтича ${left === 0 ? 'днес' : `след ${left} дни`}`,
          hint: c.subject, href: '/contracts',
        }]
        return []
      })
    }),
  ])

  const order = { rose: 0, amber: 1, blue: 2 }
  return parts.flat().sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 40)
}

// ── „Видяно“ — в базата (notification_seen), за да е еднакво на всички устройства ──
// Без SQL файла 2026-12-09_notification_seen.sql — връща null и камбанката ползва само браузъра.
export async function getSeenNotices(): Promise<string[] | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: me } = await supabase.from('staff_profiles').select('id').eq('user_id', user.id).maybeSingle()
  if (!me) return null
  const { data, error } = await supabase.from('notification_seen').select('keys').eq('staff_id', me.id).maybeSingle()
  if (error) return null
  return data?.keys || []
}

export async function saveSeenNotices(keys: string[]): Promise<void> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { data: me } = await supabase.from('staff_profiles').select('id').eq('user_id', user.id).maybeSingle()
  if (!me) return
  await supabase.from('notification_seen').upsert({ staff_id: me.id, keys: keys.slice(0, 200), updated_at: new Date().toISOString() })
}
