-- Assessment event redefinition: explicit test-traffic flag on diagnostic_sessions.
-- Brief: assessment-event-redefinition-build-brief-2026-12-09.md (Section 2).

ALTER TABLE public.diagnostic_sessions
  ADD COLUMN IF NOT EXISTS is_test_traffic boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.diagnostic_sessions.is_test_traffic IS 'Marks sessions created by Wrenchli''s own automated test rigs (persona harness) so demand reporting can exclude them; real visitor sessions always carry false.';
