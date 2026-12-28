'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { readPrefs } from '@/lib/categories'

const TYPIS = 'https://typis-app-production.up.railway.app'
const TABLES = ['accounts', 'transactions', 'debts', 'receivables', 'budgets', 'goals', 'category_rules'] as const
const PAGE = 1000
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
const fmt = (n: number) => `RD$ ${n.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Copia de todos los datos de quien entró, para llevarla a Money Flow dentro de Typis. Solo lee. */
export default function PasarATypis() {
  const [datos, setDatos] = useState<Row | null>(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [supabase] = useState(createClient)

  useEffect(() => {
    async function read() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error()
      const out: Row = {}
      for (const table of TABLES) {
        const rows: Row[] = []
        for (let from = 0; ; from += PAGE) {
          let q = supabase.from(table).select('*')
          if (table === 'transactions') q = q.order('date')
          const { data, error } = await q.order('created_at').order('id').range(from, from + PAGE - 1)
          if (error || !data) throw new Error()
          rows.push(...data)
          if (data.length < PAGE) break
        }
        out[table] = rows
      }
      out.categories = readPrefs(user.user_metadata)
      out.dashboard = user.user_metadata?.mf_dashboard ?? null
      setEmail(user.email ?? ''); setDatos(out)
    }
    read().catch(() => setError('No se pudieron leer tus datos. Recarga la página.'))
  }, [supabase])

  function send() {
    window.opener?.postMessage({ type: 'moneyflow-datos', datos }, TYPIS)
    setSent(true)
  }

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(datos)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'moneyflow-datos.json'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <main className="max-w-md w-full mx-auto p-6 space-y-4">
      <h1 className="text-white text-xl font-bold">Pasar mis datos a Typis</h1>
      {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
      {!datos && !error && <p className="text-slate-400 text-sm">Leyendo tus datos...</p>}
      {datos && (
        <>
          <p className="text-slate-400 text-sm">Cuenta de <b className="text-white">{email}</b>. Es una copia: aquí no se cambia ni se borra nada.</p>
          <ul className="bg-white/5 border border-white/5 rounded-2xl divide-y divide-white/5 px-5">
            {datos.accounts.map((a: Row) => <li key={a.id} className="flex justify-between gap-4 py-3 text-sm"><span className="text-slate-300">{a.name}</span><b className="text-white whitespace-nowrap">{fmt(Number(a.balance))}</b></li>)}
            <li className="py-3 text-slate-500 text-xs">{datos.transactions.length} movimientos</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            {typeof window !== 'undefined' && window.opener && <button type="button" onClick={send} className="bg-emerald-500 hover:bg-emerald-600 text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-colors">Pasar a Typis</button>}
            <button type="button" onClick={download} className="bg-white/5 hover:bg-white/10 text-slate-300 px-4 py-2.5 rounded-xl text-sm transition-colors">Descargar el archivo</button>
          </div>
          {sent && <p className="text-emerald-400 text-sm">Enviado. Vuelve a Typis para confirmar.</p>}
        </>
      )}
    </main>
  )
}
