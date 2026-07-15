import pg from 'pg'
import { config } from './config.ts'

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 })

pool.on('error', (err) => console.error('pg pool error', err.message))

export type RequestRow = {
  endpoint: string
  model: string | null
  status: number
  stream: boolean
  promptTokens: number | null
  completionTokens: number | null
  latencyMs: number
}

export async function logRequest(r: RequestRow) {
  await pool.query(
    `insert into requests (endpoint, model, status, stream, prompt_tokens, completion_tokens, latency_ms)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [r.endpoint, r.model, r.status, r.stream, r.promptTokens, r.completionTokens, r.latencyMs],
  )
}
