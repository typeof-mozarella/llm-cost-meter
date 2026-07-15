import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { config } from './config.ts'
import { proxy, reloadPrices } from './proxy.ts'

const app = new Hono()

app.get('/', (c) => c.text('llm-cost-meter'))
app.get('/health', (c) => c.json({ ok: true }))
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
