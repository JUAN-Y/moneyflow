// Reglas de categoría por usuario (tabla category_rules)
export type Rule = { keyword: string; category: string }

/** Deja el comercio en una forma estable aunque el banco cambie fecha, prefijo o ciudad. */
export function ruleKey(merchant: string): string {
  return merchant
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/^\d{1,6}\s+/, '')
    .replace(/^DLO\*/, '')
    .replace(/\s*(SANTO DOMINGO|STO DGO|DISTRITO NACI).*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
}

export function applyRules<T extends { merchant: string; description: string; category?: string }>(txs: T[], rules: Rule[]): T[] {
  // La palabra clave más larga es la más específica
  const sorted = [...rules].sort((a, b) => b.keyword.length - a.keyword.length)
  return txs.map(t => {
    const text = (t.description || t.merchant).toUpperCase().replace(/\s+/g, ' ')
    const key = ruleKey(t.merchant || t.description)
    const rule = sorted.find(r => key === r.keyword) ?? sorted.find(r => text.includes(r.keyword))
    return rule ? { ...t, category: rule.category } : t
  })
}
