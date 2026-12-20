-- =====================================================
-- Smartcar connected-car integration (v1, Dec 19, 2026 build)
-- Spec: smartcar-integration-spec.md (Claude build lane, local build only;
-- this migration is NOT applied to any project by the build itself).
--
-- Two changes:
--   1. public.vehicle_connections — one row per Garage vehicle connected
--      to a connected-car provider (Smartcar). Holds the OAuth tokens.
--      Tokens are server-only: clients can read their own row's safe
--      columns, can never select the token columns, and have no write
--      path at all — every write flows through the smartcar-connect
--      edge function (service role) after JWT + ownership checks.
--   2. vehicle_mileage_readings.source gains 'connected_car' so a
--      reading pulled from the driver's own car enters the mileage
--      ledger as a sourced, observed fact (Batch 5 provenance rules),
--      labeled "from your car" in the UI.
-- =====================================================

-- 1. Connections table
CREATE TABLE public.vehicle_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES public.user_vehicles(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'smartcar'
    CHECK (provider IN ('smartcar')),
  provider_vehicle_id text,
  access_token text,
  refresh_token text,
  token_expires_at timestamptz,
  scopes text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'disconnected', 'error')),
  last_readings jsonb,
  last_reading_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One connection per Garage vehicle.
CREATE UNIQUE INDEX idx_vehicle_connections_vehicle
  ON public.vehicle_connections(vehicle_id);

-- A provider vehicle can be bound to only one Garage vehicle per owner.
CREATE UNIQUE INDEX idx_vehicle_connections_provider_vehicle
  ON public.vehicle_connections(user_id, provider_vehicle_id)
  WHERE provider_vehicle_id IS NOT NULL;

CREATE INDEX idx_vehicle_connections_user
  ON public.vehicle_connections(user_id, status);

-- RLS: the owner can see their own connection rows (safe columns only,
-- enforced by the column grants below). There are deliberately NO
-- insert/update/delete policies: clients never write this table.
ALTER TABLE public.vehicle_connections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can view own vehicle connections"
  ON public.vehicle_connections FOR SELECT
  USING (user_id = auth.uid());

-- Token protection at the privilege layer (PostgREST enforces column
-- grants): strip everything from the client roles, then grant SELECT on
-- the safe columns only. access_token / refresh_token are never granted
-- to anon or authenticated, so no client query can return them — not
-- even the owner's. The service role (edge function only) keeps full
-- access.
REVOKE ALL ON public.vehicle_connections FROM anon, authenticated;
GRANT SELECT (
  id, user_id, vehicle_id, provider, provider_vehicle_id, scopes,
  status, last_readings, last_reading_at, last_error, created_at,
  updated_at
) ON public.vehicle_connections TO authenticated;

-- 2. Ledger source extension: connected-car readings.
ALTER TABLE public.vehicle_mileage_readings
  DROP CONSTRAINT IF EXISTS vehicle_mileage_readings_source_check;
ALTER TABLE public.vehicle_mileage_readings
  ADD CONSTRAINT vehicle_mileage_readings_source_check
  CHECK (source IN (
    'owner_reported', 'dashboard_photo', 'shop_document',
    'purchase_document', 'connected_car'
  ));
