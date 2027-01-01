'use client'

import { useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const CONTROL = 'bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500'
type Props = { label: string; options: [string, number][]; all?: string[]; picked: string[]; onChange: (v: string[]) => void }

/** Filtro de casillas con lupita. `all`: también salen las que no tienen movimientos en esta cuenta, con 0. */
export default function CheckFilter({ label, options, all = [], picked, onChange }: Props) {
  const [find, setFind] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const counts = new Map<string, number>([...all.map(c => [c, 0] as [string, number]), ...options])
  const list = [...counts].sort((a, b) => a[0].localeCompare(b[0], 'es'))
  const words = plain(find).split(/\s+/).filter(Boolean)
  const shown = list.filter(([name]) => words.every(w => plain(name).includes(w)))
  const toggle = (name: string) => onChange(picked.includes(name) ? picked.filter(p => p !== name) : [...picked, name])
  return (
    <details className="relative" onToggle={e => { if (e.currentTarget.open) input.current?.focus(); else setFind('') }}
      onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) e.currentTarget.open = false }}>
      <summary className={`${CONTROL} flex items-center gap-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden ${picked.length ? 'border-emerald-500 text-emerald-400' : ''}`}>
        {label}{picked.length > 0 && ` (${picked.length})`} <ChevronDown size={14} />
      </summary>
      <div tabIndex={-1} className="absolute left-0 z-30 mt-1 w-72 max-w-[80vw] bg-[#0f1923] border border-white/10 rounded-xl shadow-xl p-2">
        {list.length > 8 && (
          <div className="relative mb-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
            <input ref={input} aria-label={`Buscar en ${label}`} value={find} onChange={e => setFind(e.target.value)} placeholder={`Buscar ${label.toLowerCase()}`} className={`${CONTROL} w-full pl-9`}
              onKeyDown={e => { if (e.key === 'Enter' && words.length && shown.length) { e.preventDefault(); toggle(shown[0][0]) } }} />
          </div>
        )}
        <button type="button" onClick={() => { onChange([]); setFind('') }} className="w-full text-left px-2 py-1.5 text-emerald-400 text-sm hover:underline">Mostrar todo</button>
        <div className="max-h-80 overflow-y-auto">
          {shown.map(([name, n]) => (
            <label key={name} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5 text-sm text-slate-200 cursor-pointer">
              <input type="checkbox" checked={picked.includes(name)} onChange={() => toggle(name)} className="accent-emerald-500 w-4 h-4" />
              <span className={`flex-1 ${n ? '' : 'text-slate-400'}`}>{name}</span><span className="text-slate-500">{n}</span>
            </label>
          ))}
          {!shown.length && <p className="px-2 py-3 text-slate-400 text-sm">No hay ninguna con ese nombre.</p>}
        </div>
      </div>
    </details>
  )
}
