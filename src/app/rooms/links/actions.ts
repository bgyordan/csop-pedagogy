'use server'

// Линкове за родителите — „Изпратен“ / „Не е изпратен“ (класният или ръководството; правата пази базата).

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

export async function markLinkSent(studentId: string, sent: boolean) {
  const supabase = await createClient()
  const { error } = await supabase.rpc('student_link_mark_sent', { p_student: studentId, p_sent: sent })
  if (error) {
    if (error.message.includes('Само')) return { error: 'Отмята класният ръководител или ръководството' }
    if (error.message.includes('student_link_mark_sent')) return { error: 'Пуснете SQL файла 2026-12-14_parent_links_sent.sql' }
    return { error: error.message }
  }
  revalidatePath('/rooms/links')
  return { ok: true }
}
