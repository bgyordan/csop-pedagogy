import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { IMP_COOKIE, IMP_BACK_COOKIE, parseImp } from '@/lib/impersonate'

// „Върни се“ — затваря сесията на колегата и възстановява админската (без ново влизане)
// Сигурен адрес за връщане: само вътрешен път (не //друг-сайт), не обратно към /impersonate
function safeNext(v: string | null) {
  if (!v || !v.startsWith('/') || v.startsWith('//') || v.startsWith('/impersonate')) return '/dashboard'
  return v
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const expired = params.get('expired') === '1'
  const next = safeNext(params.get('next'))
  const jar = await cookies()
  const imp = parseImp(jar.get(IMP_COOKIE)?.value)
  const back = jar.get(IMP_BACK_COOKIE)?.value
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  jar.delete(IMP_COOKIE)
  jar.delete(IMP_BACK_COOKIE)
  jar.delete('eis_ok')

  // вече не сме в сесията на колегата (излязъл е, влязъл е някой друг) — само чистим
  if (!imp || !back || !user || user.id !== imp.targetUserId) redirect(next)

  // затваря САМО тази сесия на колегата (неговите собствени остават)
  await supabase.auth.signOut({ scope: 'local' })
  const { error } = await supabase.auth.refreshSession({ refresh_token: back })
  // кратка бележка за лентата долу: „времето изтече — върнахте се в своя профил“
  if (!error && expired) jar.set('eis_imp_expired', '1', { path: '/', maxAge: 30 })
  redirect(error ? '/auth/login' : next)
}
