-- =============================================================
-- Ask a Tech V1 (shop-hosted) -- Brief 9, 2026-11-27.
--
-- A shop on the platform can opt in to letting a driver ask
-- questions inside the referral thread, answered by the shop's
-- own named people (mechanics, advisors). The exchange lives on
-- the referral record: guidance, the referral itself, and the
-- outcome stay in one place.
--
-- Locked V1 decisions (Brief 9):
--  * Opt-in per shop, with named responders (name + role) and a
--    reply-window expectation written in the shop's own plain
--    words. The window text is display-only: it is shown to
--    drivers word for word, and the instrumentation below logs
--    the actual first-reply time in minutes so the founder view
--    can show the real time beside the shop's stated words.
--  * The driver can ask once a shop is attached and has
--    accepted (status accepted or later). The shop can always
--    reply on its own referrals; turning the setting off stops
--    new driver questions, it does not strand a thread.
--  * A shop reply must be attributed to a responder the shop
--    configured (name + role), so the driver always sees who is
--    speaking: "Dana - Marcus Auto Care - Service Advisor"
--    (rendered with middots in the UI).
--  * Price integrity is a product rule, stated at the composer:
--    prices discussed in chat are conversation, not commitments.
--    Chat text is not a price surface and nothing in this
--    migration creates or changes a price.
--  * No payments. Consults are the shop's free service.
--  * Feedback instrumentation is the point of V1: question
--    asked, first reply (with minutes), and the driver's
--    helpfulness rating are logged as events, and a founder
--    summary RPC aggregates them per shop.
--
-- Access: all reads and writes go through the SECURITY DEFINER
-- RPCs below. The tables carry RLS with an admin-only policy,
-- mirroring referral_events: no direct anon or user access.
-- =============================================================

-- -------------------------------------------------------------
-- 1. Tables
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_ask_a_tech_settings (
  shop_id uuid PRIMARY KEY REFERENCES public.service_providers(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  reply_window_text text,
  responders jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ask_a_tech_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NOT NULL REFERENCES public.shop_referrals(id) ON DELETE CASCADE,
  shop_id uuid NOT NULL REFERENCES public.service_providers(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('owner','shop')),
  responder_name text,
  responder_role text,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ask_a_tech_messages_referral_idx
  ON public.ask_a_tech_messages (referral_id, created_at);

CREATE TABLE IF NOT EXISTS public.ask_a_tech_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NOT NULL REFERENCES public.shop_referrals(id) ON DELETE CASCADE,
  shop_id uuid NOT NULL REFERENCES public.service_providers(id) ON DELETE CASCADE,
  event_type text NOT NULL
    CHECK (event_type IN ('question_asked','first_reply','helpfulness_rated')),
  helpful boolean,
  note text,
  first_reply_minutes numeric,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ask_a_tech_events_shop_idx
  ON public.ask_a_tech_events (shop_id, event_type);
CREATE INDEX IF NOT EXISTS ask_a_tech_events_referral_idx
  ON public.ask_a_tech_events (referral_id, event_type);

ALTER TABLE public.shop_ask_a_tech_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ask_a_tech_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ask_a_tech_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage ask a tech settings" ON public.shop_ask_a_tech_settings;
CREATE POLICY "Admins can manage ask a tech settings"
  ON public.shop_ask_a_tech_settings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can manage ask a tech messages" ON public.ask_a_tech_messages;
CREATE POLICY "Admins can manage ask a tech messages"
  ON public.ask_a_tech_messages FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can manage ask a tech events" ON public.ask_a_tech_events;
CREATE POLICY "Admins can manage ask a tech events"
  ON public.ask_a_tech_events FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- -------------------------------------------------------------
-- 2. Shop settings: read and save (signed-in shop user)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_ask_a_tech_settings()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_shop uuid := public.my_shop_id();
  v_row public.shop_ask_a_tech_settings%ROWTYPE;
BEGIN
  IF v_shop IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_shop_account');
  END IF;
  SELECT * INTO v_row FROM public.shop_ask_a_tech_settings WHERE shop_id = v_shop;
  RETURN jsonb_build_object(
    'ok', true,
    'settings', jsonb_build_object(
      'enabled', COALESCE(v_row.enabled, false),
      'reply_window_text', v_row.reply_window_text,
      'responders', COALESCE(v_row.responders, '[]'::jsonb)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_ask_a_tech_settings(
  p_enabled boolean,
  p_reply_window_text text,
  p_responders jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_shop uuid := public.my_shop_id();
  v_responders jsonb := '[]'::jsonb;
  v_item jsonb;
  v_name text;
  v_role text;
BEGIN
  IF v_shop IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_shop_account');
  END IF;
  IF p_responders IS NOT NULL AND jsonb_typeof(p_responders) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_responders) LOOP
      v_name := NULLIF(btrim(v_item->>'name'), '');
      v_role := NULLIF(btrim(v_item->>'role'), '');
      IF v_name IS NOT NULL AND v_role IS NOT NULL THEN
        v_responders := v_responders || jsonb_build_array(
          jsonb_build_object('name', left(v_name, 80), 'role', left(v_role, 80))
        );
      END IF;
    END LOOP;
  END IF;
  IF jsonb_array_length(v_responders) > 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many_responders');
  END IF;
  IF COALESCE(p_enabled, false) AND jsonb_array_length(v_responders) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'responder_required');
  END IF;
  INSERT INTO public.shop_ask_a_tech_settings (shop_id, enabled, reply_window_text, responders, updated_at)
  VALUES (
    v_shop,
    COALESCE(p_enabled, false),
    NULLIF(left(btrim(COALESCE(p_reply_window_text, '')), 200), ''),
    v_responders,
    now()
  )
  ON CONFLICT (shop_id) DO UPDATE
    SET enabled = EXCLUDED.enabled,
        reply_window_text = EXCLUDED.reply_window_text,
        responders = EXCLUDED.responders,
        updated_at = now();
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- -------------------------------------------------------------
-- 3. The thread: one read for both parties, one write for both.
--    The caller is matched to the referral as its owner or as
--    its shop; anyone else gets not_found.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_ask_a_tech_thread(p_referral_id uuid)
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
  v_party text;
BEGIN
  SELECT * INTO v_ref FROM public.shop_referrals WHERE id = p_referral_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_ref.owner_user_id = v_uid THEN
    v_party := 'owner';
  ELSIF v_shop IS NOT NULL AND v_ref.shop_id = v_shop THEN
    v_party := 'shop';
  ELSE
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  SELECT * INTO v_settings FROM public.shop_ask_a_tech_settings WHERE shop_id = v_ref.shop_id;
  RETURN jsonb_build_object(
    'ok', true,
    'party', v_party,
    'shop', (SELECT jsonb_build_object('id', sp.id, 'name', sp.name)
             FROM public.service_providers sp WHERE sp.id = v_ref.shop_id),
    'referral_status', v_ref.status,
    'settings', jsonb_build_object(
      'enabled', COALESCE(v_settings.enabled, false),
      'reply_window_text', v_settings.reply_window_text,
      'responders', COALESCE(v_settings.responders, '[]'::jsonb)
    ),
    'messages', COALESCE((SELECT jsonb_agg(s.m ORDER BY s.created_at)
             FROM (SELECT jsonb_build_object(
               'id', am.id,
               'sender', am.sender,
               'responder_name', am.responder_name,
               'responder_role', am.responder_role,
               'body', am.body,
               'created_at', am.created_at
             ) AS m, am.created_at AS created_at
             FROM public.ask_a_tech_messages am
             WHERE am.referral_id = v_ref.id) s), '[]'::jsonb),
    'my_rating', (SELECT jsonb_build_object('helpful', e.helpful, 'note', e.note)
             FROM public.ask_a_tech_events e
             WHERE e.referral_id = v_ref.id AND e.event_type = 'helpfulness_rated'
             ORDER BY e.created_at DESC LIMIT 1)
  );
END;
$$;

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
-- 4. Helpfulness: one current rating per referral. Rating is
--    offered after the shop has replied; re-rating replaces.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rate_ask_a_tech_helpfulness(
  p_referral_id uuid,
  p_helpful boolean,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ref public.shop_referrals%ROWTYPE;
BEGIN
  SELECT * INTO v_ref FROM public.shop_referrals WHERE id = p_referral_id;
  IF NOT FOUND OR v_ref.owner_user_id <> auth.uid() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF p_helpful IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'rating_required');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.ask_a_tech_messages
    WHERE referral_id = v_ref.id AND sender = 'shop'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_reply_yet');
  END IF;
  DELETE FROM public.ask_a_tech_events
    WHERE referral_id = v_ref.id AND event_type = 'helpfulness_rated';
  INSERT INTO public.ask_a_tech_events (referral_id, shop_id, event_type, helpful, note)
  VALUES (v_ref.id, v_ref.shop_id, 'helpfulness_rated', p_helpful,
          NULLIF(left(btrim(COALESCE(p_note, '')), 500), ''));
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- -------------------------------------------------------------
-- 5. Founder view: per-shop pilot feedback aggregates.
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
                       WHERE e.shop_id = sp.id AND e.event_type = 'helpfulness_rated' AND NOT e.helpful)
      ) AS item, sp.name AS shop_name
      FROM public.service_providers sp
      LEFT JOIN public.shop_ask_a_tech_settings st ON st.shop_id = sp.id
      WHERE st.shop_id IS NOT NULL
         OR EXISTS (SELECT 1 FROM public.ask_a_tech_events e WHERE e.shop_id = sp.id)
      ) s), '[]'::jsonb)
  );
END;
$$;
