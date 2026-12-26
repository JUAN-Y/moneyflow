'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { activeCategories, addToPrefs, dropFromPrefs, findCategory, FIXED_CATEGORIES, isInternal, readPrefs, writePrefs, type CategoryPrefs } from '@/lib/categories'
import { Lock, Pencil, Plus, Trash2 } from 'lucide-react'

const PAGE = 1000
const INPUT = 'bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500'
type Use = { n: number; income: number; expense: number }
type Editing = { name: string; mode: 'rename' | 'delete' }

const money = (c: number) => `RD$ ${(c / 100).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function CategoriasPage() {
  const [prefs, setPrefs] = useState<CategoryPrefs>({ custom: [], hidden: [] })
  const [uses, setUses] = useState<Map<string, Use>>(new Map())
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [text, setText] = useState('')
  const [target, setTarget] = useState('Sin clasificar')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null)
  const [supabase] = useState(createClient)

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    const map = new Map<string, Use>()
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('transactions').select('category,amount,type').order('id').range(from, from + PAGE - 1)
      if (error || !data) { setStatus('error'); return }
      for (const t of data) {
        const u = map.get(t.category) ?? { n: 0, income: 0, expense: 0 }
        u.n++
        if (t.type === 'income') u.income += Math.round(Number(t.amount) * 100)
        else u.expense += Math.round(Number(t.amount) * 100)
        map.set(t.category, u)
      }
      if (data.length < PAGE) break
    }
    setPrefs(readPrefs(user?.user_metadata)); setUses(map); setStatus('ready')
  }, [supabase])

  useEffect(() => { load() }, [load])

  const names = activeCategories(prefs, [...uses.keys()])

  async function savePrefs(change: (p: CategoryPrefs) => CategoryPrefs) {
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.auth.updateUser({ data: writePrefs(change(readPrefs(user?.user_metadata))) })
    return !error
  }

  /** Pasa movimientos, reglas y presupuesto de una categoría a otra. */
  async function moveAll(from: string, to: string) {
    const tx = await supabase.from('transactions').update({ category: to }).eq('category', from)
    if (tx.error) return false
    const rules = await supabase.from('category_rules').update({ category: to }).eq('category', from)
    if (rules.error) return false
    const { data: existing, error } = await supabase.from('budgets').select('id').eq('category', to)
    if (error) return false
    // Si el destino ya tiene presupuesto, se respeta el suyo
    const budgets = existing?.length ? await supabase.from('budgets').delete().eq('category', from) : await supabase.from('budgets').update({ category: to }).eq('category', from)
    return !budgets.error
  }

  function finish(ok: boolean, done: string) {
    setMessage(ok ? { text: done } : { text: 'No se pudo completar el cambio. Vuelve a intentarlo; no se borró ningún movimiento.', bad: true })
    if (ok) setEditing(null)
    setBusy(false)
    load()
  }

  async function create(e: React.FormEvent) {
    e.preventDefault()
    const name = newName.trim().replace(/\s+/g, ' ')
    const match = findCategory(name, names)
    if (!name || match) { setMessage({ text: match ? `Ya existe "${match}".` : 'Escribe un nombre.', bad: true }); return }
    setBusy(true)
    const ok = await savePrefs(p => addToPrefs(p, name))
    if (ok) setNewName('')
    finish(ok, `Se creó "${name}".`)
  }

  async function rename(e: React.FormEvent, old: string) {
    e.preventDefault()
    const name = text.trim().replace(/\s+/g, ' ')
    if (name === old) { setEditing(null); return }
    const match = findCategory(name, names.filter(n => n !== old))
    if (!name || match) { setMessage({ text: match ? `Ya existe "${match}". Para unirlas, elimina "${old}" y pasa sus movimientos a "${match}".` : 'Escribe un nombre.', bad: true }); return }
    setBusy(true)
    // Primero existe la nueva, luego se mueven los datos y al final sale la vieja: si algo falla, no se pierde nada
    const ok = await savePrefs(p => addToPrefs(p, name)) && await moveAll(old, name) && await savePrefs(p => dropFromPrefs(p, old))
    finish(ok, `"${old}" ahora se llama "${name}".`)
  }

  async function remove(old: string, count: number) {
    setBusy(true)
    const ok = await moveAll(old, target) && await savePrefs(p => dropFromPrefs(p, old))
    finish(ok, count ? `Se eliminó "${old}" y sus ${count} movimientos pasaron a "${target}".` : `Se eliminó "${old}".`)
  }

  function start(name: string, mode: Editing['mode']) { setEditing({ name, mode }); setText(name); setTarget('Sin clasificar'); setMessage(null) }

  if (status === 'loading') return <p className="text-slate-500 text-sm">Cargando categorías...</p>
  if (status === 'error') return <p role="alert" className="text-red-400 text-sm">No se pudieron cargar las categorías. Recarga la página.</p>

  return (
    <div className="max-w-3xl space-y-5">
      <p className="text-slate-400 text-sm">Lo que cambies aquí cambia en Cuentas, Ingresos, Gastos, Presupuesto e Historial.</p>

      <form onSubmit={create} className="flex gap-2">
        <input aria-label="Nueva categoría" maxLength={40} value={newName} onChange={e => { setNewName(e.target.value); setMessage(null) }} placeholder="Nueva categoría" className={`${INPUT} flex-1 min-w-0`} />
        <button disabled={busy} className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl px-4 text-sm font-medium"><Plus size={16} /> Crear</button>
      </form>
      <p role="status" className={`text-sm min-h-5 ${message?.bad ? 'text-yellow-400' : 'text-emerald-400'}`}>{message?.text}</p>

      <ul className="bg-white/5 border border-white/5 rounded-2xl divide-y divide-white/5">
        {names.map(name => {
          const u = uses.get(name) ?? { n: 0, income: 0, expense: 0 }
          const fixed = FIXED_CATEGORIES.includes(name)
          const mode = editing?.name === name ? editing.mode : null
          return (
            <li key={name} className="px-4 py-3">
              <div className="flex items-center gap-1">
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm font-medium truncate">{name}</p>
                  <p className="text-slate-500 text-xs">
                    {u.n === 0 ? 'Sin movimientos' : `${u.n} movimiento${u.n === 1 ? '' : 's'}`}
                    {u.income > 0 && ` · entró ${money(u.income)}`}{u.expense > 0 && ` · salió ${money(u.expense)}`}
                  </p>
                </div>
                {fixed ? <span title="La app la necesita" className="flex items-center gap-1.5 text-slate-500 text-xs p-2"><Lock size={14} /> Fija</span> : (
                  <>
                    <button type="button" aria-label={`Renombrar ${name}`} onClick={() => start(name, 'rename')} className="p-2.5 text-slate-500 hover:text-white"><Pencil size={16} /></button>
                    <button type="button" aria-label={`Eliminar ${name}`} onClick={() => start(name, 'delete')} className="p-2.5 text-slate-500 hover:text-red-400"><Trash2 size={16} /></button>
                  </>
                )}
              </div>
              {mode === 'rename' && (
                <form onSubmit={e => rename(e, name)} className="flex flex-wrap gap-2 mt-3">
                  <input autoFocus aria-label={`Nuevo nombre de ${name}`} maxLength={40} value={text} onChange={e => setText(e.target.value)} className={`${INPUT} flex-1 min-w-[160px]`} />
                  <button disabled={busy} className="bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl px-4 py-2.5 text-sm">{busy ? 'Guardando...' : 'Guardar'}</button>
                  <button type="button" onClick={() => setEditing(null)} className="bg-white/5 hover:bg-white/10 text-white rounded-xl px-4 py-2.5 text-sm">Cancelar</button>
                </form>
              )}
              {mode === 'delete' && (
                <div className="mt-3 space-y-3">
                  {u.n > 0 ? (
                    <label className="block text-slate-300 text-sm">
                      ¿A cuál categoría pasan sus {u.n} movimiento{u.n === 1 ? '' : 's'}?
                      <select value={target} onChange={e => setTarget(e.target.value)} className={`${INPUT} w-full mt-2`}>
                        {names.filter(n => n !== name && !isInternal(n)).map(n => <option key={n}>{n}</option>)}
                        {!names.includes('Sin clasificar') && <option>Sin clasificar</option>}
                      </select>
                    </label>
                  ) : <p className="text-slate-300 text-sm">No tiene movimientos. ¿La eliminas?</p>}
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={() => remove(name, u.n)} className="bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white rounded-xl px-4 py-2.5 text-sm">{busy ? 'Eliminando...' : u.n > 0 ? 'Pasar y eliminar' : 'Sí, eliminar'}</button>
                    <button type="button" onClick={() => setEditing(null)} className="bg-white/5 hover:bg-white/10 text-white rounded-xl px-4 py-2.5 text-sm">Cancelar</button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
