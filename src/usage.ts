export type Usage = { prompt: number; completion: number }

export function readUsage(u: any): Usage | null {
  if (!u) return null
  return { prompt: u.prompt_tokens ?? 0, completion: u.completion_tokens ?? 0 }
}

// passes bytes through untouched, peeks at the sse events on the way
export function usageTap(done: (u: Usage | null) => void) {
  const dec = new TextDecoder()
  let usage: Usage | null = null
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) {
      ctrl.enqueue(chunk)
      for (const line of dec.decode(chunk).split('\n')) {
        if (!line.startsWith('data: ') || line === 'data: [DONE]') continue
        const evt = JSON.parse(line.slice(6))
        console.log('evt', JSON.stringify(evt.choices?.[0]?.delta))
        if (evt.usage) usage = readUsage(evt.usage)
      }
    },
    flush() {
      done(usage)
    },
  })
}
