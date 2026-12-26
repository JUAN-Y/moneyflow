'use client'

import { useState } from 'react'
import CategorySelect from '@/components/CategorySelect'
import type { CreateCategory } from '@/lib/useCategories'
import { createClient } from '@/lib/supabase/client'
import { Pencil, Trash2, X } from 'lucide-react'

export type Field = {
  key: string
  label: string
  type?: 'text' | 'number' | 'date' | 'select' | 'category'
  options?: { value: string; label: string }[]
  /** Campo opcional: vacío se guarda como null */
  optional?: boolean
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
type Props = {
  table: string
  record: Row
  fields: Field[]
  title: string
  select?: string
  categories?: string[]
  onCreateCategory?: CreateCategory
  deleteNote?: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onSaved: (row: any) => void
  onDeleted: (id: string) => void
}

const INPUT = 'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500'

/** Lápiz que abre un formulario para editar o eliminar cualquier registro. */
export default function EditButton(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-label={`Editar ${props.record.name ?? props.record.merchant ?? props.record.debtor_name ?? ''}`} onClick={() => setOpen(true)}
        className="relative z-10 p-2 text-slate-500 hover:text-white transition-colors flex-shrink-0">
        <Pencil size={16} />
      </button>
      {open && <Editor {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function Editor({ table, record, fields, title, select = '*', categories = [], onCreateCategory, deleteNote, onSaved, onDeleted, onClose }: Props & { onClose: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.key, String(record[f.key] ?? '')])))
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [supabase] = useState(createClient)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const patch: Row = {}
    for (const f of fields) {
      const v = values[f.key].trim()
      patch[f.key] = v === '' ? (f.optional ? null : f.type === 'number' ? 0 : v) : f.type === 'number' ? parseFloat(v) : v
    }
    const { data, error } = await supabase.from(table).update(patch).eq('id', record.id).select(select).single()
    setBusy(false)
    if (error || !data) { setError('No se pudo guardar. Intenta otra vez.'); return }
    onSaved(data); onClose()
  }

  async function remove() {
    if (!confirming) { setConfirming(true); return }
    setBusy(true); setError('')
    const { error } = await supabase.from(table).delete().eq('id', record.id)
    setBusy(false)
    if (error) { setError('No se pudo eliminar. Intenta otra vez.'); return }
    onDeleted(record.id); onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={title} className="bg-[#0f1923] border border-white/10 rounded-2xl p-6 w-full max-w-sm max-h-full overflow-y-auto text-left">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-white font-semibold">{title}</h3>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="p-2 -m-2 text-slate-500 hover:text-white"><X size={18} /></button>
        </div>
        <form onSubmit={save} className="space-y-3">
          {fields.map((f, i) => (
            <label key={f.key} className="block text-slate-400 text-xs">
              {f.label}
              {f.type === 'select' ? (
                <select value={values[f.key]} onChange={e => setValues({ ...values, [f.key]: e.target.value })} className={`${INPUT} mt-1`}>
                  {f.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : f.type === 'category' && onCreateCategory ? (
                <CategorySelect label={f.label} value={values[f.key]} categories={categories} onCreate={onCreateCategory} onChange={v => setValues({ ...values, [f.key]: v })} className={`${INPUT} mt-1`} />
              ) : (
                <input autoFocus={i === 0} required={!f.optional} value={values[f.key]} onChange={e => setValues({ ...values, [f.key]: e.target.value })}
                  type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} step={f.type === 'number' ? '0.01' : undefined} className={`${INPUT} mt-1`} />
              )}
            </label>
          ))}
          {confirming && <p className="text-yellow-400 text-xs">{deleteNote ?? 'Esto no se puede deshacer.'} Toca otra vez para eliminar.</p>}
          {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
          <div className="flex gap-2 pt-1">
            <button type="button" disabled={busy} onClick={remove} className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm transition-colors ${confirming ? 'bg-red-500 hover:bg-red-600 text-white' : 'bg-white/5 hover:bg-white/10 text-red-400'}`}>
              <Trash2 size={14} /> {confirming ? 'Sí, eliminar' : 'Eliminar'}
            </button>
            <button type="submit" disabled={busy} className="flex-1 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl py-2.5 text-sm font-medium transition-colors">
              {busy ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
