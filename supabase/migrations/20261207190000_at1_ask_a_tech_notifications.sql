-- =============================================================
-- AT-1: Ask a Tech notifications (2026-12-07).
--
-- Brief 9 shipped Ask a Tech with no notifications: a driver
-- question could sit unanswered and nothing nudged either side
-- (FMEA mode AT-1, RPN 216). This migration closes that hole by
-- reusing the Brief 6 notification machinery unchanged:
--
--  * A driver question enqueues one email to the shop contact
--    (event shop_ask_a_tech_question) in the same path that
--    writes the message, through enqueue_notification.
--  * A shop reply enqueues one email to the driver (event
--    owner_ask_a_tech_answer) in the same path.
--  * A question still unanswered after 24 hours gets exactly
--    one reminder email to the shop (event
--    shop_ask_a_tech_question_reminder) from
--    process_ask_a_tech_escalations() on a 15-minute cron, and
--    a founder flag row the admin summary reads. The flag
--    clears, in the summary's read, on the first shop reply.
--  * The founder summary gains the unanswered count, the
--    oldest unanswered age, and the count of dead-lettered
--    Ask a Tech notification rows per shop.
--
-- No new sending system, no new provider, no change to how
-- the thread itself works. The shop reply window stays free
-- text, shown verbatim; the 24-hour clock is a fixed interval
-- and never a reading of the window text.
-- =============================================================

-- -------------------------------------------------------------
-- 1. Founder-flag state for unanswered questions
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ask_a_tech_unanswered_flags (
  message_id uuid PRIMARY KEY REFERENCES public.ask_a_tech_messages(id) ON DELETE CASCADE,
  referral_id uuid NOT NULL REFERENCES public.shop_referrals(id) ON DELETE CASCADE,
  shop_id uuid NOT NULL REFERENCES public.service_providers(id) ON DELETE CASCADE,
  question_asked_at timestamptz NOT NULL,
  flagged_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ask_a_tech_unanswered_flags_shop_id_flagged_at_idx
  ON public.ask_a_tech_unanswered_flags (shop_id, flagged_at);

ALTER TABLE public.ask_a_tech_unanswered_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage ask a tech unanswered flags" ON public.ask_a_tech_unanswered_flags;
CREATE POLICY "Admins can manage ask a tech unanswered flags"
  ON public.ask_a_tech_unanswered_flags FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- -------------------------------------------------------------
-- 2. Enqueue helper for the three Ask a Tech events
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_ask_a_tech_notification(
  p_referral_id uuid,
  p_message_id uuid,
  p_event_type text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_msg public.ask_a_tech_messages%ROWTYPE;
  v_ref public.shop_referrals%ROWTYPE;
  v_settings public.shop_ask_a_tech_settings%ROWTYPE;
  v_extra jsonb;
  v_role text;
  v_dedupe text;
  v_id uuid;
  v_hours numeric;
  v_question_age_text text;
  v_session_id uuid;
  v_vehicle_id uuid;
BEGIN
  SELECT *
  INTO v_msg
  FROM public.ask_a_tech_messages
  WHERE id = p_message_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT *
  INTO v_ref
  FROM public.shop_referrals
  WHERE id = p_referral_id;

  SELECT *
  INTO v_settings
  FROM public.shop_ask_a_tech_settings
  WHERE shop_id = v_ref.shop_id;

  IF p_event_type = 'shop_ask_a_tech_question' THEN
    v_role := 'shop';
    v_dedupe := 'asktech:' || p_referral_id || ':q:' || p_message_id;
    v_extra := jsonb_strip_nulls(jsonb_build_object(
      'link', 'https://www.wrenchli.net/shop-portal',
      'reply_window_text', v_settings.reply_window_text,
      'question_excerpt', left(coalesce(v_msg.body, ''), 200)
    ));

  ELSIF p_event_type = 'shop_ask_a_tech_question_reminder' THEN
    v_role := 'shop';
    v_dedupe := 'asktech:' || p_referral_id || ':q:' || p_message_id || ':reminder';
    v_hours := floor(extract(epoch from (now() - v_msg.created_at)) / 3600);

    IF v_hours < 2 THEN
      v_question_age_text := 'asked about an hour ago';
    ELSIF v_hours < 48 THEN
      v_question_age_text := 'asked ' || v_hours::bigint || ' hours ago';
    ELSE
      v_question_age_text := 'asked about ' || round(v_hours / 24.0) || ' days ago';
    END IF;

    v_extra := jsonb_strip_nulls(jsonb_build_object(
      'link', 'https://www.wrenchli.net/shop-portal',
      'reply_window_text', v_settings.reply_window_text,
      'question_excerpt', left(coalesce(v_msg.body, ''), 200),
      'question_age_text', v_question_age_text
    ));

  ELSIF p_event_type = 'owner_ask_a_tech_answer' THEN
    v_role := 'owner';
    v_dedupe := 'asktech:' || p_referral_id || ':a:' || p_message_id;
    v_extra := jsonb_strip_nulls(jsonb_build_object(
      'responder_name', v_msg.responder_name,
      'responder_role', v_msg.responder_role
    ));

    SELECT rp.session_id
    INTO v_session_id
    FROM public.referral_packages AS rp
    WHERE rp.id = v_ref.package_id;

    IF v_session_id IS NOT NULL THEN
      SELECT ah.user_vehicle_id
      INTO v_vehicle_id
      FROM public.assessment_handoffs AS ah
      WHERE ah.source_assessment_id = v_session_id::text
        AND ah.user_vehicle_id IS NOT NULL
      ORDER BY ah.created_at DESC
      LIMIT 1;

      IF v_vehicle_id IS NOT NULL THEN
        v_extra := v_extra || jsonb_build_object(
          'link', 'https://www.wrenchli.net/garage/vehicles/' || v_vehicle_id
        );
      END IF;
    END IF;

  ELSE
    RETURN NULL;
  END IF;

  BEGIN
    v_id := public.enqueue_notification(
      p_referral_id,
      v_role,
      p_event_type,
      v_dedupe,
      v_extra
    );
    RETURN v_id;
  EXCEPTION WHEN OTHERS THEN
    v_id := NULL;

    INSERT INTO public.notification_outbox (
      referral_id,
      chain_id,
      recipient_role,
      recipient_email,
      event_type,
      event_class,
      dedupe_key,
      payload,
      status,
      last_error,
      dead_lettered_at,
      terminal_at
    ) VALUES (
      v_ref.id,
      v_ref.chain_id,
      v_role,
      NULL,
      p_event_type,
      public.notification_event_class(p_event_type),
      v_dedupe,
      v_extra,
      'dead_letter',
      'enqueue_failed: ' || SQLERRM,
      now(),
      now()
    )
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
      SELECT id
      INTO v_id
      FROM public.notification_outbox
      WHERE dedupe_key = v_dedupe;
    END IF;

    RETURN v_id;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_ask_a_tech_notification(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enqueue_ask_a_tech_notification(uuid, uuid, text) TO service_role;

-- -------------------------------------------------------------
-- 3. The unanswered clock: one reminder and one founder flag
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_ask_a_tech_escalations()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  m record;
BEGIN
  FOR m IN
    SELECT msg.id, msg.referral_id, msg.shop_id, msg.created_at
    FROM public.ask_a_tech_messages AS msg
    WHERE msg.sender = 'owner'
      AND msg.created_at <= now() - interval '24 hours'
      AND NOT EXISTS (
        SELECT 1
        FROM public.ask_a_tech_messages AS reply
        WHERE reply.referral_id = msg.referral_id
          AND reply.sender = 'shop'
          AND reply.created_at > msg.created_at
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.ask_a_tech_unanswered_flags AS flag
        WHERE flag.message_id = msg.id
      )
    ORDER BY msg.created_at
  LOOP
    PERFORM public.enqueue_ask_a_tech_notification(
      m.referral_id,
      m.id,
      'shop_ask_a_tech_question_reminder'
    );

    INSERT INTO public.ask_a_tech_unanswered_flags (
      message_id,
      referral_id,
      shop_id,
      question_asked_at
    )
    VALUES (m.id, m.referral_id, m.shop_id, m.created_at)
    ON CONFLICT (message_id) DO NOTHING;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.process_ask_a_tech_escalations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_ask_a_tech_escalations() TO service_role;

-- -------------------------------------------------------------
-- 4. Cron: run the unanswered clock every 15 minutes
-- -------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'ask-a-tech-escalations-15min';

    PERFORM cron.schedule(
      'ask-a-tech-escalations-15min',
      '*/15 * * * *',
      'SELECT public.process_ask_a_tech_escalations();'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;

-- -------------------------------------------------------------
-- 5. Enqueue on message post (both sides of the thread)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.post_ask_a_tech_message(
  p_referral_id uuid,
  p_body text,
  p_responder_name text DEFAULT NULL,
  p_responder_role text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_shop uuid := public.my_shop_id();
  v_ref public.shop_referrals%ROWTYPE;
  v_settings public.shop_ask_a_tech_settings%ROWTYPE;
  v_body text := btrim(COALESCE(p_body, ''));
  v_msg public.ask_a_tech_messages%ROWTYPE;
  v_first_question_at timestamptz;
BEGIN
  IF v_body = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'empty_message');
  END IF;
  IF length(v_body) > 2000 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'message_too_long');
  END IF;
  SELECT * INTO v_ref FROM public.shop_referrals WHERE id = p_referral_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  SELECT * INTO v_settings FROM public.shop_ask_a_tech_settings WHERE shop_id = v_ref.shop_id;

  IF v_ref.owner_user_id = v_uid THEN
    -- Driver side. Asking opens once the shop has accepted, and
    -- only while the shop keeps Ask a Tech on.
    IF v_ref.status NOT IN ('accepted','outcome_reported','completed','not_completed') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'shop_not_accepted_yet');
    END IF;
    IF NOT COALESCE(v_settings.enabled, false) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'ask_a_tech_off');
    END IF;
    INSERT INTO public.ask_a_tech_messages (referral_id, shop_id, sender, body)
    VALUES (v_ref.id, v_ref.shop_id, 'owner', v_body)
    RETURNING * INTO v_msg;
    INSERT INTO public.ask_a_tech_events (referral_id, shop_id, event_type)
    VALUES (v_ref.id, v_ref.shop_id, 'question_asked');
    PERFORM public.enqueue_ask_a_tech_notification(v_ref.id, v_msg.id, 'shop_ask_a_tech_question');
  ELSIF v_shop IS NOT NULL AND v_ref.shop_id = v_shop THEN
    -- Shop side. A reply is attributed to a configured responder
    -- so the driver sees a named person at a named shop.
    IF p_responder_name IS NULL OR p_responder_role IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'responder_required');
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(COALESCE(v_settings.responders, '[]'::jsonb)) r
      WHERE r->>'name' = p_responder_name AND r->>'role' = p_responder_role
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'responder_not_configured');
    END IF;
    SELECT min(created_at) INTO v_first_question_at
      FROM public.ask_a_tech_messages
      WHERE referral_id = v_ref.id AND sender = 'owner';
    INSERT INTO public.ask_a_tech_messages (referral_id, shop_id, sender, responder_name, responder_role, body)
    VALUES (v_ref.id, v_ref.shop_id, 'shop', p_responder_name, p_responder_role, v_body)
    RETURNING * INTO v_msg;
    IF v_first_question_at IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.ask_a_tech_events
      WHERE referral_id = v_ref.id AND event_type = 'first_reply'
    ) THEN
      INSERT INTO public.ask_a_tech_events (referral_id, shop_id, event_type, first_reply_minutes)
      VALUES (v_ref.id, v_ref.shop_id, 'first_reply',
              round(EXTRACT(EPOCH FROM (v_msg.created_at - v_first_question_at)) / 60.0, 1));
    END IF;
    PERFORM public.enqueue_ask_a_tech_notification(v_ref.id, v_msg.id, 'owner_ask_a_tech_answer');
  ELSE
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  RETURN jsonb_build_object('ok', true, 'message', jsonb_build_object(
    'id', v_msg.id, 'sender', v_msg.sender,
    'responder_name', v_msg.responder_name, 'responder_role', v_msg.responder_role,
    'body', v_msg.body, 'created_at', v_msg.created_at
  ));
END;
$$;

-- -------------------------------------------------------------
-- 6. Founder summary: unanswered count, oldest age, dead letters
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_ask_a_tech_admin_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_admin');
  END IF;
  RETURN jsonb_build_object(
    'ok', true,
    'shops', COALESCE((SELECT jsonb_agg(s.item ORDER BY s.shop_name)
      FROM (SELECT jsonb_build_object(
        'shop_id', sp.id,
        'shop_name', sp.name,
        'enabled', COALESCE(st.enabled, false),
        'reply_window_text', st.reply_window_text,
        'questions', (SELECT count(*) FROM public.ask_a_tech_events e
                      WHERE e.shop_id = sp.id AND e.event_type = 'question_asked'),
        'threads', (SELECT count(DISTINCT e.referral_id) FROM public.ask_a_tech_events e
                    WHERE e.shop_id = sp.id AND e.event_type = 'question_asked'),
        'first_replies', (SELECT count(*) FROM public.ask_a_tech_events e
                          WHERE e.shop_id = sp.id AND e.event_type = 'first_reply'),
        'avg_first_reply_minutes', (SELECT round(avg(e.first_reply_minutes), 1)
                                    FROM public.ask_a_tech_events e
                                    WHERE e.shop_id = sp.id AND e.event_type = 'first_reply'),
        'helpful_yes', (SELECT count(*) FROM public.ask_a_tech_events e
                        WHERE e.shop_id = sp.id AND e.event_type = 'helpfulness_rated' AND e.helpful),
        'helpful_no', (SELECT count(*) FROM public.ask_a_tech_events e
                       WHERE e.shop_id = sp.id AND e.event_type = 'helpfulness_rated' AND NOT e.helpful),
        'unanswered_count', (SELECT count(*) FROM public.ask_a_tech_unanswered_flags f
                      WHERE f.shop_id = sp.id AND NOT EXISTS (
                        SELECT 1 FROM public.ask_a_tech_messages rm
                        WHERE rm.referral_id = f.referral_id AND rm.sender = 'shop'
                          AND rm.created_at > f.question_asked_at)),
        'oldest_unanswered_age_minutes', (SELECT round(extract(epoch from (now() - min(f.question_asked_at))) / 60.0, 1)
                      FROM public.ask_a_tech_unanswered_flags f
                      WHERE f.shop_id = sp.id AND NOT EXISTS (
                        SELECT 1 FROM public.ask_a_tech_messages rm
                        WHERE rm.referral_id = f.referral_id AND rm.sender = 'shop'
                          AND rm.created_at > f.question_asked_at)),
        'notification_dead_letters', (SELECT count(*) FROM public.notification_outbox o
                      JOIN public.shop_referrals sr ON sr.id = o.referral_id
                      WHERE sr.shop_id = sp.id AND o.status = 'dead_letter'
                        AND o.event_type IN ('shop_ask_a_tech_question','owner_ask_a_tech_answer','shop_ask_a_tech_question_reminder'))
      ) AS item, sp.name AS shop_name
      FROM public.service_providers sp
      LEFT JOIN public.shop_ask_a_tech_settings st ON st.shop_id = sp.id
      WHERE st.shop_id IS NOT NULL
         OR EXISTS (SELECT 1 FROM public.ask_a_tech_events e WHERE e.shop_id = sp.id)
      ) s), '[]'::jsonb)
  );
END;
$$;
