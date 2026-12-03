-- Pulse pre-ship additions (Gerrod, Dec 3, 2026): ship WITH these three
-- items, not after.
--  (a) Stage-change approval flag, enforced in the database: a lifecycle
--      step change takes effect only through a step-change request that
--      the owner (Gerrod) approves inside the system. Operators propose;
--      the owner decides. A trigger blocks any direct current_step update
--      that does not come from the approval function, and direct client
--      inserts into crm.pursuit_steps are revoked (the approval function
--      writes the artifact row).
--  (b) Shop photo fields: Google photo reference + Maps listing URL +
--      Street View URL + source + capture date, stored as references and
--      links only, never Google image files.
--  (c) Review snapshots: dated rating / review-count snapshots per shop
--      (source + derived themes), so movement over time is visible. A
--      snapshot is the public's dated picture, never Wrenchli's verdict.

-- ── (a) Owner role + approval flag ───────────────────────────────────
ALTER TABLE crm.access DROP CONSTRAINT IF EXISTS access_role_check;
ALTER TABLE crm.access ADD CONSTRAINT access_role_check
  CHECK (role IN ('operator','viewer','owner'));

CREATE OR REPLACE FUNCTION crm.can_write()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'crm'
AS $$ SELECT EXISTS (SELECT 1 FROM crm.access WHERE user_id = auth.uid() AND role IN ('operator','owner')) $$;

CREATE OR REPLACE FUNCTION crm.is_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'crm'
AS $$ SELECT EXISTS (SELECT 1 FROM crm.access WHERE user_id = auth.uid() AND role = 'owner') $$;

CREATE TABLE IF NOT EXISTS crm.step_change_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pursuit_id    uuid NOT NULL REFERENCES crm.pursuits (id) ON DELETE CASCADE,
  from_step     crm.lifecycle_step NOT NULL,
  to_step       crm.lifecycle_step NOT NULL,
  artifact_note text NOT NULL,
  artifact_url  text,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by  uuid DEFAULT auth.uid(),
  requested_at  timestamptz NOT NULL DEFAULT now(),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_scr_pursuit ON crm.step_change_requests (pursuit_id);
CREATE INDEX IF NOT EXISTS idx_crm_scr_pending ON crm.step_change_requests (status) WHERE status = 'pending';

ALTER TABLE crm.step_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_scr_read ON crm.step_change_requests;
CREATE POLICY crm_scr_read ON crm.step_change_requests
  FOR SELECT TO authenticated USING (crm.has_access());
DROP POLICY IF EXISTS crm_scr_propose ON crm.step_change_requests;
CREATE POLICY crm_scr_propose ON crm.step_change_requests
  FOR INSERT TO authenticated WITH CHECK (crm.can_write() AND status = 'pending');
-- Decisions are written only by the approve/reject functions below; no
-- direct UPDATE policy is granted to any client role.

-- The approval itself. SECURITY DEFINER: verifies the caller is the
-- owner, writes the step's artifact row, moves the pursuit, and marks
-- the request, atomically.
CREATE OR REPLACE FUNCTION crm.approve_step_change(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'crm'
AS $$
DECLARE r crm.step_change_requests%ROWTYPE;
BEGIN
  IF NOT crm.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can approve a step change';
  END IF;
  SELECT * INTO r FROM crm.step_change_requests WHERE id = p_request_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No pending step-change request with that id';
  END IF;
  INSERT INTO crm.pursuit_steps (pursuit_id, step, artifact_note, artifact_url, recorded_by)
  VALUES (r.pursuit_id, r.to_step, r.artifact_note, r.artifact_url, 'approved by owner')
  ON CONFLICT (pursuit_id, step) DO UPDATE
    SET artifact_note = EXCLUDED.artifact_note,
        artifact_url = EXCLUDED.artifact_url,
        completed_at = now(),
        recorded_by = EXCLUDED.recorded_by;
  PERFORM set_config('crm.step_change_approved', 'yes', true);
  UPDATE crm.pursuits
  SET current_step = r.to_step,
      signed_at = CASE WHEN r.to_step = 'sign' AND signed_at IS NULL THEN now() ELSE signed_at END
  WHERE id = r.pursuit_id;
  UPDATE crm.step_change_requests
  SET status = 'approved', decided_by = auth.uid(), decided_at = now()
  WHERE id = r.id;
END $$;

CREATE OR REPLACE FUNCTION crm.reject_step_change(p_request_id uuid, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'crm'
AS $$
BEGIN
  IF NOT crm.is_owner() THEN
    RAISE EXCEPTION 'Only the owner can reject a step change';
  END IF;
  UPDATE crm.step_change_requests
  SET status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = p_note
  WHERE id = p_request_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No pending step-change request with that id';
  END IF;
END $$;

-- The guard: current_step may only move via crm.approve_step_change.
CREATE OR REPLACE FUNCTION crm.guard_step_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'crm'
AS $$
BEGIN
  IF NEW.current_step IS DISTINCT FROM OLD.current_step
     AND coalesce(current_setting('crm.step_change_approved', true), '') <> 'yes' THEN
    RAISE EXCEPTION 'Step changes require an approved step-change request in Pulse';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_crm_pursuits_step_guard ON crm.pursuits;
CREATE TRIGGER trg_crm_pursuits_step_guard
  BEFORE UPDATE OF current_step ON crm.pursuits
  FOR EACH ROW EXECUTE FUNCTION crm.guard_step_change();

-- Step artifacts are written by the approval function, not directly.
REVOKE INSERT ON crm.pursuit_steps FROM authenticated;

GRANT SELECT, INSERT ON crm.step_change_requests TO authenticated;
GRANT EXECUTE ON FUNCTION crm.approve_step_change(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION crm.reject_step_change(uuid, text) TO authenticated;

-- ── (b) Shop photo + geography fields (references and links only) ────
ALTER TABLE crm.shops ADD COLUMN IF NOT EXISTS county text;
ALTER TABLE crm.shops ADD COLUMN IF NOT EXISTS brand text;
ALTER TABLE crm.shops ADD COLUMN IF NOT EXISTS google_place_id text;
ALTER TABLE crm.shops ADD COLUMN IF NOT EXISTS google_photo_reference text;
ALTER TABLE crm.shops ADD COLUMN IF NOT EXISTS google_maps_url text;
ALTER TABLE crm.shops ADD COLUMN IF NOT EXISTS street_view_url text;
ALTER TABLE crm.shops ADD COLUMN IF NOT EXISTS photo_source text;
ALTER TABLE crm.shops ADD COLUMN IF NOT EXISTS photo_captured_at date;
CREATE INDEX IF NOT EXISTS idx_crm_shops_county ON crm.shops (county);

-- ── (c) Review snapshots ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm.shop_review_snapshots (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id      uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  rating       numeric(2,1) CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5)),
  review_count integer CHECK (review_count IS NULL OR review_count >= 0),
  source       text NOT NULL DEFAULT 'Google (Places)',
  themes       jsonb,
  captured_at  date NOT NULL DEFAULT CURRENT_DATE,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_review_snap_shop ON crm.shop_review_snapshots (shop_id, captured_at);

ALTER TABLE crm.shop_review_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_read_approved ON crm.shop_review_snapshots;
CREATE POLICY crm_read_approved ON crm.shop_review_snapshots
  FOR SELECT TO authenticated USING (crm.has_access());
DROP POLICY IF EXISTS crm_write_operator ON crm.shop_review_snapshots;
CREATE POLICY crm_write_operator ON crm.shop_review_snapshots
  FOR INSERT TO authenticated WITH CHECK (crm.can_write());
DROP POLICY IF EXISTS crm_update_operator ON crm.shop_review_snapshots;
CREATE POLICY crm_update_operator ON crm.shop_review_snapshots
  FOR UPDATE TO authenticated USING (crm.can_write()) WITH CHECK (crm.can_write());
DROP POLICY IF EXISTS crm_delete_operator ON crm.shop_review_snapshots;
CREATE POLICY crm_delete_operator ON crm.shop_review_snapshots
  FOR DELETE TO authenticated USING (crm.can_write());

REVOKE ALL ON crm.shop_review_snapshots FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON crm.shop_review_snapshots TO authenticated;
