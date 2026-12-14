// Лист с QR кодове за печат по паралелка — без отворена стая. По една карта за дете: името, QR кодът към
// постоянния му линк и кратко упътване. Класният ги изрязва и дава на родителите (или ги снима и праща лично).

import { redirect, notFound } from 'next/navigation'
import { actingFor } from '@/lib/acting'
import QRCode from 'qrcode'
import { createClient } from '@/lib/supabase/server'
import { BackButton } from '@/components/ui/BackButton'
import { classLabel, coudLabel, isManagerRole } from '@/lib/class-rooms'
import PrintButton from '@/app/passports/PrintButton'
import { getStudentLinks, parentUrl } from '@/lib/ores-links'
export const dynamic = 'force-dynamic'

export default async function ParentLinksPrintPage({ searchParams }: { searchParams: Promise<{ class?: string; coud?: string }> }) {
  const { class: classId, coud: coudId } = await searchParams
  if (!classId && !coudId) notFound()
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: profile } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  if (!profile || ['secretary', 'support'].includes(profile.role)) redirect('/dashboard')

  const act = (await actingFor(profile.id)).ids
  let title = ''
  let kids: any[] = []
  if (coudId) {
    // ЦОУД група — учителят ЦОУД на групата или ръководството
    const { data: g } = await supabase.from('coud_groups').select('id, name, teacher_id').eq('id', coudId).maybeSingle()
    if (!g) notFound()
    if (!isManagerRole(profile.role) && !act.includes((g as any).teacher_id)) redirect('/rooms/links')
    title = coudLabel((g as any).name)
    const { data: ce } = await supabase.from('coud_enrollments').select('student_id, student:students(first_name, last_name, status)').eq('coud_group_id', coudId)
    kids = Array.from(new Map(((ce || []) as any[]).filter(e => e.student?.status === 'active').map(e => [e.student_id, e])).values())
  } else {
    const { data: cls } = await supabase.from('classes').select('id, name, academic_year_id').eq('id', classId!).maybeSingle()
    if (!cls) notFound()
    if (!isManagerRole(profile.role)) {
      const { data: ct } = await supabase.from('class_teacher_assignments').select('class_id').eq('class_id', classId!).in('staff_id', act).limit(1)
      if (!(ct || []).length) redirect('/rooms/links')
    }
    title = classLabel((cls as any).name)
    const { data: enr } = await supabase.from('student_enrollments').select('student_id, student:students(first_name, last_name, status)')
      .eq('class_id', classId!).eq('academic_year_id', (cls as any).academic_year_id)
    kids = ((enr || []) as any[]).filter(e => e.student?.status === 'active')
  }
  const links = await getStudentLinks(supabase, kids.map(e => e.student_id))
  const cards = await Promise.all(kids
    .filter(e => links?.[e.student_id] && !links[e.student_id].revoked)
    .map(e => ({ token: links![e.student_id].token, name: `${e.student?.first_name || ''} ${e.student?.last_name || ''}`.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name, 'bg'))
    .map(async c => {
      const url = parentUrl(c.token)
      const svg = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0f2240', light: '#ffffff' } })
      return { ...c, svg }
    }))

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto print:p-0 print:max-w-none">
      <div className="print:hidden">
        <BackButton fallback="/rooms/links" label="Към линковете" />
        <div className="flex flex-wrap items-center gap-3 mt-2 mb-6">
          <div className="flex-1">
            <h1 className="text-xl font-light text-[#0f2240]">QR кодове за родителите · {title}</h1>
            <p className="text-sm text-slate-500 font-light">По една карта за дете. Изрежете и дайте на родителя — или снимайте картата и я пратете лично.</p>
          </div>
          <PrintButton />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 print:gap-0">
        {cards.map(c => (
          <div key={c.token} className="bg-white border border-dashed border-slate-300 rounded-2xl print:rounded-none p-5 flex gap-4 items-center break-inside-avoid">
            <div className="w-32 h-32 shrink-0 [&>svg]:w-full [&>svg]:h-full" dangerouslySetInnerHTML={{ __html: c.svg }} />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-widest text-slate-500">ЦСОП Варна · онлайн стая</div>
              <div className="text-[17px] text-[#0f2240] mt-0.5 leading-tight">{c.name}</div>
              <div className="text-[12px] text-slate-600 mt-0.5">{title}</div>
              <p className="text-[11.5px] text-slate-600 mt-2 leading-snug">
                Насочете камерата на телефона към кода и запазете страницата. Ако има обучение от разстояние, с нея ще виждате часовете и материалите — без регистрация. Кодът е личен — не го споделяйте.
              </p>
            </div>
          </div>
        ))}
      </div>
      {!cards.length && <div className="text-center text-sm text-slate-400 py-10">Няма активни линкове.</div>}
    </div>
  )
}
