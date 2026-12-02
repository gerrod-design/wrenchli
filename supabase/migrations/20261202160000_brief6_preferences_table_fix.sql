-- =============================================================
-- Brief 6 SHIP FIX (2026-12-02): owner-preferences table name
-- collision with the pre-existing Garage feature table.
--
-- Production already had public.notification_preferences (the
-- Garage alert-preferences table: id, user_id, email_recalls,
-- inapp_recalls, email_maintenance, ...). The Brief 6 migration
-- 20261128130000 created its own table of the same name with
-- CREATE TABLE IF NOT EXISTS, which was a no-op in production,
-- so Brief 6's columns (owner_user_id, reminders_opted_out,
-- unsubscribe_token) were never added and every owner-role
-- enqueue_notification call failed, which would also abort
-- process_referral_escalations() runs at step (c). Found by the
-- Brief 6 ship's production proof, Dec 2, 2026.
--
-- This migration gives Brief 6 its own table,
-- public.notification_owner_preferences, with the exact shape
-- the Brief 6 migration intended, and recreates the only two
-- functions that referenced the collided name with bodies
-- identical to 20261128130000 except for the table name. The
-- Garage table and its data are not touched.
-- =============================================================

CREATE TABLE IF NOT EXISTS public.notification_owner_preferences (
  owner_user_id uuid PRIMARY KEY,
  reminders_opted_out boolean NOT NULL DEFAULT false,
  unsubscribe_token uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_owner_preferences ENABLE ROW LEVEL SECURITY;
-- No policies on purpose (service-role only, plus the token RPC below).

CREATE OR REPLACE FUNCTION public.set_notification_reminders_opt_out(p_token uuid, p_opt_out boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.notification_owner_preferences
  SET reminders_opted_out = p_opt_out, updated_at = now()
  WHERE unsubscribe_token = p_token;
  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_notification_reminders_opt_out(uuid, boolean) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_notification(
  p_referral_id uuid,
  p_recipient_role text,
  p_event_type text,
  p_dedupe_key text,
  p_payload_extra jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.shop_referrals%ROWTYPE;
  v_pkg public.referral_packages%ROWTYPE;
  v_shop_name text;
  v_shop_owner_name text;
  v_email text;
  v_first_name text;
  v_class text := public.notification_event_class(p_event_type);
  v_opted_out boolean := false;
  v_payload jsonb;
  v_status text := 'pending';
  v_last_error text := NULL;
  v_id uuid;
BEGIN
  SELECT * INTO r FROM public.shop_referrals WHERE id = p_referral_id;
  IF r.id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_pkg FROM public.referral_packages WHERE id = r.package_id;
  SELECT name INTO v_shop_name FROM public.service_providers WHERE id = r.shop_id;

  IF p_recipient_role = 'owner' THEN
    v_email := v_pkg.customer_email;
    v_first_name := NULLIF(split_part(COALESCE(v_pkg.customer_name, ''), ' ', 1), '');
    -- Lazily create the preferences row for this owner.
    INSERT INTO public.notification_owner_preferences (owner_user_id)
    VALUES (r.owner_user_id)
    ON CONFLICT (owner_user_id) DO NOTHING;
    SELECT reminders_opted_out INTO v_opted_out
    FROM public.notification_owner_preferences
    WHERE owner_user_id = r.owner_user_id;
  ELSE
    SELECT sa.contact_email, sa.owner_name INTO v_email, v_shop_owner_name
    FROM public.shop_accounts sa
    WHERE sa.shop_id = r.shop_id AND sa.contact_email IS NOT NULL
    ORDER BY (CASE WHEN sa.is_verified THEN 0 ELSE 1 END), sa.created_at
    LIMIT 1;
    IF v_email IS NULL THEN
      SELECT u.email INTO v_email
      FROM public.shop_accounts sa
      JOIN auth.users u ON u.id = sa.user_id
      WHERE sa.shop_id = r.shop_id AND u.email IS NOT NULL
      ORDER BY sa.created_at
      LIMIT 1;
      SELECT sa.owner_name INTO v_shop_owner_name
      FROM public.shop_accounts sa
      WHERE sa.shop_id = r.shop_id AND sa.owner_name IS NOT NULL
      ORDER BY (CASE WHEN sa.is_verified THEN 0 ELSE 1 END), sa.created_at
      LIMIT 1;
    END IF;
    v_first_name := COALESCE(
      NULLIF(split_part(COALESCE(v_shop_owner_name, ''), ' ', 1), ''),
      v_shop_name
    );
  END IF;

  v_payload := jsonb_build_object(
    'first_name', v_first_name,
    'vehicle_year', v_pkg.vehicle_year,
    'vehicle_make', v_pkg.vehicle_make,
    'shop_name', v_shop_name,
    'link', 'https://www.wrenchli.net/referral/' || v_pkg.token,
    'timezone', 'America/Detroit'
  ) || COALESCE(p_payload_extra, '{}'::jsonb);

  IF v_email IS NULL THEN
    v_status := 'dead_letter';
    v_last_error := 'no_recipient_email';
  ELSIF public.notification_is_suppressed(v_email) THEN
    v_status := 'suppressed';
  ELSIF p_recipient_role = 'owner' AND v_class = 'reminder' AND COALESCE(v_opted_out, false) THEN
    v_status := 'suppressed';
    v_last_error := 'owner_opted_out_reminders';
  END IF;

  INSERT INTO public.notification_outbox (
    referral_id, chain_id, recipient_role, recipient_email,
    recipient_owner_user_id, event_type, event_class, dedupe_key,
    payload, status, last_error, dead_lettered_at, terminal_at
  ) VALUES (
    r.id, r.chain_id, p_recipient_role, v_email,
    CASE WHEN p_recipient_role = 'owner' THEN r.owner_user_id ELSE NULL END,
    p_event_type, v_class, p_dedupe_key,
    v_payload, v_status, v_last_error,
    CASE WHEN v_status = 'dead_letter' THEN now() ELSE NULL END,
    CASE WHEN v_status IN ('dead_letter','suppressed') THEN now() ELSE NULL END
  )
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM public.notification_outbox WHERE dedupe_key = p_dedupe_key;
  END IF;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_notification(uuid, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enqueue_notification(uuid, text, text, text, jsonb) TO service_role;
