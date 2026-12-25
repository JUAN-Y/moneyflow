'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ChevronDown, ChevronUp, Eye, EyeOff, SlidersHorizontal } from 'lucide-react'

type Section = { id: string; label: string; node: React.ReactNode }
export type DashboardPrefs = { order: string[]; hidden: string[] }

/** Deja al usuario ordenar y ocultar las secciones. Se guarda en su perfil, así que vale en todos sus equipos. */
export default function DashboardSections({ sections, initial }: { sections: Section[]; initial?: DashboardPrefs }) {
  const ids = sections.map(s => s.id)
  const saved = (initial?.order ?? []).filter(id => ids.includes(id))
  const [order, setOrder] = useState([...saved, ...ids.filter(id => !saved.includes(id))])
  const [hidden, setHidden] = useState((initial?.hidden ?? []).filter(id => ids.includes(id)))
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [supabase] = useState(createClient)
  const byId = new Map(sections.map(s => [s.id, s]))

  function move(i: number, by: number) {
    const next = [...order]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    setOrder(next)
  }

  async function finish() {
    setError('')
    const { error } = await supabase.auth.updateUser({ data: { mf_dashboard: { order, hidden } } })
    if (error) { setError('No se pudo guardar el orden. Intenta otra vez.'); return }
    setEditing(false)
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end items-center gap-3">
        {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
        <button type="button" onClick={() => editing ? finish() : setEditing(true)}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm transition-colors ${editing ? 'bg-emerald-500 hover:bg-emerald-600 text-white' : 'bg-white/5 hover:bg-white/10 text-slate-300'}`}>
          <SlidersHorizontal size={14} /> {editing ? 'Guardar cambios' : 'Editar dashboard'}
        </button>
      </div>
      {editing ? (
        <ul className="bg-white/5 border border-white/5 rounded-2xl divide-y divide-white/5">
          {order.map((id, i) => {
            const off = hidden.includes(id)
            const label = byId.get(id)!.label
            return (
              <li key={id} className="flex items-center gap-1 px-4 py-2">
                <span className={`flex-1 text-sm ${off ? 'text-slate-600 line-through' : 'text-white'}`}>{label}</span>
                <button type="button" aria-label={`Subir ${label}`} disabled={i === 0} onClick={() => move(i, -1)} className="p-2.5 text-slate-400 hover:text-white disabled:opacity-20"><ChevronUp size={18} /></button>
                <button type="button" aria-label={`Bajar ${label}`} disabled={i === order.length - 1} onClick={() => move(i, 1)} className="p-2.5 text-slate-400 hover:text-white disabled:opacity-20"><ChevronDown size={18} /></button>
                <button type="button" aria-label={`${off ? 'Mostrar' : 'Ocultar'} ${label}`} onClick={() => setHidden(off ? hidden.filter(h => h !== id) : [...hidden, id])} className="p-2.5 text-slate-400 hover:text-white">
                  {off ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </li>
            )
          })}
        </ul>
      ) : order.filter(id => !hidden.includes(id)).map(id => <div key={id}>{byId.get(id)!.node}</div>)}
    </div>
  )
}
