// Prometheus text format by hand. It's just lines:
//   # HELP name text
//   # TYPE name counter
//   name{a="b"} 42
// not worth a dependency for a handful of counters.

type Labels = Record<string, string>
type Series = { labels: Labels; value: number }

// label values: backslash, double quote and newline need escaping. help text: only backslash + newline
const escLabel = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"')
const escHelp = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n')

const fmtLabels = (labels: Labels) => {
  const parts = Object.entries(labels).map(([k, v]) => `${k}="${escLabel(v)}"`)
  return parts.length ? `{${parts.join(',')}}` : ''
}

const header = (name: string, help: string, type: string) => [`# HELP ${name} ${escHelp(help)}`, `# TYPE ${name} ${type}`]

export function counter(name: string, help: string) {
  const series = new Map<string, Series>()
  return {
    inc(labels: Labels = {}, by = 1) {
      const id = JSON.stringify(labels)
      const s = series.get(id)
      if (s) s.value += by
      else series.set(id, { labels, value: by })
    },
    render() {
      const lines = header(name, help, 'counter')
      for (const s of series.values()) lines.push(`${name}${fmtLabels(s.labels)} ${s.value}`)
      return lines.join('\n')
    },
  }
}

export function gauge(name: string, help: string) {
  const series = new Map<string, Series>()
  return {
    set(labels: Labels, value: number) {
      series.set(JSON.stringify(labels), { labels, value })
    },
    render() {
      const lines = header(name, help, 'gauge')
      for (const s of series.values()) lines.push(`${name}${fmtLabels(s.labels)} ${s.value}`)
      return lines.join('\n')
    },
  }
}

export function histogram(name: string, help: string, buckets: number[]) {
  const series = new Map<string, { labels: Labels; counts: number[]; sum: number; count: number }>()
  return {
    observe(labels: Labels, value: number) {
      const id = JSON.stringify(labels)
      let s = series.get(id)
      if (!s) series.set(id, (s = { labels, counts: buckets.map(() => 0), sum: 0, count: 0 }))
      // stored per bucket, made cumulative in render()
      const i = buckets.findIndex((b) => value <= b)
      if (i !== -1) s.counts[i]++
      s.sum += value
      s.count++
    },
    render() {
      const lines = header(name, help, 'histogram')
      for (const s of series.values()) {
        let acc = 0
        buckets.forEach((b, i) => {
          acc += s.counts[i]
          lines.push(`${name}_bucket${fmtLabels({ ...s.labels, le: String(b) })} ${acc}`)
        })
        lines.push(`${name}_bucket${fmtLabels({ ...s.labels, le: '+Inf' })} ${s.count}`)
        lines.push(`${name}_sum${fmtLabels(s.labels)} ${s.sum}`)
        lines.push(`${name}_count${fmtLabels(s.labels)} ${s.count}`)
      }
      return lines.join('\n')
    },
  }
}

export const requestsTotal = counter('llm_proxy_requests_total', 'Proxied requests by project, model and upstream status.')
export const tokensTotal = counter('llm_proxy_tokens_total', 'Tokens reported by the upstream, type is prompt or completion.')
export const costTotal = counter('llm_proxy_cost_usd_total', 'Cost in USD, priced from prices.json at request time.')
export const upstreamErrors = counter('llm_proxy_upstream_errors_total', 'Upstream requests that failed without a response.')
export const budgetRejections = counter('llm_proxy_budget_rejections_total', 'Requests refused with 429 because the key is over budget.')
export const budgetUsed = gauge('llm_proxy_budget_used_ratio', 'Month to date spend / monthly budget, per key. Only keys with a budget.')
// whole request incl. the full stream, llm calls are slow so the buckets go high
export const requestDuration = histogram(
  'llm_proxy_request_duration_seconds',
  'Time from request to last byte from the upstream.',
  [0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 30, 60, 120],
)

const all = [requestsTotal, tokensTotal, costTotal, upstreamErrors, budgetRejections, budgetUsed, requestDuration]

export function renderMetrics() {
  return all.map((m) => m.render()).join('\n') + '\n'
}
