import { sseDataParser } from './sse.ts'

export type Usage = { prompt: number; completion: number }

export function readUsage(u: any): Usage | null {
  if (!u) return null
  return { prompt: u.prompt_tokens ?? 0, completion: u.completion_tokens ?? 0 }
}

// for upstreams that don't report usage. ~4 chars per token for english, way off
// for code and other languages, but better than a null in the cost column
export const estimateTokens = (s: string) => (s ? Math.ceil(s.length / 4) : 0)

// passes bytes through untouched, peeks at the sse events on the way.
// `text` is the streamed content, only used for estimating when usage never shows up
export function usageTap(done: (u: Usage | null, text: string) => void) {
  let usage: Usage | null = null
  let text = ''
  const parser = sseDataParser((data) => {
    if (data === '[DONE]') return
    let evt: any
    try {
      evt = JSON.parse(data)
    } catch {
      return
    }
    if (evt.usage) usage = readUsage(evt.usage)
    for (const ch of evt.choices ?? []) {
      if (typeof ch.delta?.content === 'string') text += ch.delta.content
    }
  })
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) {
      ctrl.enqueue(chunk)
      parser.push(chunk)
    },
    flush() {
      parser.end()
      done(usage, text)
    },
  })
}
