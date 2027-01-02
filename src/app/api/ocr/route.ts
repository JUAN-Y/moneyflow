import { NextRequest, NextResponse } from 'next/server'
import zlib from 'zlib'
import { isCardLine } from '@/lib/accounts'
import { GEMINI_FALLBACKS } from '@/lib/gemini'

export const maxDuration = 60

// ─── PDF Text Extractor (with FlateDecode/zlib support) ──────────────────────
function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString('latin1')
  const allChunks: string[] = []

  // Try to decompress FlateDecode streams
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  let sm
  while ((sm = streamRegex.exec(raw)) !== null) {
    const streamData = sm[1]
    const streamBuf = Buffer.from(streamData, 'latin1')
    try {
      const decompressed = inflate(streamBuf).toString('latin1')
      allChunks.push(extractTextFromDecompressedStream(decompressed))
    } catch {
      // Not compressed — try raw
      allChunks.push(extractTextFromDecompressedStream(streamData))
    }
  }

  return allChunks.filter(Boolean).join('\n')
}

// Algunos PDF de banco traen la cabecera o el final mal: se aprovecha todo lo que se pueda leer
function inflate(data: Buffer): Buffer {
  const options = { finishFlush: zlib.constants.Z_SYNC_FLUSH }
  try { return zlib.inflateSync(data, options) } catch { return zlib.inflateRawSync(data.subarray(2), options) }
}

function extractTextFromDecompressedStream(text: string): string {
  const chunks: string[] = []

  // Format 1: (string)Tj / TJ
  const btEtRegex = /BT([\s\S]*?)ET/g
  let m
  while ((m = btEtRegex.exec(text)) !== null) {
    const block = m[1]
    const strRegex = /\(([^)]*)\)\s*T[jJ]/g
    let s
    while ((s = strRegex.exec(block)) !== null) {
      const d = s[1].replace(/\\n/g, '\n').replace(/\\\\/g, '\\').replace(/\\\(/g, '(').replace(/\\\)/g, ')')
      if (d.trim()) chunks.push(d)
    }
    const hexRegex = /<([0-9a-fA-F]{4,})>\s*T[jJ]/g
    while ((s = hexRegex.exec(block)) !== null) {
      const hex = s[1]
      let decoded = ''
      for (let i = 0; i + 1 < hex.length; i += 2) {
        const code = parseInt(hex.substring(i, i + 2), 16)
        if (code > 31) decoded += String.fromCharCode(code)
      }
      if (decoded.trim()) chunks.push(decoded)
    }
    const arrayRegex = /\[([^\]]*)\]\s*TJ/g
    while ((s = arrayRegex.exec(block)) !== null) {
      const parts: string[] = []
      const pReg = /\(([^)]*)\)/g
      let p
      while ((p = pReg.exec(s[1])) !== null) {
        const d = p[1].replace(/\\n/g, '\n').replace(/\\\\/g, '\\').replace(/\\\(/g, '(').replace(/\\\)/g, ')')
        if (d.trim()) parts.push(d)
      }
      if (parts.length) chunks.push(parts.join(''))
    }
  }

  return chunks.join(' ')
}

// ─── Transaction Parser ───────────────────────────────────────────────────────
type Tx = {
  date: string; amount: number; type: string
  merchant: string; description: string
  payment_method: string; category: string
}

const INCOME_KEYWORDS = [
  'nomina','nómina','salario','deposito','depósito','transferencia de','transferencia recibida',
  'credito','crédito','pago recibido','abono','ingreso','devolucion','devolución',
  'reembolso','interes','interés','dividendo','cr transferencia','cr a cta',
  'desembolso','avance','pago int'
]

function guessCategory(desc: string): string {
  const d = desc.toLowerCase()
  if (/uber\s*\*?\s*eats|bravo|supermercado|colmado|food|burger|pizza|pollo|restaurant|comida|cafe|cafeter/.test(d)) return 'Comida'
  if (/uber|taxi|metro|gasolina|gasolinera|combustible|shell|texaco|parking/.test(d)) return 'Transporte'
  if (/farmacia|medico|médico|hospital|clinica|clínica|salud|doctor/.test(d)) return 'Salud'
  if (/netflix|spotify|cine|juego|entretenimiento|disney|hbo/.test(d)) return 'Entretenimiento'
  if (/ropa|tienda|boutique|moda|zapato/.test(d)) return 'Ropa'
  if (/escuela|colegio|universidad|educacion|educación/.test(d)) return 'Educación'
  if (/claro|altice|internet|electricidad|luz|edeeste|edenorte|caasd|agua|seguro|alquiler/.test(d)) return 'Servicios'
  if (/nomina|nómina|salario|sueldo/.test(d)) return 'Salario'
  return 'Otros'
}

function parseTxSegment(dateStr: string, segment: string): Tx | null {
  // segment: "DESCRIPTION -AMOUNT BALANCE" or "DESCRIPTION AMOUNT BALANCE"
  // The last one or two numbers are balance/amount, we want the FIRST signed amount
  const s = segment.replace(/\s+/g, ' ').trim()
  // Match: description then signed amount (with optional balance after)
  // e.g. "COBRO IMP DGII 0.15%_TRANS TUB -1.80 44,975.57"
  // e.g. "TRANSFERENCIA DE JEAN CARLOS GOMEZ PAULINO 12,500.00 0.00"
  // Si el PDF no trae descripción, el primer número sigue siendo el monto (no el balance)
  const m = s.match(/^(?:(.*?)\s+)??(-?[\d,]+\.\d{2})(?:\s+-?[\d,]+\.\d{2})*$/)
  if (!m) return null

  const rawDesc = m[1]?.trim() || 'Sin descripción'
  // Skip pure header tokens
  if (/^(fecha|balance|saldo|debito|credito|referencia)$/i.test(rawDesc)) return null
  if (rawDesc.length < 2) return null

  const amountNum = parseFloat(m[2].replace(/,/g, ''))
  if (isNaN(amountNum) || amountNum === 0) return null

  const isNegative = amountNum < 0
  const amount = Math.abs(amountNum)

  // Income detection: positive amount + income keywords
  let isIncome: boolean
  if (isNegative) {
    isIncome = false
  } else {
    const dl = rawDesc.toLowerCase()
    isIncome = INCOME_KEYWORDS.some(k => dl.includes(k)) ||
      /^(transferencia de |cr |desembolso|avance credimas|pago int|interes)/i.test(rawDesc)
    if (!isIncome) isIncome = true // positive default = income
  }

  // Parse date parts from "DD/MM/YYYY"
  const dp = dateStr.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/)
  if (!dp) return null
  const year = dp[3].length === 2 ? `20${dp[3]}` : dp[3]
  const date = `${year}-${dp[2].padStart(2, '0')}-${dp[1].padStart(2, '0')}`

  const dl = rawDesc.toLowerCase()
  let paymentMethod = 'card'
  if (/retiro atm|retiro tuefectivo/.test(dl)) paymentMethod = 'cash'
  else if (/transferencia|pago tarjeta|cargo balance|cargo mensual/.test(dl)) paymentMethod = 'transfer'

  return {
    date, amount,
    type: isIncome ? 'income' : 'expense',
    merchant: rawDesc.substring(0, 60),
    description: rawDesc,
    payment_method: paymentMethod,
    category: guessCategory(rawDesc),
  }
}

function parseTransactionsFromText(rawText: string): Tx[] {
  const transactions: Tx[] = []

  // The PDF streams are long continuous strings. Split by date pattern to get segments.
  // Each segment: "DD/MM/YYYY REST_OF_TRANSACTION"
  const datePattern = /\b(\d{2}[\/\-]\d{2}[\/\-]\d{2,4})\b/g

  // Find all date positions
  const matches: { date: string; index: number }[] = []
  let m
  while ((m = datePattern.exec(rawText)) !== null) {
    matches.push({ date: m[1], index: m.index })
  }

  for (let i = 0; i < matches.length; i++) {
    const { date, index } = matches[i]
    const nextIndex = i + 1 < matches.length ? matches[i + 1].index : rawText.length
    // Segment is everything between this date and the next date (minus the date itself)
    const segment = rawText.slice(index + date.length, nextIndex).trim()
    if (!segment) continue
    const tx = parseTxSegment(date, segment)
    if (tx) transactions.push(tx)
  }

  // If no matches, try the sliding-window approach on tokens
  if (transactions.length === 0) {
    transactions.push(...parseTokenBased(rawText))
  }

  return fixCardSigns(transactions)
}

// En un estado de tarjeta las compras vienen en positivo y los pagos en negativo:
// al revés que en una cuenta. Se reconoce porque trae "PAGO RECIBIDO" en negativo.
function fixCardSigns(txs: Tx[]): Tx[] {
  const isCard = txs.some(t => /pago recibido/i.test(t.description) && t.type === 'expense')
  if (!isCard) return txs
  return txs.map(t => ({ ...t, type: t.type === 'income' ? 'expense' : 'income' }))
}

function parseTokenBased(rawText: string): Tx[] {
  const transactions: Tx[] = []
  // For PDFs where text is fragmented across chunks
  // Look for date tokens followed by description and amount tokens
  const dateReg = /\b(\d{2})[\/\-](\d{2})[\/\-](\d{2,4})\b/g
  const amountReg = /\b(-?[\d,]+\.\d{2})\b/

  const tokens = rawText.split(/\s+/)
  let i = 0
  while (i < tokens.length) {
    const dm = tokens[i].match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{2,4})$/)
    if (dm) {
      const descParts: string[] = []
      let amount = 0
      let isNegative = false
      let j = i + 1
      while (j < tokens.length && j < i + 10) {
        const am = tokens[j].match(/^(-?[\d,]+\.\d{2})$/)
        if (am) {
          amount = Math.abs(parseFloat(am[1].replace(/,/g, '')))
          isNegative = am[1].startsWith('-')
          break
        }
        if (tokens[j].match(/^\d{2}[\/\-]\d{2}[\/\-]\d{2,4}$/)) break
        descParts.push(tokens[j])
        j++
      }
      if (amount > 0 && descParts.length > 0) {
        const desc = descParts.join(' ')
        const year = dm[3].length === 2 ? `20${dm[3]}` : dm[3]
        const isIncome = !isNegative
        transactions.push({
          date: `${year}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`,
          amount,
          type: isIncome ? 'income' : 'expense',
          merchant: desc.substring(0, 60),
          description: desc,
          payment_method: 'card',
          category: guessCategory(desc),
        })
        i = j + 1
        continue
      }
    }
    i++
  }
  return transactions
  void dateReg; void amountReg
}

// ─── Lectura de fotos con Gemini ─────────────────────────────────────────────
type Statement = { last4: string | null; kind: 'card' | 'bank' | null; balance: number | null }
type ReadTx = { date: string | null; amount: number; type: 'income' | 'expense'; description: string; reference: string | null; payment_method: string; category: string; pending: boolean }

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: ['card', 'bank', 'unknown'] },
    account_number: { type: 'STRING', nullable: true },
    balance: { type: 'NUMBER', nullable: true },
    transactions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING', nullable: true },
          description: { type: 'STRING' },
          reference: { type: 'STRING', nullable: true },
          pending: { type: 'BOOLEAN' },
          amount: { type: 'NUMBER' },
        },
        required: ['description', 'amount'],
      },
    },
  },
  required: ['kind', 'transactions'],
}

const PROMPT = `Esta imagen es una captura de la app o un estado de un banco dominicano. Copia lo que se ve; no inventes ni completes nada.
- kind: "card" si es una tarjeta de crédito, "bank" si es una cuenta de ahorro o corriente, "unknown" si no se sabe.
- account_number: el número de la cuenta o tarjeta que es dueña de la pantalla (aunque solo muestre los últimos dígitos). null si no aparece. No uses números que estén dentro de un movimiento, como "PAGO TARJETA 3106".
- balance: el balance disponible en pesos (DOP) que muestra la pantalla. null si no aparece. No es el monto de un movimiento.
- transactions: cada movimiento con su monto completo visible, una vez, en el orden en que sale. Incluye los repetidos si salen dos veces. Omite las filas cortadas cuyo monto no se lee.
  - date: AAAA-MM-DD. En listas agrupadas por día, es la fecha del encabezado que está ARRIBA del movimiento. Si está antes del primer encabezado visible, usa null.
  - description: el texto tal cual, con sus puntos suspensivos si está cortado.
  - reference: el número que sale debajo o al lado del movimiento, solo dígitos. null si no hay.
  - pending: true si dice "En tránsito", "Pendiente" o "Por confirmar"; si no, false.
  - amount: negativo si el dinero sale o es una compra; positivo si entra o es un pago recibido en la tarjeta.`

async function readWithGemini(base64Data: string, mediaType: string): Promise<{ statement: Statement; transactions: ReadTx[] }> {
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY
  if (!apiKey) throw new Error('Falta la clave GOOGLE_GENERATIVE_AI_API_KEY en Vercel para poder leer fotos.')

  const body = JSON.stringify({
    contents: [{ parts: [{ inline_data: { mime_type: mediaType, data: base64Data } }, { text: PROMPT }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA },
  })
  let res: Response | null = null
  let limited = false
  let detail = ''
  for (const model of GEMINI_FALLBACKS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body, signal: AbortSignal.timeout(18000),
      })
      if (r.ok) { res = r; break }
      const err = await r.json().catch(() => ({}))
      detail = err?.error?.message || `Gemini respondió ${r.status}`
      // Clave o imagen inválida: otro modelo no lo arregla
      if (![404, 429, 500, 502, 503, 504].includes(r.status)) throw Object.assign(new Error(detail), { final: true })
      if (r.status !== 404) limited = true
    } catch (e) {
      if ((e as { final?: boolean }).final) throw e
      limited = true
    }
  }
  if (!res) throw Object.assign(new Error(limited ? 'La IA de Google está muy ocupada ahora mismo.' : detail), { quota: limited })
  const data = await res.json()
  const parts: { text?: string; thought?: boolean }[] = data?.candidates?.[0]?.content?.parts ?? []
  const text = parts.filter(p => !p.thought).map(p => p.text ?? '').join('')
  let read
  try { read = JSON.parse(text) } catch { throw new Error('No se pudo leer la foto. Prueba con una captura más clara.') }

  const digits = String(read.account_number ?? '').replace(/\D/g, '')
  const transactions: ReadTx[] = (Array.isArray(read.transactions) ? read.transactions : [])
    .filter((t: { amount?: unknown }) => Number.isFinite(Number(t.amount)) && Number(t.amount) !== 0)
    .map((t: { date?: string; description?: string; reference?: string; pending?: boolean; amount: number }) => {
      const description = String(t.description ?? '').trim() || 'Sin descripción'
      return {
        date: /^\d{4}-\d{2}-\d{2}$/.test(t.date ?? '') ? t.date! : null,
        description,
        reference: String(t.reference ?? '').replace(/\D/g, '').replace(/^0+$/, '') || null,
        pending: t.pending === true || /^\D*0+$/.test(String(t.reference ?? '').trim()),
        amount: Math.abs(Math.round(Number(t.amount) * 100) / 100),
        type: Number(t.amount) < 0 ? 'expense' : 'income',
        payment_method: read.kind === 'card' ? 'card' : 'transfer',
        category: guessCategory(description),
      }
    })
  return {
    statement: {
      last4: digits.length >= 4 ? digits.slice(-4) : null,
      kind: read.kind === 'card' || read.kind === 'bank' ? read.kind : null,
      balance: typeof read.balance === 'number' ? read.balance : null,
    },
    transactions,
  }
}

// ─── Main Handler ─────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData()
    const file = formData.get('file') as File
    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })

    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)

    let mediaType = file.type || ''
    if (!mediaType) {
      const name = file.name.toLowerCase()
      if (name.endsWith('.pdf')) mediaType = 'application/pdf'
      else if (name.endsWith('.png')) mediaType = 'image/png'
      else if (name.endsWith('.jpg') || name.endsWith('.jpeg')) mediaType = 'image/jpeg'
      else if (name.endsWith('.webp')) mediaType = 'image/webp'
    }

    if (mediaType === 'application/pdf') {
      // Step 1: Extract text (with FlateDecode support)
      const pdfText = extractTextFromPdfBuffer(buffer)
      const hasText = pdfText.trim().length > 30

      if (hasText) {
        // Step 2: Parse with regex (no API needed)
        const transactions = parseTransactionsFromText(pdfText)
        if (transactions.length > 0) {
          // En la tarjeta cada línea empieza con su referencia; en la cuenta, no
          const cardLines = transactions.filter(t => isCardLine(t.description)).length
          const statement: Statement = { last4: null, kind: cardLines > transactions.length / 2 ? 'card' : 'bank', balance: null }
          return NextResponse.json({ statement, transactions, source: 'regex' })
        }
        // Text found but no transactions matched — return diagnostic
        return NextResponse.json({
          transactions: [],
          source: 'regex',
          warning: `Texto extraído (${pdfText.length} chars) pero sin transacciones reconocidas. Formato no soportado.`,
          textSample: pdfText.substring(0, 500)
        })
      } else {
        // Scanned PDF — try Gemini vision
        try {
          const read = await readWithGemini(buffer.toString('base64'), 'application/pdf')
          return NextResponse.json({ ...read, source: 'gemini-vision' })
        } catch (err: unknown) {
          const e = err as Error & { quota?: boolean }
          if (e.quota) return NextResponse.json({ error: e.message, quota: true }, { status: 429 })
          return NextResponse.json({ error: e.message || 'Error procesando PDF escaneado' }, { status: 500 })
        }
      }
    } else {
      // Image — Gemini vision
      try {
        const read = await readWithGemini(buffer.toString('base64'), mediaType)
        return NextResponse.json({ ...read, source: 'gemini-vision' })
      } catch (err: unknown) {
        const e = err as Error & { quota?: boolean }
        if (e.quota) return NextResponse.json({ error: e.message, quota: true }, { status: 429 })
        return NextResponse.json({ error: e.message || 'Error procesando imagen' }, { status: 500 })
      }
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
