-- Local verification harness for Pulse (CRM) v1. NOT a migration.
-- Run by scripts/crm-verify-local.sh against a throwaway Postgres 16
-- cluster. Stubs the Supabase surface the migration depends on
-- (auth.users, auth.uid(), the anon/authenticated roles), applies the
-- real migration + seed, then asserts the access boundary end to end:
--   anon sees nothing, unapproved users see nothing, viewers read only,
--   operators write, and the founding fee math holds in the SQL views.

\pset pager off
\set ON_ERROR_STOP off

-- ── Supabase stubs ───────────────────────────────────────────────────
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.test_uid', true), '')::uuid $$;

-- Three test users: an operator, a viewer, and a stranger (no access row).
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'operator@test.local'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'viewer@test.local'),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'stranger@test.local'),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'owner@test.local')
ON CONFLICT (id) DO NOTHING;

\echo '── Applying migration + seed ──'
\i supabase/migrations/20261203120000_crm_v1.sql
\i supabase/migrations/20261203123000_crm_v1_seed_antonio.sql
\i supabase/migrations/20261203140000_crm_v1_preship.sql

INSERT INTO crm.access (user_id, role) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'operator'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'viewer'),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'owner');

\echo '── ASSERT 1: seed landed (superuser view) ──'
SELECT name, city, zip, capacity_confirmed_at IS NULL AS capacity_never_confirmed
FROM crm.shops;
SELECT p.title, p.current_step, count(s.id) AS steps_recorded
FROM crm.pursuits p LEFT JOIN crm.pursuit_steps s ON s.pursuit_id = p.id
GROUP BY p.title, p.current_step;

\echo '── ASSERT 2: anon is denied at the schema door ──'
SET ROLE anon;
SELECT count(*) FROM crm.shops;  -- expect: permission denied
RESET ROLE;

\echo '── ASSERT 3: signed-in stranger (no access row) sees zero rows ──'
SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000003';
SELECT count(*) AS stranger_shop_rows FROM crm.shops;  -- expect 0
INSERT INTO crm.shops (name) VALUES ('Stranger Mart');  -- expect: RLS violation
RESET ROLE;

\echo '── ASSERT 4: viewer reads, cannot write ──'
SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000002';
SELECT count(*) AS viewer_shop_rows FROM crm.shops;  -- expect 1 (seed)
INSERT INTO crm.shops (name) VALUES ('Viewer Mart');  -- expect: RLS violation
SELECT user_id, role FROM crm.access;  -- expect: only the viewer's own row
RESET ROLE;

\echo '── ASSERT 5: operator reads and writes ──'
SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000001';
INSERT INTO crm.shops (name, kind) VALUES ('Operator Test Shop', 'shop')
RETURNING name;
SELECT count(*) AS operator_shop_rows FROM crm.shops;  -- expect 2
RESET ROLE;

\echo '── ASSERT 6: founding fee math in the SQL views ──'
-- 5 confirmed completions in Nov (all free), 2 in Dec ($50 each = $100),
-- plus 1 unconfirmed completion that must never count.
INSERT INTO crm.outcomes (shop_id, status, owner_confirmed, confirmed_at, completed_at)
SELECT 'c0000000-0000-4000-8000-000000000001', 'completed', true, ts, ts
FROM (VALUES
  ('2026-11-02T10:00:00Z'::timestamptz), ('2026-11-05T10:00:00Z'::timestamptz),
  ('2026-11-09T10:00:00Z'::timestamptz), ('2026-11-12T10:00:00Z'::timestamptz),
  ('2026-11-19T10:00:00Z'::timestamptz), ('2026-12-01T10:00:00Z'::timestamptz),
  ('2026-12-03T10:00:00Z'::timestamptz)
) AS v(ts);
INSERT INTO crm.outcomes (shop_id, status, owner_confirmed)
VALUES ('c0000000-0000-4000-8000-000000000001', 'completed', false);

SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000001';
SELECT fee_month, confirmed_completions, free_completions, paid_completions, fee_owed, distance_to_cap
FROM crm.fee_state_monthly
WHERE shop_id = 'c0000000-0000-4000-8000-000000000001'
ORDER BY fee_month;
-- expect: 2026-11 → 5 confirmed, 5 free, 0 paid, $0.00 owed
--         2026-12 → 2 confirmed, 0 free, 2 paid, $100.00 owed, $199.00 to cap
SELECT total_confirmed_completions, free_completions_remaining
FROM crm.shop_fee_summary
WHERE shop_id = 'c0000000-0000-4000-8000-000000000001';
-- expect: 7 total, 0 free remaining
RESET ROLE;

\echo '── ASSERT 7: objection log view groups declines ──'
INSERT INTO crm.declines (shop_id, category, reason) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'timing', 'Too busy this quarter'),
  ('c0000000-0000-4000-8000-000000000001', 'timing', 'Too busy this quarter');
SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000002';
SELECT category, reason, times_raised FROM crm.objection_log;  -- expect 1 row, times_raised 2
RESET ROLE;

\echo '── ASSERT 8: step changes are approval-gated (pre-ship flag) ──'
SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000001';
-- Direct step move must be blocked by the guard trigger:
UPDATE crm.pursuits SET current_step = 'qualify'
WHERE id = 'c0000000-0000-4000-8000-000000000003';  -- expect: exception
-- Direct step artifact insert must be blocked (grant revoked):
INSERT INTO crm.pursuit_steps (pursuit_id, step, artifact_note)
VALUES ('c0000000-0000-4000-8000-000000000003', 'qualify', 'sneaked in');  -- expect: permission denied
-- Operator proposes properly:
INSERT INTO crm.step_change_requests (pursuit_id, from_step, to_step, artifact_note)
VALUES ('c0000000-0000-4000-8000-000000000003', 'design', 'qualify', 'Fit notes recorded')
RETURNING id AS pending_request;  -- expect: 1 row, status pending
-- Operator cannot approve their own proposal:
SELECT crm.approve_step_change(id) FROM crm.step_change_requests WHERE status = 'pending';  -- expect: exception
RESET ROLE;

SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000004';
SELECT crm.approve_step_change(id) FROM crm.step_change_requests WHERE status = 'pending';  -- expect: succeeds
SELECT current_step FROM crm.pursuits
WHERE id = 'c0000000-0000-4000-8000-000000000003';  -- expect: qualify
SELECT step, artifact_note FROM crm.pursuit_steps
WHERE pursuit_id = 'c0000000-0000-4000-8000-000000000003' AND step = 'qualify';  -- expect: the artifact row
RESET ROLE;

\echo '── ASSERT 9: review snapshots write for operators, hidden from strangers ──'
SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000001';
INSERT INTO crm.shop_review_snapshots (shop_id, rating, review_count, themes)
VALUES ('c0000000-0000-4000-8000-000000000001', 4.8, 212, '["honest pricing"]'::jsonb)
RETURNING rating, review_count;  -- expect: 4.8 / 212
RESET ROLE;
SET ROLE authenticated;
SET app.test_uid = 'aaaaaaaa-0000-4000-8000-000000000003';
SELECT count(*) AS stranger_snapshot_rows FROM crm.shop_review_snapshots;  -- expect 0
RESET ROLE;

\echo '── Local verification queries complete ──'
