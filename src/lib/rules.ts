// Reglas de categoría por usuario (tabla category_rules)
export type Rule = { keyword: string; category: string }

/** Deja el comercio en una forma estable aunque el banco cambie fecha, prefijo o ciudad. */
export function ruleKey(merchant: string): string {
  return merchant
    .toUpperCase()
    .replace(/^\d{6}\s+/, '')
    .replace(/^DLO\*/, '')
    .replace(/\s*(SANTO DOMINGO|STO DGO|DISTRITO NACI).*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
}

export function applyRules<T extends { merchant: string; description: string; category?: string }>(txs: T[], rules: Rule[]): T[] {
  const byKey = new Map(rules.map(r => [r.keyword, r.category]))
  return txs.map(t => {
    const category = byKey.get(ruleKey(t.merchant || t.description))
    return category ? { ...t, category } : t
  })
}
