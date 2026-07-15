import type { Context } from 'hono'
import { config } from './config.ts'
import { readUsage, usageTap } from './usage.ts'

// hop-by-hop + stuff fetch sets itself
const DROP_REQ = ['host', 'connection', 'keep-alive', 'content-length', 'transfer-encoding', 'te', 'upgrade', 'accept-encoding']
// fetch already decoded the body, so content-encoding/length would be lies
const DROP_RES = ['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']

export async function proxy(c: Context) {
  const url = new URL(c.req.url)
  const headers = new Headers(c.req.raw.headers)
  for (const h of DROP_REQ) headers.delete(h)
  if (config.upstreamKey) headers.set('authorization', `Bearer ${config.upstreamKey}`)

  let body: string | undefined
  let model = ''
  if (!['GET', 'HEAD'].includes(c.req.method)) {
    body = await c.req.text()
    try {
      const json = JSON.parse(body)
      model = json.model ?? ''
      if (json.stream) {
        // otherwise there is no usage in the stream at all
        json.stream_options = { ...json.stream_options, include_usage: true }
        body = JSON.stringify(json)
      }
    } catch {
      // not json, pass along
    }
  }

  const res = await fetch(config.upstream + url.pathname + url.search, {
    method: c.req.method,
    headers,
    body,
    signal: c.req.raw.signal,
  })

  const out = new Headers(res.headers)
  for (const h of DROP_RES) out.delete(h)

  const type = res.headers.get('content-type') ?? ''
  if (type.includes('text/event-stream') && res.body) {
    const stream = res.body.pipeThrough(usageTap((u) => console.log('usage', model, u)))
    return new Response(stream, { status: res.status, headers: out })
  }

  if (type.includes('application/json')) {
    const text = await res.text()
    try {
      console.log('usage', model, readUsage(JSON.parse(text).usage))
    } catch {}
    return new Response(text, { status: res.status, headers: out })
  }

  return new Response(res.body, { status: res.status, headers: out })
}
