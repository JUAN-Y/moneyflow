'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import CategorySelect from '@/components/CategorySelect'
import { isInternal } from '@/lib/categories'
import { ruleKey, type Rule } from '@/lib/rules'
import { alreadyCounted, assignAccounts, classify, cleanText, expectedBalance, findNew, fullTexts, mergeFiles, recovered, savedDescription, type Account, type NewTx, signed, type ReadFile, type ReadTx, type SavedTx } from '@/lib/reconcile'
import { readRows } from '@/lib/proofs'
import { useCategories } from '@/lib/useCategories'
import { Check, Clock, FileText, Image as ImageIcon, RotateCw, Upload, X } from 'lucide-react'

type QueueItem = { id: number; file: File; status: 'pending' | 'processing' | 'waiting' | 'done' | 'error'; message?: string; read?: ReadFile }
type Group = { key: string; files: ReadFile[]; accountId: string; rows: NewTx[]; repeated: number; settled: { id: string; tx: ReadTx }[]; renamed: { saved: SavedTx; tx: ReadTx }[]; bank: string }

const PAGE = 1000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const money = (c: number) => `${c < 0 ? '-' : ''}RD$ ${(Math.abs(c) / 100).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const toCents = (s: string) => { const n = parseFloat(s.replace(/,/g, '')); return Number.isFinite(n) ? Math.round(n * 100) : null }
const FIELD = 'bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500'
const WAIT_SECONDS = 25
const rowKey = (r: NewTx) => r.reference || `${r.date}|${r.type}|${r.amount}|${r.description}`
const GENERIC = ['TRANSFERENCIA', 'SIN DESCRIPCIÓN', '']

export default function ImportarPage() {
  const [queue, setQueueState] = useState<QueueItem[]>([])
  // La cola también vive en una referencia para poder agregar fotos mientras se leen otras
  const queueRef = useRef<QueueItem[]>([])
  const running = useRef(false)
  const nextId = useRef(1)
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
    const { fresh, repeated, settled, renamed } = accountId ? findNew(merged, txs, accountId) : { fresh: merged.map(t => ({ ...t, doubt: false })), repeated: 0, settled: [], renamed: [] }
    const seen = files.map(f => f.statement.balance).find(b => b !== null)
    return { key, files, accountId, repeated, settled, renamed, rows: classify(fresh, txs, rls), bank: seen === undefined || seen === null ? '' : seen.toFixed(2) }
  }

  async function readFile(file: File, report: (p: Partial<QueueItem>) => void): Promise<ReadFile | null> {
    let pdf: Awaited<ReturnType<typeof readRows>> | null = null
    for (let attempt = 1; attempt <= 3; attempt++) {
      report({ status: 'processing', message: undefined })
      // El estado de cuenta mensual de la tarjeta tiene otro formato: lo lee el mismo lector de las conciliaciones
      if (attempt === 1 && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
        pdf = await readRows(file).catch(() => null)
        const rows = pdf?.monthly ? pdf.rows : []
        if (rows.length) {
          report({ status: 'done', message: `${rows.length} movimiento${rows.length === 1 ? '' : 's'} leído${rows.length === 1 ? '' : 's'}` })
          return { name: file.name, statement: { last4: null, kind: 'card', balance: null }, transactions: rows.map(r => ({ date: r.date, amount: Math.abs(r.cents) / 100, type: r.cents > 0 ? 'income' as const : 'expense' as const, description: r.text, payment_method: 'card' })) }
        }
      }
      const form = new FormData()
      form.append('file', file)
      try {
        const res = await fetch('/api/ocr', { method: 'POST', body: form })
        const data = await res.json()
        if (res.ok && Array.isArray(data.transactions)) {
          const n = data.transactions.length
          if (!n && data.statement?.balance == null) { report({ status: 'error', message: data.warning || 'No se vieron movimientos en este archivo.' }); return null }
          report({ status: 'done', message: `${n} movimiento${n === 1 ? '' : 's'} leído${n === 1 ? '' : 's'}` })
          return { name: file.name, statement: data.statement ?? { last4: null, kind: null, balance: null }, transactions: pdf ? fullTexts(data.transactions, pdf.rows) : data.transactions }
        }
        if (res.status === 429 && attempt < 3) {
          report({ status: 'waiting', message: `La IA de Google está ocupada. Se reintenta sola en ${WAIT_SECONDS} segundos.` })
          await sleep(WAIT_SECONDS * 1000)
          continue
        }
        if (res.status === 504) { report({ status: 'error', message: 'La lectura tardó demasiado. Toca reintentar.' }); return null }
        report({ status: 'error', message: data.error || `Error ${res.status}` })
        return null
      } catch {
        if (attempt < 3) await sleep(4000)
      }
    }
    report({ status: 'error', message: 'No hubo conexión. Intenta otra vez.' })
    return null
  }

  function setQueue(change: (q: QueueItem[]) => QueueItem[]) {
    queueRef.current = change(queueRef.current)
    setQueueState(queueRef.current)
  }
  const patchItem = (id: number, p: Partial<QueueItem>) => setQueue(q => q.map(x => x.id === id ? { ...x, ...p } : x))

  function addFiles(files: File[]) {
    const ok = files.filter(f => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name))
    if (files.length && !ok.length) setError('Solo se pueden subir fotos o PDF.')
    if (!ok.length || saving) return
    setError(''); setDone([])
    setQueue(q => [...q, ...ok.map(file => ({ id: nextId.current++, file, status: 'pending' as const }))])
    run()
  }

  function retry(id: number) { patchItem(id, { status: 'pending', message: undefined }); run() }

  async function removeFile(id: number) {
    setQueue(q => q.filter(x => x.id !== id))
    if (!running.current) await compare()
  }

  function reset() { setQueue(() => []); setGroups([]); setLearned({}); setError('') }

  async function run() {
    if (running.current) return
    running.current = true
    setBusy(true)
    let next: QueueItem | undefined
    while ((next = queueRef.current.find(q => q.status === 'pending'))) {
      const { id, file } = next
      const read = await readFile(file, p => patchItem(id, p))
      if (read) patchItem(id, { read })
    }
    await compare()
    running.current = false
    setBusy(false)
    // Por si soltaron otra foto justo mientras se comparaba
    if (queueRef.current.some(q => q.status === 'pending')) run()
  }

  /** Compara todo lo leído con lo guardado, sin perder lo que ya corregiste en pantalla. */
  async function compare() {
    const read = queueRef.current.flatMap(q => q.read ? [q.read] : [])
    if (!read.length) { setGroups([]); return }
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
    // Sin lo guardado no se pueden detectar repetidos: mejor no seguir
    if (failed) { setGroups([]); setError('No se pudo comparar con lo que ya tienes guardado. Intenta otra vez.'); return }

    const list = (acc.data ?? []) as Account[]
    const known = (rls.data ?? []) as Rule[]
    const ids = assignAccounts(read, list)
    const byAccount = new Map<string, ReadFile[]>()
    read.forEach((f, i) => { const k = ids[i] ?? `?${f.statement.last4 ?? ''}${f.statement.kind ?? ''}`; byAccount.set(k, [...(byAccount.get(k) ?? []), f]) })
    setAccounts(list); setSaved(txs); setRules(known)
    setGroups(before => {
      const edited = new Map<string, NewTx>(before.flatMap(g => g.rows.map(r => [rowKey(r), r] as const)))
      return [...byAccount].map(([k, fs]) => {
        const old = before.find(g => g.key === k)
        const g = build(fs, k.startsWith('?') ? old?.accountId ?? '' : k, k, list, txs, known)
        return {
          ...g, bank: g.bank || old?.bank || '',
          rows: g.rows.map(r => { const e = edited.get(rowKey(r)); return e ? { ...r, merchant: e.merchant, category: e.category, include: e.include, date: r.date ?? e.date } : r }),
        }
      })
    })
  }

  // Soltar o pegar fotos en cualquier parte de la página, las veces que haga falta
  const addRef = useRef(addFiles)
  useEffect(() => { addRef.current = addFiles })
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setDragOver(true) } }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDragOver(false) }
    const drop = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setDragOver(false); addRef.current(Array.from(e.dataTransfer.files)) } }
    const paste = (e: ClipboardEvent) => { const f = Array.from(e.clipboardData?.files ?? []); if (f.length) { e.preventDefault(); addRef.current(f) } }
    window.addEventListener('dragover', over); window.addEventListener('dragleave', leave); window.addEventListener('drop', drop); window.addEventListener('paste', paste)
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); window.removeEventListener('paste', paste) }
  }, [])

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
  const missingAccount = groups.some(g => !g.accountId && g.rows.some(r => r.include))
  const missingDate = included.some(r => !r.date)
  const finalOf = (g: Group) => { const a = accounts.find(x => x.id === g.accountId); return a ? { account: a, expected: expectedBalance(a, g.rows, saved), bank: toCents(g.bank), final: toCents(g.bank) ?? expectedBalance(a, g.rows, saved) } : null }
  /** Fecha del primer movimiento, si la cuenta todavía no cuenta lo que había antes. */
  const startedAtZero = (g: Group) => {
    const a = accounts.find(x => x.id === g.accountId)
    const mine = saved.filter(s => s.account_id === g.accountId)
    if (!a || Math.round(Number(a.balance) * 100) !== mine.reduce((t, s) => t + signed({ ...s, amount: Number(s.amount) }), 0)) return ''
    const first = [...mine.map(s => s.date), ...g.rows.flatMap(r => r.include && r.date ? [r.date] : [])].sort()[0]
    return first ? first.split('-').reverse().join('/') : ''
  }
  const seenBalances = (g: Group) => [...new Set(g.files.flatMap(x => x.statement.balance === null ? [] : [Math.round(x.statement.balance * 100)]))]
  const balanceChanges = groups.some(g => g.settled.length > 0 || g.renamed.length > 0) || groups.some(g => { const f = finalOf(g); return f && f.final !== Math.round(Number(f.account.balance) * 100) })

  async function save() {
    setSaving(true); setError('')
    const { data: { user } } = await supabase.auth.getUser()
    const rows = groups.flatMap(g => g.rows.filter(r => r.include).map(r => ({
      user_id: user?.id, account_id: g.accountId, date: r.date, amount: r.amount, type: r.type, category: r.category, merchant: r.merchant,
      description: savedDescription(r),
      payment_method: r.payment_method || 'card', source: 'ocr_image',
    })))
    if (rows.length) {
      const { error } = await supabase.from('transactions').insert(rows)
      if (error) { setSaving(false); setError(`No se guardó nada. Motivo: ${error.message}`); return }
    }
    const problems: string[] = []
    const report: string[] = []
    for (const g of groups) {
      for (const s of g.settled) {
        const { error } = await supabase.from('transactions').update({ date: s.tx.date, description: savedDescription(s.tx) }).eq('id', s.id)
        if (error) problems.push(`No se pudo confirmar ${cleanText(s.tx.description)}.`)
      }
      for (const r of g.renamed) {
        const { error } = await supabase.from('transactions').update(recovered(r, saved, rules)).eq('id', r.saved.id)
        if (error) problems.push(`No se pudo recuperar el nombre de ${cleanText(r.tx.description)}.`)
      }
      const f = finalOf(g)
      if (!f) continue
      const final = f.final
      const put = await supabase.from('accounts').update({ balance: final / 100 }).eq('id', g.accountId)
      const check = await supabase.from('accounts').select('id,balance').eq('id', g.accountId).single()
      const error = put.error || check.error || Math.round(Number(check.data?.balance) * 100) !== final
      if (error) problems.push(`Los movimientos de ${f.account.name} se guardaron, pero su monto no. Ponlo en Cuentas: ${money(final)}.`)
      else { const n = g.rows.filter(r => r.include).length; report.push(`${f.account.name}: ${n} movimiento${n === 1 ? '' : 's'} nuevo${n === 1 ? '' : 's'}, monto ${money(final)}.${g.renamed.length ? ` Nombres recuperados: ${g.renamed.length}.` : ''}`) }
    }
    const news = Object.entries(learned).map(([keyword, category]) => ({ user_id: user?.id, keyword, category }))
    if (news.length) {
      const { error } = await supabase.from('category_rules').upsert(news, { onConflict: 'user_id,keyword' })
      if (error) problems.push('No se pudieron recordar las categorías que cambiaste.')
    }
    setSaving(false); reset(); setDone(report); setError(problems.join(' '))
  }

  const picker = (text: string, className: string) => (
    <label className={className}>
      <Upload size={16} /> {text}
      <input type="file" accept="image/*,.pdf" multiple className="sr-only" onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; addFiles(f) }} />
    </label>
  )

  return (
    <div className="space-y-6">
      <div className={`border-2 border-dashed rounded-2xl text-center transition-colors ${queue.length ? 'p-5' : 'p-8 sm:p-12'} ${dragOver ? 'border-emerald-400 bg-emerald-500/10' : 'border-white/10'}`}>
        {queue.length === 0 && (
          <>
            <div className="flex justify-center gap-4 mb-4 text-slate-500"><ImageIcon size={36} /><FileText size={36} /></div>
            <p className="text-white font-medium mb-1">Arrastra las capturas de tu banco o el PDF</p>
            <p className="text-slate-400 text-sm mb-5 max-w-md mx-auto">Incluye la pantalla donde sale el balance y todas las que hagan falta hasta el último movimiento que ya tienes. Lo repetido se salta solo.</p>
          </>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {queue.length > 0 && <p className="text-slate-300 text-sm">{dragOver ? 'Suéltalas aquí' : 'Arrastra más fotos cuando quieras, o'}</p>}
          {picker(queue.length ? 'Agregar más' : 'Seleccionar archivos', 'inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white px-5 py-2.5 rounded-xl text-sm cursor-pointer font-medium focus-within:ring-2 focus-within:ring-white')}
        </div>
      </div>

      {queue.length > 0 && (
        <div className="bg-white/5 border border-white/5 rounded-2xl">
          <div className="flex items-center justify-between gap-3 p-4">
            <p className="text-white font-medium" aria-live="polite">{busy ? 'Leyendo tus archivos...' : `${queue.filter(q => q.status === 'done').length} de ${queue.length} archivos leídos`}</p>
            {!busy && <button type="button" onClick={reset} className="text-slate-400 hover:text-white text-sm underline">Empezar de nuevo</button>}
          </div>
          <ul className="divide-y divide-white/5 border-t border-white/5">
            {queue.map(q => (
              <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                {q.status === 'done' ? <Check size={14} className="text-emerald-400" /> : q.status === 'error' ? <X size={14} className="text-red-400" /> : <Clock size={14} className={q.status === 'pending' ? 'text-slate-600' : 'text-yellow-400'} />}
                <span className="text-slate-300 truncate flex-1 min-w-[120px]">{q.file.name}</span>
                <span className={q.status === 'error' ? 'text-red-400' : 'text-slate-500'}>{q.message ?? (q.status === 'processing' ? 'Leyendo...' : 'En espera')}</span>
                {q.status === 'error' && <button type="button" onClick={() => retry(q.id)} className="flex items-center gap-1 bg-white/10 hover:bg-white/15 text-white rounded-lg px-3 py-1.5"><RotateCw size={14} /> Reintentar</button>}
                {q.status !== 'processing' && q.status !== 'waiting' && <button type="button" aria-label={`Quitar ${q.file.name}`} onClick={() => removeFile(q.id)} className="p-2 text-slate-500 hover:text-white"><X size={14} /></button>}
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
        const counted = diff ? alreadyCounted(g.rows, diff) : []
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
                  <p className="text-slate-300">{news.length} nuevo{news.length === 1 ? '' : 's'} · {g.repeated} que ya tenías (se saltan) · en la app hay {money(Math.round(Number(f.account.balance) * 100))} y quedaría en <span className="text-white font-semibold">{money(f.final)}</span></p>
                  {diff === 0 && <p className="text-emerald-400 font-medium">Cuadra con el banco.</p>}
                  {counted.length > 0 && <p className="text-emerald-400 font-medium">Queda igual que el banco. {counted.map(r => r.merchant).join(' y ')} se anota, pero no cambia el monto: ya estaba contado en el que tenías.</p>}
                  {seenBalances(g).length > 1 && <p className="text-yellow-400">Tus fotos muestran balances distintos ({seenBalances(g).map(money).join(' y ')}). Arriba deja el más reciente.</p>}
                  {g.settled.length > 0 && <p className="text-slate-300">{g.settled.length} que estaba en tránsito y el banco ya confirmó.</p>}
                  {g.renamed.length > 0 && <p className="text-emerald-400">Se recupera el nombre completo de {g.renamed.length} que ya tenías, sin repetirlos ni cambiar el monto.</p>}
                  {diff !== null && diff > 0 && counted.length === 0 && startedAtZero(g) && <p className="text-slate-300">Esta cuenta empezó en cero: la diferencia debe ser lo que tenías en el banco antes del {startedAtZero(g)}. Si no era esa cantidad, falta algún movimiento.</p>}
                  {diff !== null && diff !== 0 && counted.length === 0 && <p className="text-yellow-400">No cuadra con el banco: hay {money(Math.abs(diff))} de diferencia. Puede faltar una captura con más movimientos{f.account.type === 'credit_card' ? ' o haber compras que el banco aún no muestra' : ''}. Si guardas, la cuenta queda con el monto del banco.</p>}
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
                      {r.pending && <p className="text-slate-400 text-xs">En tránsito: el banco aún no la confirma.</p>}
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
            {saving ? 'Guardando...' : included.length ? `Guardar ${included.length} y actualizar la cuenta` : balanceChanges ? 'Actualizar la cuenta' : 'Todo está al día'}
          </button>
          {missingAccount && <p className="text-yellow-400 text-sm">Escoge la cuenta para continuar. Si no la quieres guardar, quítale la marca y no se guarda.</p>}
          {missingDate && <p className="text-yellow-400 text-sm">Completa la fecha que falta.</p>}
        </div>
      )}
    </div>
  )
}
