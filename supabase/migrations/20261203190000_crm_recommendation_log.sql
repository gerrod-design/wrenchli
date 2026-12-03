-- Pulse Phase 2 (Dec 3, 2026): the recommendation log behind the
-- Engagement Brief (Priority Prospects). Every recommendation the brief
-- makes is recorded with its rationale at the time it is made, and later
-- audited against the actual outcome, so calibration is visible and
-- misses cannot quietly disappear. The brief recommends only; this
-- table is bookkeeping inside the CRM, never an outreach record.

CREATE TABLE IF NOT EXISTS crm.recommendation_log (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_week       date NOT NULL,
  shop_id          uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  pursuit_id       uuid REFERENCES crm.pursuits (id) ON DELETE SET NULL,
  recommended_step crm.lifecycle_step NOT NULL,
  probability      numeric NOT NULL CHECK (probability >= 0 AND probability <= 1),
  confidence       numeric NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  ev_per_hour      numeric NOT NULL,
  rationale        text NOT NULL,
  evidence         jsonb NOT NULL DEFAULT '{}'::jsonb,
  proof_point      text NOT NULL,
  proof_point_date date,
  slot             text NOT NULL DEFAULT 'queue' CHECK (slot IN ('queue', 'exploration')),
  outcome          text CHECK (outcome IN ('succeeded', 'failed', 'superseded')),
  outcome_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_week, shop_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_reclog_cycle ON crm.recommendation_log (cycle_week);
CREATE INDEX IF NOT EXISTS idx_crm_reclog_outcome ON crm.recommendation_log (outcome) WHERE outcome IS NULL;

ALTER TABLE crm.recommendation_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_reclog_read ON crm.recommendation_log;
CREATE POLICY crm_reclog_read ON crm.recommendation_log
  FOR SELECT TO authenticated USING (crm.has_access());

DROP POLICY IF EXISTS crm_reclog_write ON crm.recommendation_log;
CREATE POLICY crm_reclog_write ON crm.recommendation_log
  FOR INSERT TO authenticated WITH CHECK (crm.can_write());

DROP POLICY IF EXISTS crm_reclog_update ON crm.recommendation_log;
CREATE POLICY crm_reclog_update ON crm.recommendation_log
  FOR UPDATE TO authenticated USING (crm.can_write()) WITH CHECK (crm.can_write());

GRANT SELECT, INSERT, UPDATE ON crm.recommendation_log TO authenticated;
