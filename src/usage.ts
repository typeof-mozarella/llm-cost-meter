import { sseDataParser } from './sse.ts'

export type Usage = { prompt: number; completion: number }

export function readUsage(u: any): Usage | null {
  if (!u) return null
  return { prompt: u.prompt_tokens ?? 0, completion: u.completion_tokens ?? 0 }
}

// passes bytes through untouched, peeks at the sse events on the way
export function usageTap(done: (u: Usage | null) => void) {
  let usage: Usage | null = null
  const parser = sseDataParser((data) => {
    if (data === '[DONE]') return
    let evt: any
    try {
      evt = JSON.parse(data)
    } catch {
      return
    }
    console.log('evt', JSON.stringify(evt.choices?.[0]?.delta))
    if (evt.usage) usage = readUsage(evt.usage)
  })
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) {
      ctrl.enqueue(chunk)
      parser.push(chunk)
    },
    flush() {
      parser.end()
      done(usage)
    },
  })
}
