-- Five Star: run this ONCE in Supabase > SQL Editor > New query > Run.
-- The website talks to these tables only from the server (service role key), so row level security
-- is switched ON with no public policies: nobody can read them from a browser.

create table if not exists public.products (
  id    text primary key,
  sort  bigint not null default 0,
  data  jsonb  not null
);
create table if not exists public.deals (
  id    text primary key,
  sort  bigint not null default 0,
  data  jsonb  not null
);
create table if not exists public.orders (
  id          text primary key,                 -- e.g. FS-20261204-0001
  created_at  timestamptz not null default now(),
  status      text not null default 'received',
  client_id   text,
  data        jsonb not null
);
create index if not exists orders_created_idx on public.orders (created_at desc);
create index if not exists orders_client_idx  on public.orders (client_id);

create table if not exists public.app_users (
  role           text primary key check (role in ('admin','staff')),
  username       text not null,
  password_hash  text not null,
  recovery_code  text,
  updated_at     timestamptz not null default now()
);
create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);
create table if not exists public.backups (
  id           text primary key,
  created_at   timestamptz not null default now(),
  description  text,
  size_bytes   integer not null default 0,
  data         jsonb not null
);

alter table public.products     enable row level security;
alter table public.deals        enable row level security;
alter table public.orders       enable row level security;
alter table public.app_users    enable row level security;
alter table public.app_settings enable row level security;
alter table public.backups      enable row level security;

-- Public storage bucket for product photos, deal photos, ads and videos.
insert into storage.buckets (id, name, public)
values ('uploads', 'uploads', true)
on conflict (id) do nothing;

-- ---- Permissions for the server key (service_role) ----
-- Newer Supabase projects do not always grant table access automatically.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
