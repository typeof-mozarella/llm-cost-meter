// Re-price logged requests with the current price table.
//   npm run recalc -- [--since 2026-07-01] [--model name] [--prices file.json] [--apply]
// without --apply it only prints what would change.
//
// half done:
// - always uses today's prices for all of history, prices.json has no effective dates yet
// - doesn't re-check budgets/alerts after rewriting costs
// - no --project / --key filter yet
// - one UPDATE per row inside a transaction. fine for thousands of rows, not millions
import { parseArgs } from 'node:util'
import { config } from '../config.ts'
import { pool } from '../db.ts'
import { costOf, findPrice, loadPrices } from '../pricing.ts'

const { values } = parseArgs({
  options: {
    since: { type: 'string' },
    model: { type: 'string' },
    prices: { type: 'string', default: config.pricesFile },
    apply: { type: 'boolean', default: false },
  },
})

const prices = loadPrices(values.prices)

const where = ['prompt_tokens is not null']
const params: unknown[] = []
if (values.since) {
  params.push(values.since)
  where.push(`ts >= $${params.length}`)
}
if (values.model) {
  params.push(values.model)
  where.push(`model = $${params.length}`)
}

const { rows } = await pool.query(
  `select id, model, prompt_tokens, completion_tokens, cost_usd
   from requests where ${where.join(' and ')} order by id`,
  params,
)

type Sum = { rows: number; changed: number; before: number; after: number }
const byModel = new Map<string, Sum>()
const updates: [number, number][] = []
const unpriced = new Set<string>()

for (const r of rows) {
  const price = r.model ? findPrice(prices, r.model) : null
  if (!price) {
    unpriced.add(r.model ?? '(no model)')
    continue
  }
  const cost = costOf(price, { prompt: r.prompt_tokens, completion: r.completion_tokens ?? 0 }) ?? 0
  const old = r.cost_usd ?? 0
  const s = byModel.get(r.model) ?? { rows: 0, changed: 0, before: 0, after: 0 }
  s.rows++
  s.before += old
  s.after += cost
  // column is numeric(14, 8), anything below that is rounding noise
  if (r.cost_usd == null || Math.abs(old - cost) >= 1e-8) {
    s.changed++
    updates.push([r.id, cost])
  }
  byModel.set(r.model, s)
}

console.table(
  [...byModel].map(([model, s]) => ({
    model,
    rows: s.rows,
    changed: s.changed,
    before: s.before.toFixed(6),
    after: s.after.toFixed(6),
  })),
)
if (unpriced.size) console.warn('no price, skipped:', [...unpriced].join(', '))

if (!values.apply) {
  console.log(`${updates.length} rows would change (dry run, --apply to write)`)
} else if (updates.length) {
  const client = await pool.connect()
  try {
    await client.query('begin')
    for (const [id, cost] of updates) {
      await client.query('update requests set cost_usd = $2 where id = $1', [id, cost])
    }
    await client.query('commit')
    console.log(`updated ${updates.length} rows`)
  } catch (err) {
    await client.query('rollback')
    throw err
  } finally {
    client.release()
  }
} else {
  console.log('nothing to update')
}

await pool.end()
