'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ALL_CATEGORIES, findCategory, mergeCategories } from '@/lib/categories'

/** Devuelve un mensaje si no se pudo crear, o null si quedó guardada. */
export type CreateCategory = (name: string) => Promise<string | null>

/** Categorías de siempre + las creadas por el usuario (en su perfil) + las que ya usan sus movimientos. */
export function useCategories(used: string[] = []): { categories: string[]; createCategory: CreateCategory } {
  const [custom, setCustom] = useState<string[]>([])
  const [supabase] = useState(createClient)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setCustom(user?.user_metadata?.mf_categories ?? []))
  }, [supabase])

  const categories = mergeCategories(ALL_CATEGORIES, custom, used).sort((a, b) => a.localeCompare(b, 'es'))

  async function createCategory(raw: string) {
    const name = raw.trim().replace(/\s+/g, ' ')
    if (!name) return 'Escribe un nombre.'
    if (name.length > 40) return 'Usa un nombre de hasta 40 letras.'
    // Se lee otra vez el perfil por si se creó otra categoría en otra pantalla
    const { data: { user } } = await supabase.auth.getUser()
    const saved: string[] = user?.user_metadata?.mf_categories ?? []
    const match = findCategory(name, mergeCategories(categories, saved))
    if (match) return `Ya existe "${match}".`
    const next = [...saved, name]
    const { error } = await supabase.auth.updateUser({ data: { mf_categories: next } })
    if (error) return 'No se pudo guardar la categoría. Intenta otra vez.'
    setCustom(next)
    return null
  }

  return { categories, createCategory }
}
