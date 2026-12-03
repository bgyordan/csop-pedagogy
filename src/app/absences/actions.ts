'use server'
import { createClient } from '@/lib/supabase/server'
import { computeIupMembers, iupKey, IupMember } from '@/lib/iup-members'
import { iupReader } from '@/lib/iup-reader'

/** Децата в отчета на паралелката за месеца (вкл. преместените и отписаните през него). */
export async function getIupMembers(classId: string, month: number): Promise<{ year: number; members: IupMember[] } | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' }
  const { data: me } = await supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).single()
  const { data: yearData } = await supabase.from('academic_years').select('id, start_date').eq('is_current', true).single()
  if (!me || !yearData) return { error: 'Няма текуща учебна година' }

  // само ръководството и класният на паралелката
  if (!['admin', 'zdud', 'director'].includes(me.role)) {
    const { data: cta } = await supabase.from('class_teacher_assignments').select('class_id')
      .eq('staff_id', me.id).eq('class_id', classId).eq('academic_year_id', yearData.id).maybeSingle()
    if (!cta) return { error: 'Нямате достъп до тази паралелка' }
  }

  const startYear = yearData.start_date ? parseInt(String(yearData.start_date).slice(0, 4)) : new Date().getFullYear()
  const year = month >= 9 ? startYear : startYear + 1
  const map = await computeIupMembers(iupReader(supabase), {
    classIds: [classId], months: [{ month, year }], yearId: yearData.id, yearStart: yearData.start_date,
  })
  return { year, members: map.get(iupKey(classId, month)) || [] }
}
