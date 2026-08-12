import pg from 'pg'
import { config } from './config.ts'

// numeric comes back as a string by default (no precision loss, sure). "10.5" >= "5.0000" is
// false in js, which made budgets useless past $9.99. dollars with 8 decimals fit a double fine.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, parseFloat)

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 })

pool.on('error', (err) => console.error('pg pool error', err.message))

export type RequestRow = {
  keyId: number | null
  project: string
  endpoint: string
  model: string | null
  status: number
  stream: boolean
  promptTokens: number | null
  completionTokens: number | null
  costUsd: number | null
  estimated: boolean
  latencyMs: number
}

export async function logRequest(r: RequestRow) {
  await pool.query(
    `insert into requests (key_id, project, endpoint, model, status, stream, prompt_tokens, completion_tokens, cost_usd, estimated, latency_ms)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [r.keyId, r.project, r.endpoint, r.model, r.status, r.stream, r.promptTokens, r.completionTokens, r.costUsd, r.estimated, r.latencyMs],
  )
}
