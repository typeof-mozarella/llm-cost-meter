// Fake OpenAI-compatible upstream for local testing. No deps, just node:http.
//   node mock/upstream.ts            (listens on :4010)
// models: mock-small, mock-large, mock-slow (slow stream), mock-error (always 500)
// MOCK_CHOP=1 splits stream writes at random byte offsets, like a bad network would
// MOCK_NO_USAGE=1 ignores stream_options.include_usage, like some self-hosted servers
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'

const PORT = Number(process.env.MOCK_PORT ?? 4010)
const MODELS = ['mock-small', 'mock-large', 'mock-slow', 'mock-error']
const CHOP = process.env.MOCK_CHOP === '1'
const NO_USAGE = process.env.MOCK_NO_USAGE === '1'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// close enough to a tokenizer for testing
const tokens = (s: string) => Math.max(1, Math.ceil(s.length / 4))

async function readJson(req: IncomingMessage): Promise<any> {
  let raw = ''
  for await (const chunk of req) raw += chunk
  try {
    return JSON.parse(raw || '{}')
  } catch {
    return null
  }
}

async function write(res: ServerResponse, s: string) {
  if (!CHOP) return void res.write(s)
  const buf = Buffer.from(s)
  for (let at = 0; at < buf.length; ) {
    const n = 1 + Math.floor(Math.random() * 40)
    res.write(buf.subarray(at, at + n))
    at += n
    await sleep(1)
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

function answerFor(messages: any[]): string {
  const last = [...(messages ?? [])].reverse().find((m) => m.role === 'user')
  const q = typeof last?.content === 'string' ? last.content : 'nothing'
  return `This is a mock answer to "${q.slice(0, 80)}". It has a few sentences so the stream has something to chop up. Nothing here costs money.`
}

async function chat(req: IncomingMessage, res: ServerResponse) {
  const body = await readJson(req)
  if (!body) return send(res, 400, { error: { message: 'invalid json', type: 'invalid_request_error' } })
  const model = body.model ?? 'mock-small'
  if (!MODELS.includes(model)) {
    return send(res, 404, { error: { message: `model ${model} not found`, type: 'invalid_request_error' } })
  }
  if (model === 'mock-error') {
    return send(res, 500, { error: { message: 'mock upstream exploded', type: 'server_error' } })
  }

  const id = 'chatcmpl-' + randomUUID().slice(0, 8)
  const created = Math.floor(Date.now() / 1000)
  const text = answerFor(body.messages)
  const usage = {
    prompt_tokens: tokens(JSON.stringify(body.messages ?? [])),
    completion_tokens: tokens(text),
    total_tokens: 0,
  }
  usage.total_tokens = usage.prompt_tokens + usage.completion_tokens

  if (!body.stream) {
    return send(res, 200, {
      id,
      object: 'chat.completion',
      created,
      model,
      choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      usage,
    })
  }

  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
  const chunk = (delta: object, finish: string | null = null) =>
    `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`

  const delay = model === 'mock-slow' ? 250 : 15
  await write(res, chunk({ role: 'assistant', content: '' }))
  for (const word of text.split(/(?<= )/)) {
    await sleep(delay)
    await write(res, chunk({ content: word }))
  }
  await write(res, chunk({}, 'stop'))
  // like the real thing: usage only arrives if you ask for it
  if (body.stream_options?.include_usage && !NO_USAGE) {
    await write(res, `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [], usage })}\n\n`)
  }
  await write(res, 'data: [DONE]\n\n')
  res.end()
}

async function embeddings(req: IncomingMessage, res: ServerResponse) {
  const body = await readJson(req)
  const input: string[] = Array.isArray(body?.input) ? body.input : [String(body?.input ?? '')]
  const prompt = input.reduce((n, s) => n + tokens(s), 0)
  send(res, 200, {
    object: 'list',
    model: body?.model ?? 'mock-embed',
    data: input.map((s, index) => ({
      object: 'embedding',
      index,
      embedding: Array.from({ length: 8 }, (_, i) => Math.sin(s.length + i)),
    })),
    usage: { prompt_tokens: prompt, total_tokens: prompt },
  })
}

const server = createServer(async (req, res) => {
  console.log(req.method, req.url)
  const path = (req.url ?? '/').split('?')[0]
  if (req.method === 'GET' && path === '/v1/models') {
    return send(res, 200, { object: 'list', data: [...MODELS, 'mock-embed'].map((id) => ({ id, object: 'model', owned_by: 'mock' })) })
  }
  if (req.method === 'POST' && path === '/v1/chat/completions') return chat(req, res)
  if (req.method === 'POST' && path === '/v1/embeddings') return embeddings(req, res)
  // stand-in for a slack/whatever webhook, point ALERT_WEBHOOK_URL here
  if (req.method === 'POST' && path === '/hook') {
    console.log('hook:', JSON.stringify(await readJson(req)))
    return send(res, 200, { ok: true })
  }
  send(res, 404, { error: { message: `no route ${req.method} ${path}` } })
})

server.listen(PORT, () => console.log(`mock upstream on :${PORT}`))
