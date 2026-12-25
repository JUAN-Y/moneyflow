'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import EditButton from '@/components/EditButton'
import { DEBT_FIELDS } from '@/lib/fields'
import { Plus, AlertCircle, X } from 'lucide-react'

type Debt = { id: string; name: string; total_amount: number; remaining_amount: number; monthly_payment: number; due_date: string; type: string }

export default function DeudasPage() {
  const [debts, setDebts] = useState<Debt[]>([])
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [total, setTotal] = useState('')
  const [remaining, setRemaining] = useState('')
  const [monthly, setMonthly] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [type, setType] = useState('loan')
  const supabase = createClient()

  useEffect(() => {
    supabase.from('debts').select('*').order('created_at', { ascending: false })
      .then(({ data }) => { if (data) setDebts(data) })
  }, [])

  const totalDebt = debts.reduce((s, d) => s + Number(d.remaining_amount), 0)

  async function addDebt(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const { data: { user } } = await supabase.auth.getUser()
    const { data } = await supabase.from('debts').insert({
      user_id: user!.id,
      name,
      total_amount: parseFloat(total),
      remaining_amount: parseFloat(remaining || total),
      monthly_payment: parseFloat(monthly || '0'),
      due_date: dueDate || null,
      type,
    }).select().single()
    if (data) setDebts(prev => [data, ...prev])
    setName(''); setTotal(''); setRemaining(''); setMonthly(''); setDueDate(''); setShowForm(false); setSaving(false)
  }

  return (
    <div className="space-y-6">
      <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-5 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <AlertCircle size={24} className="text-red-400 flex-shrink-0" />
          <div>
            <p className="text-slate-400 text-sm">Total deudas pendientes</p>
            <p className="text-white text-2xl font-bold">RD$ {totalDebt.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</p>
          </div>
        </div>
        <button onClick={() => setShowForm(true)} className="flex items-center gap-2 bg-red-500 hover:bg-red-600 text-white px-3 py-1.5 rounded-lg text-sm transition-colors">
          <Plus size={14} /> Agregar
        </button>
      </div>

      <div className="space-y-3">
        {debts.length === 0 ? (
          <div className="bg-white/5 border border-white/5 rounded-2xl p-8 text-center text-slate-500 text-sm">No tienes deudas registradas.</div>
        ) : debts.map(d => {
          const pct = Math.round(((Number(d.total_amount) - Number(d.remaining_amount)) / Number(d.total_amount)) * 100)
          const badge = pct >= 80 ? { label: 'Casi pagado', color: 'emerald' } : pct >= 40 ? { label: 'En progreso', color: 'yellow' } : { label: 'Pendiente', color: 'red' }
          return (
            <div key={d.id} className="bg-white/5 border border-white/5 rounded-2xl p-5">
              <div className="flex justify-between items-start mb-3">
                <div>
                  <div className="flex items-center gap-2 mb-0.5">
                    <p className="text-white font-medium">{d.name}</p>
                    <span className={`text-xs px-2 py-0.5 rounded-full bg-${badge.color}-500/10 text-${badge.color}-400`}>{badge.label}</span>
                  </div>
                  <p className="text-slate-500 text-xs">Pago mensual: RD$ {Number(d.monthly_payment).toLocaleString('es-DO')}</p>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-red-400 font-semibold text-sm">RD$ {Number(d.remaining_amount).toLocaleString('es-DO')}</span>
                  <EditButton table="debts" record={d} fields={DEBT_FIELDS} title="Editar deuda"
                    onSaved={r => setDebts(prev => prev.map(x => x.id === r.id ? r : x))} onDeleted={id => setDebts(prev => prev.filter(x => x.id !== id))} />
                </div>
              </div>
              <div className="w-full bg-white/10 rounded-full h-1.5 mb-1">
                <div className="bg-emerald-500 h-1.5 rounded-full" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-slate-500 text-xs">{pct}% pagado · Total: RD$ {Number(d.total_amount).toLocaleString('es-DO')}</p>
            </div>
          )
        })}

        <button onClick={() => setShowForm(true)} className="w-full bg-white/5 border-2 border-dashed border-white/10 rounded-2xl p-4 flex items-center justify-center gap-2 text-slate-500 hover:text-emerald-400 hover:border-emerald-500/40 transition-colors text-sm">
          <Plus size={18} /> Registrar nueva deuda
        </button>
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-[#0f1923] border border-white/10 rounded-2xl p-6 w-full max-w-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-semibold">Nueva deuda</h3>
              <button onClick={() => setShowForm(false)} className="text-slate-500 hover:text-white"><X size={18} /></button>
            </div>
            <form onSubmit={addDebt} className="space-y-3">
              <input value={name} onChange={e => setName(e.target.value)} required placeholder="Nombre (ej: Tarjeta Popular)"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500" />
              <select value={type} onChange={e => setType(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500">
                <option value="loan">Préstamo</option>
                <option value="credit_card">Tarjeta de Crédito</option>
                <option value="other">Deuda personal u otra</option>
              </select>
              <input type="number" value={total} onChange={e => setTotal(e.target.value)} required placeholder="Monto total (RD$)"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500" />
              <input type="number" value={remaining} onChange={e => setRemaining(e.target.value)} placeholder="Monto pendiente (RD$, opcional)"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500" />
              <input type="number" value={monthly} onChange={e => setMonthly(e.target.value)} placeholder="Pago mensual (RD$)"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500" />
              <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500" />
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setShowForm(false)} className="flex-1 bg-white/5 hover:bg-white/10 text-white rounded-xl py-2.5 text-sm transition-colors">Cancelar</button>
                <button type="submit" disabled={saving} className="flex-1 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl py-2.5 text-sm font-medium transition-colors">
                  {saving ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
