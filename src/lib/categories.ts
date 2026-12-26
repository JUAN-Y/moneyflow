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
