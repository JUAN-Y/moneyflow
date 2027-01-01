'use client'

import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ChevronDown } from 'lucide-react'
import { cents, loadLoans, money, type Loan } from '@/lib/loans'

export function useLoans(supabase: SupabaseClient) {
  const [loans, setLoans] = useState<Loan[] | null>([])
  useEffect(() => { loadLoans(supabase).then(setLoans) }, [supabase])
  return loans
}

export function LoanList({ loans }: { loans: Loan[] | null }) {
  if (!loans) return <p role="alert" className="text-red-400 text-sm">No se pudieron calcular los préstamos. Recarga la página.</p>
  if (!loans.length) return null
  return (
    <section className="space-y-2">
      <h2 className="text-white font-medium">Préstamos</h2>
      <p className="text-slate-500 text-xs">Se calculan solos: todo lo que se prestó menos todo lo que se abonó, de todos los meses.</p>
      <ul className="bg-white/5 border border-white/5 rounded-2xl overflow-hidden divide-y divide-white/5">
        {loans.map(l => (
          <li key={l.name}>
            <details>
              <summary className="flex items-center gap-3 p-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-white/5">
                <span className="flex-1 min-w-0">
                  <span className="block text-white text-sm font-medium truncate">{l.name}</span>
                  <span className="block text-slate-400 text-xs">Prestado {money(l.lent)} · Abonado {money(l.paid)}</span>
                </span>
                <span className="text-right flex-shrink-0">
                  <span className={`block font-semibold text-sm ${l.owed > 0 ? 'text-blue-400' : l.owed < 0 ? 'text-yellow-400' : 'text-emerald-400'}`}>{money(Math.abs(l.owed))}</span>
                  <span className="block text-slate-500 text-xs">{l.owed > 0 ? 'por cobrar' : l.owed < 0 ? 'abonó de más' : 'saldado'}</span>
                </span>
                <ChevronDown size={18} className="text-slate-500 flex-shrink-0" />
              </summary>
              <ul className="px-4 pb-4 space-y-1">
                {l.rows.map(t => (
                  <li key={t.id} className="flex gap-3 text-sm">
                    <span className="text-slate-500 whitespace-nowrap">{t.date.split('-').reverse().join('/')}</span>
                    <span className="flex-1 min-w-0 truncate text-slate-300">{t.merchant}</span>
                    <span className={`whitespace-nowrap ${t.type === 'income' ? 'text-emerald-400' : 'text-white'}`}>{t.type === 'income' ? 'Abonó ' : 'Se prestó '}{money(cents(t.amount))}</span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </section>
  )
}
