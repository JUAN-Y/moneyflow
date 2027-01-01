import type { SupabaseClient } from '@supabase/supabase-js'

type Tx = { id: string; date: string; amount: number; type: string; category: string; merchant: string | null }
export type Loan = { name: string; lent: number; paid: number; owed: number; rows: Tx[] }
const PAGE = 1000
export const cents = (n: number) => Math.round(Number(n) * 100)
export const money = (c: number) => `RD$ ${(c / 100).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const isLoan = (c: string) => /^prestamo\b/.test((c || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())

/** Cada categoría que empieza por «Préstamo»: lo que salió (se prestó) menos lo que entró (abonos), de todos los meses. En centavos. */
export async function loadLoans(supabase: SupabaseClient): Promise<Loan[] | null> {
  const map = new Map<string, Tx[]>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('transactions').select('id,date,amount,type,category,merchant').order('date', { ascending: false }).order('id').range(from, from + PAGE - 1)
    if (error || !data) return null
    for (const t of data as Tx[]) if (isLoan(t.category)) map.set(t.category, [...(map.get(t.category) ?? []), t])
    if (data.length < PAGE) break
  }
  return [...map].map(([name, rows]) => {
    const sum = (income: boolean) => rows.reduce((s, t) => s + ((t.type === 'income') === income ? cents(t.amount) : 0), 0)
    const lent = sum(false), paid = sum(true)
    return { name, lent, paid, owed: lent - paid, rows }
  }).sort((a, b) => b.owed - a.owed)
}
/** Lo que te deben por préstamos, en pesos. Lo que se pagó de más no resta de lo que deben los otros. */
export const owedTotal = (loans: Loan[] | null) => (loans ?? []).reduce((s, l) => s + Math.max(0, l.owed), 0) / 100
