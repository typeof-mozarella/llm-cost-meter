import { config } from './config.ts'
import { pool } from './db.ts'
import type { ApiKey } from './keys.ts'
import { budgetUsed } from './metrics.ts'

// calendar month in the db timezone (utc in the compose setup)
export async function monthSpend(keyId: number) {
  const { rows } = await pool.query(
    `select coalesce(sum(cost_usd), 0) as spend from requests
     where key_id = $1 and ts >= date_trunc('month', now())`,
    [keyId],
  )
  return rows[0].spend
}

// before forwarding. one query per request, fine at my volume
// TODO keep spend in memory and resync every now and then
export async function overBudget(key: ApiKey) {
  if (key.monthly_budget_usd == null) return false
  return (await monthSpend(key.id)) >= key.monthly_budget_usd
}

// after the request is logged
export async function checkAlerts(key: ApiKey) {
  if (key.monthly_budget_usd == null) return
  const spend = await monthSpend(key.id)
  const budget = key.monthly_budget_usd
  budgetUsed.set({ project: key.project, key: key.name }, spend / budget)
  if (spend >= budget) await alert(key, 'exceeded', spend, budget)
  else if (spend >= budget * key.alert_ratio) await alert(key, 'threshold', spend, budget)
}

async function alert(key: ApiKey, kind: 'threshold' | 'exceeded', spend: number, budget: number) {
  // once per key/kind/month, the unique constraint does the dedup
  const { rowCount } = await pool.query(
    `insert into alerts (key_id, kind, month, spend_usd, budget_usd)
     values ($1, $2, date_trunc('month', now())::date, $3, $4)
     on conflict do nothing`,
    [key.id, kind, spend, budget],
  )
  if (!rowCount) return

  const text = `budget ${kind}: ${key.project}/${key.name} spent $${Number(spend).toFixed(4)} of $${budget} this month`
  console.warn(text)
  if (!config.alertWebhook) return
  // slack-ish payload, "text" is what most webhook receivers want
  fetch(config.alertWebhook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, kind, project: key.project, key: key.name, spend_usd: spend, budget_usd: budget }),
  }).catch((err) => console.error('alert webhook failed:', err.message))
}
