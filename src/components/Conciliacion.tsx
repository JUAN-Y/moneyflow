'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import Meses from './Meses'
import { readMonthly, reloadProofs, saveMonths, saveStatement } from '@/lib/proofs'
import { compare, parseStatement, pdfText, type AppRow, type Result, type Statement } from '@/lib/conciliar'

type Account = { id: string; name: string; balance: number; type: string }
const PAGE = 1000
const money = (c: number) => `${c < 0 ? '-' : ''}RD$ ${(Math.abs(c) / 100).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const day = (d: string) => d.split('-').reverse().join('/')
const FIELD = 'bg-[#0f1923] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500'

type Report = Result & { account: Account; bankBalance: number | null; from: string; to: string }

function download(r: Report) {
  const cell = (s: string) => `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
  const lines = [
    ...r.matched.map(m => [m.bank.date, m.bank.text || m.app.text, m.bank.cents, 'Coincide'] as const),
    ...r.missing.map(b => [b.date, b.text, b.cents, 'Falta en la app'] as const),
    ...r.extra.map(a => [a.date, a.text, a.cents, 'Sobra en la app'] as const),
  ].sort((a, b) => a[0].localeCompare(b[0]))
  const csv = ['Fecha,Descripción,Monto,Resultado', ...lines.map(l => [day(l[0]), cell(l[1]), (l[2] / 100).toFixed(2), l[3]].join(','))].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = `Conciliacion ${r.account.name}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function List({ title, tone, rows }: { title: string; tone: string; rows: { date: string; cents: number; text: string }[] }) {
  if (!rows.length) return null
  return (
    <div>
      <p className={`text-sm font-medium ${tone}`}>{title}</p>
      <ul className="divide-y divide-white/5">
        {rows.map((r, i) => (
          <li key={i} className="flex flex-wrap gap-x-3 py-2 text-sm">
            <span className="text-slate-500 flex-shrink-0">{day(r.date)}</span>
            <span className="text-slate-200 order-last basis-full md:order-none md:basis-0 flex-1 min-w-0 break-words">{r.text || 'Sin descripción en el PDF'}</span>
            <span className="text-white flex-shrink-0 ml-auto">{money(r.cents)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** El «Estado de Cuenta» mensual de la tarjeta lo lee el servidor: sus letras van codificadas y el navegador no las entiende. */
async function monthly(file: File): Promise<Statement | null> {
  const rows = await readMonthly(file).catch(() => [])
  return rows.length ? { kind: 'card', rows } : null
}

type Loaded = { name: string; key: string; file: File; data: Statement }
const CARD = 'bg-white/5 border border-white/5 rounded-2xl p-4 md:p-5 space-y-3 min-w-0'

function Rows({ rows }: { rows: { date: string; cents: number; text: string; ok?: boolean }[] }) {
  return (
    <ul className="divide-y divide-white/5 max-h-80 overflow-y-auto pr-1">
      {rows.map((r, i) => (
        <li key={i} className="flex gap-2 py-1.5 text-xs">
          <span className={`w-3 flex-shrink-0 ${r.ok ? 'text-emerald-400' : 'text-yellow-400'}`}>{r.ok === undefined ? '' : r.ok ? '✓' : '✗'}</span>
          <span className="text-slate-500 flex-shrink-0">{day(r.date).slice(0, 5)}</span>
          <span className="text-slate-300 flex-1 min-w-0 truncate" title={r.text}>{r.text}</span>
          <span className={`flex-shrink-0 ${r.cents > 0 ? 'text-emerald-400' : 'text-white'}`}>{money(r.cents)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Sección de conciliación: el reporte de la app a un lado, los PDF del banco al otro y un botón para comparar. */
export default function Conciliacion({ accountId }: { accountId?: string }) {
  const [supabase] = useState(createClient)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [id, setId] = useState(accountId ?? '')
  const [app, setApp] = useState<AppRow[] | null>(null)
  const [files, setFiles] = useState<Loaded[]>([])
  const [report, setReport] = useState<Report | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [round, setRound] = useState(0)
  const account = accounts.find(a => a.id === id)

  async function loadAccounts() {
    const { data } = await supabase.from('accounts').select('id,name,balance,type').order('created_at')
    if (data) setAccounts(data)
    return data as Account[] | null
  }
  async function loadRows(accountId: string): Promise<AppRow[]> {
    const rows: AppRow[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('transactions').select('id,date,amount,type,merchant,description').eq('account_id', accountId).order('date').order('id').range(from, from + PAGE - 1)
      if (error || !data) throw new Error('No se pudieron leer los movimientos. Intenta otra vez.')
      rows.push(...data.map(t => ({ id: String(t.id), date: t.date, cents: Math.round(Number(t.amount) * 100) * (t.type === 'income' ? 1 : -1), text: t.merchant || t.description || '' })))
      if (data.length < PAGE) return rows
    }
  }
  useEffect(() => { loadAccounts() }, [])
  useEffect(() => {
    let on = true
    setApp(null)
    if (id) loadRows(id).then(r => on && setApp(r), e => on && setError(e.message))
    return () => { on = false }
  }, [id])

  const reset = () => { setReport(null); setSaved(''); setError('') }

  async function add(list: File[]) {
    reset()
    setBusy('Leyendo...')
    const next = [...files], bad: string[] = []
    for (const f of list) {
      const data = await monthly(f) ?? parseStatement(await pdfText(new Uint8Array(await f.arrayBuffer())).catch(() => ''))
      if (!data) { bad.push(f.name); continue }
      const key = JSON.stringify(data.rows)
      if (!next.some(x => x.key === key)) next.push({ name: f.name, key, file: f, data })
    }
    setFiles(next)
    if (bad.length) setError(`No pude leer «${bad.join('», «')}». Usa el PDF de movimientos o el estado de cuenta de la tarjeta de Banreservas (no una foto).`)
    setBusy('')
  }

  const dates = files.flatMap(f => f.data.rows.map(r => r.date)).sort()
  const [from, to] = [dates[0], dates[dates.length - 1]]
  const inRange = (app ?? []).filter(a => !files.length || files.some(f => {
    const d = f.data.rows.map(r => r.date).sort()
    return a.date >= d[0] && a.date <= d[d.length - 1]
  }))
  const matchedApp = new Set(report?.matched.map(m => m.app.id))
  const matchedBank = new Set(report?.matched.map(m => `${m.bank.file}:${m.bank.row}`))
  // Una coincidencia un día antes o después puede caer fuera del rango: también se enseña en el reporte
  const shown = (app ?? []).filter(a => inRange.includes(a) || matchedApp.has(a.id))
  const totalIn = shown.reduce((s, r) => s + Math.max(r.cents, 0), 0), totalOut = shown.reduce((s, r) => s - Math.min(r.cents, 0), 0)

  async function run() {
    reset()
    if (!account) { setError('Primero escoge la cuenta.'); return }
    if (files.some(f => (f.data.kind === 'card') !== (account.type === 'credit_card'))) { setError(`Hay un PDF que no es de «${account.name}»: revisa la cuenta escogida y los archivos.`); return }
    setBusy('Comparando...')
    try {
      const fresh = await loadRows(id), current = (await loadAccounts())?.find(a => a.id === id) ?? account
      setApp(fresh)
      const result = compare(files.map(f => f.data), fresh)
      // El PDF de cuenta trae el balance; la primera línea es la más reciente
      const newest = files.filter(f => f.data.kind === 'bank').map(f => f.data.rows[0]).sort((a, b) => b.date.localeCompare(a.date))[0]
      setReport({ ...result, account: current, bankBalance: newest?.balance ?? null, from, to })
      try {
        await saveMonths(id, result)
        setRound(n => n + 1)
      } catch (e) {
        setError(`Comparé, pero no guardé el resultado del mes: ${e instanceof Error ? e.message : 'error'}`)
      }
      // El renglón de cada movimiento que coincide queda como su comprobante
      try {
        let count = 0
        for (const [i, f] of files.entries()) {
          const links = result.matched.filter(m => m.bank.file === i).map(m => ({ tx: m.app.id!, row: m.bank.row! }))
          if (!links.length) continue
          count += await saveStatement(f.file, links)
        }
        setSaved(`Quedó la captura del banco en ${count} movimiento${count === 1 ? '' : 's'} (botón del clip).`)
        await reloadProofs()
      } catch (e) {
        setSaved(`Comparé, pero no guardé las capturas: ${e instanceof Error ? e.message : 'error'}`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo comparar.')
    } finally { setBusy('') }
  }

  const total = report ? report.matched.length + report.missing.length + report.extra.length : 0
  // Hacia abajo: con una sola diferencia nunca dice 100%
  const percent = report && total ? Math.floor(report.matched.length * 100 / total) : 0
  const diff = report && report.bankBalance !== null ? Math.round(Number(report.account.balance) * 100) - report.bankBalance : null

  return (
    <div className="space-y-4">
      <Meses accounts={accounts} round={round} busy={!!busy} onPick={picked => { setId(picked); reset() }} />

      <div id="conc-comparar" className="flex flex-wrap items-center gap-3">
        <label className="text-slate-400 text-sm" htmlFor="conc-cuenta">Cuenta</label>
        <select id="conc-cuenta" aria-label="Cuenta a conciliar" value={id} disabled={!!busy} onChange={e => { setId(e.target.value); reset() }} className={FIELD}>
          <option value="">Escoge la cuenta</option>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className={CARD}>
          <h2 className="text-white font-semibold text-sm">1. Reporte de la app</h2>
          {!id ? <p className="text-slate-500 text-sm">Escoge la cuenta para ver sus movimientos.</p> : !app ? <p className="text-slate-500 text-sm">Cargando...</p> : <>
            <p className="text-slate-400 text-xs">{files.length ? `Del ${day(from)} al ${day(to)}, las fechas de los archivos` : 'Todos los movimientos'}</p>
            <p className="text-sm text-slate-300">{shown.length} movimientos · <span className="text-emerald-400">entró {money(totalIn)}</span> · <span className="text-red-400">salió {money(totalOut)}</span></p>
            <Rows rows={shown.map(r => ({ ...r, ok: report ? matchedApp.has(r.id) : undefined }))} />
          </>}
        </section>

        <section className={CARD}>
          <h2 className="text-white font-semibold text-sm">2. Archivos importados del banco</h2>
          <label className={`${FIELD} inline-block cursor-pointer hover:border-emerald-500`}>
            {busy === 'Leyendo...' ? busy : 'Subir PDF del banco'}
            <input type="file" accept="application/pdf,.pdf" multiple disabled={!!busy} className="sr-only"
              onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) add(f) }} />
          </label>
          {!files.length ? <p className="text-slate-500 text-sm">Todavía no has subido ninguno.</p> : <>
            <ul className="space-y-1">
              {files.map((f, i) => (
                <li key={f.key} className="flex items-center gap-2 text-xs bg-white/5 rounded-lg px-3 py-2">
                  <span className="text-slate-200 flex-1 min-w-0 truncate" title={f.name}>{f.name}</span>
                  <span className="text-slate-500 flex-shrink-0">{f.data.kind === 'card' ? 'Tarjeta' : 'Cuenta'} · {f.data.rows.length} líneas</span>
                  <button type="button" disabled={!!busy} aria-label={`Quitar ${f.name}`} onClick={() => { setFiles(files.filter((_, j) => j !== i)); reset() }} className="text-slate-500 hover:text-red-400 px-1">✕</button>
                </li>
              ))}
            </ul>
            <Rows rows={files.flatMap((f, file) => f.data.rows.map((r, row) => ({ ...r, ok: report ? matchedBank.has(`${file}:${row}`) : undefined }))).sort((a, b) => a.date.localeCompare(b.date))} />
          </>}
        </section>
      </div>

      <button type="button" onClick={run} disabled={!id || !app || !files.length || !!busy}
        className="w-full md:w-auto bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white rounded-xl px-10 py-3 text-sm font-semibold transition-colors">
        {busy === 'Comparando...' ? busy : 'Comparar'}
      </button>
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}

      {report && (
        <section className={CARD}>
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-white font-semibold text-sm">3. Resultado · {report.account.name}</h2>
            <p className={`text-3xl font-bold ${percent === 100 ? 'text-emerald-400' : 'text-yellow-400'}`}>{percent}%</p>
          </div>
          <div role="progressbar" aria-label="Conciliado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-4 rounded-full bg-white/10 overflow-hidden">
            <div className={`h-full rounded-full transition-all duration-700 ${percent === 100 ? 'bg-emerald-500' : 'bg-yellow-400'}`} style={{ width: `${percent}%` }} />
          </div>
          <p className="text-sm">
            <span className="text-emerald-400">{report.matched.length} coinciden</span>
            <span className="text-slate-500"> · </span><span className="text-yellow-400">{report.missing.length} faltan en la app</span>
            <span className="text-slate-500"> · </span><span className="text-red-400">{report.extra.length} sobran en la app</span>
          </p>
          {percent === 100 && <p className="text-emerald-400 font-medium text-sm">Conciliado: todo cuadra, línea por línea.</p>}
          {diff !== null && <p className={`text-sm ${diff ? 'text-yellow-400' : 'text-emerald-400'}`}>{diff ? `Saldo: la app tiene ${money(Math.round(Number(report.account.balance) * 100))} y el PDF dice ${money(report.bankBalance!)} (diferencia ${money(diff)}).` : `Saldo igual al del PDF: ${money(report.bankBalance!)}.`}</p>}
          {report.before > 0 && <p className="text-slate-400 text-sm">{report.before} líneas del banco son de antes de tu primer movimiento en la app y no se comparan.</p>}
          {saved && <p className="text-slate-300 text-sm">{saved}</p>}
          <List title="Faltan en la app (salen en el banco)" tone="text-yellow-400" rows={report.missing} />
          <List title="Sobran en la app (no salen en el banco)" tone="text-red-400" rows={report.extra} />
          <button type="button" onClick={() => download(report)} className="text-emerald-400 hover:underline text-sm">Descargar reporte (Excel)</button>
        </section>
      )}
    </div>
  )
}
