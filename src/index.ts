import { Hono } from 'hono'
import { serve } from '@hono/node-server'

const UPSTREAM = (process.env.UPSTREAM_URL ?? 'http://localhost:4010').replace(/\/$/, '')

const app = new Hono()

app.get('/', (c) => c.text('llm-cost-meter'))
app.get('/health', (c) => c.json({ ok: true }))

// forward everything under /v1 as is
// TODO streaming, this waits for the whole body
app.all('/v1/*', async (c) => {
  const url = new URL(c.req.url)
  const headers = new Headers(c.req.raw.headers)
  headers.delete('host')

  const res = await fetch(UPSTREAM + url.pathname + url.search, {
    method: c.req.method,
    headers,
    body: ['GET', 'HEAD'].includes(c.req.method) ? undefined : await c.req.text(),
  })
  const body = await res.text()
  return new Response(body, {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  })
})

const port = Number(process.env.PORT ?? 8787)
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`listening on :${info.port} -> ${UPSTREAM}`)
})
