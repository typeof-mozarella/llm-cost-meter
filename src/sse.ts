// Splits a byte stream into sse `data:` payloads. Reads can end anywhere, mid-line or
// even mid utf-8 char, so the unfinished tail stays in `buf` until the next push.
// (multi-line data fields don't show up in openai-style streams, not handling them)
export function sseDataParser(onData: (data: string) => void) {
  const dec = new TextDecoder()
  let buf = ''

  const line = (l: string) => {
    if (l.endsWith('\r')) l = l.slice(0, -1)
    if (l.startsWith('data:')) onData(l.slice(5).trimStart())
  }

  return {
    push(chunk: Uint8Array) {
      buf += dec.decode(chunk, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) !== -1) {
        line(buf.slice(0, i))
        buf = buf.slice(i + 1)
      }
    },
    end() {
      buf += dec.decode()
      if (buf) line(buf)
      buf = ''
    },
  }
}
