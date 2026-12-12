import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { promises as fs } from 'fs'
import path from 'path'
import os from 'os'
import { History, Server } from 'lucide-react'
import { BackButton } from '@/components/ui/BackButton'
import NoticePage from '@/components/ui/NoticePage'
import { likeSafe } from '@/lib/search'

export const dynamic = 'force-dynamic'

// Дневник на промените (eis_audit — пише се от тригер в базата) + състояние на сървъра (дневниците в ~/logs).
const TBL: Record<string, string> = {
  correspondence: 'Кореспонденция', orders: 'Заповеди', contracts: 'Договори', substitutions: 'Замествания',
  substitution_assignments: 'Разпределение', students: 'Ученици', student_enrollments: 'Записвания',
  staff_profiles: 'Служители', lecturer_declarations: 'Декларации', monthly_absences: 'ИУП отчети',
}
const OP: Record<string, { label: string; cls: string }> = {
  insert: { label: 'добавено', cls: 'bg-emerald-50 text-emerald-700' },
  update: { label: 'променено', cls: 'bg-sky-50 text-sky-700' },
  delete: { label: 'изтрито', cls: 'bg-rose-50 text-rose-700' },
}
const PAGE = 100
const show = (v: any) => v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v)

// последните редове от дневниците на сървъра (здраве, архиви) — ако ги има
async function serverLogs() {
  const dir = path.join(os.homedir(), 'logs')
  try {
    const names = (await fs.readdir(dir)).filter(n => n.endsWith('.log'))
    const out = await Promise.all(names.map(async n => {
      const p = path.join(dir, n)
      const [st, txt] = await Promise.all([fs.stat(p), fs.readFile(p, 'utf8')])
      return { name: n, at: st.mtime, tail: txt.trimEnd().split('\n').slice(-8) }
    }))
    return out.sort((a, b) => b.at.getTime() - a.at.getTime())
  } catch { return [] }
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ t?: string; q?: string; p?: string }> }) {
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')
  const { data: me } = await supabase.from('staff_profiles').select('role').eq('user_id', user.id).single()
  if (!['admin', 'zdud', 'director'].includes(me?.role || '')) return <NoticePage title="Дневникът на промените е за ръководството" />

  const page = Math.max(0, parseInt(sp.p || '0') || 0)
  let q = supabase.from('eis_audit').select('*').order('at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
  if (sp.t && TBL[sp.t]) q = q.eq('tbl', sp.t)
  if (sp.q?.trim()) {
    const s = likeSafe(sp.q)
    q = q.or(`title.ilike.%${s}%,staff_name.ilike.%${s}%`)
  }
  const [{ data: rows, error }, logs] = await Promise.all([q, me?.role === 'admin' ? serverLogs() : Promise.resolve([])])
  if (error) return (
    <NoticePage title="Дневникът на промените още не е подготвен в базата" back="/admin" backLabel="Към Администрация">
      <p>Пуснете SQL файла <code>supabase/migrations/2026-12-09_eis_audit.sql</code>. Записите започват от момента на пускането.</p>
    </NoticePage>
  )
  const href = (o: Record<string, string | undefined>) => {
    const u = new URLSearchParams()
    const m = { t: sp.t, q: sp.q, ...o }
    Object.entries(m).forEach(([k, v]) => { if (v) u.set(k, v) })
    return `/admin/audit${u.toString() ? '?' + u : ''}`
  }

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      <BackButton />
      <div className="flex items-center gap-2">
        <History size={20} className="text-slate-500" />
        <h1 className="text-xl font-semibold text-slate-800">Дневник на промените</h1>
      </div>
      <p className="text-sm text-slate-500 -mt-3">Кой, кога и какво е променил в деловодството, заместванията, учениците, служителите, декларациите и ИУП отчетите. Записите не могат да се редактират.</p>

      <form className="flex flex-wrap items-center gap-2" action="/admin/audit">
        <select name="t" defaultValue={sp.t || ''} className="input text-sm w-auto">
          <option value="">Всички раздели</option>
          {Object.entries(TBL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input name="q" defaultValue={sp.q || ''} placeholder="Търси по име, номер, заглавие" className="input text-sm flex-1 min-w-[200px]" />
        <button className="btn-primary text-sm">Търси</button>
      </form>

      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
        {(rows || []).length === 0 && <div className="px-4 py-6 text-sm text-slate-500">Няма записи.</div>}
        {(rows || []).map((r: any) => {
          const op = OP[r.op] || { label: r.op, cls: 'bg-slate-100 text-slate-600' }
          const ch = r.changes ? Object.entries(r.changes as Record<string, [any, any]>) : []
          return (
            <div key={r.id} className="px-4 py-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="tabular-nums text-slate-400 w-[118px] shrink-0">{new Date(r.at).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                <span className="font-medium text-slate-700">{r.staff_name}</span>
                <span className={`px-1.5 py-0.5 rounded-md text-[11px] ${op.cls}`}>{op.label}</span>
                <Link href={href({ t: r.tbl, p: undefined })} className="text-slate-500 hover:underline">{TBL[r.tbl] || r.tbl}</Link>
                <span className="text-slate-800 truncate">{r.title}</span>
              </div>
              {ch.length > 0 && (
                <div className="mt-1 ml-0 md:ml-[126px] flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-slate-500">
                  {ch.slice(0, 8).map(([k, [a, b]]) => (
                    <span key={k}><span className="font-mono text-slate-400">{k}</span>: <span className="line-through decoration-slate-300">{show(a)}</span> → <span className="text-slate-700">{show(b)}</span></span>
                  ))}
                  {ch.length > 8 && <span>+ още {ch.length - 8}</span>}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="flex justify-between text-sm">
        {page > 0 ? <Link href={href({ p: String(page - 1) })} className="text-sky-700 hover:underline">← По-нови</Link> : <span />}
        {(rows || []).length === PAGE && <Link href={href({ p: String(page + 1) })} className="text-sky-700 hover:underline">По-стари →</Link>}
      </div>

      {me?.role === 'admin' && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 pt-4"><Server size={18} className="text-slate-500" /><h2 className="font-semibold text-slate-700">Състояние на сървъра</h2></div>
          {logs.length === 0
            ? <p className="text-sm text-slate-500">Няма дневници в ~/logs на сървъра (health.log се пише от scripts/server/healthcheck.sh).</p>
            : logs.map(l => (
              <div key={l.name} className="bg-white rounded-2xl border border-slate-200 p-3">
                <div className="text-[13px] font-medium text-slate-700">{l.name} <span className="font-normal text-slate-400">· последна промяна {l.at.toLocaleString('bg-BG', { timeZone: 'Europe/Sofia' })}</span></div>
                <pre className="mt-1 text-[11.5px] text-slate-600 whitespace-pre-wrap">{l.tail.join('\n')}</pre>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
