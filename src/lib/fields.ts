import type { Field } from '@/components/EditButton'

export const ACCOUNT_FIELDS: Field[] = [
  { key: 'name', label: 'Nombre' },
  { key: 'bank', label: 'Banco' },
  { key: 'balance', label: 'Monto actual (RD$). En una tarjeta, lo disponible', type: 'number' },
  { key: 'type', label: 'Tipo', type: 'select', options: [
    { value: 'checking', label: 'Cuenta corriente' }, { value: 'savings', label: 'Cuenta de ahorros' },
    { value: 'cash', label: 'Efectivo' }, { value: 'credit_card', label: 'Tarjeta de crédito' },
  ] },
]

export const transactionFields = (accounts: { id: string; name: string }[]): Field[] => [
  { key: 'merchant', label: 'Persona o comercio' },
  { key: 'amount', label: 'Monto (RD$)', type: 'number' },
  { key: 'category', label: 'Categoría (escoge una o escribe la tuya)', type: 'category' },
  { key: 'date', label: 'Fecha', type: 'date' },
  { key: 'type', label: 'Tipo', type: 'select', options: [{ value: 'expense', label: 'Gasto' }, { value: 'income', label: 'Ingreso' }] },
  { key: 'account_id', label: 'Cuenta', type: 'select', optional: true, options: [{ value: '', label: 'Sin cuenta' }, ...accounts.map(a => ({ value: a.id, label: a.name }))] },
]

export const DEBT_FIELDS: Field[] = [
  { key: 'name', label: 'Nombre' },
  { key: 'type', label: 'Tipo', type: 'select', options: [
    { value: 'loan', label: 'Préstamo' }, { value: 'credit_card', label: 'Tarjeta de crédito' }, { value: 'other', label: 'Deuda personal u otra' },
  ] },
  { key: 'total_amount', label: 'Monto total (RD$)', type: 'number' },
  { key: 'remaining_amount', label: 'Pendiente (RD$)', type: 'number' },
  { key: 'monthly_payment', label: 'Pago mensual (RD$)', type: 'number' },
  { key: 'due_date', label: 'Vence', type: 'date', optional: true },
]

export const GOAL_FIELDS: Field[] = [
  { key: 'name', label: 'Nombre' },
  { key: 'target_amount', label: 'Meta (RD$)', type: 'number' },
  { key: 'current_amount', label: 'Ahorrado (RD$)', type: 'number' },
  { key: 'deadline', label: 'Fecha', type: 'date', optional: true },
]

export const RECEIVABLE_FIELDS: Field[] = [
  { key: 'debtor_name', label: 'Quién te debe' },
  { key: 'amount', label: 'Monto (RD$)', type: 'number' },
  { key: 'due_date', label: 'Fecha de cobro', type: 'date', optional: true },
]
