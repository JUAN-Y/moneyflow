export const EXPENSE_CATEGORIES = [
  'Comida', 'Comida a domicilio', 'Supermercado y tiendas', 'Transporte', 'Transporte Uber', 'Transporte público',
  'Combustible y gas', 'Parqueo', 'Repuestos y vehículo', 'Entretenimiento', 'Salud', 'Farmacia', 'Ropa', 'Educación',
  'Servicios', 'Teléfono', 'Alquiler y servicios', 'Software y suscripciones', 'Electrónica y computadoras',
  'Materiales e insumos', 'Ferretería y madera', 'Equipos e impresoras', 'Subcontrataciones', 'Nómina', 'Eléctrico',
  'Planta eléctrica', 'Envíos', 'Impuestos DGII', 'Cargos e impuestos del banco', 'Otros', 'Sin clasificar',
]
/** Dinero que solo cambia de bolsillo: no es ingreso ni gasto. */
export const INTERNAL_CATEGORIES = ['Transferencia propia', 'Pago de tarjeta']
export const ALL_CATEGORIES = ['Clientes', 'Salario', 'Freelance', ...EXPENSE_CATEGORIES, ...INTERNAL_CATEGORIES]
export const isInternal = (category: string) => INTERNAL_CATEGORIES.includes(category)

/** Misma categoría aunque cambien mayúsculas, acentos, espacios, signos o un plural. */
export function categoryKey(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter(w => w && w !== 'y' && w !== 'e')
    .map(w => w.length > 4 ? w.replace(/s$/, '').replace(/e$/, '') : w).join(' ')
}
export const findCategory = (name: string, all: string[]) => all.find(c => categoryKey(c) === categoryKey(name))
export const mergeCategories = (...lists: string[][]) => [...new Set(lists.flat().filter(Boolean))]

/** La app las necesita: no se renombran ni se eliminan. */
export const FIXED_CATEGORIES = ['Sin clasificar', 'Otros', ...INTERNAL_CATEGORIES]

/** Lo que el usuario cambió en su lista; se guarda en su perfil. */
export type CategoryPrefs = { custom: string[]; hidden: string[] }
export const readPrefs = (meta?: Record<string, unknown>): CategoryPrefs => ({
  custom: (meta?.mf_categories as string[]) ?? [], hidden: (meta?.mf_categories_hidden as string[]) ?? [],
})
export const writePrefs = (p: CategoryPrefs) => ({ mf_categories: p.custom, mf_categories_hidden: p.hidden })
export const activeCategories = (p: CategoryPrefs, used: string[] = []) =>
  mergeCategories([...ALL_CATEGORIES, ...p.custom].filter(c => !p.hidden.includes(c)), used).sort((a, b) => a.localeCompare(b, 'es'))
export function addToPrefs(p: CategoryPrefs, name: string): CategoryPrefs {
  const hidden = p.hidden.filter(c => c !== name)
  return { hidden, custom: ALL_CATEGORIES.includes(name) || p.custom.includes(name) ? p.custom : [...p.custom, name] }
}
export function dropFromPrefs(p: CategoryPrefs, name: string): CategoryPrefs {
  return { custom: p.custom.filter(c => c !== name), hidden: ALL_CATEGORIES.includes(name) ? mergeCategories(p.hidden, [name]) : p.hidden }
}
