-- true when the upstream sent no usage and the proxy guessed from text length
alter table requests add column if not exists estimated boolean not null default false;
