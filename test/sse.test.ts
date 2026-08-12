import { describe, expect, it } from 'vitest'
import { sseDataParser } from '../src/sse.ts'
import { usageTap, type Usage } from '../src/usage.ts'

const enc = new TextEncoder()

function feed(chunks: Uint8Array[]) {
  const out: string[] = []
  const p = sseDataParser((d) => out.push(d))
  for (const c of chunks) p.push(c)
  p.end()
  return out
}

// cut a buffer at fixed offsets
function cut(buf: Uint8Array, ...at: number[]) {
  const parts: Uint8Array[] = []
  let prev = 0
  for (const i of [...at, buf.length]) {
    parts.push(buf.subarray(prev, i))
    prev = i
  }
  return parts
}

describe('sseDataParser', () => {
  it('handles events split mid line', () => {
    const raw = enc.encode('data: {"a":1}\n\ndata: {"b":2}\n\ndata: [DONE]\n\n')
    expect(feed(cut(raw, 3, 10, 17, 30))).toEqual(['{"a":1}', '{"b":2}', '[DONE]'])
  })

  it('handles a multibyte char split across reads', () => {
    const raw = enc.encode('data: {"t":"žluťoučký"}\n\n')
    const i = raw.indexOf(0xc5) + 1 // in the middle of ž
    expect(feed(cut(raw, i))).toEqual(['{"t":"žluťoučký"}'])
  })

  it('ignores comments and other fields, accepts crlf', () => {
    const raw = enc.encode(': keepalive\r\nevent: x\r\ndata:{"a":1}\r\n\r\n')
    expect(feed([raw])).toEqual(['{"a":1}'])
  })
})

describe('usageTap', () => {
  it('passes bytes through and finds usage in the last chunk', async () => {
    const body =
      'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n' +
      'data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3}}\n\n' +
      'data: [DONE]\n\n'
    let usage: Usage | null = null
    const src = new Response(body).body!
    const text = await new Response(src.pipeThrough(usageTap((u) => (usage = u)))).text()
    expect(text).toBe(body)
    expect(usage).toEqual({ prompt: 7, completion: 3 })
  })

  it('collects streamed text when there is no usage', async () => {
    const body = 'data: {"choices":[{"delta":{"content":"hel"}}]}\n\ndata: {"choices":[{"delta":{"content":"lo"}}]}\n\n'
    let got: [Usage | null, string] = [null, '']
    await new Response(new Response(body).body!.pipeThrough(usageTap((u, t) => (got = [u, t])))).text()
    expect(got).toEqual([null, 'hello'])
  })
})
