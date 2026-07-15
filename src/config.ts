export const config = {
  port: Number(process.env.PORT ?? 8787),
  upstream: (process.env.UPSTREAM_URL ?? 'http://localhost:4010').replace(/\/$/, ''),
  upstreamKey: process.env.UPSTREAM_API_KEY ?? '',
}
