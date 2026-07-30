alter table api_keys add column if not exists monthly_budget_usd numeric(12, 4);
alter table api_keys add column if not exists alert_ratio real not null default 0.8;

create table if not exists alerts (
  id serial primary key,
  key_id int not null references api_keys (id),
  kind text not null, -- threshold | exceeded
  month date not null,
  spend_usd numeric(14, 8) not null,
  budget_usd numeric(12, 4) not null,
  created_at timestamptz not null default now(),
  unique (key_id, kind, month)
);
