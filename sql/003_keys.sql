create table if not exists api_keys (
  id serial primary key,
  name text not null,
  project text not null,
  key_hash text not null unique,
  disabled boolean not null default false,
  created_at timestamptz not null default now()
);

alter table requests add column if not exists key_id int references api_keys (id);
alter table requests add column if not exists project text not null default 'anon';
create index if not exists requests_key_ts_idx on requests (key_id, ts);
