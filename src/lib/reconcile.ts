// Compara lo leído de fotos y PDF con lo que ya está guardado, para agregar solo lo nuevo.
import { applyRules, type Rule } from '@/lib/rules'

export type ReadTx = { date: string | null; amount: number; type: 'income' | 'expense'; description: string; reference?: string | null; payment_method: string; category?: string; pending?: boolean }
export type Statement = { last4: string | null; kind: 'card' | 'bank' | null; balance: number | null }
export type ReadFile = { name: string; statement: Statement; transactions: ReadTx[] }
export type SavedTx = { id: string; account_id: string | null; date: string; amount: number; type: string; merchant: string | null; description: string | null; category: string }
export type Account = { id: string; name: string; balance: number; type: string }
export type NewTx = ReadTx & { merchant: string; category: string; include: boolean; doubt: boolean }

const cents = (n: number) => Math.round(Number(n) * 100)
export const signed = (t: { amount: number; type: string }) => (t.type === 'income' ? 1 : -1) * cents(t.amount)

/** Texto sin referencia, fecha pegada, puntos suspensivos ni espacios dobles. */
export function cleanText(description: string): string {
  return description.replace(/\s+/g, ' ').replace(/\s*\(en tránsito\)\s*$/i, '').replace(/(\.{2,}|…)\s*\d+\s*$/, '$1').replace(/\s*\d{9,}\s*$/, '').replace(/\s*\(monto corregido.*$/, '').replace(/^\d{1,6}(\s+|$)/, '').replace(/[\s_]*(\.{2,}|…)\s*$/, '').trim()
}
type WithRef = { description: string | null; reference?: string | null }
const refOf = (t: WithRef) => t.reference || t.description?.match(/\d{9,}/)?.[0] || t.description?.match(/(?:\.{2,}|…)\s*(\d{4,})\s*$/)?.[1] || t.description?.match(/^\s*(\d{4,6})(?:\s|$)/)?.[1] || null
/** Compra que el banco todavía no confirma: al confirmarla le cambia la fecha y la referencia. */
export const isPending = (t: { description: string | null; pending?: boolean }) => !!t.pending || /\(en tránsito\)\s*$|(\.{2,}|…)\s*0\s*$/i.test(t.description ?? '')
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
const plain = (s: string) => cleanText(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** El banco corta los nombres: valen como iguales si uno es el comienzo del otro. */
function sameText(a: string, b: string): boolean {
  const x = plain(a), y = plain(b)
  if (!x || !y || x === 'SINDESCRIPCION' || y === 'SINDESCRIPCION') return true
  const n = Math.min(x.length, y.length)
  return x.slice(0, n) === y.slice(0, n)
}

type Comparable = { date: string | null; amount: number; type: string; description: string | null; reference?: string | null }
function match(a: Comparable, b: Comparable): 'same' | 'maybe' | null {
  if (a.type !== b.type || cents(a.amount) !== cents(b.amount)) return null
  const ra = refOf(a), rb = refOf(b)
  if (ra && rb && ra === rb) return 'same'
  // Las referencias cortas pueden ser la fecha de la compra: solo las largas prueban que son distintos
  if (ra && rb && ra.length >= 9 && rb.length >= 9) return null
  if (a.date && b.date && a.date !== b.date) return null
  if (sameText(a.description ?? '', b.description ?? '')) return 'same'
  return a.date && b.date ? 'maybe' : null
}

const NO_TEXT = ['', 'SINDESCRIPCION']
const words = (s: string) => cleanText(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/\s+/).filter(Boolean)
/** Lo guardado perdió letras al leerse el PDF: está vacío, o casi todas sus palabras salen en el mismo orden en el texto completo. */
function lostText(saved: string, full: string): boolean {
  const a = plain(saved), b = plain(full)
  if (NO_TEXT.includes(b) || a === b) return false
  // Un texto más corto solo sirve si viene completo (las capturas lo cortan con puntos)
  if (b.length <= a.length && !NO_TEXT.includes(a) && (/\.{2,}|…/.test(full) || words(full).length !== words(saved).length)) return false
  if (NO_TEXT.includes(a)) return true
  const from = words(saved), to = words(full)
  let found = 0, k = 0
  for (const w of from) { const i = to.findIndex((x, j) => j >= k && x.startsWith(w)); if (i >= 0) { found++; k = i + 1 } }
  return found / from.length > 0.6 && found > (from[0] === 'TRANSFERENCIA' ? 2 : 0)
}

/** Las capturas se solapan: junta las de una cuenta sin repetir y completa las fechas que falten. */
export function mergeFiles(files: ReadFile[]): ReadTx[] {
  const all: ReadTx[] = []
  for (const f of files) {
    const free = new Set(all.keys())
    const extra: ReadTx[] = []
    for (const t of f.transactions) {
      const i = [...free].find(k => match(t, all[k]) === 'same')
      if (i === undefined) { extra.push({ ...t }); continue }
      free.delete(i)
      const old = all[i]
      all[i] = { ...old, date: old.date ?? t.date, reference: old.reference ?? t.reference, description: cleanText(t.description).length > cleanText(old.description).length ? t.description : old.description }
    }
    all.push(...extra)
  }
  return all
}

/** Separa lo nuevo de lo que ya está. Cada movimiento guardado solo puede tapar a uno leído. */
export function findNew(read: ReadTx[], saved: SavedTx[], accountId: string): { fresh: (ReadTx & { doubt: boolean })[]; repeated: number; settled: { id: string; tx: ReadTx }[]; renamed: { saved: SavedTx; tx: ReadTx }[] } {
  const pool = saved.filter(s => s.account_id === accountId || s.account_id === null)
  const pending = new Set(read)
  let repeated = 0
  const renamed: { saved: SavedTx; tx: ReadTx }[] = []
  const sameMove = (t: ReadTx, s: SavedTx) => t.date === s.date && t.type === s.type && cents(t.amount) === cents(s.amount)
  const take = (t: ReadTx, i: number) => {
    const [s] = pool.splice(i, 1)
    pending.delete(t); repeated++
    if (sameMove(t, s) && lostText(s.description ?? '', t.description)) renamed.push({ saved: s, tx: t })
  }
  // Primero los de texto idéntico, para que uno sin nombre no se lleve el lugar de otro
  for (const t of read) {
    const i = pool.findIndex(s => sameMove(t, s) && plain(s.description ?? '') === plain(t.description))
    if (i >= 0) take(t, i)
  }
  // Después los que conservan parte del nombre, y al final los que no tienen ninguno
  for (const t of pending) {
    const i = pool.findIndex(s => sameMove(t, s) && !NO_TEXT.includes(plain(s.description ?? '')) && lostText(s.description ?? '', t.description))
    if (i >= 0) take(t, i)
  }
  for (const t of pending) {
    // Sin fecha ni referencia no hay certeza: se deja como duda más abajo
    const i = pool.findIndex(s => match(t, s) === 'same' && (t.date || (refOf(t) && refOf(s))))
    if (i >= 0) take(t, i)
  }
  // Compras en tránsito que el banco ya confirmó: se actualizan, no se agregan otra vez
  const settled: { id: string; tx: ReadTx }[] = []
  for (const t of pending) {
    if (!t.date || isPending(t)) continue
    const i = pool.findIndex(s => {
      if (!isPending(s) || s.type !== t.type || cents(s.amount) !== cents(t.amount) || !sameText(s.description ?? '', t.description)) return false
      const d = daysBetween(s.date, t.date!)
      return d >= -1 && d <= 7
    })
    if (i >= 0) { settled.push({ id: pool[i].id, tx: t }); pool.splice(i, 1); pending.delete(t); repeated++ }
  }
  const fresh = [...pending].map(t => {
    const i = pool.findIndex(s => { const m = match(t, s); return m === 'maybe' || (m === 'same' && !t.date) })
    if (i >= 0) pool.splice(i, 1)
    return { ...t, doubt: i >= 0 }
  })
  return { fresh, repeated, settled, renamed }
}

/** Movimientos que todo banco dominicano escribe igual. */
function bankCategory(text: string): string | null {
  if (/^(pago tarjeta|pago recibido via)/i.test(text)) return 'Pago de tarjeta'
  if (/^transferencia propia/i.test(text)) return 'Transferencia propia'
  if (/^(cobro imp|comisi[oó]n|cargo (balance|mensual)|imp\. 0|inter[eé]s retenido)/i.test(text)) return 'Cargos e impuestos del banco'
  return null
}

/** Nombre y categoría: primero lo que usaste antes con esa persona o comercio, luego tus reglas. */
export function classify(fresh: (ReadTx & { doubt: boolean })[], saved: SavedTx[], rules: Rule[]): NewTx[] {
  return fresh.map(t => {
    const text = cleanText(t.description) || 'Sin descripción'
    const key = plain(text)
    const before = key.length >= 14 && !NO_TEXT.includes(key) ? saved.filter(s => s.type === t.type && s.description && plain(s.description).length >= 14 && !NO_TEXT.includes(plain(s.description)) && sameText(s.description, text)) : []
    const only = (get: (s: SavedTx) => string | null) => { const v = [...new Set(before.map(get))]; return v.length === 1 ? v[0] : null }
    const [ruled] = applyRules([{ merchant: text, description: text, category: undefined as string | undefined }], rules)
    const guess = bankCategory(text) ?? (t.category && t.category !== 'Otros' ? t.category : 'Sin clasificar')
    return { ...t, merchant: only(s => s.merchant) || text, category: only(s => s.category) ?? ruled.category ?? guess, include: !t.doubt }
  }).sort((a, b) => (b.date ?? '9999').localeCompare(a.date ?? '9999'))
}

/** Qué guardar al recuperar un nombre: respeta el nombre y la categoría que ya pusiste tú. */
export function recovered({ saved, tx }: { saved: SavedTx; tx: ReadTx }, all: SavedTx[], rules: Rule[]): { description: string; merchant: string; category: string } {
  const [now] = classify([{ ...tx, category: undefined, doubt: false }], all.filter(s => s.id !== saved.id), rules)
  const own = saved.merchant && plain(saved.merchant) !== plain(saved.description ?? '') && !NO_TEXT.includes(plain(saved.merchant))
  return { description: savedDescription(tx), merchant: own ? saved.merchant! : now.merchant, category: saved.category === 'Sin clasificar' ? now.category : saved.category }
}

/** El texto completo lo da el servidor; el lector rápido pierde letras en algunos PDF. Van en el mismo orden por fecha y monto. */
export function fullTexts(read: ReadTx[], rows: { date: string; cents: number; text: string }[]): ReadTx[] {
  const free = [...rows]
  return read.map(t => {
    const i = free.findIndex(r => r.date === t.date && r.cents === signed(t))
    if (i < 0) return t
    const [{ text }] = free.splice(i, 1)
    if (!text || plain(text).length <= plain(t.description).length) return t
    const first = t.description.match(/^\d{1,6}\s+/)?.[0] ?? '', ref = t.description.match(/\d{9,}/)?.[0]
    return { ...t, description: `${first}${text}${ref && !text.includes(ref) ? ` ${ref}` : ''}` }
  })
}

/** Decide a qué cuenta pertenece cada archivo; las capturas sin número siguen a la que sí lo muestra. */
export function assignAccounts(files: ReadFile[], accounts: Account[]): (string | null)[] {
  const kindOf = (a: Account) => a.type === 'credit_card' ? 'card' : 'bank'
  const byNumber = files.map(f => {
    const found = f.statement.last4 ? accounts.filter(a => a.name.includes(f.statement.last4!)) : []
    return found.length === 1 ? found[0].id : null
  })
  const seen = [...new Set(byNumber.filter(Boolean))]
  return files.map((f, i) => {
    if (byNumber[i]) return byNumber[i]
    // Muestra un número que no es de ninguna cuenta: que lo decida el usuario
    if (f.statement.last4) return null
    const fits = (id: string | null) => { const a = accounts.find(x => x.id === id); return !!a && (!f.statement.kind || kindOf(a) === f.statement.kind) }
    const near = seen.filter(fits)
    if (near.length === 1) return near[0]
    const same = accounts.filter(a => a.type !== 'cash' && f.statement.kind && kindOf(a) === f.statement.kind)
    return same.length === 1 ? same[0].id : null
  })
}

/** Saldo que debe quedar, en centavos. Lo anterior a tu primer movimiento guardado no mueve el saldo de hoy. */
export function expectedBalance(account: Account, rows: NewTx[], saved: SavedTx[]): number {
  const first = saved.filter(s => s.account_id === account.id).reduce((m, s) => !m || s.date < m ? s.date : m, '')
  return cents(account.balance) + rows.filter(r => r.include && (r.date ?? '9999') >= first).reduce((s, r) => s + signed(r), 0)
}

/** Si la diferencia con el banco es justo uno o dos de los nuevos, el banco ya los tenía contados en el monto anterior. */
export function alreadyCounted(rows: NewTx[], diff: number): NewTx[] {
  const list = rows.filter(r => r.include)
  const one = list.find(r => signed(r) === -diff)
  if (one) return [one]
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (signed(list[i]) + signed(list[j]) === -diff) return [list[i], list[j]]
  return []
}

/** Texto que se guarda: con su referencia, o marcado si sigue en tránsito. */
export function savedDescription(t: ReadTx): string {
  if (isPending(t)) return `${t.description} (en tránsito)`
  return t.reference && !t.description.includes(t.reference) ? `${t.description} ${t.reference}` : t.description
}
