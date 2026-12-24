/** Fecha local AAAA-MM-DD (toISOString adelanta el día por la noche en RD). */
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
