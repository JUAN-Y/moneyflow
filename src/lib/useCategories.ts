'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { activeCategories, addToPrefs, findCategory, readPrefs, writePrefs, type CategoryPrefs } from '@/lib/categories'

/** Devuelve un mensaje si no se pudo crear, o null si quedó guardada. */
export type CreateCategory = (name: string) => Promise<string | null>

/** Categorías de siempre + las creadas por el usuario (en su perfil) + las que ya usan sus movimientos. */
export function useCategories(used: string[] = []): { categories: string[]; createCategory: CreateCategory } {
  const [prefs, setPrefs] = useState<CategoryPrefs>({ custom: [], hidden: [] })
  const [supabase] = useState(createClient)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setPrefs(readPrefs(user?.user_metadata)))
  }, [supabase])

  const categories = activeCategories(prefs, used)

  async function createCategory(raw: string) {
    const name = raw.trim().replace(/\s+/g, ' ')
    if (!name) return 'Escribe un nombre.'
    if (name.length > 40) return 'Usa un nombre de hasta 40 letras.'
    // Se lee otra vez el perfil por si se creó otra categoría en otra pantalla
    const { data: { user } } = await supabase.auth.getUser()
    const saved = readPrefs(user?.user_metadata)
    const match = findCategory(name, activeCategories(saved, used))
    if (match) return `Ya existe "${match}".`
    const next = addToPrefs(saved, name)
    const { error } = await supabase.auth.updateUser({ data: writePrefs(next) })
    if (error) return 'No se pudo guardar la categoría. Intenta otra vez.'
    setPrefs(next)
    return null
  }

  return { categories, createCategory }
}
