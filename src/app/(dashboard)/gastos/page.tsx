'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { ALL_CATEGORIES, EXPENSE_CATEGORIES, isInternal } from '@/lib/categories'
import EditButton from '@/components/EditButton'
import { transactionFields } from '@/lib/fields'
import { localDate } from '@/lib/dates'
import { Plus, TrendingDown, Upload } from 'lucide-react'

const CATEGORIES = EXPENSE_CATEGORIES
const INPUT = 'bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500'

type Expense = { id: string; merchant: string; amount: number; category: string; date: string; payment_method: string }

export default function GastosPage() {
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('Comida')
  const [method, setMethod] = useState('cash')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([])
  const [supabase] = useState(createClient)

  useEffect(() => {
    supabase.from('accounts').select('id,name').order('created_at').then(({ data }) => { if (data) setAccounts(data) })
    supabase.from('transactions').select('*')
      .eq('type', 'expense')
      .gte('date', `${localDate().slice(0, 7)}-01`)
      .order('date', { ascending: false })
      .then(({ data }) => { if (data) setExpenses(data.filter(t => !isInternal(t.category))) })
  }, [supabase])

  const total = expenses.reduce((s, e) => s + Number(e.amount), 0)

  async function addExpense(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true); setError('')
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('transactions').insert({
      user_id: user?.id, type: 'expense', merchant: desc, description: desc,
      amount: parseFloat(amount), category, date: localDate(), payment_method: method, source: 'manual',
    }).select().single()
    setSaving(false)
    if (error) { setError('No se pudo guardar el gasto. Intenta otra vez.'); return }
    setExpenses(prev => [data, ...prev])
    setDesc(''); setAmount('')
  }

  return (
    <div className="space-y-6">
      <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <TrendingDown size={24} className="text-red-400 flex-shrink-0" />
          <div>
            <p className="text-slate-400 text-sm">Total gastos del mes</p>
            <p className="text-white text-2xl font-bold">RD$ {total.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</p>
          </div>
        </div>
        <Link href="/importar" className="flex items-center gap-2 bg-white/10 hover:bg-white/15 text-white px-4 py-2 rounded-xl text-sm transition-colors">
          <Upload size={14} /> Importar estado
        </Link>
      </div>

      <form onSubmit={addExpense} className="bg-white/5 border border-white/5 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <input aria-label="En qué gastaste" value={desc} onChange={e => setDesc(e.target.value)} required placeholder="Colmado, pasaje..." className={INPUT} />
        <input aria-label="Monto en RD$" type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required placeholder="Monto RD$" className={INPUT} />
        <select aria-label="Categoría" value={category} onChange={e => setCategory(e.target.value)} className={INPUT}>
          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Método de pago" value={method} onChange={e => setMethod(e.target.value)} className={INPUT}>
          <option value="cash">Efectivo</option>
          <option value="card">Tarjeta</option>
          <option value="transfer">Transferencia</option>
        </select>
        <button disabled={saving} className="flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl py-2.5 text-sm font-medium transition-colors">
          <Plus size={16} /> {saving ? 'Guardando...' : 'Anotar gasto'}
        </button>
        {error && <p role="alert" className="text-red-400 text-sm sm:col-span-2 lg:col-span-5">{error}</p>}
      </form>

      <div className="bg-white/5 border border-white/5 rounded-2xl overflow-hidden divide-y divide-white/5">
        {expenses.length === 0 ? (
          <p className="p-8 text-center text-slate-500 text-sm">No hay gastos este mes.</p>
        ) : expenses.map(e => (
          <div key={e.id} className="flex items-center justify-between gap-3 p-4 hover:bg-white/5">
            <div className="min-w-0">
              <p className="text-white text-sm font-medium truncate">{e.merchant}</p>
              <p className="text-slate-500 text-xs">{e.date} · {e.category} · {e.payment_method}</p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-red-400 font-semibold text-sm flex-shrink-0">-RD$ {Number(e.amount).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
              <EditButton table="transactions" record={e} fields={transactionFields(accounts)} categories={ALL_CATEGORIES} title="Editar movimiento"
                onSaved={r => setExpenses(prev => r.type === 'expense' && !isInternal(r.category) ? prev.map(x => x.id === r.id ? r : x) : prev.filter(x => x.id !== r.id))} onDeleted={id => setExpenses(prev => prev.filter(x => x.id !== id))} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
