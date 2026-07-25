// Prometheus text format by hand. It's just lines:
//   # HELP name text
//   # TYPE name counter
//   name{a="b"} 42
// not worth a dependency for a handful of counters.

type Labels = Record<string, string>
type Series = { labels: Labels; value: number }

const fmtLabels = (labels: Labels) => {
  const parts = Object.entries(labels).map(([k, v]) => `${k}="${v}"`)
  return parts.length ? `{${parts.join(',')}}` : ''
}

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
      const lines = [`# HELP ${name} ${help}`, `# TYPE ${name} counter`]
      for (const s of series.values()) lines.push(`${name}${fmtLabels(s.labels)} ${s.value}`)
      return lines.join('\n')
    },
  }
}

export const requestsTotal = counter('llm_proxy_requests_total', 'Proxied requests by project, model and upstream status.')
export const tokensTotal = counter('llm_proxy_tokens_total', 'Tokens reported by the upstream, type is prompt or completion.')
export const costTotal = counter('llm_proxy_cost_usd_total', 'Cost in USD, priced from prices.json at request time.')
export const upstreamErrors = counter('llm_proxy_upstream_errors_total', 'Upstream requests that failed without a response.')

const all = [requestsTotal, tokensTotal, costTotal, upstreamErrors]

export function renderMetrics() {
  return all.map((m) => m.render()).join('\n') + '\n'
}
