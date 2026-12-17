create schema if not exists rk_private;
revoke all on schema rk_private from public, anon, authenticated;
create table rk_private.records (
  kind text not null, id text not null, body jsonb not null, ordinal bigserial not null,
  primary key(kind,id), check (jsonb_typeof(body)='object' and body ? 'id' and body->>'id'=id)
);
create table rk_private.files (id text primary key, content bytea not null);
create table rk_private.identities (email text primary key, uid uuid unique not null);
alter table rk_private.records enable row level security;
alter table rk_private.files enable row level security;
alter table rk_private.identities enable row level security;
revoke all on all tables in schema rk_private from public, anon, authenticated;
