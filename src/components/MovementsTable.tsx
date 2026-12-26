'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import CategorySelect from '@/components/CategorySelect'
import type { CreateCategory } from '@/lib/useCategories'
import EditButton, { type Field } from '@/components/EditButton'
import { ArrowDown, ArrowUp, ChevronDown, Download, Search, X } from 'lucide-react'

export type Movement = {
  id: string; merchant: string | null; description: string | null; amount: number; type: string
  category: string; date: string; account_id: string | null; scope?: string | null
}
type SortKey = 'date' | 'merchant' | 'category' | 'scope' | 'in' | 'out'
type Props = {
  items: Movement[]
  /** Saldo de la cuenta al terminar cada día, en centavos */
  closing?: Map<string, number>
  closingLabel?: string
  /** Con cuentas, muestra a cuál pertenece cada movimiento */
  accounts?: { id: string; name: string }[]
  /** Sin barra de filtros ni totales, para usarla dentro de un grupo */
  simple?: boolean
  fields: Field[]
  categories: string[]
  onCreateCategory: CreateCategory
  fileName: string
  onChanged: () => void
}

const NONE = 'Sin definir'
const cents = (n: number) => Math.round(Number(n) * 100)
const money = (c: number) => `${c < 0 ? '-' : ''}${(Math.abs(c) / 100).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const CONTROL = 'bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500'
const CELL = 'bg-transparent hover:bg-white/5 border border-transparent hover:border-white/10 rounded-md px-1.5 py-1 text-sm text-slate-200 focus:outline-none focus:border-emerald-500 max-w-[210px]'

/** Lista con casillas, como el filtro de una columna de Excel. */
function CheckFilter({ label, options, picked, onChange }: { label: string; options: [string, number][]; picked: string[]; onChange: (v: string[]) => void }) {
  return (
    <details className="relative" onKeyDown={e => { if (e.key === 'Escape') e.currentTarget.open = false }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) e.currentTarget.open = false }}>
      <summary className={`${CONTROL} flex items-center gap-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden ${picked.length ? 'border-emerald-500 text-emerald-400' : ''}`}>
        {label}{picked.length > 0 && ` (${picked.length})`} <ChevronDown size={14} />
      </summary>
      <div tabIndex={-1} className="absolute left-0 z-30 mt-1 w-72 max-w-[80vw] max-h-80 overflow-y-auto bg-[#0f1923] border border-white/10 rounded-xl shadow-xl p-2">
        <button type="button" onClick={() => onChange([])} className="w-full text-left px-2 py-1.5 text-emerald-400 text-sm hover:underline">Mostrar todo</button>
        {options.map(([name, n]) => (
          <label key={name} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5 text-sm text-slate-200 cursor-pointer">
            <input type="checkbox" checked={picked.includes(name)} onChange={() => onChange(picked.includes(name) ? picked.filter(p => p !== name) : [...picked, name])} className="accent-emerald-500 w-4 h-4" />
            <span className="flex-1">{name}</span><span className="text-slate-500">{n}</span>
          </label>
        ))}
      </div>
    </details>
  )
}

export default function MovementsTable({ items, closing, closingLabel = '', accounts, simple, fields, categories, onCreateCategory, fileName, onChanged }: Props) {
  const [query, setQuery] = useState('')
  const [cats, setCats] = useState<string[]>([])
  const [scopes, setScopes] = useState<string[]>([])
  const [kind, setKind] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'date', dir: 1 })
  const [error, setError] = useState('')
  const [supabase] = useState(createClient)

  // La columna Ámbito solo aparece si existe en la base de datos
  const hasScope = items.some(t => 'scope' in t)
  const scopeOf = (t: Movement) => t.scope || NONE
  const count = (get: (t: Movement) => string) => {
    const m = new Map<string, number>()
    items.forEach(t => m.set(get(t), (m.get(get(t)) ?? 0) + 1))
    return [...m].sort((a, b) => a[0].localeCompare(b[0], 'es'))
  }
  const catCounts = count(t => t.category)
  const scopeCounts = count(scopeOf)
  const allScopes = scopeCounts.map(([s]) => s).filter(s => s !== NONE)

  const words = plain(query).split(/\s+/).filter(Boolean)
  const rows = items.filter(t => {
    const text = plain(`${t.merchant ?? ''} ${t.description ?? ''} ${t.category} ${t.scope ?? ''} ${Number(t.amount).toFixed(2)}`)
    return words.every(w => text.includes(w.replace(/(\d),(?=\d{3})/g, '$1')))
      && (!cats.length || cats.includes(t.category)) && (!scopes.length || scopes.includes(scopeOf(t)))
      && (!kind || t.type === kind) && (!from || t.date >= from) && (!to || t.date <= to)
  })
  const accountOf = (t: Movement) => accounts?.find(a => a.id === t.account_id)?.name ?? 'Sin cuenta'
  const showIn = !simple || rows.some(t => t.type === 'income')
  const showOut = !simple || rows.some(t => t.type !== 'income')
  const inOf = (t: Movement) => t.type === 'income' ? cents(t.amount) : 0
  const outOf = (t: Movement) => t.type === 'income' ? 0 : cents(t.amount)
  const value = (t: Movement): string | number => sort.key === 'in' ? inOf(t) : sort.key === 'out' ? outOf(t)
    : sort.key === 'date' ? t.date : sort.key === 'scope' ? scopeOf(t) : sort.key === 'category' ? t.category : t.merchant ?? ''
  const sorted = sort.key === 'date' && sort.dir === 1 ? rows : [...rows].sort((a, b) => {
    const x = value(a), y = value(b)
    return sort.dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es'))
  })
  const totalIn = rows.reduce((s, t) => s + inOf(t), 0)
  const totalOut = rows.reduce((s, t) => s + outOf(t), 0)
  const filtering = !!(query || cats.length || scopes.length || kind || from || to)

  function clear() { setQuery(''); setCats([]); setScopes([]); setKind(''); setFrom(''); setTo('') }

  async function quickEdit(id: string, patch: Partial<Movement>) {
    setError('')
    const { error } = await supabase.from('transactions').update(patch).eq('id', id)
    if (error) setError('No se pudo guardar el cambio. Intenta otra vez.')
    onChanged()
  }

  function exportCsv() {
    const head = ['Fecha', 'Persona o comercio', 'Categoría', ...(hasScope ? ['Ámbito'] : []), 'Entrada RD$', 'Salida RD$', ...(closing ? [closingLabel] : []), 'Descripción del banco']
    const n = (c: number) => (c / 100).toFixed(2)
    const body = sorted.map(t => [t.date, t.merchant ?? '', t.category, ...(hasScope ? [t.scope ?? ''] : []), t.type === 'income' ? n(inOf(t)) : '', t.type === 'income' ? '' : n(outOf(t)), ...(closing ? [n(closing.get(t.date) ?? 0)] : []), t.description ?? ''])
    const csv = [head, ...body].map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = `${fileName}.csv`; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const head = (k: SortKey, text: string, right = false) => (
    <th key={k} scope="col" aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className={`font-medium p-0 ${right ? 'text-right' : 'text-left'}`}>
      <button type="button" onClick={() => setSort({ key: k, dir: sort.key === k && sort.dir === 1 ? -1 : 1 })} className="inline-flex items-center gap-1 px-3 py-3 hover:text-white">
        {text}{sort.key === k && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  )

  return (
    <section className="space-y-3">
      {!simple && <><div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
          <input aria-label="Buscar movimiento" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar persona, comercio o monto" className={`${CONTROL} w-full pl-9`} />
        </div>
        <CheckFilter label="Categoría" options={catCounts} picked={cats} onChange={setCats} />
        {hasScope && <CheckFilter label="Ámbito" options={scopeCounts} picked={scopes} onChange={setScopes} />}
        <select aria-label="Entradas o salidas" value={kind} onChange={e => setKind(e.target.value)} className={CONTROL}>
          <option value="">Entradas y salidas</option><option value="income">Solo entradas</option><option value="expense">Solo salidas</option>
        </select>
        <label className="flex items-center gap-2 text-slate-400 text-sm">Desde <input type="date" value={from} onChange={e => setFrom(e.target.value)} className={CONTROL} /></label>
        <label className="flex items-center gap-2 text-slate-400 text-sm">Hasta <input type="date" value={to} onChange={e => setTo(e.target.value)} className={CONTROL} /></label>
        {filtering && <button type="button" onClick={clear} className="flex items-center gap-1 px-3 py-2 text-sm text-emerald-400 hover:underline"><X size={14} /> Quitar filtros</button>}
        <button type="button" onClick={exportCsv} className={`${CONTROL} flex items-center gap-2 hover:bg-white/10`}><Download size={14} /> Exportar</button>
      </div>

      <dl aria-live="polite" className="flex flex-wrap gap-x-8 gap-y-1 bg-white/5 border border-white/5 rounded-xl px-4 py-3 text-sm">
        <div className="flex gap-2"><dt className="text-slate-400">{filtering ? 'Filtrados' : 'Movimientos'}</dt><dd className="text-white font-semibold">{rows.length}{filtering && ` de ${items.length}`}</dd></div>
        <div className="flex gap-2"><dt className="text-slate-400">Entradas</dt><dd className="text-emerald-400 font-semibold">RD$ {money(totalIn)}</dd></div>
        <div className="flex gap-2"><dt className="text-slate-400">Salidas</dt><dd className="text-red-400 font-semibold">RD$ {money(totalOut)}</dd></div>
        <div className="flex gap-2"><dt className="text-slate-400">Diferencia</dt><dd className="text-white font-semibold">RD$ {money(totalIn - totalOut)}</dd></div>
      </dl></>}
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}

      <div className="bg-white/5 border border-white/5 rounded-2xl overflow-x-auto">
        <table className={`w-full ${simple ? 'min-w-[680px]' : 'min-w-[860px]'} text-sm`}>
          <thead className="bg-white/5 text-slate-400 text-xs">
            <tr>
              {head('date', 'Fecha')}{head('merchant', 'Persona o comercio')}{head('category', 'Categoría')}
              {hasScope && head('scope', 'Ámbito')}
              {accounts && <th scope="col" className="font-medium text-left px-3 py-3">Cuenta</th>}{showIn && head('in', 'Entrada RD$', true)}{showOut && head('out', 'Salida RD$', true)}
              {closing && <th scope="col" className="font-medium text-right px-3 py-3">{closingLabel}</th>}<th scope="col"><span className="sr-only">Editar</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {sorted.map(t => (
              <tr key={t.id} className="hover:bg-white/5">
                <td className="px-3 py-1 text-slate-400 whitespace-nowrap">{t.date.split('-').reverse().join('/')}</td>
                <td className="px-3 py-1 text-white max-w-[240px] truncate" title={t.description ?? ''}>{t.merchant || t.description}</td>
                <td className="px-1.5 py-1">
                  <CategorySelect label={`Categoría de ${t.merchant ?? 'movimiento'}`} value={t.category} categories={categories} onCreate={onCreateCategory}
                    onChange={category => quickEdit(t.id, { category })} className={`${CELL} ${t.category === 'Sin clasificar' ? 'text-yellow-400' : ''}`} />
                </td>
                {hasScope && (
                  <td className="px-1.5 py-1">
                    <select aria-label={`Ámbito de ${t.merchant ?? 'movimiento'}`} value={t.scope ?? ''} onChange={e => quickEdit(t.id, { scope: e.target.value || null })} className={CELL}>
                      <option value="">{NONE}</option>{allScopes.map(s => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                )}
                {accounts && <td className="px-3 py-1 text-slate-400 whitespace-nowrap">{accountOf(t)}</td>}
                {showIn && <td className="px-3 py-1 text-right text-emerald-400 tabular-nums whitespace-nowrap">{t.type === 'income' ? money(inOf(t)) : ''}</td>}
                {showOut && <td className="px-3 py-1 text-right text-red-400 tabular-nums whitespace-nowrap">{t.type === 'income' ? '' : money(outOf(t))}</td>}
                {closing && <td className="px-3 py-1 text-right text-slate-400 tabular-nums whitespace-nowrap">{money(closing.get(t.date) ?? 0)}</td>}
                <td className="pr-2 text-right"><EditButton table="transactions" record={t} fields={fields} categories={categories} onCreateCategory={onCreateCategory} title="Editar movimiento" onSaved={onChanged} onDeleted={onChanged} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-8 text-center text-slate-500 text-sm">Ningún movimiento coincide con el filtro.</p>}
      </div>
    </section>
  )
}
