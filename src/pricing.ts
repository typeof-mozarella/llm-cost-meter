import { readFileSync } from 'node:fs'
import type { Usage } from './usage.ts'

// USD per 1M tokens
export type Price = { input: number; output: number }
export type PriceTable = { updated?: string; models: Record<string, Price> }

export function loadPrices(file: string): PriceTable {
  const table = JSON.parse(readFileSync(file, 'utf8'))
  if (!table.models) throw new Error(`${file}: no "models" in price table`)
  return table
}

export function findPrice(table: PriceTable, model: string): Price | null {
  if (table.models[model]) return table.models[model]
  // dated snapshots (foo-2025-01-01) and prefixes like "local/". longest wins,
  // otherwise "foo-mini-2025-01-01" gets the "foo" price
  let best: string | null = null
  for (const name of Object.keys(table.models)) {
    if (model.startsWith(name) && (!best || name.length > best.length)) best = name
  }
  return best ? table.models[best] : null
}

export function costOf(price: Price | null, u: Usage | null): number | null {
  if (!price || !u) return null
  return (u.prompt * price.input + u.completion * price.output) / 1_000_000
}
