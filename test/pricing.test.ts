import { describe, expect, it } from 'vitest'
import { costOf, findPrice, type PriceTable } from '../src/pricing.ts'

const table: PriceTable = {
  models: {
    'big-model': { input: 2, output: 8 },
    'big-model-mini': { input: 0.4, output: 1.6 },
    'local/': { input: 0, output: 0 },
  },
}

describe('findPrice', () => {
  it('exact match', () => {
    expect(findPrice(table, 'big-model')).toEqual({ input: 2, output: 8 })
  })

  it('dated snapshot uses the longest matching prefix', () => {
    expect(findPrice(table, 'big-model-mini-2026-05-01')).toEqual({ input: 0.4, output: 1.6 })
    expect(findPrice(table, 'big-model-2026-05-01')).toEqual({ input: 2, output: 8 })
  })

  it('prefix entries', () => {
    expect(findPrice(table, 'local/whatever-7b')).toEqual({ input: 0, output: 0 })
  })

  it('unknown model', () => {
    expect(findPrice(table, 'nope')).toBeNull()
  })
})

describe('costOf', () => {
  it('per million tokens', () => {
    expect(costOf({ input: 2, output: 8 }, { prompt: 1000, completion: 500 })).toBeCloseTo(0.006, 10)
  })

  it('null without price or usage', () => {
    expect(costOf(null, { prompt: 1, completion: 1 })).toBeNull()
    expect(costOf({ input: 1, output: 1 }, null)).toBeNull()
  })
})
