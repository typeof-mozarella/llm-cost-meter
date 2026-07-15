create table if not exists requests (
  id bigserial primary key,
  ts timestamptz not null default now(),
  endpoint text not null,
  model text,
  status int not null,
  stream boolean not null default false,
  prompt_tokens int,
  completion_tokens int,
  latency_ms int
);

create index if not exists requests_ts_idx on requests (ts);
