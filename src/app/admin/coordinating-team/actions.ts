'use server'

import { createClient } from '@/lib/supabase/server'
import { ensureTeamFolder, folderUrl, uploadDocxAsGoogleDoc, accountEmails } from '@/lib/google-drive'
import { ensureWriters } from '@/lib/drive-access'

// Кой работи с екипа за годината: ръководството, координаторите и членовете на екипа
async function teamContext(yearId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' as const }
  const [{ data: me }, { data: year }, { data: team }] = await Promise.all([
    supabase.from('staff_profiles').select('id, role, is_coordinator').eq('user_id', user.id).maybeSingle(),
    supabase.from('academic_years').select('id, name').eq('id', yearId).maybeSingle(),
    supabase.from('coordinating_team').select('staff_id, staff:staff_profiles(email)').eq('academic_year_id', yearId),
  ])
  if (!me || !year) return { error: 'Няма такава година' as const }
  const memberIds = (team || []).map((t: any) => t.staff_id as string)
  const allowed = ['admin', 'zdud', 'director'].includes(me.role) || me.is_coordinator || memberIds.includes(me.id)
  if (!allowed) return { error: 'Папката е за членовете на координиращия екип' as const }
  const accounts = (team || []).flatMap((t: any) => accountEmails(t.staff?.email))
  return { year, accounts }
}

/** Папката на екипа за годината в споделения диск — създава я при нужда и дава права на членовете */
export async function openTeamFolder(yearId: string): Promise<{ url?: string; error?: string }> {
  const ctx = await teamContext(yearId)
  if ('error' in ctx) return { error: ctx.error }
  try {
    const folderId = await ensureTeamFolder(ctx.year.name)
    await ensureWriters(folderId, ctx.accounts)
    return { url: folderUrl(folderId) }
  } catch (e: any) {
    return { error: e?.message || 'Грешка при връзката с Drive' }
  }
}

/** Протокол (Word) → Google документ в папката на екипа */
export async function saveProtocolToDrive(yearId: string, title: string, base64: string): Promise<{ url?: string; error?: string }> {
  const ctx = await teamContext(yearId)
  if ('error' in ctx) return { error: ctx.error }
  try {
    const folderId = await ensureTeamFolder(ctx.year.name)
    await ensureWriters(folderId, ctx.accounts)
    const doc = await uploadDocxAsGoogleDoc(title.replace(/\.docx$/i, ''), folderId, base64)
    return { url: doc.url }
  } catch (e: any) {
    return { error: e?.message || 'Грешка при връзката с Drive' }
  }
}
