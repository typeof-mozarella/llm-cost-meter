import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { config } from './config.ts'
import { renderMetrics } from './metrics.ts'
import { proxy, reloadPrices } from './proxy.ts'

const app = new Hono()

app.get('/', (c) => c.text('llm-cost-meter'))
app.get('/health', (c) => c.json({ ok: true }))
app.get('/metrics', (c) =>
  c.text(renderMetrics(), 200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' }),
)
app.all('/v1/*', proxy)

// edit prices.json, then kill -HUP
process.on('SIGHUP', () => {
  try {
    reloadPrices()
  } catch (err) {
    console.error('bad price table, keeping the old one:', (err as Error).message)
  }
})

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`listening on :${info.port} -> ${config.upstream}`)
})
