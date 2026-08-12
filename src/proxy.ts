import type { Context } from 'hono'
import { checkAlerts, overBudget } from './budget.ts'
import { config } from './config.ts'
import { logRequest } from './db.ts'
import { lookupKey } from './keys.ts'
import { budgetRejections, costTotal, requestDuration, requestsTotal, tokensTotal, upstreamErrors } from './metrics.ts'
import { costOf, findPrice, loadPrices } from './pricing.ts'
import { estimateTokens, readUsage, usageTap, type Usage } from './usage.ts'

// hop-by-hop + stuff fetch sets itself
const DROP_REQ = ['host', 'connection', 'keep-alive', 'content-length', 'transfer-encoding', 'te', 'upgrade', 'accept-encoding']
// fetch already decoded the body, so content-encoding/length would be lies
const DROP_RES = ['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']

let prices = loadPrices(config.pricesFile)
export function reloadPrices() {
  prices = loadPrices(config.pricesFile)
  console.log(`prices reloaded (${Object.keys(prices.models).length} models)`)
}

export async function proxy(c: Context) {
  const started = Date.now()
  const url = new URL(c.req.url)

  const token = c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const key = token ? await lookupKey(token) : null
  if (!key && config.requireKey) {
    return c.json({ error: { message: 'unknown api key', type: 'invalid_request_error', code: 'invalid_api_key' } }, 401)
  }
  if (key && (await overBudget(key))) {
    budgetRejections.inc({ project: key.project })
    return c.json(
      { error: { message: `monthly budget exceeded for key "${key.name}"`, type: 'budget_exceeded', code: 'budget_exceeded' } },
      429,
    )
  }

  const headers = new Headers(c.req.raw.headers)
  for (const h of DROP_REQ) headers.delete(h)
  // client's key is ours, never forward it
  headers.delete('authorization')
  if (config.upstreamKey) headers.set('authorization', `Bearer ${config.upstreamKey}`)

  let body: string | undefined
  let model: string | null = null
  let stream = false
  let promptText = ''
  if (!['GET', 'HEAD'].includes(c.req.method)) {
    body = await c.req.text()
    try {
      const json = JSON.parse(body)
      model = json.model ?? null
      if (json.stream) {
        promptText = JSON.stringify(json.messages ?? json.prompt ?? '')
        stream = true
        // otherwise there is no usage in the stream at all
        json.stream_options = { ...json.stream_options, include_usage: true }
        body = JSON.stringify(json)
      }
    } catch {
      // not json, pass along
    }
  }

  let res: Response
  try {
    res = await fetch(config.upstream + url.pathname + url.search, {
      method: c.req.method,
      headers,
      body,
      signal: c.req.raw.signal,
    })
  } catch (err) {
    if (c.req.raw.signal.aborted) throw err
    console.error('upstream fetch failed:', (err as Error).message)
    upstreamErrors.inc()
    return c.json({ error: { message: 'upstream unreachable', type: 'proxy_error' } }, 502)
  }

  const out = new Headers(res.headers)
  for (const h of DROP_RES) out.delete(h)

  const record = (usage: Usage | null, streamedText?: string) => {
    // listing models etc isn't interesting
    if (c.req.method === 'GET') return
    // some local servers ignore include_usage. guess rather than log a free request
    let estimated = false
    if (!usage && stream && res.ok) {
      usage = { prompt: estimateTokens(promptText), completion: estimateTokens(streamedText ?? '') }
      estimated = true
    }
    const project = key?.project ?? 'anon'
    const price = model ? findPrice(prices, model) : null
    if (model && !price) console.warn(`no price for ${model}`)
    const cost = costOf(price, usage)
    const latencyMs = Date.now() - started

    const labels = { project, model: model ?? '' }
    requestsTotal.inc({ ...labels, status: String(res.status) })
    requestDuration.observe({ model: model ?? '', stream: String(stream) }, latencyMs / 1000)
    if (usage) {
      tokensTotal.inc({ ...labels, type: 'prompt' }, usage.prompt)
      tokensTotal.inc({ ...labels, type: 'completion' }, usage.completion)
    }
    if (cost) costTotal.inc(labels, cost)

    logRequest({
      keyId: key?.id ?? null,
      project,
      endpoint: url.pathname,
      model,
      status: res.status,
      stream,
      promptTokens: usage?.prompt ?? null,
      completionTokens: usage?.completion ?? null,
      costUsd: cost,
      estimated,
      latencyMs,
    })
      .then(() => key && checkAlerts(key))
      .catch((err) => console.error('failed to log request', err.message))
  }

  const type = res.headers.get('content-type') ?? ''
  if (type.includes('text/event-stream') && res.body) {
    const tapped = res.body.pipeThrough(usageTap(record))
    return new Response(tapped, { status: res.status, headers: out })
  }

  if (type.includes('application/json')) {
    const text = await res.text()
    let usage: Usage | null = null
    try {
      usage = readUsage(JSON.parse(text).usage)
    } catch {}
    record(usage)
    return new Response(text, { status: res.status, headers: out })
  }

  record(null)
  return new Response(res.body, { status: res.status, headers: out })
}
