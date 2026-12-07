-- Shop capacity record (piece 1, 2026-12-07)
--
-- One capacity record per shop, keyed to public.service_providers. Every state
-- group carries a source and a server-set confirmed_at stamp, and CHECK
-- constraints prevent state from existing without that stamp. All client
-- access flows through the capacity RPCs; direct table access is revoked.
--
-- The legacy public.service_providers.availability column is directory data,
-- not capacity. This migration does not read or touch it.
--
-- declared_window, inferred, and sync are reserved source values for later
-- builds. This migration does not write them.

-- Link each CRM shop to its portal record when the shop signs.
ALTER TABLE crm.shops
  ADD COLUMN IF NOT EXISTS service_provider_id uuid
  REFERENCES public.service_providers(id) ON DELETE SET NULL;

COMMENT ON COLUMN crm.shops.service_provider_id IS
  'Links a CRM shop to its portal service_providers record at signing. NULL until then.';

-- Current structural, backlog, and urgency capacity for each shop.
CREATE TABLE IF NOT EXISTS public.shop_capacity (
  shop_id uuid PRIMARY KEY
    REFERENCES public.service_providers(id) ON DELETE CASCADE,
  bays integer
    CONSTRAINT shop_capacity_bays_check CHECK (bays IS NULL OR bays >= 0),
  technicians integer
    CONSTRAINT shop_capacity_technicians_check CHECK (technicians IS NULL OR technicians >= 0),
  weekly_job_ceiling integer
    CONSTRAINT shop_capacity_weekly_job_ceiling_check
      CHECK (weekly_job_ceiling IS NULL OR weekly_job_ceiling >= 0),
  referral_ceiling_override integer
    CONSTRAINT shop_capacity_referral_ceiling_override_check
      CHECK (referral_ceiling_override IS NULL OR referral_ceiling_override >= 0),
  structural_source text
    CONSTRAINT shop_capacity_structural_source_check
      CHECK (
        structural_source IS NULL
        OR structural_source IN (
          'shop_override',
          'specialist_recorded',
          'declared_window',
          'inferred',
          'sync'
        )
      ),
  structural_confirmed_at timestamptz,
  backlog_state text NOT NULL DEFAULT 'unknown'
    CONSTRAINT shop_capacity_backlog_state_check
      CHECK (backlog_state IN ('taking_work', 'tight', 'full', 'unknown')),
  next_opening date,
  backlog_source text
    CONSTRAINT shop_capacity_backlog_source_check
      CHECK (
        backlog_source IS NULL
        OR backlog_source IN (
          'shop_override',
          'specialist_recorded',
          'declared_window',
          'inferred',
          'sync'
        )
      ),
  backlog_confirmed_at timestamptz,
  urgency_capacity text NOT NULL DEFAULT 'unknown'
    CONSTRAINT shop_capacity_urgency_capacity_check
      CHECK (
        urgency_capacity IN (
          'can_take_emergency_today',
          'no_emergency_today',
          'unknown'
        )
      ),
  urgency_source text
    CONSTRAINT shop_capacity_urgency_source_check
      CHECK (
        urgency_source IS NULL
        OR urgency_source IN (
          'shop_override',
          'specialist_recorded',
          'declared_window',
          'inferred',
          'sync'
        )
      ),
  urgency_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shop_capacity_structural_stamp_check
    CHECK (
      (
        bays IS NULL
        AND technicians IS NULL
        AND weekly_job_ceiling IS NULL
        AND referral_ceiling_override IS NULL
        AND structural_source IS NULL
        AND structural_confirmed_at IS NULL
      )
      OR (
        structural_source IS NOT NULL
        AND structural_confirmed_at IS NOT NULL
      )
    ),
  CONSTRAINT shop_capacity_backlog_stamp_check
    CHECK (
      (
        backlog_state = 'unknown'
        AND next_opening IS NULL
        AND backlog_source IS NULL
        AND backlog_confirmed_at IS NULL
      )
      OR (
        backlog_source IS NOT NULL
        AND backlog_confirmed_at IS NOT NULL
      )
    ),
  CONSTRAINT shop_capacity_urgency_stamp_check
    CHECK (
      (
        urgency_capacity = 'unknown'
        AND urgency_source IS NULL
        AND urgency_confirmed_at IS NULL
      )
      OR (
        urgency_source IS NOT NULL
        AND urgency_confirmed_at IS NOT NULL
      )
    )
);

DROP TRIGGER IF EXISTS shop_capacity_set_updated_at
  ON public.shop_capacity;

CREATE TRIGGER shop_capacity_set_updated_at
  BEFORE UPDATE ON public.shop_capacity
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Per-shop small and large job band states.
CREATE TABLE IF NOT EXISTS public.shop_capacity_bands (
  shop_id uuid NOT NULL
    REFERENCES public.service_providers(id) ON DELETE CASCADE,
  band text NOT NULL
    CONSTRAINT shop_capacity_bands_band_check
      CHECK (band IN ('small', 'large')),
  state text NOT NULL DEFAULT 'unknown'
    CONSTRAINT shop_capacity_bands_state_check
      CHECK (state IN ('open', 'tight', 'full', 'unknown')),
  source text
    CONSTRAINT shop_capacity_bands_source_check
      CHECK (
        source IS NULL
        OR source IN (
          'shop_override',
          'specialist_recorded',
          'declared_window',
          'inferred',
          'sync'
        )
      ),
  confirmed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, band),
  CONSTRAINT shop_capacity_bands_stamp_check
    CHECK (
      (
        state = 'unknown'
        AND source IS NULL
        AND confirmed_at IS NULL
      )
      OR (
        source IS NOT NULL
        AND confirmed_at IS NOT NULL
      )
    )
);

DROP TRIGGER IF EXISTS shop_capacity_bands_set_updated_at
  ON public.shop_capacity_bands;

CREATE TRIGGER shop_capacity_bands_set_updated_at
  BEFORE UPDATE ON public.shop_capacity_bands
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Append-only history of capacity changes.
CREATE TABLE IF NOT EXISTS public.shop_capacity_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL
    REFERENCES public.service_providers(id) ON DELETE CASCADE,
  actor_kind text NOT NULL
    CONSTRAINT shop_capacity_audit_actor_kind_check
      CHECK (actor_kind IN ('shop', 'specialist')),
  actor_user_id uuid,
  field_group text NOT NULL
    CONSTRAINT shop_capacity_audit_field_group_check
      CHECK (
        field_group IN (
          'structural',
          'backlog',
          'band_small',
          'band_large',
          'urgency'
        )
      ),
  prior_value jsonb,
  new_value jsonb,
  source text NOT NULL
    CONSTRAINT shop_capacity_audit_source_check
      CHECK (
        source IN (
          'shop_override',
          'specialist_recorded',
          'declared_window',
          'inferred',
          'sync'
        )
      ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_capacity_audit_shop_id_created_at_idx
  ON public.shop_capacity_audit (shop_id, created_at);

-- Clients have no direct table access. All access flows through the RPCs.
ALTER TABLE public.shop_capacity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_capacity_bands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_capacity_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.shop_capacity,
  public.shop_capacity_bands,
  public.shop_capacity_audit
FROM anon, authenticated;

-- Internal record builder used by the capacity RPCs.
CREATE OR REPLACE FUNCTION public.capacity_record_json(p_shop_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN sc.shop_id IS NULL THEN NULL
    ELSE jsonb_build_object(
      'shop_id', sc.shop_id,
      'bays', sc.bays,
      'technicians', sc.technicians,
      'weekly_job_ceiling', sc.weekly_job_ceiling,
      'referral_ceiling_override', sc.referral_ceiling_override,
      'structural_source', sc.structural_source,
      'structural_confirmed_at', sc.structural_confirmed_at,
      'backlog_state', sc.backlog_state,
      'next_opening', sc.next_opening,
      'backlog_source', sc.backlog_source,
      'backlog_confirmed_at', sc.backlog_confirmed_at,
      'urgency_capacity', sc.urgency_capacity,
      'urgency_source', sc.urgency_source,
      'urgency_confirmed_at', sc.urgency_confirmed_at,
      'bands', jsonb_build_object(
        'small', (
          SELECT jsonb_build_object(
            'state', b.state,
            'source', b.source,
            'confirmed_at', b.confirmed_at
          )
          FROM public.shop_capacity_bands AS b
          WHERE b.shop_id = sc.shop_id
            AND b.band = 'small'
        ),
        'large', (
          SELECT jsonb_build_object(
            'state', b.state,
            'source', b.source,
            'confirmed_at', b.confirmed_at
          )
          FROM public.shop_capacity_bands AS b
          WHERE b.shop_id = sc.shop_id
            AND b.band = 'large'
        )
      )
    )
  END
  FROM (SELECT p_shop_id AS shop_id) AS requested
  LEFT JOIN public.shop_capacity AS sc
    ON sc.shop_id = requested.shop_id;
$function$;

REVOKE ALL ON FUNCTION public.capacity_record_json(uuid)
  FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- Wrenchli: Capacity RPC layer (migration part 2 of 2)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. get_my_capacity()
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_capacity()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_shop uuid;
BEGIN
  v_shop := public.my_shop_id();
  IF v_shop IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_shop_account');
  END IF;

  RETURN jsonb_build_object(
    'ok',       true,
    'capacity', public.capacity_record_json(v_shop)
  );
END;
$$;


-- ---------------------------------------------------------------------------
-- 2. set_my_capacity_state(p_patch jsonb)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_my_capacity_state(p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_shop            uuid;
  v_cur             public.shop_capacity%ROWTYPE;
  v_cur_band_small  public.shop_capacity_bands%ROWTYPE;
  v_cur_band_large  public.shop_capacity_bands%ROWTYPE;

  -- patch presence flags
  v_has_backlog     boolean := false;
  v_has_next        boolean := false;
  v_has_urgency     boolean := false;
  v_has_band_small  boolean := false;
  v_has_band_large  boolean := false;

  -- validated new values
  v_new_backlog     text;
  v_new_next        date;
  v_next_is_null    boolean := false;
  v_new_urgency     text;
  v_new_band_small  text;
  v_new_band_large  text;

  -- working values after merging patch with current
  v_eff_backlog     text;
  v_eff_next        date;
  v_eff_urgency     text;
  v_eff_band_small  text;
  v_eff_band_large  text;

  -- prior snapshots
  v_prior_backlog   jsonb;
  v_prior_urgency   jsonb;
  v_prior_bs        jsonb;
  v_prior_bl        jsonb;

  -- source/ts for this call
  v_source          text := 'shop_override';
  v_now             timestamptz := now();
BEGIN
  -- resolve caller's shop
  v_shop := public.my_shop_id();
  IF v_shop IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_shop_account');
  END IF;

  -- ------------------------------------------------------------------
  -- Validate patch keys before writing anything
  -- ------------------------------------------------------------------
  IF p_patch ? 'backlog_state' THEN
    v_has_backlog := true;
    IF p_patch->>'backlog_state' NOT IN ('taking_work','tight','full','unknown') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
    v_new_backlog := p_patch->>'backlog_state';
  END IF;

  IF p_patch ? 'next_opening' THEN
    v_has_next := true;
    IF (p_patch->'next_opening') IS NULL OR (p_patch->'next_opening') = 'null'::jsonb THEN
      v_next_is_null := true;
      v_new_next := NULL;
    ELSE
      BEGIN
        v_new_next := (p_patch->>'next_opening')::date;
      EXCEPTION WHEN others THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
      END;
    END IF;
  END IF;

  IF p_patch ? 'urgency_capacity' THEN
    v_has_urgency := true;
    IF p_patch->>'urgency_capacity' NOT IN ('can_take_emergency_today','no_emergency_today','unknown') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
    v_new_urgency := p_patch->>'urgency_capacity';
  END IF;

  IF p_patch ? 'band_small' THEN
    v_has_band_small := true;
    IF p_patch->>'band_small' NOT IN ('open','tight','full','unknown') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
    v_new_band_small := p_patch->>'band_small';
  END IF;

  IF p_patch ? 'band_large' THEN
    v_has_band_large := true;
    IF p_patch->>'band_large' NOT IN ('open','tight','full','unknown') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
    v_new_band_large := p_patch->>'band_large';
  END IF;

  -- ------------------------------------------------------------------
  -- Ensure shop_capacity row exists
  -- ------------------------------------------------------------------
  INSERT INTO public.shop_capacity (shop_id)
  VALUES (v_shop)
  ON CONFLICT (shop_id) DO NOTHING;

  -- Read current state
  SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = v_shop;

  SELECT * INTO v_cur_band_small
    FROM public.shop_capacity_bands
   WHERE shop_id = v_shop AND band = 'small';

  SELECT * INTO v_cur_band_large
    FROM public.shop_capacity_bands
   WHERE shop_id = v_shop AND band = 'large';

  -- ------------------------------------------------------------------
  -- Apply backlog group
  -- ------------------------------------------------------------------
  IF v_has_backlog OR v_has_next THEN
    -- capture prior
    v_prior_backlog := jsonb_build_object(
      'backlog_state',       v_cur.backlog_state,
      'next_opening',        v_cur.next_opening,
      'backlog_source',      v_cur.backlog_source,
      'backlog_confirmed_at',v_cur.backlog_confirmed_at
    );

    -- effective values: patch wins, else keep current
    v_eff_backlog := CASE WHEN v_has_backlog THEN v_new_backlog    ELSE v_cur.backlog_state END;
    v_eff_next    := CASE
                       WHEN v_has_next AND v_next_is_null THEN NULL
                       WHEN v_has_next                    THEN v_new_next
                       ELSE v_cur.next_opening
                     END;

    -- is this the unknown form?
    IF v_eff_backlog = 'unknown' AND v_eff_next IS NULL THEN
      UPDATE public.shop_capacity SET
        backlog_state        = 'unknown',
        next_opening         = NULL,
        backlog_source       = NULL,
        backlog_confirmed_at = NULL,
        updated_at           = v_now
      WHERE shop_id = v_shop;
    ELSE
      UPDATE public.shop_capacity SET
        backlog_state        = v_eff_backlog,
        next_opening         = v_eff_next,
        backlog_source       = v_source,
        backlog_confirmed_at = v_now,
        updated_at           = v_now
      WHERE shop_id = v_shop;
    END IF;

    -- re-read for new_value snapshot
    SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = v_shop;

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      v_shop, 'shop', auth.uid(), 'backlog',
      v_prior_backlog,
      jsonb_build_object(
        'backlog_state',       v_cur.backlog_state,
        'next_opening',        v_cur.next_opening,
        'backlog_source',      v_cur.backlog_source,
        'backlog_confirmed_at',v_cur.backlog_confirmed_at
      ),
      v_source
    );
  END IF;

  -- ------------------------------------------------------------------
  -- Apply urgency group
  -- ------------------------------------------------------------------
  IF v_has_urgency THEN
    -- re-read current in case backlog block just updated
    SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = v_shop;

    v_prior_urgency := jsonb_build_object(
      'urgency_capacity',      v_cur.urgency_capacity,
      'urgency_source',        v_cur.urgency_source,
      'urgency_confirmed_at',  v_cur.urgency_confirmed_at
    );

    v_eff_urgency := v_new_urgency;

    IF v_eff_urgency = 'unknown' THEN
      UPDATE public.shop_capacity SET
        urgency_capacity      = 'unknown',
        urgency_source        = NULL,
        urgency_confirmed_at  = NULL,
        updated_at            = v_now
      WHERE shop_id = v_shop;
    ELSE
      UPDATE public.shop_capacity SET
        urgency_capacity      = v_eff_urgency,
        urgency_source        = v_source,
        urgency_confirmed_at  = v_now,
        updated_at            = v_now
      WHERE shop_id = v_shop;
    END IF;

    SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = v_shop;

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      v_shop, 'shop', auth.uid(), 'urgency',
      v_prior_urgency,
      jsonb_build_object(
        'urgency_capacity',      v_cur.urgency_capacity,
        'urgency_source',        v_cur.urgency_source,
        'urgency_confirmed_at',  v_cur.urgency_confirmed_at
      ),
      v_source
    );
  END IF;

  -- ------------------------------------------------------------------
  -- Apply band_small group
  -- ------------------------------------------------------------------
  IF v_has_band_small THEN
    v_eff_band_small := v_new_band_small;

    -- prior snapshot
    IF v_cur_band_small.shop_id IS NOT NULL THEN
      v_prior_bs := jsonb_build_object(
        'band',         'small',
        'state',        v_cur_band_small.state,
        'source',       v_cur_band_small.source,
        'confirmed_at', v_cur_band_small.confirmed_at
      );
    ELSE
      v_prior_bs := NULL;
    END IF;

    IF v_eff_band_small = 'unknown' THEN
      INSERT INTO public.shop_capacity_bands (shop_id, band, state, source, confirmed_at, updated_at)
      VALUES (v_shop, 'small', 'unknown', NULL, NULL, v_now)
      ON CONFLICT (shop_id, band) DO UPDATE SET
        state        = 'unknown',
        source       = NULL,
        confirmed_at = NULL,
        updated_at   = v_now;
    ELSE
      INSERT INTO public.shop_capacity_bands (shop_id, band, state, source, confirmed_at, updated_at)
      VALUES (v_shop, 'small', v_eff_band_small, v_source, v_now, v_now)
      ON CONFLICT (shop_id, band) DO UPDATE SET
        state        = v_eff_band_small,
        source       = v_source,
        confirmed_at = v_now,
        updated_at   = v_now;
    END IF;

    SELECT * INTO v_cur_band_small
      FROM public.shop_capacity_bands
     WHERE shop_id = v_shop AND band = 'small';

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      v_shop, 'shop', auth.uid(), 'band_small',
      v_prior_bs,
      jsonb_build_object(
        'band',         'small',
        'state',        v_cur_band_small.state,
        'source',       v_cur_band_small.source,
        'confirmed_at', v_cur_band_small.confirmed_at
      ),
      v_source
    );
  END IF;

  -- ------------------------------------------------------------------
  -- Apply band_large group
  -- ------------------------------------------------------------------
  IF v_has_band_large THEN
    v_eff_band_large := v_new_band_large;

    IF v_cur_band_large.shop_id IS NOT NULL THEN
      v_prior_bl := jsonb_build_object(
        'band',         'large',
        'state',        v_cur_band_large.state,
        'source',       v_cur_band_large.source,
        'confirmed_at', v_cur_band_large.confirmed_at
      );
    ELSE
      v_prior_bl := NULL;
    END IF;

    IF v_eff_band_large = 'unknown' THEN
      INSERT INTO public.shop_capacity_bands (shop_id, band, state, source, confirmed_at, updated_at)
      VALUES (v_shop, 'large', 'unknown', NULL, NULL, v_now)
      ON CONFLICT (shop_id, band) DO UPDATE SET
        state        = 'unknown',
        source       = NULL,
        confirmed_at = NULL,
        updated_at   = v_now;
    ELSE
      INSERT INTO public.shop_capacity_bands (shop_id, band, state, source, confirmed_at, updated_at)
      VALUES (v_shop, 'large', v_eff_band_large, v_source, v_now, v_now)
      ON CONFLICT (shop_id, band) DO UPDATE SET
        state        = v_eff_band_large,
        source       = v_source,
        confirmed_at = v_now,
        updated_at   = v_now;
    END IF;

    SELECT * INTO v_cur_band_large
      FROM public.shop_capacity_bands
     WHERE shop_id = v_shop AND band = 'large';

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      v_shop, 'shop', auth.uid(), 'band_large',
      v_prior_bl,
      jsonb_build_object(
        'band',         'large',
        'state',        v_cur_band_large.state,
        'source',       v_cur_band_large.source,
        'confirmed_at', v_cur_band_large.confirmed_at
      ),
      v_source
    );
  END IF;

  RETURN jsonb_build_object(
    'ok',       true,
    'capacity', public.capacity_record_json(v_shop)
  );
END;
$$;


-- ---------------------------------------------------------------------------
-- 3. record_shop_capacity(p_shop_id uuid, p_patch jsonb)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_shop_capacity(p_shop_id uuid, p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_cur             public.shop_capacity%ROWTYPE;
  v_cur_band_small  public.shop_capacity_bands%ROWTYPE;
  v_cur_band_large  public.shop_capacity_bands%ROWTYPE;

  -- structural patch presence
  v_has_bays        boolean := false;
  v_has_techs       boolean := false;
  v_has_weekly      boolean := false;
  v_has_referral    boolean := false;

  -- validated structural values
  v_new_bays        integer;
  v_new_techs       integer;
  v_new_weekly      integer;
  v_new_referral    integer;

  v_bays_null       boolean := false;
  v_techs_null      boolean := false;
  v_weekly_null     boolean := false;
  v_referral_null   boolean := false;

  -- backlog / urgency / band presence
  v_has_backlog     boolean := false;
  v_has_next        boolean := false;
  v_has_urgency     boolean := false;
  v_has_band_small  boolean := false;
  v_has_band_large  boolean := false;

  v_new_backlog     text;
  v_new_next        date;
  v_next_is_null    boolean := false;
  v_new_urgency     text;
  v_new_band_small  text;
  v_new_band_large  text;

  -- effective merged values
  v_eff_bays        integer;
  v_eff_techs       integer;
  v_eff_weekly      integer;
  v_eff_referral    integer;
  v_eff_backlog     text;
  v_eff_next        date;
  v_eff_urgency     text;
  v_eff_band_small  text;
  v_eff_band_large  text;

  -- prior snapshots
  v_prior_struct    jsonb;
  v_prior_backlog   jsonb;
  v_prior_urgency   jsonb;
  v_prior_bs        jsonb;
  v_prior_bl        jsonb;

  v_source          text := 'specialist_recorded';
  v_now             timestamptz := now();

  -- helper for integer-or-null validation
  v_jv              jsonb;
BEGIN
  -- ------------------------------------------------------------------
  -- Auth gate
  -- ------------------------------------------------------------------
  IF NOT (public.has_role(auth.uid(), 'admin') OR crm.can_write()) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authorized');
  END IF;

  -- ------------------------------------------------------------------
  -- Shop existence check
  -- ------------------------------------------------------------------
  IF NOT EXISTS (SELECT 1 FROM public.service_providers WHERE id = p_shop_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_such_shop');
  END IF;

  -- ------------------------------------------------------------------
  -- Validate structural keys
  -- ------------------------------------------------------------------

  -- helper macro as inline logic repeated per key:
  -- value must be JSON null or a non-negative integer number

  IF p_patch ? 'bays' THEN
    v_has_bays := true;
    v_jv := p_patch->'bays';
    IF v_jv = 'null'::jsonb OR v_jv IS NULL THEN
      v_bays_null := true;
    ELSIF jsonb_typeof(v_jv) = 'number'
          AND floor((v_jv#>>'{}')::numeric) = (v_jv#>>'{}')::numeric
          AND (v_jv#>>'{}')::numeric >= 0
    THEN
      v_new_bays := (v_jv#>>'{}')::integer;
    ELSE
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
  END IF;

  IF p_patch ? 'technicians' THEN
    v_has_techs := true;
    v_jv := p_patch->'technicians';
    IF v_jv = 'null'::jsonb OR v_jv IS NULL THEN
      v_techs_null := true;
    ELSIF jsonb_typeof(v_jv) = 'number'
          AND floor((v_jv#>>'{}')::numeric) = (v_jv#>>'{}')::numeric
          AND (v_jv#>>'{}')::numeric >= 0
    THEN
      v_new_techs := (v_jv#>>'{}')::integer;
    ELSE
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
  END IF;

  IF p_patch ? 'weekly_job_ceiling' THEN
    v_has_weekly := true;
    v_jv := p_patch->'weekly_job_ceiling';
    IF v_jv = 'null'::jsonb OR v_jv IS NULL THEN
      v_weekly_null := true;
    ELSIF jsonb_typeof(v_jv) = 'number'
          AND floor((v_jv#>>'{}')::numeric) = (v_jv#>>'{}')::numeric
          AND (v_jv#>>'{}')::numeric >= 0
    THEN
      v_new_weekly := (v_jv#>>'{}')::integer;
    ELSE
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
  END IF;

  IF p_patch ? 'referral_ceiling_override' THEN
    v_has_referral := true;
    v_jv := p_patch->'referral_ceiling_override';
    IF v_jv = 'null'::jsonb OR v_jv IS NULL THEN
      v_referral_null := true;
    ELSIF jsonb_typeof(v_jv) = 'number'
          AND floor((v_jv#>>'{}')::numeric) = (v_jv#>>'{}')::numeric
          AND (v_jv#>>'{}')::numeric >= 0
    THEN
      v_new_referral := (v_jv#>>'{}')::integer;
    ELSE
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
  END IF;

  -- ------------------------------------------------------------------
  -- Validate shared keys
  -- ------------------------------------------------------------------
  IF p_patch ? 'backlog_state' THEN
    v_has_backlog := true;
    IF p_patch->>'backlog_state' NOT IN ('taking_work','tight','full','unknown') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
    v_new_backlog := p_patch->>'backlog_state';
  END IF;

  IF p_patch ? 'next_opening' THEN
    v_has_next := true;
    IF (p_patch->'next_opening') = 'null'::jsonb OR (p_patch->'next_opening') IS NULL THEN
      v_next_is_null := true;
      v_new_next := NULL;
    ELSE
      BEGIN
        v_new_next := (p_patch->>'next_opening')::date;
      EXCEPTION WHEN others THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
      END;
    END IF;
  END IF;

  IF p_patch ? 'urgency_capacity' THEN
    v_has_urgency := true;
    IF p_patch->>'urgency_capacity' NOT IN ('can_take_emergency_today','no_emergency_today','unknown') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
    v_new_urgency := p_patch->>'urgency_capacity';
  END IF;

  IF p_patch ? 'band_small' THEN
    v_has_band_small := true;
    IF p_patch->>'band_small' NOT IN ('open','tight','full','unknown') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
    v_new_band_small := p_patch->>'band_small';
  END IF;

  IF p_patch ? 'band_large' THEN
    v_has_band_large := true;
    IF p_patch->>'band_large' NOT IN ('open','tight','full','unknown') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_patch');
    END IF;
    v_new_band_large := p_patch->>'band_large';
  END IF;

  -- ------------------------------------------------------------------
  -- Ensure shop_capacity row exists
  -- ------------------------------------------------------------------
  INSERT INTO public.shop_capacity (shop_id)
  VALUES (p_shop_id)
  ON CONFLICT (shop_id) DO NOTHING;

  SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = p_shop_id;

  SELECT * INTO v_cur_band_small
    FROM public.shop_capacity_bands
   WHERE shop_id = p_shop_id AND band = 'small';

  SELECT * INTO v_cur_band_large
    FROM public.shop_capacity_bands
   WHERE shop_id = p_shop_id AND band = 'large';

  -- ------------------------------------------------------------------
  -- Apply structural group
  -- ------------------------------------------------------------------
  IF v_has_bays OR v_has_techs OR v_has_weekly OR v_has_referral THEN
    v_prior_struct := jsonb_build_object(
      'bays',                       v_cur.bays,
      'technicians',                v_cur.technicians,
      'weekly_job_ceiling',         v_cur.weekly_job_ceiling,
      'referral_ceiling_override',  v_cur.referral_ceiling_override,
      'structural_source',          v_cur.structural_source,
      'structural_confirmed_at',    v_cur.structural_confirmed_at
    );

    v_eff_bays     := CASE WHEN v_has_bays    AND NOT v_bays_null    THEN v_new_bays
                           WHEN v_has_bays    AND v_bays_null        THEN NULL
                           ELSE v_cur.bays END;
    v_eff_techs    := CASE WHEN v_has_techs   AND NOT v_techs_null   THEN v_new_techs
                           WHEN v_has_techs   AND v_techs_null       THEN NULL
                           ELSE v_cur.technicians END;
    v_eff_weekly   := CASE WHEN v_has_weekly  AND NOT v_weekly_null  THEN v_new_weekly
                           WHEN v_has_weekly  AND v_weekly_null      THEN NULL
                           ELSE v_cur.weekly_job_ceiling END;
    v_eff_referral := CASE WHEN v_has_referral AND NOT v_referral_null THEN v_new_referral
                           WHEN v_has_referral AND v_referral_null     THEN NULL
                           ELSE v_cur.referral_ceiling_override END;

    IF v_eff_bays IS NULL AND v_eff_techs IS NULL
       AND v_eff_weekly IS NULL AND v_eff_referral IS NULL
    THEN
      UPDATE public.shop_capacity SET
        bays                     = NULL,
        technicians              = NULL,
        weekly_job_ceiling       = NULL,
        referral_ceiling_override = NULL,
        structural_source        = NULL,
        structural_confirmed_at  = NULL,
        updated_at               = v_now
      WHERE shop_id = p_shop_id;
    ELSE
      UPDATE public.shop_capacity SET
        bays                     = v_eff_bays,
        technicians              = v_eff_techs,
        weekly_job_ceiling       = v_eff_weekly,
        referral_ceiling_override = v_eff_referral,
        structural_source        = v_source,
        structural_confirmed_at  = v_now,
        updated_at               = v_now
      WHERE shop_id = p_shop_id;
    END IF;

    SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = p_shop_id;

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      p_shop_id, 'specialist', auth.uid(), 'structural',
      v_prior_struct,
      jsonb_build_object(
        'bays',                       v_cur.bays,
        'technicians',                v_cur.technicians,
        'weekly_job_ceiling',         v_cur.weekly_job_ceiling,
        'referral_ceiling_override',  v_cur.referral_ceiling_override,
        'structural_source',          v_cur.structural_source,
        'structural_confirmed_at',    v_cur.structural_confirmed_at
      ),
      v_source
    );
  END IF;

  -- ------------------------------------------------------------------
  -- Apply backlog group
  -- ------------------------------------------------------------------
  IF v_has_backlog OR v_has_next THEN
    SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = p_shop_id;

    v_prior_backlog := jsonb_build_object(
      'backlog_state',       v_cur.backlog_state,
      'next_opening',        v_cur.next_opening,
      'backlog_source',      v_cur.backlog_source,
      'backlog_confirmed_at',v_cur.backlog_confirmed_at
    );

    v_eff_backlog := CASE WHEN v_has_backlog THEN v_new_backlog ELSE v_cur.backlog_state END;
    v_eff_next    := CASE
                       WHEN v_has_next AND v_next_is_null THEN NULL
                       WHEN v_has_next                    THEN v_new_next
                       ELSE v_cur.next_opening
                     END;

    IF v_eff_backlog = 'unknown' AND v_eff_next IS NULL THEN
      UPDATE public.shop_capacity SET
        backlog_state        = 'unknown',
        next_opening         = NULL,
        backlog_source       = NULL,
        backlog_confirmed_at = NULL,
        updated_at           = v_now
      WHERE shop_id = p_shop_id;
    ELSE
      UPDATE public.shop_capacity SET
        backlog_state        = v_eff_backlog,
        next_opening         = v_eff_next,
        backlog_source       = v_source,
        backlog_confirmed_at = v_now,
        updated_at           = v_now
      WHERE shop_id = p_shop_id;
    END IF;

    SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = p_shop_id;

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      p_shop_id, 'specialist', auth.uid(), 'backlog',
      v_prior_backlog,
      jsonb_build_object(
        'backlog_state',       v_cur.backlog_state,
        'next_opening',        v_cur.next_opening,
        'backlog_source',      v_cur.backlog_source,
        'backlog_confirmed_at',v_cur.backlog_confirmed_at
      ),
      v_source
    );
  END IF;

  -- ------------------------------------------------------------------
  -- Apply urgency group
  -- ------------------------------------------------------------------
  IF v_has_urgency THEN
    SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = p_shop_id;

    v_prior_urgency := jsonb_build_object(
      'urgency_capacity',      v_cur.urgency_capacity,
      'urgency_source',        v_cur.urgency_source,
      'urgency_confirmed_at',  v_cur.urgency_confirmed_at
    );

    v_eff_urgency := v_new_urgency;

    IF v_eff_urgency = 'unknown' THEN
      UPDATE public.shop_capacity SET
        urgency_capacity      = 'unknown',
        urgency_source        = NULL,
        urgency_confirmed_at  = NULL,
        updated_at            = v_now
      WHERE shop_id = p_shop_id;
    ELSE
      UPDATE public.shop_capacity SET
        urgency_capacity      = v_eff_urgency,
        urgency_source        = v_source,
        urgency_confirmed_at  = v_now,
        updated_at            = v_now
      WHERE shop_id = p_shop_id;
    END IF;

    SELECT * INTO v_cur FROM public.shop_capacity WHERE shop_id = p_shop_id;

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      p_shop_id, 'specialist', auth.uid(), 'urgency',
      v_prior_urgency,
      jsonb_build_object(
        'urgency_capacity',      v_cur.urgency_capacity,
        'urgency_source',        v_cur.urgency_source,
        'urgency_confirmed_at',  v_cur.urgency_confirmed_at
      ),
      v_source
    );
  END IF;

  -- ------------------------------------------------------------------
  -- Apply band_small group
  -- ------------------------------------------------------------------
  IF v_has_band_small THEN
    v_eff_band_small := v_new_band_small;

    IF v_cur_band_small.shop_id IS NOT NULL THEN
      v_prior_bs := jsonb_build_object(
        'band',         'small',
        'state',        v_cur_band_small.state,
        'source',       v_cur_band_small.source,
        'confirmed_at', v_cur_band_small.confirmed_at
      );
    ELSE
      v_prior_bs := NULL;
    END IF;

    IF v_eff_band_small = 'unknown' THEN
      INSERT INTO public.shop_capacity_bands (shop_id, band, state, source, confirmed_at, updated_at)
      VALUES (p_shop_id, 'small', 'unknown', NULL, NULL, v_now)
      ON CONFLICT (shop_id, band) DO UPDATE SET
        state        = 'unknown',
        source       = NULL,
        confirmed_at = NULL,
        updated_at   = v_now;
    ELSE
      INSERT INTO public.shop_capacity_bands (shop_id, band, state, source, confirmed_at, updated_at)
      VALUES (p_shop_id, 'small', v_eff_band_small, v_source, v_now, v_now)
      ON CONFLICT (shop_id, band) DO UPDATE SET
        state        = v_eff_band_small,
        source       = v_source,
        confirmed_at = v_now,
        updated_at   = v_now;
    END IF;

    SELECT * INTO v_cur_band_small
      FROM public.shop_capacity_bands
     WHERE shop_id = p_shop_id AND band = 'small';

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      p_shop_id, 'specialist', auth.uid(), 'band_small',
      v_prior_bs,
      jsonb_build_object(
        'band',         'small',
        'state',        v_cur_band_small.state,
        'source',       v_cur_band_small.source,
        'confirmed_at', v_cur_band_small.confirmed_at
      ),
      v_source
    );
  END IF;

  -- ------------------------------------------------------------------
  -- Apply band_large group
  -- ------------------------------------------------------------------
  IF v_has_band_large THEN
    v_eff_band_large := v_new_band_large;

    IF v_cur_band_large.shop_id IS NOT NULL THEN
      v_prior_bl := jsonb_build_object(
        'band',         'large',
        'state',        v_cur_band_large.state,
        'source',       v_cur_band_large.source,
        'confirmed_at', v_cur_band_large.confirmed_at
      );
    ELSE
      v_prior_bl := NULL;
    END IF;

    IF v_eff_band_large = 'unknown' THEN
      INSERT INTO public.shop_capacity_bands (shop_id, band, state, source, confirmed_at, updated_at)
      VALUES (p_shop_id, 'large', 'unknown', NULL, NULL, v_now)
      ON CONFLICT (shop_id, band) DO UPDATE SET
        state        = 'unknown',
        source       = NULL,
        confirmed_at = NULL,
        updated_at   = v_now;
    ELSE
      INSERT INTO public.shop_capacity_bands (shop_id, band, state, source, confirmed_at, updated_at)
      VALUES (p_shop_id, 'large', v_eff_band_large, v_source, v_now, v_now)
      ON CONFLICT (shop_id, band) DO UPDATE SET
        state        = v_eff_band_large,
        source       = v_source,
        confirmed_at = v_now,
        updated_at   = v_now;
    END IF;

    SELECT * INTO v_cur_band_large
      FROM public.shop_capacity_bands
     WHERE shop_id = p_shop_id AND band = 'large';

    INSERT INTO public.shop_capacity_audit
      (shop_id, actor_kind, actor_user_id, field_group,
       prior_value, new_value, source)
    VALUES (
      p_shop_id, 'specialist', auth.uid(), 'band_large',
      v_prior_bl,
      jsonb_build_object(
        'band',         'large',
        'state',        v_cur_band_large.state,
        'source',       v_cur_band_large.source,
        'confirmed_at', v_cur_band_large.confirmed_at
      ),
      v_source
    );
  END IF;

  RETURN jsonb_build_object(
    'ok',       true,
    'capacity', public.capacity_record_json(p_shop_id)
  );
END;
$$;


-- ---------------------------------------------------------------------------
-- 4. get_shop_capacity(p_shop_id uuid)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_shop_capacity(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR crm.has_access()) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authorized');
  END IF;

  RETURN jsonb_build_object(
    'ok',       true,
    'capacity', public.capacity_record_json(p_shop_id)
  );
END;
$$;


-- ---------------------------------------------------------------------------
-- 5. shop_openings(p_shop_ids uuid[])
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shop_openings(p_shop_ids uuid[])
RETURNS TABLE (
  shop_id      uuid,
  kind         text,
  opening_date date,
  band         text,
  confirmed_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_sid           uuid;
  v_cap           public.shop_capacity%ROWTYPE;
  v_fresh_sources text[] := ARRAY['shop_override','specialist_recorded','declared_window','sync'];
  v_staleness     timestamptz;
  v_bs            public.shop_capacity_bands%ROWTYPE;
  v_bl            public.shop_capacity_bands%ROWTYPE;
  v_backlog_fresh boolean;
  v_bs_fresh      boolean;
  v_bl_fresh      boolean;
  v_cutoff        timestamptz;
BEGIN
  IF p_shop_ids IS NULL THEN
    RETURN;
  END IF;

  v_cutoff := now() - interval '7 days';

  FOREACH v_sid IN ARRAY p_shop_ids LOOP
    -- skip shops with no capacity row
    SELECT * INTO v_cap FROM public.shop_capacity sc WHERE sc.shop_id = v_sid;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    -- load band rows
    SELECT * INTO v_bs FROM public.shop_capacity_bands b WHERE b.shop_id = v_sid AND b.band = 'small';
    SELECT * INTO v_bl FROM public.shop_capacity_bands b WHERE b.shop_id = v_sid AND b.band = 'large';

    -- backlog freshness: source must be one of the four trusted sources (inferred excluded)
    v_backlog_fresh := (
      v_cap.backlog_confirmed_at IS NOT NULL
      AND v_cap.backlog_confirmed_at > v_cutoff
      AND v_cap.backlog_source = ANY(v_fresh_sources)
    );

    -- dated opening: fresh backlog with a present, non-past next_opening
    IF v_backlog_fresh
       AND v_cap.next_opening IS NOT NULL
       AND v_cap.next_opening >= current_date
    THEN
      shop_id      := v_sid;
      kind         := 'dated';
      opening_date := v_cap.next_opening;
      band         := NULL;
      confirmed_at := v_cap.backlog_confirmed_at;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- band-based opening: look for fresh open bands
    v_bs_fresh := (
      v_bs.shop_id IS NOT NULL
      AND v_bs.confirmed_at IS NOT NULL
      AND v_bs.confirmed_at > v_cutoff
      AND v_bs.source = ANY(v_fresh_sources)
      AND v_bs.state = 'open'
    );

    v_bl_fresh := (
      v_bl.shop_id IS NOT NULL
      AND v_bl.confirmed_at IS NOT NULL
      AND v_bl.confirmed_at > v_cutoff
      AND v_bl.source = ANY(v_fresh_sources)
      AND v_bl.state = 'open'
    );

    IF v_bs_fresh OR v_bl_fresh THEN
      shop_id      := v_sid;
      kind         := 'open_band';
      opening_date := NULL;
      -- prefer small when both are open
      IF v_bs_fresh THEN
        band         := 'small';
        confirmed_at := v_bs.confirmed_at;
      ELSE
        band         := 'large';
        confirmed_at := v_bl.confirmed_at;
      END IF;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- stale fallback: greatest non-null confirmed_at across all groups
    v_staleness := GREATEST(
      v_cap.structural_confirmed_at,
      v_cap.backlog_confirmed_at,
      v_cap.urgency_confirmed_at,
      CASE WHEN v_bs.shop_id IS NOT NULL THEN v_bs.confirmed_at ELSE NULL END,
      CASE WHEN v_bl.shop_id IS NOT NULL THEN v_bl.confirmed_at ELSE NULL END
    );

    shop_id      := v_sid;
    kind         := 'stale';
    opening_date := NULL;
    band         := NULL;
    confirmed_at := v_staleness;
    RETURN NEXT;
  END LOOP;
END;
$$;


-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.get_my_capacity()                    TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_capacity_state(jsonb)         TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_shop_capacity(uuid, jsonb)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_shop_capacity(uuid)              TO authenticated;
GRANT EXECUTE ON FUNCTION public.shop_openings(uuid[])                TO anon;
GRANT EXECUTE ON FUNCTION public.shop_openings(uuid[])                TO authenticated;
