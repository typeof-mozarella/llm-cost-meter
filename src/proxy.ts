import type { Context } from 'hono'
import { config } from './config.ts'

// hop-by-hop + stuff fetch sets itself
const DROP_REQ = ['host', 'connection', 'keep-alive', 'content-length', 'transfer-encoding', 'te', 'upgrade', 'accept-encoding']
// fetch already decoded the body, so content-encoding/length would be lies
const DROP_RES = ['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']

export async function proxy(c: Context) {
  const url = new URL(c.req.url)
  const headers = new Headers(c.req.raw.headers)
  for (const h of DROP_REQ) headers.delete(h)
  if (config.upstreamKey) headers.set('authorization', `Bearer ${config.upstreamKey}`)

  const hasBody = !['GET', 'HEAD'].includes(c.req.method)
  const res = await fetch(config.upstream + url.pathname + url.search, {
    method: c.req.method,
    headers,
    body: hasBody ? await c.req.text() : undefined,
    signal: c.req.raw.signal,
  })

  const out = new Headers(res.headers)
  for (const h of DROP_RES) out.delete(h)

  // const body = await res.text()
  // return new Response(body, {
  //   status: res.status,
  //   headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  // })

  // just hand the stream over, works for SSE and plain json alike
  return new Response(res.body, { status: res.status, headers: out })
}
