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
