import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanText } from '@/lib/reconcile'
import { ruleKey } from '@/lib/rules'

const PAGE = 1000
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
export type Copy = { type: 'moneyflow-copia'; user_id: string; email: string; made_at: string; accounts: Row[]; transactions: Row[]; tx_proofs: Row[]; conciliations: Row[] }

async function userOf(db: SupabaseClient) {
  const { data: { user } } = await db.auth.getUser()
  if (!user) throw new Error('Tu sesión se cerró. Entra otra vez.')
  return user
}

async function readAll(db: SupabaseClient, table: string, order: string[]): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE) {
    let q = db.from(table).select('*')
    for (const column of order) q = q.order(column)
    const { data, error } = await q.range(from, from + PAGE - 1)
    if (error || !data) throw new Error('No se pudieron leer tus datos. No se borró nada.')
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

/** Copia de las cuentas, los movimientos, sus comprobantes y las conciliaciones. */
export async function makeCopy(db: SupabaseClient): Promise<Copy> {
  const user = await userOf(db)
  return {
    type: 'moneyflow-copia', user_id: user.id, email: user.email ?? '', made_at: new Date().toISOString(),
    accounts: await readAll(db, 'accounts', ['created_at', 'id']),
    transactions: await readAll(db, 'transactions', ['date', 'id']),
    tx_proofs: await readAll(db, 'tx_proofs', ['tx_id']),
    conciliations: await readAll(db, 'conciliations', ['account_id', 'month']),
  }
}

export function readCopy(text: string): Copy {
  let c: Copy
  try { c = JSON.parse(text) } catch { throw new Error('Ese archivo no es una copia de MoneyFlow.') }
  if (c?.type !== 'moneyflow-copia' || !Array.isArray(c.accounts) || !Array.isArray(c.transactions)) throw new Error('Ese archivo no es una copia de MoneyFlow.')
  return c
}

/** Lo que ya clasificaste se guarda como regla, para no tener que clasificarlo otra vez al importar. */
function learn(transactions: Row[]): { keyword: string; category: string }[] {
  const seen = new Map<string, Set<string>>()
  for (const t of transactions) {
    const key = ruleKey(cleanText(String(t.description ?? '')))
    if (key.length < 6 || ['TRANSFERENCIA', 'SIN DESCRIPCIÓN'].includes(key) || !t.category || t.category === 'Sin clasificar') continue
    seen.set(key, (seen.get(key) ?? new Set()).add(t.category))
  }
  return [...seen].filter(([, c]) => c.size === 1).map(([keyword, c]) => ({ keyword, category: [...c][0] }))
}

async function put(db: SupabaseClient, table: string, rows: Row[], options: { onConflict: string; ignoreDuplicates?: boolean }) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + 500), options)
    if (error) throw new Error(`No se pudo guardar todo. Motivo: ${error.message}`)
  }
}

async function clear(db: SupabaseClient, userId: string) {
  for (const table of ['conciliations', 'transactions']) {
    const { error } = await db.from(table).delete().eq('user_id', userId)
    if (error) throw new Error(`No se pudo borrar. Motivo: ${error.message}`)
  }
}

/** Borra los movimientos y deja las cuentas en cero. La copia tiene que ser de ahora mismo. */
export async function startOver(db: SupabaseClient, copy: Copy) {
  const user = await userOf(db)
  if (copy.user_id !== user.id) throw new Error('La copia es de otra cuenta. No se borró nada.')
  const { count, error } = await db.from('transactions').select('id', { count: 'exact', head: true })
  if (error) throw new Error('No se pudieron leer tus datos. No se borró nada.')
  if (count !== copy.transactions.length) throw new Error('Hay movimientos nuevos desde que descargaste la copia. Descárgala otra vez. No se borró nada.')
  await put(db, 'category_rules', learn(copy.transactions).map(r => ({ ...r, user_id: user.id })), { onConflict: 'user_id,keyword', ignoreDuplicates: true })
  await clear(db, user.id)
  const zero = await db.from('accounts').update({ balance: 0 }).eq('user_id', user.id)
  if (zero.error) throw new Error('Los movimientos se borraron, pero los montos no quedaron en cero. Cámbialos en Cuentas.')
}

/** Vuelve a dejar todo como estaba en la copia. */
export async function restore(db: SupabaseClient, copy: Copy) {
  const user = await userOf(db)
  if (copy.user_id !== user.id) throw new Error(`Esa copia es de ${copy.email || 'otra cuenta'}. Entra con ese correo para recuperarla.`)
  await put(db, 'accounts', copy.accounts, { onConflict: 'id' })
  await clear(db, user.id)
  await put(db, 'transactions', copy.transactions, { onConflict: 'id' })
  await put(db, 'tx_proofs', copy.tx_proofs ?? [], { onConflict: 'tx_id' })
  await put(db, 'conciliations', copy.conciliations ?? [], { onConflict: 'account_id,month' })
  await put(db, 'accounts', copy.accounts, { onConflict: 'id' }) // al final, porque cada movimiento mueve el monto
}
