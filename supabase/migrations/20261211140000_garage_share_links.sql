-- Garage share links (phase 1): token-based, view-only public sharing of one
-- vehicle's Garage record with a specific shop. Builds on
-- vehicle_share_permissions (20261012173000). The public read path is an edge
-- function using the service role; no anon policies are added to any Garage
-- table, and a permission row alone still grants no direct table access.

-- ---------------------------------------------------------------------------
-- vehicle_share_permissions: token hash + purchase-price switch
-- ---------------------------------------------------------------------------

alter table public.vehicle_share_permissions
  add column if not exists token_hash text;

alter table public.vehicle_share_permissions
  add column if not exists include_purchase_price boolean not null default false;

-- Only the hash of a share token is stored, never the token itself. Null while
-- a share is a draft that has not been turned into a link.
create unique index if not exists idx_vehicle_share_permissions_token_hash
  on public.vehicle_share_permissions (token_hash)
  where token_hash is not null;

-- ---------------------------------------------------------------------------
-- vehicle_share_included_records: per-record selection for a share.
-- No rows for a share means "all records included".
-- ---------------------------------------------------------------------------

create table if not exists public.vehicle_share_included_records (
  share_id uuid not null references public.vehicle_share_permissions(id) on delete cascade,
  record_source text not null check (record_source in ('maintenance_records', 'vehicle_timeline_events', 'vehicle_documents')),
  record_id uuid not null,
  primary key (share_id, record_source, record_id)
);

alter table public.vehicle_share_included_records enable row level security;

create policy "Owners can view included records for their shares"
  on public.vehicle_share_included_records for select
  using (exists (
    select 1 from public.vehicle_share_permissions p
    where p.id = share_id and p.owner_user_id = auth.uid()
  ));

create policy "Owners can add included records for their shares"
  on public.vehicle_share_included_records for insert
  with check (exists (
    select 1 from public.vehicle_share_permissions p
    where p.id = share_id and p.owner_user_id = auth.uid()
  ));

create policy "Owners can remove included records for their shares"
  on public.vehicle_share_included_records for delete
  using (exists (
    select 1 from public.vehicle_share_permissions p
    where p.id = share_id and p.owner_user_id = auth.uid()
  ));

-- ---------------------------------------------------------------------------
-- vehicle_share_access_log: one row per resolution of a share link.
-- Written only by the edge function (service role). Owners can read the log
-- for their own shares ("last viewed on ...").
-- ---------------------------------------------------------------------------

create table if not exists public.vehicle_share_access_log (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.vehicle_share_permissions(id) on delete cascade,
  accessed_at timestamptz not null default now(),
  viewer_email text,
  user_agent text,
  outcome text not null default 'view' check (outcome in ('view', 'revoked', 'expired'))
);

create index if not exists idx_vehicle_share_access_log_share
  on public.vehicle_share_access_log (share_id, accessed_at desc);

alter table public.vehicle_share_access_log enable row level security;

create policy "Owners can view access logs for their shares"
  on public.vehicle_share_access_log for select
  using (exists (
    select 1 from public.vehicle_share_permissions p
    where p.id = share_id and p.owner_user_id = auth.uid()
  ));
