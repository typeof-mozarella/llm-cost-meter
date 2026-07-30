export const config = {
  port: Number(process.env.PORT ?? 8787),
  upstream: (process.env.UPSTREAM_URL ?? 'http://localhost:4010').replace(/\/$/, ''),
  upstreamKey: process.env.UPSTREAM_API_KEY ?? '',
  // REQUIRE_KEY=0 lets keyless requests through, logged as project "anon"
  requireKey: process.env.REQUIRE_KEY !== '0',
  alertWebhook: process.env.ALERT_WEBHOOK_URL ?? '',
  pricesFile: process.env.PRICES_FILE ?? 'prices.json',
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://meter:meter@localhost:5433/meter',
}
