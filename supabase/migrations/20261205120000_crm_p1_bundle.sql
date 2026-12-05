-- 20261205120000_crm_p1_bundle.sql
-- Pulse P1 bundle (Dec 5, 2026)
--
-- Adds three CRM tables:
--   * crm.saved_views: board views saved per user; each user can see and
--     manage only their own views, subject to CRM access and write role.
--   * crm.pre_call_plans: one editable pre-call plan per pursuit, generated
--     from Engagement Brief evidence and edited by the operator.
--   * crm.outreach_drafts: email and call-script drafts only. Pulse sends
--     nothing, ever; these rows are never sent or delivery-tracked.
--
-- This migration is idempotent and may be re-run safely.

CREATE TABLE IF NOT EXISTS crm.saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  name text NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort text NOT NULL DEFAULT 'default',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_saved_views_user_name_key
  ON crm.saved_views (user_id, lower(name));

ALTER TABLE crm.saved_views ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_saved_views_read_own ON crm.saved_views;
  CREATE POLICY crm_saved_views_read_own ON crm.saved_views
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() AND crm.has_access());

  DROP POLICY IF EXISTS crm_saved_views_insert_own ON crm.saved_views;
  CREATE POLICY crm_saved_views_insert_own ON crm.saved_views
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() AND crm.can_write());

  DROP POLICY IF EXISTS crm_saved_views_update_own ON crm.saved_views;
  CREATE POLICY crm_saved_views_update_own ON crm.saved_views
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid() AND crm.can_write())
    WITH CHECK (user_id = auth.uid() AND crm.can_write());

  DROP POLICY IF EXISTS crm_saved_views_delete_own ON crm.saved_views;
  CREATE POLICY crm_saved_views_delete_own ON crm.saved_views
    FOR DELETE TO authenticated
    USING (user_id = auth.uid() AND crm.can_write());
END $$;

CREATE TABLE IF NOT EXISTS crm.pre_call_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pursuit_id uuid NOT NULL UNIQUE REFERENCES crm.pursuits (id) ON DELETE CASCADE,
  shop_id uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  recommended_step text,
  rationale text,
  cheapest_next_observation text,
  what_would_change text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE crm.pre_call_plans ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_read_approved ON crm.pre_call_plans;
  CREATE POLICY crm_read_approved ON crm.pre_call_plans
    FOR SELECT TO authenticated
    USING (crm.has_access());

  DROP POLICY IF EXISTS crm_write_operator ON crm.pre_call_plans;
  CREATE POLICY crm_write_operator ON crm.pre_call_plans
    FOR INSERT TO authenticated
    WITH CHECK (crm.can_write());

  DROP POLICY IF EXISTS crm_update_operator ON crm.pre_call_plans;
  CREATE POLICY crm_update_operator ON crm.pre_call_plans
    FOR UPDATE TO authenticated
    USING (crm.can_write())
    WITH CHECK (crm.can_write());

  DROP POLICY IF EXISTS crm_delete_operator ON crm.pre_call_plans;
  CREATE POLICY crm_delete_operator ON crm.pre_call_plans
    FOR DELETE TO authenticated
    USING (crm.can_write());
END $$;

CREATE TABLE IF NOT EXISTS crm.outreach_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  pursuit_id uuid REFERENCES crm.pursuits (id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'email' CHECK (kind IN ('email', 'call_script')),
  subject text,
  body text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE crm.outreach_drafts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_read_approved ON crm.outreach_drafts;
  CREATE POLICY crm_read_approved ON crm.outreach_drafts
    FOR SELECT TO authenticated
    USING (crm.has_access());

  DROP POLICY IF EXISTS crm_write_operator ON crm.outreach_drafts;
  CREATE POLICY crm_write_operator ON crm.outreach_drafts
    FOR INSERT TO authenticated
    WITH CHECK (crm.can_write());

  DROP POLICY IF EXISTS crm_update_operator ON crm.outreach_drafts;
  CREATE POLICY crm_update_operator ON crm.outreach_drafts
    FOR UPDATE TO authenticated
    USING (crm.can_write())
    WITH CHECK (crm.can_write());

  DROP POLICY IF EXISTS crm_delete_operator ON crm.outreach_drafts;
  CREATE POLICY crm_delete_operator ON crm.outreach_drafts
    FOR DELETE TO authenticated
    USING (crm.can_write());
END $$;

DO $$
BEGIN
  DROP TRIGGER IF EXISTS trg_crm_saved_views_updated ON crm.saved_views;
  CREATE TRIGGER trg_crm_saved_views_updated
    BEFORE UPDATE ON crm.saved_views
    FOR EACH ROW EXECUTE FUNCTION crm.set_updated_at();

  DROP TRIGGER IF EXISTS trg_crm_pre_call_plans_updated ON crm.pre_call_plans;
  CREATE TRIGGER trg_crm_pre_call_plans_updated
    BEFORE UPDATE ON crm.pre_call_plans
    FOR EACH ROW EXECUTE FUNCTION crm.set_updated_at();

  DROP TRIGGER IF EXISTS trg_crm_outreach_drafts_updated ON crm.outreach_drafts;
  CREATE TRIGGER trg_crm_outreach_drafts_updated
    BEFORE UPDATE ON crm.outreach_drafts
    FOR EACH ROW EXECUTE FUNCTION crm.set_updated_at();
END $$;

REVOKE ALL ON crm.saved_views, crm.pre_call_plans, crm.outreach_drafts FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON crm.saved_views, crm.pre_call_plans, crm.outreach_drafts TO authenticated;