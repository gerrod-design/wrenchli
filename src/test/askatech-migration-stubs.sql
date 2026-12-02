-- Minimal prerequisite objects stubbed for scratch replay of the
-- Ask a Tech V1 migration in tests. Mirrors the real base schema
-- only where that migration touches it:
--   auth.users / auth.uid() (Supabase platform objects)
--   public.app_role + public.has_role(uuid, app_role) (from migration 20260209012230)
--   public.service_providers (from migration 20260330122852, id + name
--     only -- the only columns the Ask a Tech migration reads)
--   public.shop_accounts (from migration 20260404123146, the two
--     columns my_shop_id reads)
--   public.shop_referrals (from migration 20261109120000, only the
--     columns the Ask a Tech RPCs read)
--   public.my_shop_id() (mirrored verbatim from migration
--     20261117090000_shop_portal_v1, which the Ask a Tech RPCs call)
-- Platform objects only, no production schema is redefined here.

create schema auth;

create role authenticated nologin;
create role anon nologin;
create role service_role nologin;

create table auth.users (id uuid primary key);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;

create type public.app_role as enum ('admin', 'moderator', 'user');

create table public.user_roles (
  user_id uuid not null,
  role public.app_role not null,
  unique (user_id, role)
);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create table public.service_providers (
  id uuid primary key default gen_random_uuid(),
  name text not null
);
alter table public.service_providers enable row level security;

create table public.shop_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  shop_id uuid not null references public.service_providers(id)
);

create table public.shop_referrals (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.service_providers(id),
  owner_user_id uuid not null,
  status text not null default 'sent'
);
alter table public.shop_referrals enable row level security;

-- Mirrored from migration 20261117090000_shop_portal_v1.sql.
create or replace function public.my_shop_id()
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select shop_id from public.shop_accounts where user_id = auth.uid() limit 1;
$$;
