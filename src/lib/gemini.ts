// gemini-2.0-flash fue apagado por Google el 1 de junio de 2026.
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash'
// Si el principal está saturado, sin cupo o ya no existe, se prueba con estos en orden
export const GEMINI_FALLBACKS = [...new Set([GEMINI_MODEL, 'gemini-3.6-flash', 'gemini-3.5-flash-lite'])]
