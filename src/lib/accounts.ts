export type AccountRow = { id: string; name: string; bank: string; balance: number; type: string }
export const isCard = (a: { type: string }) => a.type === 'credit_card'

/** En el estado de tarjeta cada línea empieza con la referencia (2 a 6 dígitos).
 *  En el de cuenta, si hay número al inicio, es la fecha de la compra: DDMMAA. */
export function isCardLine(description: string): boolean {
  return /^\d{2,6}(\s|$)/.test(description.trim()) && !/^[0-3]\d[01]\d2\d\s/.test(description.trim())
}
