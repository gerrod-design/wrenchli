-- Video-to-shop wiring (Sprint Item P2-1): persist symptom-video media on the
-- diagnostic session, and add the shop dossier share link.
--
-- Media durability rule: referral_packages.video_frame_urls / audio_clip_url
-- and the new session columns store STORAGE PATHS in the private
-- damage-photos bucket (not signed URLs, which die in an hour). Signed URLs
-- are minted fresh at view time by the dossier-share-view and
-- referral-media-sign edge functions. Legacy rows that hold full URLs keep
-- working: view-time code passes http(s) values through unchanged.
--
-- The public dossier read path is an edge function using the service role;
-- no anon policies are added to any table.

-- ---------------------------------------------------------------------------
-- diagnostic_sessions: symptom-video media paths
-- ---------------------------------------------------------------------------

alter table public.diagnostic_sessions
  add column if not exists symptom_frame_paths text[] not null default '{}';

alter table public.diagnostic_sessions
  add column if not exists symptom_audio_path text;

-- ---------------------------------------------------------------------------
-- shop_dossier_shares: one no-login link per referral package that shows the
-- full dossier (Garage record summary + captured media + preliminary
-- assessment). Only the SHA-256 hash of the token is stored.
-- ---------------------------------------------------------------------------

create table if not exists public.shop_dossier_shares (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  user_vehicle_id uuid references public.user_vehicles(id) on delete set null,
  package_id uuid not null references public.referral_packages(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'revoked')),
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_shop_dossier_shares_token_hash
  on public.shop_dossier_shares (token_hash);

create index if not exists idx_shop_dossier_shares_owner
  on public.shop_dossier_shares (owner_user_id, created_at desc);

create index if not exists idx_shop_dossier_shares_package
  on public.shop_dossier_shares (package_id);

alter table public.shop_dossier_shares enable row level security;

create policy "Owners can view their dossier shares"
  on public.shop_dossier_shares for select
  using (owner_user_id = auth.uid());

create policy "Owners can create dossier shares"
  on public.shop_dossier_shares for insert
  with check (owner_user_id = auth.uid());

create policy "Owners can update their dossier shares"
  on public.shop_dossier_shares for update
  using (owner_user_id = auth.uid())
  with check (owner_user_id = auth.uid());

create policy "Owners can delete their dossier shares"
  on public.shop_dossier_shares for delete
  using (owner_user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- shop_dossier_access_log: one row per resolution of a dossier link.
-- Written only by the edge function (service role). Owners can read the log
-- for their own shares.
-- ---------------------------------------------------------------------------

create table if not exists public.shop_dossier_access_log (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.shop_dossier_shares(id) on delete cascade,
  accessed_at timestamptz not null default now(),
  user_agent text,
  outcome text not null default 'view' check (outcome in ('view', 'revoked', 'expired'))
);

create index if not exists idx_shop_dossier_access_log_share
  on public.shop_dossier_access_log (share_id, accessed_at desc);

alter table public.shop_dossier_access_log enable row level security;

create policy "Owners can view access logs for their dossier shares"
  on public.shop_dossier_access_log for select
  using (exists (
    select 1 from public.shop_dossier_shares s
    where s.id = share_id and s.owner_user_id = auth.uid()
  ));
