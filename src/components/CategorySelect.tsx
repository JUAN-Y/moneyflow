'use client'

import { useState } from 'react'
import { findCategory } from '@/lib/categories'
import type { CreateCategory } from '@/lib/useCategories'

const NEW = '__nueva'
type Props = { value: string; categories: string[]; onChange: (name: string) => void; onCreate: CreateCategory; label: string; className?: string }

export default function CategorySelect({ value, categories, onChange, onCreate, label, className }: Props) {
  const [creating, setCreating] = useState(false)
  const options = !value || categories.includes(value) ? categories : [value, ...categories]
  return (
    <>
      <select aria-label={label} value={value} onChange={e => e.target.value === NEW ? setCreating(true) : onChange(e.target.value)} className={className}>
        <option value={NEW}>+ Crear categoría</option>
        {options.map(c => <option key={c} value={c}>{c}</option>)}
      </select>
      {creating && <NewCategory categories={categories} onCreate={onCreate} onClose={() => setCreating(false)} onPick={name => { setCreating(false); onChange(name) }} />}
    </>
  )
}

function NewCategory({ categories, onCreate, onPick, onClose }: { categories: string[]; onCreate: CreateCategory; onPick: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const match = name.trim() ? findCategory(name, categories) : undefined

  async function save() {
    if (busy || match) return
    setBusy(true)
    const problem = await onCreate(name)
    setBusy(false)
    if (problem) setError(problem)
    else onPick(name.trim().replace(/\s+/g, ' '))
  }

  // Es un div y no un form porque puede abrirse dentro de otro formulario
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[60] p-4" onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Crear categoría" className="bg-[#0f1923] border border-white/10 rounded-2xl p-6 w-full max-w-sm text-left">
        <h3 className="text-white font-semibold mb-3">Crear categoría</h3>
        <input autoFocus aria-label="Nombre de la categoría" maxLength={40} value={name} placeholder="Por ejemplo, Proveedores"
          onChange={e => { setName(e.target.value); setError('') }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save() } }}
          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500" />
        <div aria-live="polite" className="min-h-6 mt-2 text-sm">
          {match ? (
            <p className="text-yellow-400">Ya existe “{match}”. <button type="button" onClick={() => onPick(match)} className="underline">Usar esa</button></p>
          ) : error && <p className="text-red-400">{error}</p>}
        </div>
        <div className="flex gap-2 mt-3">
          <button type="button" onClick={onClose} className="flex-1 bg-white/5 hover:bg-white/10 text-white rounded-xl py-2.5 text-sm">Cancelar</button>
          <button type="button" onClick={save} disabled={busy || !!match || !name.trim()} className="flex-1 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white rounded-xl py-2.5 text-sm font-medium">{busy ? 'Guardando...' : 'Crear'}</button>
        </div>
      </div>
    </div>
  )
}
