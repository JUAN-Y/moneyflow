'use client'

import { useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import CategorySelect from '@/components/CategorySelect'
import { isInternal } from '@/lib/categories'
import { ruleKey, type Rule } from '@/lib/rules'
import { assignAccounts, classify, cleanText, expectedBalance, findNew, mergeFiles, type Account, type NewTx, type ReadFile, type SavedTx } from '@/lib/reconcile'
import { useCategories } from '@/lib/useCategories'
import { Check, Clock, FileText, Image as ImageIcon, Upload, X } from 'lucide-react'

type QueueItem = { name: string; status: 'pending' | 'processing' | 'waiting' | 'done' | 'error'; message?: string }
type Group = { key: string; files: ReadFile[]; accountId: string; rows: NewTx[]; repeated: number; bank: string }

const PAGE = 1000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const money = (c: number) => `${c < 0 ? '-' : ''}RD$ ${(Math.abs(c) / 100).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const toCents = (s: string) => { const n = parseFloat(s.replace(/,/g, '')); return Number.isFinite(n) ? Math.round(n * 100) : null }
const FIELD = 'bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500'
const GENERIC = ['TRANSFERENCIA', 'SIN DESCRIPCIÓN', '']

export default function ImportarPage() {
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [saved, setSaved] = useState<SavedTx[]>([])
  const [rules, setRules] = useState<Rule[]>([])
  const [learned, setLearned] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<string[]>([])
  const [supabase] = useState(createClient)
  const { categories, createCategory } = useCategories(groups.flatMap(g => g.rows.map(r => r.category)))

  function build(files: ReadFile[], accountId: string, key: string, accs: Account[], txs: SavedTx[], rls: Rule[]): Group {
    const merged = mergeFiles(files)
    const { fresh, repeated } = accountId ? findNew(merged, txs, accountId) : { fresh: merged.map(t => ({ ...t, doubt: false })), repeated: 0 }
    const seen = files.map(f => f.statement.balance).find(b => b !== null)
    return { key, files, accountId, repeated, rows: classify(fresh, txs, rls), bank: seen === undefined || seen === null ? '' : seen.toFixed(2) }
  }

  async function readFile(file: File, report: (p: Partial<QueueItem>) => void): Promise<ReadFile | null> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      report({ status: 'processing', message: undefined })
      const form = new FormData()
      form.append('file', file)
      try {
        const res = await fetch('/api/ocr', { method: 'POST', body: form })
        const data = await res.json()
        if (res.ok && Array.isArray(data.transactions)) {
          const n = data.transactions.length
          if (!n && data.statement?.balance == null) { report({ status: 'error', message: data.warning || 'No se vieron movimientos en este archivo.' }); return null }
          report({ status: 'done', message: `${n} movimiento${n === 1 ? '' : 's'} leído${n === 1 ? '' : 's'}` })
          return { name: file.name, statement: data.statement ?? { last4: null, kind: null, balance: null }, transactions: data.transactions }
        }
        if (res.status === 429 && attempt < 3) {
          report({ status: 'waiting', message: 'La IA llegó a su límite por minuto. Se reintenta solo en un minuto.' })
          await sleep(65000)
          continue
        }
        report({ status: 'error', message: data.error || `Error ${res.status}` })
        return null
      } catch {
        if (attempt < 3) await sleep(4000)
      }
    }
    report({ status: 'error', message: 'No hubo conexión. Intenta otra vez.' })
    return null
  }

  async function start(files: File[]) {
    if (!files.length || busy) return
    setBusy(true); setError(''); setDone([]); setGroups([]); setLearned({})
    setQueue(files.map(f => ({ name: f.name, status: 'pending' })))

    const read: ReadFile[] = []
    for (let i = 0; i < files.length; i++) {
      const r = await readFile(files[i], p => setQueue(q => q.map((x, j) => j === i ? { ...x, ...p } : x)))
      if (r) read.push(r)
    }

    const acc = await supabase.from('accounts').select('id,name,balance,type').order('created_at')
    const rls = await supabase.from('category_rules').select('keyword,category')
    const txs: SavedTx[] = []
    let failed = !!acc.error || !!rls.error
    for (let from = 0; !failed; from += PAGE) {
      const { data, error } = await supabase.from('transactions').select('id,account_id,date,amount,type,merchant,description,category').order('id').range(from, from + PAGE - 1)
      if (error || !data) { failed = true; break }
      txs.push(...data)
      if (data.length < PAGE) break
    }
    setBusy(false)
    // Sin lo guardado no se pueden detectar repetidos: mejor no seguir
    if (failed) { setError('No se pudo comparar con lo que ya tienes guardado. Intenta otra vez.'); return }

    const list = (acc.data ?? []) as Account[]
    const ids = assignAccounts(read, list)
    const byAccount = new Map<string, ReadFile[]>()
    read.forEach((f, i) => { const k = ids[i] ?? `?${f.statement.last4 ?? ''}${f.statement.kind ?? ''}`; byAccount.set(k, [...(byAccount.get(k) ?? []), f]) })
    setAccounts(list); setSaved(txs); setRules((rls.data ?? []) as Rule[])
    setGroups([...byAccount].map(([k, fs]) => build(fs, k.startsWith('?') ? '' : k, k, list, txs, (rls.data ?? []) as Rule[])))
  }

  const patchGroup = (key: string, change: (g: Group) => Group) => setGroups(gs => gs.map(g => g.key === key ? change(g) : g))
  const patchRow = (key: string, i: number, p: Partial<NewTx>) => patchGroup(key, g => ({ ...g, rows: g.rows.map((r, j) => j === i ? { ...r, ...p } : r) }))

  function setCategory(row: NewTx, category: string) {
    const k = ruleKey(cleanText(row.description))
    // Vale para todos los iguales de esta importación, y se recuerda para la próxima
    if (GENERIC.includes(k)) { setGroups(gs => gs.map(g => ({ ...g, rows: g.rows.map(r => r === row ? { ...r, category } : r) }))); return }
    setGroups(gs => gs.map(g => ({ ...g, rows: g.rows.map(r => r.type === row.type && ruleKey(cleanText(r.description)) === k ? { ...r, category } : r) })))
    setLearned(l => ({ ...l, [k]: category }))
  }

  const included = groups.flatMap(g => g.rows.filter(r => r.include))
  const missingAccount = groups.some(g => !g.accountId)
  const missingDate = included.some(r => !r.date)
  const finalOf = (g: Group) => { const a = accounts.find(x => x.id === g.accountId); return a ? { account: a, expected: expectedBalance(a, g.rows, saved), bank: toCents(g.bank) } : null }
  const balanceChanges = groups.some(g => { const f = finalOf(g); return f && (f.bank ?? f.expected) !== Math.round(Number(f.account.balance) * 100) })

  async function save() {
    setSaving(true); setError('')
    const { data: { user } } = await supabase.auth.getUser()
    const rows = groups.flatMap(g => g.rows.filter(r => r.include).map(r => ({
      user_id: user?.id, account_id: g.accountId, date: r.date, amount: r.amount, type: r.type, category: r.category, merchant: r.merchant,
      description: r.reference && !r.description.includes(r.reference) ? `${r.description} ${r.reference}` : r.description,
      payment_method: r.payment_method || 'card', source: 'ocr_image',
    })))
    if (rows.length) {
      const { error } = await supabase.from('transactions').insert(rows)
      if (error) { setSaving(false); setError('No se guardó nada. Intenta otra vez.'); return }
    }
    const problems: string[] = []
    const report: string[] = []
    for (const g of groups) {
      const f = finalOf(g)
      if (!f) continue
      const final = f.bank ?? f.expected
      const { error } = await supabase.from('accounts').update({ balance: final / 100 }).eq('id', g.accountId)
      if (error) problems.push(`Los movimientos de ${f.account.name} se guardaron, pero su monto no. Ponlo en Cuentas: ${money(final)}.`)
      else { const n = g.rows.filter(r => r.include).length; report.push(`${f.account.name}: ${n} movimiento${n === 1 ? '' : 's'} nuevo${n === 1 ? '' : 's'}, monto ${money(final)}.`) }
    }
    const news = Object.entries(learned).map(([keyword, category]) => ({ user_id: user?.id, keyword, category }))
    if (news.length) {
      const { error } = await supabase.from('category_rules').upsert(news, { onConflict: 'user_id,keyword' })
      if (error) problems.push('No se pudieron recordar las categorías que cambiaste.')
    }
    setSaving(false); setGroups([]); setQueue([]); setDone(report); setError(problems.join(' '))
  }

  const picker = (text: string, className: string) => (
    <label className={className}>
      <Upload size={16} /> {text}
      <input type="file" accept="image/*,.pdf" multiple className="sr-only" onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; start(f) }} />
    </label>
  )

  return (
    <div className="space-y-6">
      {queue.length === 0 ? (
        <div onDrop={e => { e.preventDefault(); setDragOver(false); start(Array.from(e.dataTransfer.files)) }} onDragOver={e => { e.preventDefault(); setDragOver(true) }} onDragLeave={() => setDragOver(false)}
          className={`border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition-colors ${dragOver ? 'border-emerald-400 bg-emerald-500/5' : 'border-white/10'}`}>
          <div className="flex justify-center gap-4 mb-4 text-slate-500"><ImageIcon size={36} /><FileText size={36} /></div>
          <p className="text-white font-medium mb-1">Sube las capturas de tu banco o el PDF</p>
          <p className="text-slate-400 text-sm mb-5 max-w-md mx-auto">Incluye la pantalla donde sale el balance y todas las que hagan falta hasta el último movimiento que ya tienes. Lo repetido se salta solo.</p>
          {picker('Seleccionar archivos', 'inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white px-5 py-2.5 rounded-xl text-sm cursor-pointer font-medium focus-within:ring-2 focus-within:ring-white')}
        </div>
      ) : (
        <div className="bg-white/5 border border-white/5 rounded-2xl">
          <div className="flex items-center justify-between gap-3 p-4">
            <p className="text-white font-medium" aria-live="polite">{busy ? 'Leyendo tus archivos...' : `${queue.filter(q => q.status === 'done').length} de ${queue.length} archivos leídos`}</p>
            {!busy && picker('Subir otros', 'flex items-center gap-2 bg-white/10 hover:bg-white/15 text-white px-3 py-2 rounded-lg text-sm cursor-pointer focus-within:ring-2 focus-within:ring-white')}
          </div>
          <ul className="divide-y divide-white/5 border-t border-white/5">
            {queue.map((q, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                {q.status === 'done' ? <Check size={14} className="text-emerald-400" /> : q.status === 'error' ? <X size={14} className="text-red-400" /> : <Clock size={14} className={q.status === 'pending' ? 'text-slate-600' : 'text-yellow-400'} />}
                <span className="text-slate-300 truncate flex-1 min-w-0">{q.name}</span>
                <span className={q.status === 'error' ? 'text-red-400' : 'text-slate-500'}>{q.message ?? (q.status === 'processing' ? 'Leyendo...' : 'En espera')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
      {done.length > 0 && (
        <div role="status" className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4 text-emerald-400 text-sm space-y-1">
          <p className="font-medium flex items-center gap-2"><Check size={18} /> Actualizado</p>
          {done.map(d => <p key={d}>{d}</p>)}
          <Link href="/cuentas" className="inline-block underline">Ver mis cuentas</Link>
        </div>
      )}

      {!busy && groups.map(g => {
        const f = finalOf(g)
        const news = g.rows.filter(r => r.include)
        const diff = f && f.bank !== null ? f.bank - f.expected : null
        return (
          <section key={g.key} className="bg-white/5 border border-white/5 rounded-2xl">
            <div className="p-4 space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-slate-400 text-xs flex-1 min-w-[200px]">Cuenta
                  <select value={g.accountId} onChange={e => { const id = e.target.value; patchGroup(g.key, x => ({ ...build(x.files, id, x.key, accounts, saved, rules), bank: x.bank })) }} className={`${FIELD} block w-full mt-1 ${g.accountId ? '' : 'border-yellow-400'}`}>
                    <option value="">{g.files[0].statement.last4 ? `No tienes una cuenta terminada en ${g.files[0].statement.last4}: escoge una` : 'Escoge la cuenta'}</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="text-slate-400 text-xs">Balance que dice el banco (RD$)
                  <input inputMode="decimal" value={g.bank} onChange={e => patchGroup(g.key, x => ({ ...x, bank: e.target.value }))} placeholder="Opcional" className={`${FIELD} block w-44 mt-1`} />
                </label>
              </div>
              {f && (
                <div className="text-sm space-y-1">
                  <p className="text-slate-300">{news.length} nuevo{news.length === 1 ? '' : 's'} · {g.repeated} que ya tenías (se saltan) · en la app hay {money(Math.round(Number(f.account.balance) * 100))} y quedaría en <span className="text-white font-semibold">{money(f.expected)}</span></p>
                  {diff === 0 && <p className="text-emerald-400 font-medium">Cuadra con el banco.</p>}
                  {diff !== null && diff !== 0 && <p className="text-yellow-400">No cuadra con el banco: hay {money(Math.abs(diff))} de diferencia. Puede faltar una captura con más movimientos{f.account.type === 'credit_card' ? ' o haber compras que el banco aún no muestra' : ''}. Si guardas, la cuenta queda con el monto del banco.</p>}
                  {diff === null && <p className="text-slate-500">No se vio el balance. Escríbelo para comprobar que cuadra.</p>}
                </div>
              )}
            </div>
            {g.rows.length === 0 ? <p className="px-4 pb-4 text-slate-500 text-sm">No hay movimientos nuevos.</p> : (
              <ul className="divide-y divide-white/5 border-t border-white/5">
                {g.rows.map((r, i) => (
                  <li key={i} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 ${r.include ? '' : 'opacity-60'}`}>
                    <input type="checkbox" aria-label={`Agregar ${r.merchant}`} checked={r.include} onChange={e => patchRow(g.key, i, { include: e.target.checked })} className="accent-emerald-500 w-4 h-4" />
                    <input type="date" aria-label={`Fecha de ${r.merchant}`} value={r.date ?? ''} onChange={e => patchRow(g.key, i, { date: e.target.value || null })} className={`${FIELD} py-1 ${r.date ? '' : 'border-yellow-400'}`} />
                    <div className="flex-1 min-w-[160px]">
                      <input aria-label="Persona o comercio" value={r.merchant} onChange={e => patchRow(g.key, i, { merchant: e.target.value })} className="w-full bg-transparent text-white text-sm rounded focus:outline-none focus:bg-white/5" />
                      {r.doubt && <p className="text-yellow-400 text-xs">Ya hay otro del mismo monto ese día. Márcalo solo si es distinto.</p>}
                    </div>
                    <CategorySelect label={`Categoría de ${r.merchant}`} value={r.category} categories={categories} onCreate={createCategory} onChange={c => setCategory(r, c)}
                      className={`${FIELD} py-1 max-w-[200px] ${r.category === 'Sin clasificar' ? 'text-yellow-400' : isInternal(r.category) ? 'text-slate-400' : ''}`} />
                    <span className={`text-sm font-semibold w-32 text-right ${r.type === 'income' ? 'text-emerald-400' : 'text-red-400'}`}>{r.type === 'income' ? '+' : '-'}{money(Math.round(r.amount * 100))}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}

      {!busy && groups.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={saving || missingAccount || missingDate || (!included.length && !balanceChanges)} className="bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white rounded-xl px-6 py-3 text-sm font-medium">
            {saving ? 'Guardando...' : included.length ? `Guardar ${included.length} y actualizar la cuenta` : balanceChanges ? 'Actualizar el monto' : 'Todo está al día'}
          </button>
          {missingAccount && <p className="text-yellow-400 text-sm">Escoge la cuenta para continuar.</p>}
          {missingDate && <p className="text-yellow-400 text-sm">Completa la fecha que falta.</p>}
        </div>
      )}
    </div>
  )
}
