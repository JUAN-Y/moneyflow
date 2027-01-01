'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import CategorySelect from '@/components/CategorySelect'
import MovementsTable, { type Movement } from '@/components/MovementsTable'
import { isInternal } from '@/lib/categories'
import { localDate } from '@/lib/dates'
import { transactionFields } from '@/lib/fields'
import { useCategories } from '@/lib/useCategories'
import { ChevronDown, Plus, TrendingDown, TrendingUp, Upload } from 'lucide-react'

const PAGE = 1000
const INPUT = 'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500'
const cents = (t: { amount: number }) => Math.round(Number(t.amount) * 100)
const money = (c: number) => `RD$ ${(c / 100).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const monthLabel = (m: string) => { const s = new Date(`${m}-15T12:00:00`).toLocaleDateString('es-DO', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1) }

/** Ingresos o gastos resumidos por categoría; cada grupo abre su desglose. */
export default function CategoryReport({ type }: { type: 'income' | 'expense' }) {
  const income = type === 'income'
  const [items, setItems] = useState<Movement[]>([])
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [month, setMonth] = useState(() => localDate().slice(0, 7))
  const [open, setOpen] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const blank = { merchant: '', amount: '', category: income ? 'Clientes' : 'Comida', date: localDate(), payment_method: income ? 'transfer' : 'cash', account_id: '' }
  const [form, setForm] = useState(blank)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [supabase] = useState(createClient)
  const { categories, createCategory } = useCategories(items.map(t => t.category))

  const load = useCallback(async () => {
    const acc = await supabase.from('accounts').select('id,name').order('created_at')
    const all: Movement[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('transactions').select('*').eq('type', type)
        .order('date', { ascending: false }).order('created_at').order('id').range(from, from + PAGE - 1)
      if (error || !data) { setStatus('error'); return }
      all.push(...data)
      if (data.length < PAGE) break
    }
    setAccounts(acc.data ?? []); setItems(all.filter(t => !isInternal(t.category))); setStatus('ready')
  }, [supabase, type])

  useEffect(() => { load() }, [load])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true); setError('')
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('transactions').insert({
      ...form, user_id: user?.id, type, description: form.merchant, amount: parseFloat(form.amount), account_id: form.account_id || null, source: 'manual',
    })
    setSaving(false)
    if (error) { setError('No se pudo guardar. Intenta otra vez.'); return }
    if (month) setMonth(form.date.slice(0, 7))
    setForm({ ...blank, category: form.category, account_id: form.account_id }); setAdding(false); load()
  }

  if (status === 'error') return <p role="alert" className="text-red-400 text-sm">No se pudieron cargar los movimientos. Recarga la página.</p>

  const months = [...new Set([localDate().slice(0, 7), ...items.map(t => t.date.slice(0, 7))])].sort().reverse()
  const shown = month ? items.filter(t => t.date.startsWith(month)) : items
  const total = shown.reduce((s, t) => s + cents(t), 0)
  const map = new Map<string, Movement[]>()
  if (income && status === 'ready') [...['Clientes', 'Salario', 'Freelance'].filter(c => categories.includes(c)), ...items.map(t => t.category)].forEach(c => map.set(c, []))
  shown.forEach(t => map.set(t.category, [...(map.get(t.category) ?? []), t]))
  const groups = [...map].map(([name, rows]) => ({ name, rows, sum: rows.reduce((s, t) => s + cents(t), 0) })).sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name, 'es'))
  const Icon = income ? TrendingUp : TrendingDown

  return (
    <div className="space-y-6">
      <div className={`${income ? 'bg-emerald-500/10 border-emerald-500/20' : 'bg-red-500/10 border-red-500/20'} border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-4">
          <Icon size={24} className={`${income ? 'text-emerald-400' : 'text-red-400'} flex-shrink-0`} />
          <div>
            <p className="text-slate-400 text-sm">Total {income ? 'ingresos' : 'gastos'} · {month ? monthLabel(month) : 'Todos los meses'}</p>
            <p className="text-white text-2xl font-bold">{money(total)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Mes" value={month} onChange={e => setMonth(e.target.value)} className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500">
            {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
            <option value="">Todos los meses</option>
          </select>
          <Link href="/importar" className="flex items-center gap-2 bg-white/10 hover:bg-white/15 text-white px-3 py-2 rounded-xl text-sm"><Upload size={14} /> Importar</Link>
          <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white px-3 py-2 rounded-xl text-sm"><Plus size={14} /> Agregar</button>
        </div>
      </div>

      {adding && (
        <form onSubmit={add} className="bg-white/5 border border-white/5 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <input autoFocus aria-label="Persona o comercio" value={form.merchant} onChange={e => setForm({ ...form, merchant: e.target.value })} required placeholder={income ? 'Quién te pagó' : 'Colmado, pasaje...'} className={INPUT} />
          <input aria-label="Monto en RD$" type="number" inputMode="decimal" min="0.01" step="0.01" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} required placeholder="Monto RD$" className={INPUT} />
          <CategorySelect label="Categoría" value={form.category} categories={categories} onCreate={createCategory} onChange={category => setForm({ ...form, category })} className={INPUT} />
          <input aria-label="Fecha" type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} required className={INPUT} />
          <select aria-label="Método" value={form.payment_method} onChange={e => setForm({ ...form, payment_method: e.target.value })} className={INPUT}>
            <option value="cash">Efectivo</option><option value="transfer">Transferencia</option><option value="card">Tarjeta</option>
          </select>
          <select aria-label="Cuenta" value={form.account_id} onChange={e => setForm({ ...form, account_id: e.target.value })} className={INPUT}>
            <option value="">Sin cuenta</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          {error && <p role="alert" className="text-red-400 text-sm sm:col-span-2 lg:col-span-3">{error}</p>}
          <button disabled={saving} className="sm:col-span-2 lg:col-span-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl py-2.5 text-sm font-medium">{saving ? 'Guardando...' : 'Guardar'}</button>
        </form>
      )}

      {status === 'loading' ? <p className="text-slate-500 text-sm">Cargando...</p> : groups.length === 0 ? (
        <p className="bg-white/5 border border-white/5 rounded-2xl p-8 text-center text-slate-500 text-sm">No hay {income ? 'ingresos' : 'gastos'} en este período.</p>
      ) : (
        <ul className="space-y-2">
          {groups.map(g => {
            const isOpen = open.includes(g.name)
            const pct = total ? g.sum / total * 100 : 0
            return (
              <li key={g.name} className="bg-white/5 border border-white/5 rounded-2xl">
                <button type="button" disabled={!g.rows.length} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? open.filter(o => o !== g.name) : [...open, g.name])} className="w-full text-left p-4 rounded-2xl hover:bg-white/5 disabled:opacity-50">
                  <span className="flex items-center gap-3">
                    <span className="flex-1 min-w-0">
                      <span className={`block font-medium truncate ${g.name === 'Sin clasificar' ? 'text-yellow-400' : 'text-white'}`}>{g.name}</span>
                      <span className="block text-slate-500 text-xs">{g.rows.length ? `${g.rows.length} movimiento${g.rows.length === 1 ? '' : 's'} · ${pct < 1 ? 'menos de 1' : Math.round(pct)}%` : month ? 'Sin movimientos este mes' : 'Sin movimientos'}</span>
                    </span>
                    <span className={`font-semibold flex-shrink-0 ${income ? 'text-emerald-400' : 'text-red-400'}`}>{money(g.sum)}</span>
                    <ChevronDown size={18} className={`text-slate-500 flex-shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </span>
                  <span className="block w-full bg-white/10 rounded-full h-1.5 mt-3"><span className={`block h-1.5 rounded-full ${income ? 'bg-emerald-500' : 'bg-red-500'}`} style={{ width: `${pct}%` }} /></span>
                </button>
                {isOpen && g.rows.length > 0 && (
                  <div className="p-3 pt-0">
                    <MovementsTable simple items={g.rows} accounts={accounts} fields={transactionFields(accounts)} categories={categories} onCreateCategory={createCategory} fileName={g.name} onChanged={load} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-slate-500 text-xs">Las transferencias entre tus cuentas y los pagos de tarjeta no se cuentan aquí.</p>
    </div>
  )
}
