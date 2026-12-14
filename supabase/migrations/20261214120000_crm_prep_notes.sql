-- CRM Prepare feature: generated call-prep briefs saved back onto the shop
-- profile. One row per generated brief; the brief and its coverage labels
-- (what intel was and was not pulled, and when) are stored as jsonb exactly
-- as produced by lib/crm/prepareBrief.ts and the crm-prepare edge function.
-- Idempotent, in the crm_v1 style: RLS on, reads gated on crm.has_access(),
-- writes on crm.can_write(), anon holds nothing.

CREATE TABLE IF NOT EXISTS crm.prep_notes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id    uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  pursuit_id uuid REFERENCES crm.pursuits (id) ON DELETE SET NULL,
  brief      jsonb NOT NULL,
  coverage   jsonb,
  model      text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_prep_notes_shop ON crm.prep_notes (shop_id, created_at DESC);

ALTER TABLE crm.prep_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_read_approved ON crm.prep_notes;
CREATE POLICY crm_read_approved ON crm.prep_notes
  FOR SELECT TO authenticated USING (crm.has_access());
DROP POLICY IF EXISTS crm_write_operator ON crm.prep_notes;
CREATE POLICY crm_write_operator ON crm.prep_notes
  FOR INSERT TO authenticated WITH CHECK (crm.can_write());
DROP POLICY IF EXISTS crm_update_operator ON crm.prep_notes;
CREATE POLICY crm_update_operator ON crm.prep_notes
  FOR UPDATE TO authenticated USING (crm.can_write()) WITH CHECK (crm.can_write());
DROP POLICY IF EXISTS crm_delete_operator ON crm.prep_notes;
CREATE POLICY crm_delete_operator ON crm.prep_notes
  FOR DELETE TO authenticated USING (crm.can_write());

REVOKE ALL ON crm.prep_notes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON crm.prep_notes TO authenticated;
