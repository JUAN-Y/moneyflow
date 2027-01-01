'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import EditButton from '@/components/EditButton'
import { RECEIVABLE_FIELDS } from '@/lib/fields'
import { localDate } from '@/lib/dates'
import { LoanList, useLoans } from '@/components/Loans'
import { owedTotal } from '@/lib/loans'
import { Check, HandCoins, Plus } from 'lucide-react'

const INPUT = 'bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500'

type Receivable = { id: string; debtor_name: string; amount: number; due_date: string | null; notes: string | null; status: string }

const fmt = (n: number) => `RD$ ${n.toLocaleString('es-DO', { minimumFractionDigits: 2 })}`

function reminder(due: string | null): { text: string; className: string } {
  if (!due) return { text: 'Sin fecha', className: 'text-slate-500' }
  const days = Math.round((Date.parse(due) - Date.parse(localDate())) / 86400000)
  if (days < 0) return { text: `Vencido hace ${-days} día${days === -1 ? '' : 's'}`, className: 'text-red-400' }
  if (days === 0) return { text: 'Cobrar hoy', className: 'text-yellow-400' }
  if (days <= 7) return { text: `Cobrar en ${days} día${days === 1 ? '' : 's'}`, className: 'text-yellow-400' }
  return { text: `Para el ${due}`, className: 'text-slate-500' }
}

export default function PorCobrarPage() {
  const [items, setItems] = useState<Receivable[]>([])
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [due, setDue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [supabase] = useState(createClient)

  useEffect(() => {
    supabase.from('receivables').select('*').eq('status', 'pending').order('due_date', { nullsFirst: false })
      .then(({ data }) => { if (data) setItems(data) })
  }, [supabase])

  const loans = useLoans(supabase)
  const total = items.reduce((s, i) => s + Number(i.amount), 0) + owedTotal(loans)

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true); setError('')
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('receivables').insert({
      user_id: user?.id, debtor_name: name, amount: parseFloat(amount), due_date: due || null,
    }).select().single()
    setSaving(false)
    if (error) { setError('No se pudo guardar. Intenta otra vez.'); return }
    setItems(prev => [...prev, data].sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')))
    setName(''); setAmount(''); setDue('')
  }

  async function markPaid(id: string) {
    setError('')
    const { error } = await supabase.from('receivables').update({ status: 'paid' }).eq('id', id)
    if (error) { setError('No se pudo marcar como cobrado.'); return }
    setItems(prev => prev.filter(i => i.id !== id))
  }

  return (
    <div className="space-y-6">
      <div className="bg-blue-500/10 border border-blue-500/20 rounded-2xl p-5 flex items-center gap-4">
        <HandCoins size={24} className="text-blue-400 flex-shrink-0" />
        <div>
          <p className="text-slate-400 text-sm">Te deben en total</p>
          <p className="text-white text-2xl font-bold">{fmt(total)}</p>
        </div>
      </div>

      <LoanList loans={loans} />

      <form onSubmit={add} className="bg-white/5 border border-white/5 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input aria-label="Quién te debe" value={name} onChange={e => setName(e.target.value)} required placeholder="Quién te debe" className={INPUT} />
        <input aria-label="Monto en RD$" type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required placeholder="Monto RD$" className={INPUT} />
        <input aria-label="Fecha de cobro" type="date" value={due} onChange={e => setDue(e.target.value)} className={INPUT} />
        <button disabled={saving} className="flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl py-2.5 text-sm font-medium transition-colors">
          <Plus size={16} /> {saving ? 'Guardando...' : 'Agregar'}
        </button>
        {error && <p role="alert" className="text-red-400 text-sm sm:col-span-2 lg:col-span-4">{error}</p>}
      </form>

      <div className="bg-white/5 border border-white/5 rounded-2xl overflow-hidden divide-y divide-white/5">
        {items.length === 0 ? (
          <p className="p-8 text-center text-slate-500 text-sm">{loans?.length ? 'No hay otros cobros anotados.' : 'Nadie te debe por ahora.'}</p>
        ) : items.map(i => {
          const r = reminder(i.due_date)
          return (
            <div key={i.id} className="flex items-center gap-3 p-4">
              <div className="flex-1 min-w-0">
                <p className="text-white text-sm font-medium truncate">{i.debtor_name}</p>
                <p className={`text-xs ${r.className}`}>{r.text}</p>
              </div>
              <span className="text-blue-400 font-semibold text-sm">{fmt(Number(i.amount))}</span>
              <button onClick={() => markPaid(i.id)} className="flex items-center gap-1 bg-white/10 hover:bg-white/15 text-white px-3 py-2 rounded-lg text-xs transition-colors">
                <Check size={14} /> Cobrado
              </button>
              <EditButton table="receivables" record={i} fields={RECEIVABLE_FIELDS} title="Editar cobro"
                onSaved={r => setItems(prev => prev.map(x => x.id === r.id ? r : x))} onDeleted={id => setItems(prev => prev.filter(x => x.id !== id))} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
