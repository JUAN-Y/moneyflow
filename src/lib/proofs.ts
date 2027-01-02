import { createClient } from '@/lib/supabase/client'
import type { BankRow, Result } from '@/lib/conciliar'

// Comprobantes: los archivos van en el almacenamiento privado de cada usuario y los PDF los trabaja api/conciliar.py
const BUCKET = 'comprobantes'
const MAX_MB = 8
const PAGE = 1000
export type Saved = { account_id: string; month: string; matched: number; missing: number; extra: number; cents: number }
type ServerRow = { date: string; cents: number; page: number; top: number; bottom: number; text: string; part: number }
type Fail = { code?: string; message: string }

const supabase = () => createClient()
const explain = (e: Fail) => new Error(['PGRST205', '42P01'].includes(e.code ?? '') || /bucket not found/i.test(e.message) ? 'Falta correr en Supabase el SQL de comprobantes y conciliaciones.' : e.message)

/** Pide algo al servidor de PDF con la sesión de quien está dentro. */
export async function server(query: Record<string, string>, body?: Blob): Promise<Response> {
  const { data: { session } } = await supabase().auth.getSession()
  const r = await fetch('/api/conciliar?' + new URLSearchParams(query), { method: body ? 'POST' : 'GET', body, headers: { Authorization: `Bearer ${session?.access_token ?? ''}`, ...(body ? { 'Content-Type': 'application/octet-stream' } : {}) } })
  if (r.ok) return r
  const d = await r.json().catch(() => ({}))
  throw new Error(typeof d.detail === 'string' ? d.detail : r.status === 413 ? 'El archivo pesa demasiado.' : `El servidor no respondió bien (error ${r.status}).`)
}

// Qué movimientos tienen comprobante: se pide una sola vez y lo comparten todos los botones
let kinds: Record<string, string> = {}, asked = false
const listeners = new Set<() => void>()
export const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const kindOf = (id: string): string | undefined => kinds[id]
export const askProofs = () => { if (!asked) reloadProofs() }

export async function reloadProofs() {
  asked = true
  const next: Record<string, string> = {}
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase().from('tx_proofs').select('tx_id,proofs(kind)').order('tx_id').range(from, from + PAGE - 1)
    if (error || !data) { asked = false; return }
    for (const r of data as unknown as { tx_id: string; proofs: { kind: string } | null }[]) if (r.proofs) next[r.tx_id] = r.proofs.kind
    if (data.length < PAGE) break
  }
  kinds = next
  listeners.forEach(f => f())
}

/** Guarda el archivo una sola vez, aunque se suba repetido. */
async function store(kind: 'statement' | 'photo' | 'pdf', name: string, file: Blob): Promise<string> {
  if (!file.size) throw new Error('El archivo está vacío.')
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`El archivo pasa de ${MAX_MB} MB.`)
  const db = supabase()
  const { data: { user } } = await db.auth.getUser()
  if (!user) throw new Error('Tu sesión se cerró. Entra otra vez.')
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('')
  const old = await db.from('proofs').select('id').eq('sha', sha).eq('kind', kind).limit(1)
  if (old.error) throw explain(old.error)
  if (old.data.length) return old.data[0].id
  const up = await db.storage.from(BUCKET).upload(`${user.id}/${sha}`, file, { upsert: true, contentType: kind === 'photo' ? 'image/jpeg' : 'application/pdf' })
  if (up.error) throw explain(up.error)
  const { data, error } = await db.from('proofs').insert({ user_id: user.id, sha, kind, name: name.slice(0, 200) }).select('id').single()
  if (error) throw explain(error)
  return data.id
}

async function link(rows: { tx_id: string; proof_id: string; page?: number; top?: number; bottom?: number }[]) {
  const db = supabase()
  const { data: { user } } = await db.auth.getUser()
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from('tx_proofs').upsert(rows.slice(i, i + 500).map(r => ({ page: null, top: null, bottom: null, ...r, user_id: user!.id })), { onConflict: 'tx_id' })
    if (error) throw explain(error)
  }
}

/** La foto se guarda derecha y más liviana. */
async function photo(file: File): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error('Sube una foto (JPG o PNG) o un PDF.') })
  const scale = Math.min(1, 1800 / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('No se pudo leer la foto.')), 'image/jpeg', 0.85))
}

export async function attach(txId: string, file: File) {
  const pdf = (await file.slice(0, 5).text()) === '%PDF-'
  await link([{ tx_id: txId, proof_id: await store(pdf ? 'pdf' : 'photo', file.name || 'foto.jpg', pdf ? file : await photo(file)) }])
}

export async function removeProof(txId: string) {
  const { error } = await supabase().from('tx_proofs').delete().eq('tx_id', txId)
  if (error) throw explain(error)
}

/** Dirección temporal de la imagen del comprobante. Quien la pide la libera con URL.revokeObjectURL. */
export async function proofImage(txId: string): Promise<string> {
  return URL.createObjectURL(await (await server({ op: 'image', tx: txId })).blob())
}

export const readRows = async (file: File): Promise<{ monthly: boolean; rows: ServerRow[] }> => (await server({ op: 'rows' }, file)).json()

/** Renglones de un PDF que trae estados de cuenta mensuales de la tarjeta (vacío si es otro PDF). */
export async function readMonthly(file: File): Promise<BankRow[]> {
  const { monthly, rows } = await readRows(file)
  return monthly ? rows.map(r => ({ date: r.date, cents: r.cents, text: r.text, balance: null, part: r.part })) : []
}

/** Enlaza cada movimiento con su renglón del PDF. Solo si el monto es el mismo, y sin quitar una foto puesta a mano. */
export async function saveStatement(file: File, links: { tx: string; row: number }[]): Promise<number> {
  const { rows } = await readRows(file)
  await reloadProofs()
  const amounts = new Map<string, number>()
  for (let i = 0; i < links.length; i += 100) {
    const { data, error } = await supabase().from('transactions').select('id,amount,type').in('id', links.slice(i, i + 100).map(l => l.tx))
    if (error) throw explain(error)
    for (const t of data) amounts.set(t.id, Math.round(Number(t.amount) * 100) * (t.type === 'income' ? 1 : -1))
  }
  const good = links.filter(l => rows[l.row] && rows[l.row].cents === amounts.get(l.tx) && (kinds[l.tx] ?? 'statement') === 'statement')
  if (!good.length) return 0
  const proof_id = await store('statement', file.name || 'estado.pdf', file)
  await link(good.map(l => { const r = rows[l.row]; return { tx_id: l.tx, proof_id, page: r.page, top: r.top, bottom: r.bottom } }))
  return good.length
}

/** La conciliación de cada cuenta en cada mes: lo guardado y, donde no hay, lo que dicen los estados ya subidos. */
export async function loadMonths(): Promise<Saved[]> {
  const { data, error } = await supabase().from('conciliations').select('account_id,month,matched,missing,extra,cents')
  if (error) throw explain(error)
  const rest: Saved[] = await server({ op: 'months' }).then(r => r.json()).then(d => d.data, () => [])
  return [...data, ...rest]
}

/** Guarda, mes por mes, lo que salió al comparar una cuenta. */
export async function saveMonths(account: string, result: Result) {
  const months: Record<string, { matched: number; missing: number; extra: number; cents: number }> = {}
  const of = (date: string) => (months[date.slice(0, 7)] ??= { matched: 0, missing: 0, extra: 0, cents: 0 })
  result.matched.forEach(m => { const x = of(m.app.date); x.matched++; x.cents += m.app.cents })
  result.missing.forEach(b => of(b.date).missing++)
  result.extra.forEach(a => of(a.date).extra++)
  const db = supabase()
  const { data: { user } } = await db.auth.getUser()
  const old = await db.from('conciliations').select('month,matched,missing,extra').eq('account_id', account)
  if (old.error) throw explain(old.error)
  const rows = Object.entries(months).filter(([month, x]) => {
    // un archivo que solo trae un pedazo del mes no borra uno que ya cuadró completo
    const o = old.data.find(r => r.month === month)
    return !(o && !x.missing && !x.extra && !o.missing && !o.extra && x.matched < o.matched)
  }).map(([month, x]) => ({ user_id: user!.id, account_id: account, month, ...x, done_at: new Date().toISOString() }))
  if (!rows.length) return
  const { error } = await db.from('conciliations').upsert(rows, { onConflict: 'account_id,month' })
  if (error) throw explain(error)
}
