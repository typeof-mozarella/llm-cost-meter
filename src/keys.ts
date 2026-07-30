import { createHash, randomBytes } from 'node:crypto'
import { pool } from './db.ts'

export type ApiKey = {
  id: number
  name: string
  project: string
  monthly_budget_usd: number | null
  alert_ratio: number
}

// only the hash goes into the db, the key itself is shown once on creation
export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex')
export const newKey = () => 'lcm_' + randomBytes(24).toString('base64url')

// keys barely change, no point hitting pg on every request
// TODO this grows forever if someone sprays random tokens at it
const cache = new Map<string, { key: ApiKey | null; at: number }>()
const TTL = 60_000

export async function lookupKey(token: string): Promise<ApiKey | null> {
  const hash = hashKey(token)
  const hit = cache.get(hash)
  if (hit && Date.now() - hit.at < TTL) return hit.key
  const { rows } = await pool.query<ApiKey>(
    `select id, name, project, monthly_budget_usd, alert_ratio
     from api_keys where key_hash = $1 and not disabled`,
    [hash],
  )
  const key = rows[0] ?? null
  cache.set(hash, { key, at: Date.now() })
  return key
}
