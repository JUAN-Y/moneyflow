'use client'

import { useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { makeCopy, readCopy, restore, startOver, type Copy } from '@/lib/reset'

const WORD = 'BORRAR'
const money = (n: number) => `RD$ ${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const GHOST = 'bg-white/5 hover:bg-white/10 disabled:opacity-50 text-slate-200 px-4 py-2.5 rounded-xl text-sm transition-colors'

function Summary({ copy }: { copy: Copy }) {
  return <ul className="divide-y divide-white/5 text-sm">
    {copy.accounts.map(a => <li key={a.id} className="flex justify-between gap-4 py-2"><span className="text-slate-300">{a.name}</span><span className="text-white whitespace-nowrap">{money(a.balance)}</span></li>)}
    <li className="py-2 text-slate-400">{copy.transactions.length} movimientos · cuenta de {copy.email}</li>
  </ul>
}

/** Empezar de cero sin perder nada: primero la copia, después el borrado, y siempre se puede volver atrás. */
export default function Reset() {
  const [supabase] = useState(createClient)
  const [copy, setCopy] = useState<Copy | null>(null)
  const [old, setOld] = useState<Copy | null>(null)
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState('')
  const [done, setDone] = useState('')
  const [error, setError] = useState('')

  async function run(label: string, job: () => Promise<void>) {
    setBusy(label); setError(''); setDone('')
    try { await job() } catch (e) { setError((e as Error).message) }
    setBusy('')
  }

  const download = () => run('copia', async () => {
    const c = await makeCopy(supabase)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(c)], { type: 'application/json' }))
    a.download = `moneyflow-copia-${c.made_at.slice(0, 16).replace(/[T:]/g, '-')}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    setWord(''); setOld(null); setCopy(c)
  })
  const wipe = () => run('borrar', async () => { await startOver(supabase, copy!); setCopy(null); setWord(''); setDone('Listo, quedó en cero.') })
  const pick = (file: File) => run('leer', async () => { setCopy(null); setOld(readCopy(await file.text())) })
  const back = () => run('recuperar', async () => { await restore(supabase, old!); setOld(null); setDone('Listo, todo volvió a como estaba en la copia.') })

  return (
    <section className="bg-white/5 border border-white/5 rounded-2xl p-5 space-y-4">
      <div>
        <h3 className="text-white font-semibold mb-1">Empezar de cero</h3>
        <p className="text-slate-400 text-sm">Borra todos los movimientos, sus comprobantes y las conciliaciones, y deja las cuentas en RD$ 0.00. Se quedan tus cuentas, categorías, reglas, deudas, por cobrar, presupuestos y metas.</p>
      </div>

      {!old && <button type="button" disabled={!!busy} onClick={download} className={GHOST}>{busy === 'copia' ? 'Haciendo la copia...' : copy ? 'Descargar la copia otra vez' : '1. Descargar una copia'}</button>}
      {copy && (
        <div className="space-y-3">
          <Summary copy={copy} />
          <p className="text-yellow-400 text-sm">Mira que el archivo esté en tus descargas y guárdalo: es la única forma de recuperar esto.</p>
          <label className="block text-slate-300 text-sm">2. Escribe {WORD} para confirmar
            <input value={word} onChange={e => setWord(e.target.value)} autoCapitalize="characters" autoComplete="off" className="block mt-1 w-full max-w-xs bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-red-400" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!!busy || word.trim().toUpperCase() !== WORD} onClick={wipe} className="bg-red-500 hover:bg-red-600 disabled:opacity-40 text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-colors">{busy === 'borrar' ? 'Borrando...' : `Borrar ${copy.transactions.length} movimientos`}</button>
            <button type="button" disabled={!!busy} onClick={() => setCopy(null)} className={GHOST}>Cancelar</button>
          </div>
        </div>
      )}

      {old ? (
        <div className="space-y-3">
          <p className="text-white text-sm">Copia del {new Date(old.made_at).toLocaleString('es-DO')}</p>
          <Summary copy={old} />
          <p className="text-yellow-400 text-sm">Reemplaza los movimientos que hay ahora por los de esta copia.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!!busy} onClick={back} className="bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-colors">{busy === 'recuperar' ? 'Recuperando...' : 'Recuperar esta copia'}</button>
            <button type="button" disabled={!!busy} onClick={() => setOld(null)} className={GHOST}>Cancelar</button>
          </div>
        </div>
      ) : !copy && (
        <label className="block w-fit text-emerald-400 hover:underline text-sm cursor-pointer">¿Ya tienes una copia? Recuperarla
          <input type="file" accept=".json,application/json" disabled={!!busy} className="sr-only" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f) }} />
        </label>
      )}
      {done && <p role="status" className="text-emerald-400 text-sm">{done} <Link href="/importar" className="underline">Ir a Importar</Link></p>}
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
    </section>
  )
}
