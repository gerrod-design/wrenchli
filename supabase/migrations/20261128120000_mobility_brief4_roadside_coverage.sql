-- =============================================================
-- Mobility Brief 4 -- Owner-arranged tow via existing roadside
-- coverage (2026-11-28)
--
-- Brief 3 assumed the shop arranges pickup. A driver who already
-- pays for roadside assistance (AAA, an insurer, an automaker
-- program) had nowhere structured to say so. This migration adds
-- the coverage record to the Garage vehicle, the arrangement
-- choice to the referral package, and the owner-arranged branch
-- of the transport thread.
--
-- Locked decisions (Mobility Brief 4, approved by Gerrod
-- 2026-11-28):
--  * HARD RULE: no membership number, policy number, or any
--    account identifier is captured or stored, in any field.
--    The vehicle record carries only whether coverage exists,
--    which provider (a closed enum), and an owner-typed provider
--    NAME. The driver uses their number with the provider
--    directly. Entry-time validation in the app rejects names
--    that contain numbers or identifier words; the schema here
--    deliberately has no column that could hold an identifier.
--  * Provider names are owner-entered data and are always shown
--    AS RECORDED, never as a Wrenchli claim.
--  * The arrangement choice lives on the PACKAGE
--    (transport_mode on referral_packages) beside Brief 3's
--    transport_requested, so every hop of the chain sees it.
--    Default 'shop_arranged': Brief 3 behavior, unchanged.
--  * The owner-arranged branch resolves through the SAME status
--    thread on the referral row (transport_status gains
--    'owner_booked'); there is no parallel status system, and
--    the escalation cron's existing timers apply unchanged to
--    the owner-arranged branch.
--  * Owner writes follow the Phase 1 pattern: no direct UPDATE
--    policy exists on shop_referrals, so the owner advances the
--    thread through SECURITY DEFINER owner RPCs
--    (set_owner_referral_transport,
--    switch_referral_transport_to_owner), mirroring
--    request_referral_transport.
--  * Money hygiene: an owner-arranged tow records NO shop
--    transport charge. set_referral_transport refuses
--    owner-arranged packages, the outcome report stores no
--    outcome_transport_cost for them, and switching a failed
--    shop-arranged request to owner-arranged clears the shop's
--    stated charge (it priced a tow that will not happen).
--  * Delivery in the owner-arranged branch confirms the same
--    way the shop-arranged branch closes: the shop's outcome
--    report is the closing act, and filing it marks the thread
--    'delivered'.
-- =============================================================

-- -------------------------------------------------------------
-- 1. Columns
-- -------------------------------------------------------------
ALTER TABLE public.user_vehicles
  ADD COLUMN IF NOT EXISTS has_roadside_coverage boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS roadside_provider text NULL,
  ADD COLUMN IF NOT EXISTS roadside_provider_name text NULL;

ALTER TABLE public.user_vehicles
  DROP CONSTRAINT IF EXISTS user_vehicles_roadside_provider_check;

ALTER TABLE public.user_vehicles
  ADD CONSTRAINT user_vehicles_roadside_provider_check
  CHECK (roadside_provider IS NULL OR roadside_provider IN
    ('aaa','insurer','automaker','credit_card','other'));

ALTER TABLE public.referral_packages
  ADD COLUMN IF NOT EXISTS transport_mode text NOT NULL DEFAULT 'shop_arranged';

ALTER TABLE public.referral_packages
  DROP CONSTRAINT IF EXISTS referral_packages_transport_mode_check;

ALTER TABLE public.referral_packages
  ADD CONSTRAINT referral_packages_transport_mode_check
  CHECK (transport_mode IN ('shop_arranged','owner_arranged'));

ALTER TABLE public.shop_referrals
  DROP CONSTRAINT IF EXISTS shop_referrals_transport_status_check;

ALTER TABLE public.shop_referrals
  ADD CONSTRAINT shop_referrals_transport_status_check
  CHECK (transport_status IS NULL OR transport_status IN
    ('requested','arranged','picked_up','delivered','unable','owner_booked'));

COMMENT ON COLUMN public.user_vehicles.has_roadside_coverage IS
  'Owner-recorded: this vehicle has roadside coverage (Mobility Brief 4, 2026-11-28). Recorded as entered in the Garage; Wrenchli does not determine coverage.';
COMMENT ON COLUMN public.user_vehicles.roadside_provider IS
  'Owner-recorded roadside provider kind: aaa, insurer, automaker, credit_card, or other (Mobility Brief 4). Never a membership, policy, or account identifier -- no such column exists by design.';
COMMENT ON COLUMN public.user_vehicles.roadside_provider_name IS
  'Owner-typed roadside provider NAME as recorded (for example the specific insurer, or the program name when the kind is ''other''). Names only: entry-time validation rejects numbers and identifier words (Mobility Brief 4 hard rule).';
COMMENT ON COLUMN public.referral_packages.transport_mode IS
  'How the car gets to the shop when transport is requested: shop_arranged (Brief 3, the default) or owner_arranged (the owner books the tow with their own roadside provider, Mobility Brief 4). Lives on the package so every hop of the chain sees it.';
COMMENT ON COLUMN public.shop_referrals.transport_status IS
  'Transport thread for this hop: requested -> arranged -> picked_up -> delivered, plus unable (Brief 3, shop-arranged branch); the owner-arranged branch (Brief 4) runs requested -> owner_booked -> picked_up -> delivered on the same column.';

-- -------------------------------------------------------------
-- 2. Package lookup by token: the checklist-v3 body (explicit
--    column list; the owner's customer_name / customer_email /
--    customer_phone are still never selected) plus Brief 4's
--    transport_mode and the roadside coverage as recorded.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_referral_package_by_token(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_package_id uuid;
  v_active public.shop_referrals%ROWTYPE;
  result jsonb;
BEGIN
  SELECT id INTO v_package_id
  FROM public.referral_packages
  WHERE token = p_token AND expires_at > now()
  LIMIT 1;
  IF v_package_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_active
  FROM public.shop_referrals
  WHERE package_id = v_package_id
    AND status IN ('sent','viewed','accepted','outcome_reported')
  ORDER BY created_at DESC
  LIMIT 1;

  -- First post-accept serve of an inspection: stamp revealed_at.
  -- The stamp condition matches the serve condition for
  -- visit_minimum below exactly (same active hop, same statuses,
  -- inspection kind only).
  IF (v_active).id IS NOT NULL
     AND (v_active).referral_kind = 'inspection'
     AND v_active.status IN ('accepted','outcome_reported') THEN
    UPDATE public.inspection_details
    SET revealed_at = now(), updated_at = now()
    WHERE chain_id = v_active.chain_id AND revealed_at IS NULL;
  END IF;

  SELECT to_jsonb(t) INTO result
  FROM (
    SELECT
      rp.id,
      rp.token,
      rp.user_id,
      rp.created_at,
      rp.expires_at,
      rp.vehicle_year,
      rp.vehicle_make,
      rp.vehicle_model,
      rp.vehicle_trim,
      rp.vin,
      rp.diagnosis_title,
      rp.diagnosis_code,
      rp.diagnosis_urgency,
      -- Checklist v3 seal: for an inspection hop, the
      -- pre-assessment's possible_causes leave this view until
      -- the comparison is complete — removed before the
      -- findings are filed, sealed (name + id only) after,
      -- whole once the report is filed. All other packages
      -- (every repair referral) get the column as stored.
      CASE
        WHEN (v_active).id IS NOT NULL
             AND (v_active).referral_kind = 'inspection' THEN
          CASE
            WHEN EXISTS (
              SELECT 1 FROM public.inspection_reports ir
              WHERE ir.referral_id = (v_active).id
            ) THEN rp.diagnosis_details
            WHEN EXISTS (
              SELECT 1 FROM public.inspection_findings_staging st
              WHERE st.referral_id = (v_active).id
            ) THEN jsonb_set(
              rp.diagnosis_details,
              '{possible_causes}',
              (
                SELECT COALESCE(
                  jsonb_agg(
                    jsonb_build_object('id', c->>'id', 'name', c->>'name')
                    ORDER BY ord
                  ),
                  '[]'::jsonb
                )
                FROM jsonb_array_elements(
                  public.inspection_suspected_causes(rp.diagnosis_details)
                ) WITH ORDINALITY AS ct(c, ord)
              )
            )
            ELSE rp.diagnosis_details - 'possible_causes'
          END
        ELSE rp.diagnosis_details
      END AS diagnosis_details,
      rp.diy_feasibility,
      rp.estimated_cost_low,
      rp.estimated_cost_high,
      rp.cost_estimate_details,
      rp.metro_area,
      rp.zip_code,
      rp.photo_urls,
      rp.audio_clip_url,
      rp.video_frame_urls,
      rp.chat_summary,
      rp.customer_notes,
      rp.transport_requested,
      rp.transport_note,
      rp.transport_mode,
      rp.quote_request_id,
      rp.view_count,
      rp.pdf_download_count,
      (
        SELECT count(*)::int
        FROM public.shop_referrals sr
        WHERE sr.package_id = rp.id
      ) AS referral_count,
      (
        SELECT to_jsonb(ar)
        FROM (
          SELECT
            sr.id, sr.shop_id, sr.status, sr.preference_order,
            sr.referral_kind,
            sr.sent_at, sr.viewed_at, sr.responded_at,
            sr.window_expires_at,
            sr.outcome_found, sr.outcome_did, sr.outcome_cost,
            sr.outcome_transport_cost,
            sr.outcome_reported_at, sr.outcome_reported_by,
            sr.completion_confirmed_by, sr.completion_confirmed_at,
            sr.founder_flagged, sr.disputed_at,
            sr.transport_status, sr.transport_charge_stated
          FROM public.shop_referrals sr
          WHERE sr.package_id = rp.id
            AND sr.status IN ('sent','viewed','accepted','outcome_reported')
          ORDER BY sr.created_at DESC
          LIMIT 1
        ) ar
      ) AS active_referral,
      (
        SELECT jsonb_build_object(
          'id', sp.id,
          'name', sp.name,
          'offers_pickup_delivery', sp.offers_pickup_delivery,
          'provider_kind', sp.provider_kind,
          'service_area_label', sp.service_area_label,
          'service_radius_miles', sp.service_radius_miles,
          'inspection_fee', sp.inspection_fee
        )
        FROM public.shop_referrals sr
        JOIN public.service_providers sp ON sp.id = sr.shop_id
        WHERE sr.package_id = rp.id
          AND sr.status IN ('sent','viewed','accepted','outcome_reported')
        ORDER BY sr.created_at DESC
        LIMIT 1
      ) AS shop,
      -- Mobility Brief 4: the owner's roadside coverage AS
      -- RECORDED in their Garage (owner-entered data, never a
      -- Wrenchli claim), so the shop's view can say who is
      -- arranging the tow when the mode is owner_arranged. Only
      -- the provider and the owner-typed name are served -- no
      -- membership, policy, or account identifier exists on the
      -- vehicle record to serve. Vehicle resolution is
      -- conservative: an exact VIN match when the package
      -- carries a VIN; when it does not, the owner's covered
      -- vehicle only when exactly one is on file.
      (
        SELECT jsonb_build_object(
          'provider', uv.roadside_provider,
          'provider_name', uv.roadside_provider_name
        )
        FROM public.user_vehicles uv
        WHERE uv.user_id = rp.user_id
          AND uv.has_roadside_coverage = true
          AND (
            (rp.vin IS NOT NULL AND uv.vin = rp.vin)
            OR (rp.vin IS NULL AND (
              SELECT count(*)
              FROM public.user_vehicles uv2
              WHERE uv2.user_id = rp.user_id
                AND uv2.has_roadside_coverage = true
            ) = 1)
          )
        ORDER BY uv.created_at ASC
        LIMIT 1
      ) AS roadside_coverage,
      -- Inspection request context: pre-accept-safe fields ONLY.
      -- Present only when the active hop is an inspection.
      -- Checklist v3 adds the chain's known-issues block (job
      -- pack data, no contact items) and findings_filed.
      (
        SELECT jsonb_build_object(
          'location_zip', COALESCE(idt.location_zip, rp.zip_code),
          'location_descriptor', idt.location_descriptor,
          'preferred_windows', idt.preferred_windows,
          'known_issues', idt.known_issues,
          'findings_filed', EXISTS (
            SELECT 1 FROM public.inspection_findings_staging st
            WHERE st.referral_id = sr.id
          )
        )
        FROM public.shop_referrals sr
        LEFT JOIN public.inspection_details idt
          ON idt.chain_id = sr.chain_id
        WHERE sr.package_id = rp.id
          AND sr.referral_kind = 'inspection'
          AND sr.status IN ('sent','viewed','accepted','outcome_reported')
        ORDER BY sr.created_at DESC
        LIMIT 1
      ) AS inspection,
      -- The visit minimum: EXACTLY three items, served ONLY for
      -- an accepted inspection referral. NULL in every other
      -- state and for every repair referral.
      (
        SELECT jsonb_build_object(
          'consumer_first_name', idt.consumer_first_name,
          'consumer_phone', idt.consumer_phone,
          'vehicle_location_text', idt.vehicle_location_text,
          'revealed_at', idt.revealed_at
        )
        FROM public.shop_referrals sr
        JOIN public.inspection_details idt
          ON idt.chain_id = sr.chain_id
        WHERE sr.package_id = rp.id
          AND sr.referral_kind = 'inspection'
          AND sr.status IN ('accepted','outcome_reported')
        ORDER BY sr.created_at DESC
        LIMIT 1
      ) AS visit_minimum,
      -- The filed inspection report, when one exists for this
      -- package (explicit checklist columns; no contact data
      -- exists in inspection_reports). Checklist v3 adds the
      -- stage-1 timestamp and the comparison verdicts.
      (
        SELECT to_jsonb(rep)
        FROM (
          SELECT
            ir.id, ir.referral_id, ir.checklist_version,
            ir.findings, ir.summary, ir.safe_to_drive,
            ir.recommended_next_step, ir.photo_urls,
            ir.onsite_eligible, ir.onsite_performed,
            ir.onsite_did, ir.onsite_cost, ir.filed_at,
            ir.findings_filed_at, ir.comparison_verdicts
          FROM public.inspection_reports ir
          JOIN public.shop_referrals sr ON sr.id = ir.referral_id
          WHERE sr.package_id = rp.id
          ORDER BY ir.filed_at DESC
          LIMIT 1
        ) rep
      ) AS inspection_report,
      -- Checklist v3, section 6: the pre-assessment comparison
      -- block, SEALED until the stage-1 findings are filed for
      -- the active inspection hop. Served causes carry name and
      -- identifier ONLY — likelihood is never selected here.
      (
        SELECT jsonb_build_object(
          'run_id', COALESCE(
            NULLIF(rp.diagnosis_details->>'pre_assessment_run_id', ''),
            NULLIF(rp.diagnosis_details->>'diagnosis_id', ''),
            rp.id::text
          ),
          'run_at', COALESCE(
            NULLIF(rp.diagnosis_details->>'pre_assessment_run_at', ''),
            rp.created_at::text
          ),
          'causes', (
            SELECT COALESCE(
              jsonb_agg(
                jsonb_build_object('id', c->>'id', 'name', c->>'name')
                ORDER BY ord
              ),
              '[]'::jsonb
            )
            FROM jsonb_array_elements(
              public.inspection_suspected_causes(rp.diagnosis_details)
            ) WITH ORDINALITY AS ct(c, ord)
          )
        )
        WHERE (v_active).id IS NOT NULL
          AND (v_active).referral_kind = 'inspection'
          AND EXISTS (
            SELECT 1 FROM public.inspection_findings_staging st
            WHERE st.referral_id = (v_active).id
          )
      ) AS pre_assessment
    FROM public.referral_packages rp
    WHERE rp.id = v_package_id
    LIMIT 1
  ) t;

  RETURN result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_referral_package_by_token(text) TO anon, authenticated;


-- -------------------------------------------------------------
-- 3. set_referral_transport (Brief 3 body) gains one guard: on
--    an owner-arranged package the shop never manages the
--    thread, so a double dispatch cannot happen even if a shop
--    surface calls the RPC directly.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_referral_transport(
  p_token text,
  p_status text,
  p_charge_stated numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pkg public.referral_packages%ROWTYPE;
  v_active public.shop_referrals%ROWTYPE;
  v_latest_status text;
  v_offers boolean;
BEGIN
  SELECT * INTO v_pkg
  FROM public.referral_packages
  WHERE token = p_token AND expires_at > now()
  LIMIT 1;
  IF v_pkg.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_or_expired_token');
  END IF;

  IF NOT v_pkg.transport_requested THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'transport_not_requested');
  END IF;

  -- Brief 4: the owner is arranging this tow. The shop's thread
  -- controls are hidden in its view, and the RPC refuses too.
  IF v_pkg.transport_mode = 'owner_arranged' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'owner_arranged');
  END IF;

  SELECT * INTO v_active
  FROM public.shop_referrals
  WHERE package_id = v_pkg.id
    AND status IN ('sent','viewed','accepted','outcome_reported')
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_active.id IS NULL THEN
    SELECT status INTO v_latest_status
    FROM public.shop_referrals
    WHERE package_id = v_pkg.id
    ORDER BY created_at DESC
    LIMIT 1;
    RETURN jsonb_build_object('ok', false, 'reason', 'no_active_referral', 'status', v_latest_status);
  END IF;

  IF v_active.status IN ('sent','viewed') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'referral_not_accepted', 'status', v_active.status);
  END IF;
  IF v_active.status = 'outcome_reported' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'transport_closed', 'status', v_active.status);
  END IF;

  SELECT offers_pickup_delivery INTO v_offers
  FROM public.service_providers
  WHERE id = v_active.shop_id;
  IF NOT COALESCE(v_offers, false) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'pickup_delivery_not_offered');
  END IF;

  IF p_status IS NOT NULL AND p_status NOT IN ('requested','arranged','picked_up','delivered','unable') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_transport_status');
  END IF;
  IF p_charge_stated IS NOT NULL AND p_charge_stated < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_charge');
  END IF;
  IF p_status IS NULL AND p_charge_stated IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'nothing_to_update');
  END IF;

  UPDATE public.shop_referrals
  SET transport_status = COALESCE(p_status, transport_status),
      transport_charge_stated = COALESCE(p_charge_stated, transport_charge_stated)
  WHERE id = v_active.id
  RETURNING * INTO v_active;

  RETURN jsonb_build_object(
    'ok', true,
    'transport_status', v_active.transport_status,
    'transport_charge_stated', v_active.transport_charge_stated
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_referral_transport(text, text, numeric) TO anon, authenticated;

-- -------------------------------------------------------------
-- 4. Outcome report (Brief 3 body): for an owner-arranged
--    package, filing the outcome is the delivery confirmation
--    (the car reached the shop and the work is reported), and
--    no shop transport cost is recorded -- the owner paid their
--    provider, not the shop, for the tow.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_referral_outcome(
  p_token text,
  p_found text,
  p_did text,
  p_cost numeric,
  p_transport_cost numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pkg public.referral_packages%ROWTYPE;
  v_active public.shop_referrals%ROWTYPE;
BEGIN
  SELECT * INTO v_pkg
  FROM public.referral_packages
  WHERE token = p_token AND expires_at > now()
  LIMIT 1;
  IF v_pkg.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_or_expired_token');
  END IF;

  -- Outcome window (Phase 1, unchanged): the form stays open
  -- until the outcome is recorded or 30 days pass from the
  -- package's created_at.
  IF now() > v_pkg.created_at + interval '30 days' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'outcome_window_closed');
  END IF;

  IF p_found IS NULL OR btrim(p_found) = '' OR p_did IS NULL OR btrim(p_did) = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'missing_outcome_fields');
  END IF;
  IF p_cost IS NOT NULL AND p_cost < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_cost');
  END IF;
  IF p_transport_cost IS NOT NULL AND p_transport_cost < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_transport_cost');
  END IF;

  SELECT * INTO v_active
  FROM public.shop_referrals
  WHERE package_id = v_pkg.id AND status = 'accepted'
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_active.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_accepted_referral');
  END IF;

  UPDATE public.shop_referrals
  SET outcome_found = p_found,
      outcome_did = p_did,
      outcome_cost = p_cost,
      -- Brief 4 money hygiene: owner-arranged records no shop
      -- transport charge, whatever the caller passes.
      outcome_transport_cost = CASE
        WHEN v_pkg.transport_mode = 'owner_arranged' THEN NULL
        ELSE p_transport_cost
      END,
      -- Brief 4: the outcome report closes the owner-arranged
      -- thread as delivered, the same closing act as the
      -- shop-arranged branch.
      transport_status = CASE
        WHEN v_pkg.transport_mode = 'owner_arranged'
          AND transport_status IN ('requested','owner_booked','picked_up')
          THEN 'delivered'
        ELSE transport_status
      END,
      outcome_reported_at = now(),
      outcome_reported_by = 'shop',
      status = 'outcome_reported'
  WHERE id = v_active.id;

  RETURN jsonb_build_object('ok', true, 'status', 'outcome_reported');
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_referral_outcome(text, text, text, numeric, numeric) TO anon, authenticated;

-- -------------------------------------------------------------
-- 5. NEW owner RPC: advance the owner-arranged transport
--    thread. The owner marks the tow booked with their provider
--    ('owner_booked'), then picked up ('picked_up'). Delivery is
--    NOT set here: it confirms through the outcome report
--    (section 4), the same closing act as the shop-arranged
--    branch. Authenticated owner only, in the Phase 1 owner-RPC
--    pattern (no direct UPDATE policy exists on shop_referrals).
--    The caller may pass any hop of the chain; the write lands
--    on the chain's accepted hop, the one carrying the thread.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_owner_referral_transport(
  p_referral_id uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid := auth.uid();
  r public.shop_referrals%ROWTYPE;
  v_pkg public.referral_packages%ROWTYPE;
  v_current public.shop_referrals%ROWTYPE;
BEGIN
  IF v_owner IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  SELECT * INTO r
  FROM public.shop_referrals
  WHERE id = p_referral_id AND owner_user_id = v_owner;
  IF r.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found_or_not_owner');
  END IF;

  SELECT * INTO v_pkg FROM public.referral_packages WHERE id = r.package_id;
  IF NOT v_pkg.transport_requested THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'transport_not_requested');
  END IF;
  IF v_pkg.transport_mode <> 'owner_arranged' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_owner_arranged');
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('owner_booked','picked_up') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_transport_status');
  END IF;

  SELECT * INTO v_current
  FROM public.shop_referrals
  WHERE chain_id = r.chain_id AND status = 'accepted'
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_current.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_accepted_referral');
  END IF;

  -- The branch walks in order: requested -> owner_booked ->
  -- picked_up. No skipping, no going back.
  IF p_status = 'owner_booked' AND v_current.transport_status IS DISTINCT FROM 'requested' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_transition', 'status', v_current.transport_status);
  END IF;
  IF p_status = 'picked_up' AND v_current.transport_status IS DISTINCT FROM 'owner_booked' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_transition', 'status', v_current.transport_status);
  END IF;

  UPDATE public.shop_referrals
  SET transport_status = p_status
  WHERE id = v_current.id
  RETURNING * INTO v_current;

  RETURN jsonb_build_object('ok', true, 'transport_status', v_current.transport_status);
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_owner_referral_transport(uuid, text) TO authenticated;

-- -------------------------------------------------------------
-- 6. NEW owner RPC: the Brief 4 fallback. When the shop marked
--    the thread 'unable' on a shop-arranged request, the owner
--    can switch the referral to owner-arranged in one tap. The
--    package mode flips, the thread reopens at 'requested' for
--    the owner branch, and the shop's stated charge is cleared
--    (it priced a shop-arranged tow that will not happen, and an
--    owner-arranged referral records no shop transport charge).
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.switch_referral_transport_to_owner(
  p_referral_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid := auth.uid();
  r public.shop_referrals%ROWTYPE;
  v_pkg public.referral_packages%ROWTYPE;
  v_current public.shop_referrals%ROWTYPE;
BEGIN
  IF v_owner IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  END IF;

  SELECT * INTO r
  FROM public.shop_referrals
  WHERE id = p_referral_id AND owner_user_id = v_owner;
  IF r.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found_or_not_owner');
  END IF;

  SELECT * INTO v_pkg FROM public.referral_packages WHERE id = r.package_id;
  IF NOT v_pkg.transport_requested THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'transport_not_requested');
  END IF;
  IF v_pkg.transport_mode = 'owner_arranged' THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'transport_mode', 'owner_arranged');
  END IF;

  SELECT * INTO v_current
  FROM public.shop_referrals
  WHERE chain_id = r.chain_id AND status = 'accepted'
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_current.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_accepted_referral');
  END IF;
  IF v_current.transport_status IS DISTINCT FROM 'unable' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'transport_not_unable', 'status', v_current.transport_status);
  END IF;

  UPDATE public.referral_packages
  SET transport_mode = 'owner_arranged'
  WHERE id = v_pkg.id;

  UPDATE public.shop_referrals
  SET transport_status = 'requested',
      transport_charge_stated = NULL
  WHERE id = v_current.id;

  RETURN jsonb_build_object('ok', true, 'transport_mode', 'owner_arranged', 'transport_status', 'requested');
END;
$$;

GRANT EXECUTE ON FUNCTION public.switch_referral_transport_to_owner(uuid) TO authenticated;
