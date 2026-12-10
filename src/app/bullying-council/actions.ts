'use server'

import { createClient } from '@/lib/supabase/server'
import { ensureCouncilFolder, folderUrl, uploadFile, uploadDocxAsGoogleDoc, accountEmails } from '@/lib/google-drive'
import { ensureWriters } from '@/lib/drive-access'

// Ръководството и членовете на съвета за текущата година
async function councilContext() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Не сте влезли' as const }
  const [{ data: me }, { data: year }] = await Promise.all([
    supabase.from('staff_profiles').select('id, role').eq('user_id', user.id).maybeSingle(),
    supabase.from('academic_years').select('id, name').eq('is_current', true).maybeSingle(),
  ])
  if (!me || !year) return { error: 'Няма текуща учебна година' as const }
  const { data: members } = await supabase.from('bullying_council_members')
    .select('staff_id, staff:staff_profiles(email)').eq('academic_year_id', year.id)
  const ids = (members || []).map((m: any) => m.staff_id).filter(Boolean)
  if (!['admin', 'zdud', 'director'].includes(me.role) && !ids.includes(me.id)) return { error: 'Само за членовете на съвета' as const }
  const accounts = (members || []).flatMap((m: any) => accountEmails(m.staff?.email))
  const folderId = await ensureCouncilFolder(year.name)
  await ensureWriters(folderId, accounts)
  return { supabase, year, folderId }
}

/** Папката на съвета в Drive (създава я и дава права на членовете) */
export async function openCouncilFolder(): Promise<{ url?: string; error?: string }> {
  try {
    const c = await councilContext()
    if ('error' in c) return { error: c.error }
    return { url: folderUrl(c.folderId) }
  } catch (e: any) { return { error: e?.message || 'Грешка при връзката с Drive' } }
}

/** Word (протокол, годишен доклад) → Google документ в папката на съвета */
export async function saveCouncilDocToDrive(title: string, base64: string): Promise<{ url?: string; error?: string }> {
  try {
    const c = await councilContext()
    if ('error' in c) return { error: c.error }
    const doc = await uploadDocxAsGoogleDoc(title.replace(/\.docx$/i, ''), c.folderId, base64)
    return { url: doc.url }
  } catch (e: any) { return { error: e?.message || 'Грешка при връзката с Drive' } }
}

/** Пренася качените документи на съвета (за годината) в Drive — копие; оригиналът остава */
export async function moveCouncilDocsToDrive(): Promise<{ moved?: number; failed?: number; error?: string }> {
  try {
    const c = await councilContext()
    if ('error' in c) return { error: c.error }
    const { data: docs, error } = await c.supabase.from('bullying_documents').select('id, name, description, path, mime_type, drive_id')
      .eq('academic_year_id', c.year.id)
    if (error) return { error: /drive_id/.test(error.message) ? 'Пуснете SQL файла 2026-12-10_council_drive.sql' : error.message }
    let moved = 0, failed = 0
    for (const d of (docs || []).filter((x: any) => !x.drive_id)) {
      const { data: blob } = await c.supabase.storage.from('bullying-council').download(d.path)
      if (!blob) { failed++; continue }
      try {
        const f = await uploadFile(d.name || d.description || 'документ', c.folderId, Buffer.from(await blob.arrayBuffer()), d.mime_type || 'application/octet-stream')
        await c.supabase.from('bullying_documents').update({ drive_id: f.id, drive_url: f.url }).eq('id', d.id)
        moved++
      } catch { failed++ }
    }
    return { moved, failed }
  } catch (e: any) { return { error: e?.message || 'Грешка при връзката с Drive' } }
}
