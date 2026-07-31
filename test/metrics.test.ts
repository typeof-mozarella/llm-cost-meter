import { describe, expect, it } from 'vitest'
import { counter, histogram } from '../src/metrics.ts'

describe('metrics text format', () => {
  it('counter with escaped labels', () => {
    const c = counter('x_total', 'Some help.\nsecond line')
    c.inc({ project: 'a"b\\c' })
    c.inc({ project: 'a"b\\c' }, 2)
    expect(c.render()).toBe(
      ['# HELP x_total Some help.\\nsecond line', '# TYPE x_total counter', 'x_total{project="a\\"b\\\\c"} 3'].join('\n'),
    )
  })

  it('histogram buckets are cumulative', () => {
    const h = histogram('lat_seconds', 'Latency.', [1, 5])
    h.observe({ m: 'a' }, 0.5)
    h.observe({ m: 'a' }, 3)
    h.observe({ m: 'a' }, 30)
    const lines = h.render().split('\n')
    expect(lines).toContain('lat_seconds_bucket{m="a",le="1"} 1')
    expect(lines).toContain('lat_seconds_bucket{m="a",le="5"} 2')
    expect(lines).toContain('lat_seconds_bucket{m="a",le="+Inf"} 3')
    expect(lines).toContain('lat_seconds_sum{m="a"} 33.5')
    expect(lines).toContain('lat_seconds_count{m="a"} 3')
  })
})
