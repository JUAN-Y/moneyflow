'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { loadMonths, server, type Saved } from '@/lib/proofs'

type Account = { id: string; name: string }
type Sum = { count: number; cents: number }

const NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
/** Lo que se concilió de una sola vez al empezar; de ahí en adelante va un renglón por mes. */
const FIRST = { label: 'Conciliación septiembre a diciembre 2026', months: ['2026-09', '2026-10', '2026-11', '2026-12'] }

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

function periods(now: string, start: string) {
  // Hasta diciembre del año del mes que viene: siempre quedan renglones por delante
  const [y, m] = now.split('-').map(Number)
  const last = Math.max(2027, m === 12 ? y + 1 : y)
  const list: { label: string; months: string[] }[] = []
  // Si hay movimientos de antes de la primera conciliación, cada uno de esos meses va en su renglón
  const [sy, sm] = start.split('-').map(Number)
  for (let n = sy * 12 + sm - 1; n < 2026 * 12 + 8; n++) {
    const year = Math.floor(n / 12), i = n % 12
    list.push({ label: `Conciliación de ${NAMES[i]} ${year}`, months: [`${year}-${String(i + 1).padStart(2, '0')}`] })
  }
  list.push(FIRST)
  for (let year = 2027; year <= last; year++)
    NAMES.forEach((name, i) => list.push({ label: `Conciliación de ${name} ${year}`, months: [`${year}-${String(i + 1).padStart(2, '0')}`] }))
  return list
}

type Doc = { account: string; first: string; last: string; kind: string; title: string }

/** Pide el PDF y su nombre. */
async function getPdf({ account, first, last, kind }: Doc) {
  const r = await server({ op: 'report', account, first, last, kind })
  return { file: await r.blob(), name: r.headers.get('X-Name') || 'reporte.pdf', pages: Number(r.headers.get('X-Pages')) || 1 }
}

async function download(doc: Doc) {
  const { file, name } = await getPdf(doc)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** El PDF dentro de la app, con su botón para regresar (también sirve la flecha «atrás» del celular). */
function Viewer({ doc, onClose, onDownload }: { doc: Doc; onClose: () => void; onDownload: () => void }) {
  const [pages, setPages] = useState<string[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let on = true
    const urls: string[] = []
    ;(async () => {
      const pdf = await getPdf(doc)
      if (on) setTotal(pdf.pages)
      for (let n = 0; on && n < pdf.pages; n++) {
        const img = await (await server({ op: 'page', n: String(n) }, pdf.file)).blob()
        urls.push(URL.createObjectURL(img))
        if (on) setPages([...urls])
      }
    })().catch(e => { if (on) setError(e.message || 'No pude abrir el documento.') })
    return () => { on = false; urls.forEach(u => URL.revokeObjectURL(u)) }
  }, [doc])
  useEffect(() => {
    history.pushState({ viewer: true }, '')
    window.addEventListener('popstate', onClose)
    return () => window.removeEventListener('popstate', onClose)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div role="dialog" aria-label={doc.title} className="fixed inset-0 z-50 bg-slate-950 flex flex-col">
      <div className="flex items-center gap-3 px-3 py-3 border-b border-white/10">
        <button type="button" onClick={() => history.back()} className="bg-emerald-500 text-slate-950 font-semibold text-sm rounded-lg px-4 py-2">← Volver</button>
        <span className="text-white text-sm truncate flex-1">{doc.title}</span>
        <button type="button" onClick={onDownload} className="text-emerald-400 text-sm">Descargar</button>
      </div>
      <div className="flex-1 overflow-auto p-2">
        {error && <p role="alert" className="text-yellow-400 text-sm p-3">{error}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {pages?.map((src, i) => <img key={i} src={src} alt={`Página ${i + 1}`} className="w-full max-w-3xl mx-auto mb-2 bg-white" />)}
        {!error && (!pages || pages.length < total) && <p className="text-slate-400 text-sm p-3">{pages ? `Página ${pages.length} de ${total}…` : 'Abriendo…'}</p>}
      </div>
    </div>
  )
}

function status(months: string[], account: string, sums: Record<string, Sum>, saved: Saved[], now: string) {
  let matched = 0, total = 0, done = 0, needed = 0, compared = false
  for (const month of months) {
    const app = sums[`${account}:${month}`]
    const s = saved.find(x => String(x.account_id) === account && x.month === month)
    if (s) compared = true
    if (!app && !s) continue
    needed++
    // Cuadra solo si lo guardado sigue siendo lo que hay hoy en la app
    if (s && !s.missing && !s.extra && s.matched === (app?.count ?? 0) && s.cents === (app?.cents ?? 0)) done++
    matched += s?.matched ?? 0
    total += Math.max(s ? s.matched + s.missing + s.extra : 0, app?.count ?? 0)
  }
  const open = months[months.length - 1] >= now
  if (months[0] > now) return { text: 'Por venir', tone: 'text-slate-600', files: false }
  if (compared && done === needed) return { text: open ? '100% hasta hoy' : '✓ 100%', tone: 'text-emerald-400', files: true }
  if (compared) {
    // Si lo ya comparado cuadra y solo hay meses sin comparar, no es un error: falta subir su estado
    const clean = saved.every(s => String(s.account_id) !== account || !months.includes(s.month) || (!s.missing && !s.extra && s.matched === (sums[`${account}:${s.month}`]?.count ?? 0)))
    return { text: `${clean ? 'Falta comparar' : 'Revisar'} · ${total ? Math.min(99, Math.floor(matched * 100 / total)) : 0}%`, tone: 'text-yellow-400', files: true }
  }
  return { text: open ? 'En curso' : 'Pendiente', tone: open ? 'text-slate-400' : 'text-yellow-400', files: false }
}

const DOCS = [['app', 'Reporte app'], ['banco', 'Reporte banco'], ['conciliacion', 'Conciliación final']]

/** Un renglón por cada conciliación, con cómo va cada cuenta. */
export default function Meses({ accounts, round, busy, onPick }: { accounts: Account[]; round: number; busy: boolean; onPick: (id: string) => void }) {
  const [supabase] = useState(createClient)
  const [data, setData] = useState<{ sums: Record<string, Sum>; saved: Saved[] } | null>(null)
  const [error, setError] = useState('')
  const [all, setAll] = useState(false)
  const [view, setView] = useState<Doc | null>(null)
  const [getting, setGetting] = useState('')
  const save = (doc: Doc) => { setGetting(doc.title); setError(''); download(doc).catch(e => setError(e.message)).finally(() => setGetting('')) }

  useEffect(() => {
    let on = true
    ;(async () => {
      const sums: Record<string, Sum> = {}
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('transactions').select('account_id,date,amount,type').order('date').order('id').range(from, from + 999)
        if (error || !data) throw new Error('No se pudieron leer los movimientos.')
        for (const t of data) {
          const x = (sums[`${t.account_id}:${String(t.date).slice(0, 7)}`] ??= { count: 0, cents: 0 })
          x.count++
          x.cents += Math.round(Number(t.amount) * 100) * (t.type === 'income' ? 1 : -1)
        }
        if (data.length < 1000) break
      }
      const saved = await loadMonths()
      if (on) { setData({ sums, saved }); setError('') }
    })().catch(e => on && setError(e.message))
    return () => { on = false }
  }, [round])

  const now = today()
  const start = Object.keys(data?.sums ?? {}).filter(k => accounts.some(a => k.startsWith(`${a.id}:`))).map(k => k.split(':')[1]).sort()[0] ?? FIRST.months[0]
  const list = periods(now, start)
  // A la vista: lo ya transcurrido y los tres renglones que siguen
  const current = list.reduce((last, p, i) => (p.months[0] <= now ? i : last), 0)
  const shown = all ? list : list.slice(0, current + 4)

  return (
    <>
    {view && <Viewer doc={view} onClose={() => setView(null)} onDownload={() => save(view)} />}
    <section className="bg-white/5 border border-white/5 rounded-2xl p-4 md:p-5 space-y-2">
      <h2 className="text-white font-semibold text-sm">Conciliaciones por mes</h2>
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
      {!data ? !error && <p className="text-slate-500 text-sm">Cargando...</p> : (
        <ul className="divide-y divide-white/5">
          {shown.map(p => (
            <li key={p.label} className="flex flex-col md:flex-row md:items-start gap-1 md:gap-3 py-2">
              <span className="text-slate-200 text-sm flex-1">{p.label}</span>
              <span className="flex flex-wrap items-start gap-2">
                {accounts.map(a => {
                  const s = status(p.months, a.id, data.sums, data.saved, now)
                  const doc = (kind: string, label: string): Doc => ({ account: a.id, first: p.months[0], last: p.months[p.months.length - 1], kind, title: `${label} · ${a.name}` })
                  return (
                    <span key={a.id} className="flex flex-col gap-1">
                      <button type="button" disabled={busy} title={`Conciliar ${a.name}`}
                        onClick={() => { onPick(a.id); document.getElementById('conc-comparar')?.scrollIntoView({ behavior: 'smooth' }) }}
                        className="text-xs text-left bg-white/5 hover:bg-white/10 rounded-lg px-3 py-1.5">
                        <span className="text-slate-400">{a.name}: </span><span className={s.tone}>{s.text}</span>
                      </button>
                      {s.files && DOCS.map(([kind, label]) => (
                        <span key={kind} className="flex items-center justify-between gap-4 text-xs px-3 py-1">
                          <span className="text-slate-300">{label}</span>
                          <span className="flex gap-3">
                            <button type="button" onClick={() => setView(doc(kind, label))} aria-label={`Ver ${label} de ${a.name}`} className="text-emerald-400 hover:underline">Ver</button>
                            <button type="button" disabled={!!getting} onClick={() => save(doc(kind, label))} aria-label={`Descargar ${label} de ${a.name}`} className="text-emerald-400 hover:underline disabled:opacity-60">{getting === `${label} · ${a.name}` ? 'Bajando...' : 'Descargar'}</button>
                          </span>
                        </span>
                      ))}
                    </span>
                  )
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data && shown.length < list.length && <button type="button" onClick={() => setAll(true)} className="text-emerald-400 hover:underline text-sm">Ver todos los meses</button>}
    </section>
    </>
  )
}
