# llm-cost-meter

Small OpenAI-compatible proxy that sits between your apps and an LLM API and writes down what every
request cost, per project and per key. Postgres for the log, `/metrics` for Prometheus.

I wanted to know which of my side projects is eating the API bill. Turns out you need a proxy for that.

Rough. Works for me, see TODO.

## What works

- proxies `/v1/*` to one upstream (anything that speaks the OpenAI API)
- streaming (SSE) passes through untouched, usage is picked out of the stream on the way
  (the proxy asks the upstream for `stream_options.include_usage`)
- every request goes to postgres: project, key, model, tokens, cost, latency
- upstream sends no usage in a stream? tokens get estimated from text length, `estimated = true` in the db
- api keys per project. clients get an `lcm_...` key, the real upstream key never leaves the proxy
- monthly budget per key: 429 once it's spent, alert at a ratio and at 100%
- `/metrics` in Prometheus text format (hand written, see `src/metrics.ts`)
- `prices.json` + a recalc command (half done)
- grafana dashboard in `grafana/dashboard.json`

## Running it

Needs Node 24 (it runs the .ts files directly, no build step) and docker for postgres.

```sh
docker compose up -d          # postgres on 127.0.0.1:5433
cp .env.example .env
npm install
npm run migrate
npm run mock                  # fake upstream on :4010, other terminal
npm run keys -- add my-app    # prints the key once
npm start                     # proxy on :8787
```

Point any OpenAI-compatible client at `http://localhost:8787/v1` with the `lcm_...` key:

```sh
curl localhost:8787/v1/chat/completions \
  -H "authorization: Bearer lcm_..." -H "content-type: application/json" \
  -d '{"model":"mock-small","stream":true,"messages":[{"role":"user","content":"hi"}]}'
```

For a real upstream set `UPSTREAM_URL` and `UPSTREAM_API_KEY` in `.env`. I develop against the mock only.

`REQUIRE_KEY=0` lets requests without a key through, they get logged as project `anon`.

### the mock

`mock/upstream.ts`, plain node:http. Models `mock-small`, `mock-large`, `mock-slow` (slow stream),
`mock-error` (always 500), `mock-embed` for `/v1/embeddings`. Token counts are length/4, close enough.

`MOCK_CHOP=1` cuts the stream at random byte offsets, which is how I found the sse parser bug.
`MOCK_NO_USAGE=1` never sends usage in streams, to exercise the estimate.
`POST /hook` just logs the body, handy as `ALERT_WEBHOOK_URL=http://localhost:4010/hook`.

## Prices

`prices.json`, USD per 1M tokens. Keys are exact model names or prefixes, longest prefix wins, so a dated
snapshot like `foo-mini-2026-05-01` finds `foo-mini` and not `foo`. **The numbers in there are examples**,
copy the real ones from your provider.

Edit, then `kill -HUP <pid>` to reload without a restart.

Fixed a price after the fact:

```sh
npm run recalc -- --since 2026-07-01           # dry run, prints old/new totals per model
npm run recalc -- --since 2026-07-01 --apply
```

## Budgets

```sh
npm run keys -- list
npm run keys -- budget 3 20 0.8    # $20/month for key #3, alert at 80%
npm run keys -- budget 3 off
```

Calendar month in UTC. Alerts go to stdout, the `alerts` table and `ALERT_WEBHOOK_URL` if set
(POST with json, `text` field has the message). One alert per key/kind/month.

## Metrics

`GET /metrics`

- `llm_proxy_requests_total{project,model,status}`
- `llm_proxy_tokens_total{project,model,type}` type = prompt | completion
- `llm_proxy_cost_usd_total{project,model}`
- `llm_proxy_request_duration_seconds` histogram by model/stream, whole request incl. the stream
- `llm_proxy_budget_used_ratio{project,key}`
- `llm_proxy_budget_rejections_total{project}`, `llm_proxy_upstream_errors_total`

Counters live in memory and reset on restart, `increase()` copes. Postgres is the real record.

```yaml
scrape_configs:
  - job_name: llm-cost-meter
    static_configs:
      - targets: ['localhost:8787']
```

Then import `grafana/dashboard.json` and pick the prometheus datasource.

## Tests

`npm test`, a few vitest tests for the sse parser, pricing and the metrics format. The proxy itself
I poke by hand against the mock.

## TODO

- [ ] client disconnects mid stream -> that request never gets logged
- [x] ~~upstreams that don't send usage in streams -> tokens and cost end up null~~ estimated now, badly
- [ ] more than one upstream (route by model prefix?)
- [ ] cached tokens are priced as normal input tokens
- [ ] price history with effective dates, so recalc doesn't reprice old months with new prices
- [ ] recalc: `--project`/`--key`, re-check alerts after
- [ ] budget check is one db query per request
- [ ] budgets per project, not just per key
- [ ] clients that didn't ask for `include_usage` still get the usage chunk. nothing has choked on it so far
- [ ] grafana panels straight from postgres for longer ranges
- [ ] dockerfile

## License

MIT
