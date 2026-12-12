import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { BackButton } from '@/components/ui/BackButton'
import { Landmark } from 'lucide-react'
import Link from 'next/link'
import CouncilClient, { type Group, type PlannedMeeting } from './CouncilClient'
import { sofiaToday } from '@/lib/today-absences'
export const dynamic = 'force-dynamic'

// „Материали за съгласуване“ — документите, които колегите преглеждат преди заседание (ПС, ОС, КЕ…).
// Подписват се в списъка на самото заседание, затова тук няма потвърждение.
export default async function CouncilPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!me) redirect('/dashboard')
  const canManage = ['admin', 'director', 'zdud'].includes(me.role || '')
  const today = sofiaToday()

  // комплекти (архивните само за управляващите); с час (event_time), ако колоната я има
  const loadSets = (cols: string) => {
    let q = supabase.from('council_sets').select(cols)
      .order('event_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
    if (!canManage) q = q.eq('is_archived', false)
    return q
  }
  let setsRes: any = await loadSets('id, title, event_date, event_time, is_archived, created_at')
  const timeOn = !setsRes.error
  if (!timeOn) setsRes = await loadSets('id, title, event_date, is_archived, created_at')
  const sets: any[] = setsRes.data || []
  const setIds = sets.map((s: any) => s.id)

  const filesBySet: Record<string, any[]> = {}
  const meetingBySet: Record<string, any> = {}
  const agendaByMeeting: Record<string, { title: string; who: string | null }[]> = {}
  if (setIds.length > 0) {
    const [{ data: files }, mtg] = await Promise.all([
      supabase.from('council_files')
        .select('id, set_id, name, description, path, size, mime_type, created_at')
        .in('set_id', setIds).order('created_at', { ascending: true }),
      supabase.from('mtg_meetings')
        .select('id, body, meeting_no, kind, title, meeting_date, start_time, place, status, council_set_id')
        .in('council_set_id', setIds),
    ])
    ;(files || []).forEach((f: any) => { (filesBySet[f.set_id] ||= []).push(f) })
    const meetings: any[] = mtg.data || []
    meetings.forEach((m: any) => { if (m.council_set_id) meetingBySet[m.council_set_id] = m })

    // дневният ред на вързаните заседания — колегите виждат за какво са документите
    const mIds = meetings.map((m: any) => m.id)
    if (mIds.length) {
      const { data: items } = await supabase.from('mtg_items')
        .select('meeting_id, sort, title, rapporteur_id, rapporteur_text').in('meeting_id', mIds).order('sort')
      const who = Array.from(new Set((items || []).map((i: any) => i.rapporteur_id).filter(Boolean)))
      const names: Record<string, string> = {}
      if (who.length) {
        const { data: ppl } = await supabase.from('staff_profiles').select('id, first_name, last_name').in('id', who)
        ;(ppl || []).forEach((p: any) => { names[p.id] = `${p.first_name} ${p.last_name}` })
      }
      ;(items || []).forEach((i: any) => {
        ;(agendaByMeeting[i.meeting_id] ||= []).push({ title: i.title, who: (i.rapporteur_id && names[i.rapporteur_id]) || i.rapporteur_text || null })
      })
    }
  }

  const groups: Group[] = sets.map((s: any) => {
    const m = meetingBySet[s.id]
    return {
      id: s.id, title: s.title, eventDate: s.event_date, eventTime: s.event_time ? String(s.event_time).slice(0, 5) : null,
      isArchived: s.is_archived, createdAt: s.created_at,
      meeting: m ? {
        id: m.id, body: m.body, no: m.meeting_no, extraordinary: m.kind === 'extraordinary', status: m.status,
        place: m.place || null, agenda: agendaByMeeting[m.id] || [],
      } : null,
      files: (filesBySet[s.id] || []).map((f: any) => ({
        id: f.id, name: f.name, description: f.description, path: f.path, size: f.size, mime: f.mime_type || '', createdAt: f.created_at,
      })),
    }
  })

  // за управата: насрочени заседания без комплект — нов комплект може да се върже направо към тях
  let planned: PlannedMeeting[] = []
  if (canManage) {
    const { data } = await supabase.from('mtg_meetings')
      .select('id, body, meeting_no, kind, title, meeting_date, start_time')
      .is('council_set_id', null).neq('status', 'final').gte('meeting_date', today).order('meeting_date')
    planned = (data || []).map((m: any) => ({
      id: m.id, body: m.body, no: m.meeting_no, extraordinary: m.kind === 'extraordinary', title: m.title || null,
      date: m.meeting_date, time: m.start_time ? String(m.start_time).slice(0, 5) : null,
    }))
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto">
      <BackButton />
      <header className="flex items-end gap-4 mt-2 mb-6">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-[28px] font-light text-slate-800 tracking-tight">Материали за съгласуване</h1>
          <p className="text-[15px] text-slate-500 mt-1">Документите за предстоящите заседания — прегледайте ги преди съвета или събранието.</p>
        </div>
        <Link href="/meetings" className="ml-auto hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-600 hover:bg-slate-50 shrink-0">
          <Landmark size={15} /> Заседания и протоколи
        </Link>
      </header>
      <CouncilClient groups={groups} canManage={canManage} meId={me.id} timeOn={timeOn} today={today} planned={planned} />
    </div>
  )
}
