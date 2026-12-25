'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import EditButton from '@/components/EditButton'
import { ALL_CATEGORIES } from '@/lib/categories'
import { transactionFields } from '@/lib/fields'
import { isCard, type AccountRow } from '@/lib/accounts'
import { ArrowLeft } from 'lucide-react'

type Tx = { id: string; merchant: string | null; description: string | null; amount: number; type: string; category: string; date: string; account_id: string | null }
type Day = { date: string; items: Tx[]; close: number }

const PAGE = 1000
const cents = (n: number) => Math.round(n * 100)
const signed = (t: Tx) => (t.type === 'income' ? 1 : -1) * cents(Number(t.amount))
const fmt = (c: number) => `${c < 0 ? '-' : ''}RD$ ${(Math.abs(c) / 100).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-DO', { day: 'numeric', month: 'long', year: 'numeric' })

export default function CuentaPage() {
  const { id } = useParams<{ id: string }>()
  const [accounts, setAccounts] = useState<AccountRow[]>([])
  const [items, setItems] = useState<Tx[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [supabase] = useState(createClient)

  const load = useCallback(async () => {
    const acc = await supabase.from('accounts').select('id,name,bank,balance,type').order('created_at')
    const all: Tx[] = []
    let failed = !!acc.error
    // Supabase entrega hasta 1000 filas por consulta: se piden todas para que la suma sea completa
    for (let from = 0; !failed; from += PAGE) {
      const { data, error } = await supabase.from('transactions').select('*').eq('account_id', id)
        .order('date').order('created_at').order('id').range(from, from + PAGE - 1)
      if (error || !data) { failed = true; break }
      all.push(...data)
      if (data.length < PAGE) break
    }
    if (failed) { setStatus('error'); return }
    setAccounts(acc.data ?? []); setItems(all); setStatus('ready')
  }, [id, supabase])

  useEffect(() => { load() }, [load])

  if (status === 'loading') return <p className="text-slate-500 text-sm">Cargando movimientos...</p>
  if (status === 'error') return <p role="alert" className="text-red-400 text-sm">No se pudieron cargar los movimientos. Recarga la página.</p>
  const account = accounts.find(a => a.id === id)
  if (!account) return <p className="text-slate-400 text-sm">Esta cuenta ya no existe. <Link href="/cuentas" className="text-emerald-400 hover:underline">Volver a Cuentas</Link></p>

  const total = cents(Number(account.balance))
  const inc = items.reduce((s, t) => s + (t.type === 'income' ? signed(t) : 0), 0)
  const out = items.reduce((s, t) => s - (t.type === 'income' ? 0 : signed(t)), 0)
  const opening = total - inc + out
  const days: Day[] = []
  let running = opening
  for (const t of items) {
    running += signed(t)
    const last = days[days.length - 1]
    if (last?.date === t.date) { last.items.push(t); last.close = running }
    else days.push({ date: t.date, items: [t], close: running })
  }
  const what = isCard(account) ? 'Disponible' : 'Saldo'
  const categories = [...new Set([...ALL_CATEGORIES, ...items.map(t => t.category)])]

  return (
    <div className="space-y-6">
      <Link href="/cuentas" className="inline-flex items-center gap-2 text-slate-400 hover:text-white text-sm"><ArrowLeft size={16} /> Cuentas</Link>

      <div className="bg-white/5 border border-white/5 rounded-2xl p-6">
        <p className="text-white font-medium">{account.name}</p>
        <p className="text-slate-500 text-xs mb-4">{account.bank} · {items.length} movimiento{items.length === 1 ? '' : 's'}</p>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-4"><dt className="text-slate-400">{what} inicial{items.length > 0 && `, antes del ${dayLabel(items[0].date)}`}</dt><dd className="text-white">{fmt(opening)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-slate-400">Más lo que entró</dt><dd className="text-emerald-400">{fmt(inc)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-slate-400">Menos lo que salió</dt><dd className="text-red-400">{fmt(out)}</dd></div>
          <div className="flex justify-between items-end gap-4 border-t border-white/10 pt-3"><dt className="text-white font-medium">{what} actual</dt><dd className="text-white text-2xl font-bold">{fmt(total)}</dd></div>
        </dl>
      </div>

      {items.length === 0 ? (
        <p className="bg-white/5 border border-white/5 rounded-2xl p-8 text-center text-slate-500 text-sm">Esta cuenta no tiene movimientos todavía.</p>
      ) : days.map(d => (
        <section key={d.date} className="bg-white/5 border border-white/5 rounded-2xl overflow-hidden">
          <div className="flex flex-wrap justify-between gap-x-4 px-4 py-3 bg-white/5 text-sm">
            <h2 className="text-white font-medium">{dayLabel(d.date)}</h2>
            <p className="text-slate-400">{what} al cierre: <span className="text-white font-semibold">{fmt(d.close)}</span></p>
          </div>
          <ul className="divide-y divide-white/5">
            {d.items.map(t => (
              <li key={t.id} className="flex items-center gap-2 pl-4 pr-2 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm truncate">{t.merchant || t.description}</p>
                  <p className="text-slate-500 text-xs">{t.category}</p>
                </div>
                <span className={`text-sm font-semibold flex-shrink-0 ${t.type === 'income' ? 'text-emerald-400' : 'text-red-400'}`}>{t.type === 'income' ? '+' : ''}{fmt(signed(t))}</span>
                <EditButton table="transactions" record={t} fields={transactionFields(accounts)} categories={categories} title="Editar movimiento" onSaved={load} onDeleted={load} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
