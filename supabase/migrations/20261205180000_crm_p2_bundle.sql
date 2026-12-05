-- 20261205180000_crm_p2_bundle.sql
-- Pulse P2 bundle (Dec 5, 2026).
--
-- Adds per-user prospecting board preferences, internal weekly call lists,
-- per-user work-queue completions, and per-shop reviewed marks. Also adds
-- revisit dates and resolution timestamps to crm.declines for the decline
-- revisit queue.
--
-- Board preferences and queue completions are scoped to the acting user.
-- Call lists are for internal organization only. Nothing in this bundle sends
-- or schedules anything: cadence dates and queue completions are recorded only
-- when the operator acts.

CREATE TABLE IF NOT EXISTS crm.board_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  fields jsonb NOT NULL DEFAULT '["step","capacity","staleness"]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm.call_list_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  pursuit_id uuid REFERENCES crm.pursuits (id) ON DELETE SET NULL,
  cycle_week date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_call_list_shop_week_key
  ON crm.call_list_entries (shop_id, cycle_week);

CREATE TABLE IF NOT EXISTS crm.queue_completions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  item_key text NOT NULL,
  completed_on date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_queue_completions_user_item_day_key
  ON crm.queue_completions (user_id, item_key, completed_on);

CREATE TABLE IF NOT EXISTS crm.shop_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_shop_reviews_shop_user_key
  ON crm.shop_reviews (shop_id, user_id);

ALTER TABLE crm.declines
  ADD COLUMN IF NOT EXISTS revisit_after date;

ALTER TABLE crm.declines
  ADD COLUMN IF NOT EXISTS revisit_resolved_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_crm_declines_revisit
  ON crm.declines (revisit_after)
  WHERE revisit_after IS NOT NULL AND revisit_resolved_at IS NULL;

ALTER TABLE crm.board_preferences ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_board_preferences_read_own ON crm.board_preferences;
  CREATE POLICY crm_board_preferences_read_own
    ON crm.board_preferences FOR SELECT TO authenticated
    USING (user_id = auth.uid() AND crm.has_access());

  DROP POLICY IF EXISTS crm_board_preferences_insert_own ON crm.board_preferences;
  CREATE POLICY crm_board_preferences_insert_own
    ON crm.board_preferences FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() AND crm.can_write());

  DROP POLICY IF EXISTS crm_board_preferences_update_own ON crm.board_preferences;
  CREATE POLICY crm_board_preferences_update_own
    ON crm.board_preferences FOR UPDATE TO authenticated
    USING (user_id = auth.uid() AND crm.can_write())
    WITH CHECK (user_id = auth.uid() AND crm.can_write());

  DROP POLICY IF EXISTS crm_board_preferences_delete_own ON crm.board_preferences;
  CREATE POLICY crm_board_preferences_delete_own
    ON crm.board_preferences FOR DELETE TO authenticated
    USING (user_id = auth.uid() AND crm.can_write());
END $$;

DO $$
BEGIN
  DROP TRIGGER IF EXISTS trg_crm_board_preferences_updated ON crm.board_preferences;
  CREATE TRIGGER trg_crm_board_preferences_updated
    BEFORE UPDATE ON crm.board_preferences
    FOR EACH ROW EXECUTE FUNCTION crm.set_updated_at();
END $$;

ALTER TABLE crm.call_list_entries ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_read_approved ON crm.call_list_entries;
  CREATE POLICY crm_read_approved
    ON crm.call_list_entries FOR SELECT TO authenticated
    USING (crm.has_access());

  DROP POLICY IF EXISTS crm_write_operator ON crm.call_list_entries;
  CREATE POLICY crm_write_operator
    ON crm.call_list_entries FOR INSERT TO authenticated
    WITH CHECK (crm.can_write());

  DROP POLICY IF EXISTS crm_update_operator ON crm.call_list_entries;
  CREATE POLICY crm_update_operator
    ON crm.call_list_entries FOR UPDATE TO authenticated
    USING (crm.can_write())
    WITH CHECK (crm.can_write());

  DROP POLICY IF EXISTS crm_delete_operator ON crm.call_list_entries;
  CREATE POLICY crm_delete_operator
    ON crm.call_list_entries FOR DELETE TO authenticated
    USING (crm.can_write());
END $$;

ALTER TABLE crm.queue_completions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_queue_completions_read_own ON crm.queue_completions;
  CREATE POLICY crm_queue_completions_read_own
    ON crm.queue_completions FOR SELECT TO authenticated
    USING (user_id = auth.uid() AND crm.has_access());

  DROP POLICY IF EXISTS crm_queue_completions_insert_own ON crm.queue_completions;
  CREATE POLICY crm_queue_completions_insert_own
    ON crm.queue_completions FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() AND crm.can_write());

  DROP POLICY IF EXISTS crm_queue_completions_update_own ON crm.queue_completions;
  CREATE POLICY crm_queue_completions_update_own
    ON crm.queue_completions FOR UPDATE TO authenticated
    USING (user_id = auth.uid() AND crm.can_write())
    WITH CHECK (user_id = auth.uid() AND crm.can_write());

  DROP POLICY IF EXISTS crm_queue_completions_delete_own ON crm.queue_completions;
  CREATE POLICY crm_queue_completions_delete_own
    ON crm.queue_completions FOR DELETE TO authenticated
    USING (user_id = auth.uid() AND crm.can_write());
END $$;

ALTER TABLE crm.shop_reviews ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_read_approved ON crm.shop_reviews;
  CREATE POLICY crm_read_approved
    ON crm.shop_reviews FOR SELECT TO authenticated
    USING (crm.has_access());

  DROP POLICY IF EXISTS crm_write_operator ON crm.shop_reviews;
  CREATE POLICY crm_write_operator
    ON crm.shop_reviews FOR INSERT TO authenticated
    WITH CHECK (crm.can_write());

  DROP POLICY IF EXISTS crm_update_operator ON crm.shop_reviews;
  CREATE POLICY crm_update_operator
    ON crm.shop_reviews FOR UPDATE TO authenticated
    USING (crm.can_write())
    WITH CHECK (crm.can_write());

  DROP POLICY IF EXISTS crm_delete_operator ON crm.shop_reviews;
  CREATE POLICY crm_delete_operator
    ON crm.shop_reviews FOR DELETE TO authenticated
    USING (crm.can_write());
END $$;

REVOKE ALL ON crm.board_preferences, crm.call_list_entries, crm.queue_completions, crm.shop_reviews FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON crm.board_preferences, crm.call_list_entries, crm.queue_completions, crm.shop_reviews TO authenticated;