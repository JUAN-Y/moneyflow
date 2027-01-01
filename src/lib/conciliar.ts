// Lee el PDF de movimientos de Banreservas (cuenta o tarjeta) y lo compara con lo guardado, por fecha y monto.
export type BankRow = { date: string; cents: number; text: string; balance: number | null; file?: number; row?: number; part?: number }
export type Statement = { kind: 'card' | 'bank'; rows: BankRow[] }
export type AppRow = { id?: string; date: string; cents: number; text: string }

const num = (s: string) => Math.round(parseFloat(s.replace(/,/g, '')) * 100)
const unescape = (s: string) => s.replace(/\\([nrt()\\])/g, (_, c) => (c === 'n' || c === 'r' || c === 't' ? ' ' : c))

// Los PDF de Banreservas declaran una ventana zlib más chica que la que usan: se descomprime sin la
// cabecera (deflate-raw). Con pako o con «deflate» se pierden páginas enteras.
async function inflate(body: string): Promise<string> {
  const zipped = (body.charCodeAt(0) & 15) === 8 && (body.charCodeAt(0) * 256 + body.charCodeAt(1)) % 31 === 0
  if (!zipped) return body
  const bytes = Uint8Array.from(body.slice(2, -4), c => c.charCodeAt(0))
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  let out = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      out += binary(value)
    }
  } catch { /* bytes de sobra al final, o un bloque sin comprimir */ }
  return out || body
}

function binary(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return s
}

export async function pdfText(bytes: Uint8Array): Promise<string> {
  const out: string[] = []
  for (const s of binary(bytes).matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const body = await inflate(s[1])
    if (!/\bBT\b/.test(body)) continue // imágenes y tipografías
    for (const t of body.matchAll(/\(((?:\\[\s\S]|[^\\)])*)\)\s*Tj|\[((?:\((?:\\[\s\S]|[^\\)])*\)|[^\]])*)\]\s*TJ|<([0-9a-fA-F]{4,})>\s*Tj/g)) {
      if (t[1] !== undefined) out.push(unescape(t[1]))
      else if (t[2] !== undefined) out.push([...t[2].matchAll(/\(((?:\\[\s\S]|[^\\)])*)\)/g)].map(p => unescape(p[1])).join(''))
      else out.push((t[3].match(/../g) || []).map(h => String.fromCharCode(parseInt(h, 16))).join(''))
    }
  }
  return out.join(' ')
}

export function parseStatement(text: string): Statement | null {
  const kind = /Importe\s+DOP/i.test(text) ? 'card' : /Balance/i.test(text) ? 'bank' : null
  if (!kind) return null
  const parts = text.split(/(\b\d{2}\/\d{2}\/\d{4}\b)/)
  const rows: BankRow[] = []
  for (let i = 1; i < parts.length; i += 2) {
    const m = parts[i + 1].trim().match(/^([\s\S]*?)(?:^|\s)(-?[\d,]*\d\.\d{2})\s+(-?[\d,]*\d\.\d{2})(?=\s|$)/)
    if (!m) continue
    const [d, mo, y] = parts[i].split('/')
    let desc = m[1].replace(/\s+/g, ' ').trim()
    if (kind === 'card') desc = desc.replace(/^\d+\s*/, '')
    const cents = num(m[2])
    if (cents) rows.push({ date: `${y}-${mo}-${d}`, cents, text: desc, balance: kind === 'bank' ? num(m[3]) : null })
  }
  return rows.length ? { kind, rows } : null
}

export type Result = { matched: { bank: BankRow; app: AppRow }[]; missing: BankRow[]; extra: AppRow[]; before: number }

/** Cada línea del banco tapa a un solo movimiento. Solo «sobra» lo que cae dentro de las fechas de algún PDF. */
export function compare(statements: Statement[], app: AppRow[]): Result {
  // La misma línea puede venir en el estado mensual y en el PDF de movimientos: se cuenta una sola vez
  const first = app.reduce((min, a) => (!min || a.date < min ? a.date : min), '')
  const times = new Map<string, number>()
  let before = 0
  const bank: BankRow[] = []
  statements.forEach((s, file) => {
    const here = new Map<string, number>()
    s.rows.forEach((r, row) => {
      const key = `${r.date}:${r.cents}`, source = `${file}:${r.part ?? 0}:${key}`
      const n = (here.get(source) ?? 0) + 1
      here.set(source, n)
      if (n <= (times.get(key) ?? 0)) return
      times.set(key, n)
      // Lo anterior al primer movimiento de la app no se concilia
      if (first && r.date < first) { before++; return }
      bank.push({ ...r, file, row })
    })
  })
  const ranges = statements.map(s => { const d = s.rows.map(r => r.date).sort(); return [d[0], d[d.length - 1]] })
  const day = (d: string) => Date.parse(d) / 864e5
  const used = new Set<AppRow>(), found = new Map<BankRow, AppRow>()
  for (const tolerance of [0, 1, 3]) for (const b of bank) {
    if (found.has(b)) continue
    const a = app.find(x => !used.has(x) && x.cents === b.cents && Math.abs(day(x.date) - day(b.date)) <= tolerance)
    if (a) { used.add(a); found.set(b, a) }
  }
  return {
    before,
    matched: bank.filter(b => found.has(b)).map(b => ({ bank: b, app: found.get(b)! })),
    missing: bank.filter(b => !found.has(b)),
    extra: app.filter(a => !used.has(a) && ranges.some(([from, to]) => a.date >= from && a.date <= to)),
  }
}
