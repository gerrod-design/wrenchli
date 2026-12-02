-- =============================================================
-- Mobility Brief 6 — Referral notifications, Unit A (2026-11-28)
--
-- The outbox pattern for referral action-window emails:
-- state transitions and the escalation processor write rows to
-- public.notification_outbox; a send worker (Unit B) delivers
-- them through Resend with retry / dead-letter handling.
--
-- Locked decisions (Brief 6, build approved by Gerrod
-- 2026-11-28; challenge-pass blocker ruled option (a)):
--  * PAUSE RULE: the 14-day undisputed-completion count in
--    process_referral_escalations() step (b2) PAUSES for any
--    referral whose confirmation-window-closing email
--    dead-letters, resuming only when delivery of that event
--    succeeds or a human closes the pause manually
--    (public.resolve_confirmation_pause).
--  * Content minimalism: the payload carries a first name, the
--    vehicle year and make, the shop name, one link (the
--    existing package token pattern) and the timezone for any
--    stated date. No assessment details, no prices, no other
--    party's contact information.
--  * Owner preference: a single opt-out for the non-critical
--    reminders (event class 'reminder'); critical events are
--    never suppressed by preference. Shops receive transactional
--    mail as a condition of receiving referrals.
--  * Bounce / complaint handling: a suppression list with a
--    re-verification path (lift_notification_suppression).
--  * Retention: terminal outbox rows are purged after 180 days;
--    dead_letter rows are NEVER purged in V1 because a live
--    pause may depend on them.
-- =============================================================

-- -------------------------------------------------------------
-- 1. Table: public.notification_outbox
--    Service-role only: RLS is enabled with NO policies, so no
--    API role can read or write it; only SECURITY DEFINER
--    functions and the service role (which bypasses RLS) touch
--    it. That is deliberate: recipient emails live here.
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NULL REFERENCES public.shop_referrals(id),
  chain_id uuid NULL,
  recipient_role text NOT NULL CHECK (recipient_role IN ('shop','owner')),
  recipient_email text NULL,
  recipient_owner_user_id uuid NULL,
  event_type text NOT NULL,
  event_class text NOT NULL CHECK (event_class IN ('critical','reminder')),
  dedupe_key text NOT NULL UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sending','sent','delivered','bounced','complained','dead_letter','suppressed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text NULL,
  resend_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz NULL,
  delivered_at timestamptz NULL,
  dead_lettered_at timestamptz NULL,
  terminal_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS notification_outbox_pending_idx
  ON public.notification_outbox (status, next_attempt_at)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS notification_outbox_referral_event_idx
  ON public.notification_outbox (referral_id, event_type);
CREATE INDEX IF NOT EXISTS notification_outbox_resend_id_idx
  ON public.notification_outbox (resend_id)
  WHERE resend_id IS NOT NULL;

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
-- No policies on purpose (service-role only; see the header).

COMMENT ON TABLE public.notification_outbox IS
  'Brief 6 notification outbox. RLS enabled with NO policies: service-role only, because recipient emails live here.';

CREATE OR REPLACE FUNCTION public.touch_notification_outbox_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notification_outbox_touch_updated_at ON public.notification_outbox;
CREATE TRIGGER notification_outbox_touch_updated_at
  BEFORE UPDATE ON public.notification_outbox
  FOR EACH ROW EXECUTE FUNCTION public.touch_notification_outbox_updated_at();

-- -------------------------------------------------------------
-- 2. Suppression list (hard bounce / complaint / manual), with
--    the re-verification path: lifting a suppression.
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_suppressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('hard_bounce','complaint','manual')),
  detail text NULL,
  source_outbox_id uuid NULL REFERENCES public.notification_outbox(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  lifted_at timestamptz NULL,
  lifted_by text NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_suppressions_active_email_idx
  ON public.notification_suppressions (lower(email))
  WHERE lifted_at IS NULL;

ALTER TABLE public.notification_suppressions ENABLE ROW LEVEL SECURITY;
-- No policies on purpose (service-role only).

CREATE OR REPLACE FUNCTION public.notification_is_suppressed(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT p_email IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.notification_suppressions
    WHERE lower(email) = lower(p_email) AND lifted_at IS NULL
  )
$$;

CREATE OR REPLACE FUNCTION public.lift_notification_suppression(p_email text, p_lifted_by text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.notification_suppressions
  SET lifted_at = now(), lifted_by = p_lifted_by
  WHERE lower(email) = lower(p_email) AND lifted_at IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.lift_notification_suppression(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lift_notification_suppression(text, text) TO service_role;

-- -------------------------------------------------------------
-- 3. Manual pause resolutions (the human half of the pause
--    rule's resume path).
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_pause_resolutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NOT NULL REFERENCES public.shop_referrals(id),
  resolved_by text NOT NULL,
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_pause_resolutions ENABLE ROW LEVEL SECURITY;
-- No policies on purpose (service-role only).

-- -------------------------------------------------------------
-- 4. Owner notification preferences: one opt-out for the
--    non-critical reminders. Rows are created lazily by
--    enqueue_notification when an owner recipient is resolved.
--    The unsubscribe token RPC is the one anon-callable surface.
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  owner_user_id uuid PRIMARY KEY,
  reminders_opted_out boolean NOT NULL DEFAULT false,
  unsubscribe_token uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
-- No policies on purpose (service-role only, plus the token RPC below).

CREATE OR REPLACE FUNCTION public.set_notification_reminders_opt_out(p_token uuid, p_opt_out boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.notification_preferences
  SET reminders_opted_out = p_opt_out, updated_at = now()
  WHERE unsubscribe_token = p_token;
  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_notification_reminders_opt_out(uuid, boolean) TO anon, authenticated;

-- -------------------------------------------------------------
-- 5. Event classification: only the half-spent window nudge is
--    a reminder; every other Brief 6 event is critical.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notification_event_class(p_event_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN p_event_type = 'shop_response_window_half_spent'
    THEN 'reminder' ELSE 'critical' END
$$;

-- -------------------------------------------------------------
-- 6. The enqueue entry point. Resolves the recipient, builds
--    the minimal payload, and inserts exactly one row per
--    dedupe_key. Terminal-at-birth rows: no recipient email
--    (dead_letter / no_recipient_email), suppressed address
--    (suppressed), owner opted out of reminders (suppressed /
--    owner_opted_out_reminders).
--
--    Recipient resolution:
--    * owner: referral_packages.customer_email.
--    * shop: shop_accounts.contact_email for the shop (earliest
--      verified account first, else the earliest account),
--      falling back to the auth.users email of a shop_accounts
--      user for that shop.
-- -------------------------------------------------------------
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
    INSERT INTO public.notification_preferences (owner_user_id)
    VALUES (r.owner_user_id)
    ON CONFLICT (owner_user_id) DO NOTHING;
    SELECT reminders_opted_out INTO v_opted_out
    FROM public.notification_preferences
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

-- -------------------------------------------------------------
-- 7. THE PAUSE RULE (Gerrod's ruling, option (a)): the 14-day
--    count is paused while a referral's closing email sits in
--    dead_letter with no delivered copy of that event and no
--    manual resolution on record.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirmation_count_paused(p_referral_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM public.notification_outbox
      WHERE referral_id = p_referral_id
        AND event_type = 'owner_confirmation_window_closing'
        AND status = 'dead_letter'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.notification_outbox
      WHERE referral_id = p_referral_id
        AND event_type = 'owner_confirmation_window_closing'
        AND status = 'delivered'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.notification_pause_resolutions
      WHERE referral_id = p_referral_id
    )
$$;

CREATE OR REPLACE FUNCTION public.resolve_confirmation_pause(
  p_referral_id uuid,
  p_resolved_by text,
  p_note text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notification_pause_resolutions (referral_id, resolved_by, note)
  VALUES (p_referral_id, p_resolved_by, p_note);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_confirmation_pause(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_confirmation_pause(uuid, text, text) TO service_role;

-- Requeue a dead-lettered row as a NEW pending row (the old row
-- stays as the failure record; the pause rule reads the pair:
-- a later 'delivered' row for the same event lifts the pause).
-- Generation suffix: base dedupe_key (any ':gN' stripped) plus
-- ':g' || (number of rows in the family + 1).
CREATE OR REPLACE FUNCTION public.requeue_notification(p_outbox_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o public.notification_outbox%ROWTYPE;
  v_base text;
  v_count int;
  v_new_id uuid;
BEGIN
  SELECT * INTO o FROM public.notification_outbox WHERE id = p_outbox_id;
  IF o.id IS NULL OR o.status <> 'dead_letter' THEN
    RETURN NULL;
  END IF;

  v_base := regexp_replace(o.dedupe_key, ':g[0-9]+$', '');
  SELECT count(*)::int INTO v_count
  FROM public.notification_outbox
  WHERE dedupe_key = v_base OR dedupe_key LIKE v_base || ':g%';

  INSERT INTO public.notification_outbox (
    referral_id, chain_id, recipient_role, recipient_email,
    recipient_owner_user_id, event_type, event_class, dedupe_key,
    payload, status, attempts
  ) VALUES (
    o.referral_id, o.chain_id, o.recipient_role, o.recipient_email,
    o.recipient_owner_user_id, o.event_type, o.event_class,
    v_base || ':g' || (v_count + 1),
    o.payload, 'pending', 0
  )
  RETURNING id INTO v_new_id;
  RETURN v_new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.requeue_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.requeue_notification(uuid) TO service_role;

-- -------------------------------------------------------------
-- 8. Trigger emitters on shop_referrals transitions.
--    Exception-guarded: a notification failure must never break
--    a referral transition, so the whole body swallows errors.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shop_referrals_notification_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status = 'sent' THEN
        PERFORM public.enqueue_notification(
          NEW.id, 'shop', 'shop_referral_received',
          'hop:' || NEW.id || ':received');
      END IF;
      RETURN NEW;
    END IF;

    -- UPDATE branches.
    IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'viewed' THEN
      PERFORM public.enqueue_notification(
        NEW.id, 'owner', 'owner_referral_viewed',
        'hop:' || NEW.id || ':viewed');
    END IF;

    IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'accepted' THEN
      PERFORM public.enqueue_notification(
        NEW.id, 'owner', 'owner_referral_accepted',
        'hop:' || NEW.id || ':accepted');
      IF NEW.transport_status = 'requested' THEN
        PERFORM public.enqueue_notification(
          NEW.id, 'shop', 'shop_transport_requested',
          'hop:' || NEW.id || ':transport_requested');
      END IF;
    END IF;

    IF OLD.transport_status IS DISTINCT FROM NEW.transport_status
       AND NEW.transport_status IN ('arranged','picked_up','delivered','unable') THEN
      PERFORM public.enqueue_notification(
        NEW.id, 'owner', 'owner_transport_status_changed',
        'hop:' || NEW.id || ':transport:' || NEW.transport_status,
        jsonb_build_object('transport_status', NEW.transport_status));
    END IF;

    IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'outcome_reported' THEN
      PERFORM public.enqueue_notification(
        NEW.id, 'owner', 'owner_outcome_reported',
        'hop:' || NEW.id || ':outcome_reported',
        jsonb_build_object('count_at', NEW.outcome_reported_at + interval '14 days'));
    END IF;

    IF OLD.disputed_at IS NULL AND NEW.disputed_at IS NOT NULL THEN
      PERFORM public.enqueue_notification(
        NEW.id, 'owner', 'owner_dispute_window_opened',
        'hop:' || NEW.id || ':dispute_opened',
        jsonb_build_object('dispute_deadline', NEW.outcome_reported_at + interval '30 days'));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- A notification failure must never break a referral transition.
    RETURN NEW;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS shop_referrals_notifications ON public.shop_referrals;
CREATE TRIGGER shop_referrals_notifications
  AFTER INSERT OR UPDATE ON public.shop_referrals
  FOR EACH ROW EXECUTE FUNCTION public.shop_referrals_notification_trigger();

-- -------------------------------------------------------------
-- 9. Escalation / fallback processor: the Phase 1 body copied
--    exactly, plus Brief 6 changes:
--    (a+) an expired hop that is the last in its chain and does
--         not escalate emits owner_chain_exhausted;
--    (b0) NEW, before (b1): time-based response-window emissions
--         (half-spent reminder, expiring) for live hops;
--    (c)  NEW: the confirmation-window-closing emission at 11
--         days, so the owner is told before the 14-day count;
--    (b2) MODIFIED: the 14-day count skips paused referrals
--         (the pause rule, section 7);
--    (e)  NEW, after (b2): the dispute-window-closed emission
--         for owner-unconfirmed completions at 30 days.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_referral_escalations()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_next uuid;
BEGIN
  -- (a) Acceptance window expired with no response: expire + escalate.
  -- Only 'sent'/'viewed' rows can expire, so a hop the owner cancelled
  -- ('cancelled') is never expired or escalated by this processor.
  FOR r IN
    SELECT id, chain_id, shop_chain, preference_order FROM public.shop_referrals
    WHERE status IN ('sent','viewed')
      AND window_expires_at IS NOT NULL
      AND window_expires_at < now()
    ORDER BY created_at
  LOOP
    UPDATE public.shop_referrals
    SET status = 'expired'
    WHERE id = r.id AND status IN ('sent','viewed');
    IF FOUND THEN
      v_next := public.escalate_shop_referral(r.id);
      -- Brief 6 (a+): the chain is exhausted when the expired hop
      -- was the last in its chain and nothing escalated.
      IF v_next IS NULL AND r.preference_order >= jsonb_array_length(r.shop_chain) THEN
        PERFORM public.enqueue_notification(
          r.id, 'owner', 'owner_chain_exhausted',
          'chain:' || r.chain_id || ':exhausted');
      END IF;
    END IF;
  END LOOP;

  -- (b0) Brief 6 NEW: time-based response-window emissions for
  -- hops still waiting on the shop.
  FOR r IN
    SELECT id, sent_at, window_expires_at FROM public.shop_referrals
    WHERE status IN ('sent','viewed')
      AND window_expires_at IS NOT NULL
    ORDER BY created_at
  LOOP
    IF now() >= r.sent_at + (r.window_expires_at - r.sent_at) / 2 THEN
      PERFORM public.enqueue_notification(
        r.id, 'shop', 'shop_response_window_half_spent',
        'hop:' || r.id || ':half_spent');
    END IF;
    IF r.window_expires_at <= now() + interval '4 hours' THEN
      PERFORM public.enqueue_notification(
        r.id, 'shop', 'shop_response_window_expiring',
        'hop:' || r.id || ':expiring',
        jsonb_build_object('window_expires_at', r.window_expires_at));
    END IF;
  END LOOP;

  -- (b1) Outcome reported 7+ days ago, still unconfirmed and
  -- undisputed: flag for a founder confirmation attempt.
  UPDATE public.shop_referrals
  SET founder_flagged = true
  WHERE status = 'outcome_reported'
    AND outcome_reported_at IS NOT NULL
    AND outcome_reported_at <= now() - interval '7 days'
    AND founder_flagged = false
    AND completion_confirmed_at IS NULL
    AND disputed_at IS NULL;

  -- (c) Brief 6 NEW: outcome reported 11+ days ago: tell the
  -- owner the confirmation window is closing, before the
  -- 14-day count in (b2) can land.
  FOR r IN
    SELECT id, outcome_reported_at FROM public.shop_referrals
    WHERE status = 'outcome_reported'
      AND outcome_reported_at IS NOT NULL
      AND outcome_reported_at <= now() - interval '11 days'
    ORDER BY created_at
  LOOP
    PERFORM public.enqueue_notification(
      r.id, 'owner', 'owner_confirmation_window_closing',
      'hop:' || r.id || ':closing',
      jsonb_build_object('count_at', r.outcome_reported_at + interval '14 days'));
  END LOOP;

  -- (b2) Outcome reported 14+ days ago and never disputed: the
  -- completion counts on the shop's report alone.
  -- Brief 6 MODIFIED: the count PAUSES while the referral's
  -- confirmation-window-closing email is dead-lettered
  -- (Gerrod's ruling, option (a)).
  UPDATE public.shop_referrals
  SET status = 'completed',
      completion_confirmed_by = 'owner-unconfirmed',
      completion_confirmed_at = now()
  WHERE status = 'outcome_reported'
    AND outcome_reported_at IS NOT NULL
    AND outcome_reported_at <= now() - interval '14 days'
    AND disputed_at IS NULL
    AND NOT public.confirmation_count_paused(id);

  -- (e) Brief 6 NEW: owner-unconfirmed completions whose 30-day
  -- dispute window has closed undisputed: tell the owner the
  -- window is closed.
  FOR r IN
    SELECT id FROM public.shop_referrals
    WHERE status = 'completed'
      AND completion_confirmed_by = 'owner-unconfirmed'
      AND disputed_at IS NULL
      AND outcome_reported_at IS NOT NULL
      AND outcome_reported_at <= now() - interval '30 days'
    ORDER BY created_at
  LOOP
    PERFORM public.enqueue_notification(
      r.id, 'owner', 'owner_dispute_window_closed',
      'hop:' || r.id || ':dispute_closed');
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_referral_escalations() TO anon, authenticated;

-- -------------------------------------------------------------
-- 10. Retention + failure digest.
--     Purge deletes terminal rows older than the interval, plus
--     'sent' rows older than the interval. 'dead_letter' rows
--     are NEVER deleted in V1: a referral's pause may still be
--     live on one, and deleting it would silently resume a
--     count the owner was never told about.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_notification_outbox(
  p_older_than interval DEFAULT interval '180 days'
)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted int;
BEGIN
  DELETE FROM public.notification_outbox
  WHERE (status IN ('delivered','bounced','complained','suppressed')
         AND terminal_at IS NOT NULL
         AND terminal_at < now() - p_older_than)
     OR (status = 'sent'
         AND sent_at IS NOT NULL
         AND sent_at < now() - p_older_than);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_notification_outbox(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_notification_outbox(interval) TO service_role;

-- Weekly purge when pg_cron is available (same guarded style as
-- Phase 1; absent pg_cron is skipped silently).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'notification-outbox-purge-weekly';
    PERFORM cron.schedule(
      'notification-outbox-purge-weekly',
      '0 3 * * 0',
      'SELECT public.purge_notification_outbox();'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;

-- Failure digest for the heartbeat: dead-letter and suppressed
-- counts by event type over the last 24 hours, plus a TOTAL row.
CREATE OR REPLACE VIEW public.notification_failure_digest AS
SELECT
  now() - interval '24 hours' AS window_start,
  event_type,
  count(*) FILTER (WHERE status = 'dead_letter')::int AS dead_letter_count,
  count(*) FILTER (WHERE status = 'suppressed')::int AS suppressed_count
FROM public.notification_outbox
WHERE status IN ('dead_letter','suppressed')
  AND created_at >= now() - interval '24 hours'
GROUP BY event_type
UNION ALL
SELECT
  now() - interval '24 hours' AS window_start,
  'TOTAL' AS event_type,
  count(*) FILTER (WHERE status = 'dead_letter')::int AS dead_letter_count,
  count(*) FILTER (WHERE status = 'suppressed')::int AS suppressed_count
FROM public.notification_outbox
WHERE status IN ('dead_letter','suppressed')
  AND created_at >= now() - interval '24 hours'
HAVING count(*) > 0;
