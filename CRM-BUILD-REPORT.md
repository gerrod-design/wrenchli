# Pulse (Wrenchli CRM) v1 — Build Report (incremental)

Product name (Gerrod, Dec 3, 2026): the CRM is named **Pulse**. UI titles and
headers say Pulse; the preferred subdomain is pulse.wrenchli.net (the brief's
crm.wrenchli.net is superseded by the naming update). Internal code names
(the `crm` schema, Crm* components) are unchanged.

Brief: ~/workspace/goals/wrenchli-agent-operating-cadence/files/crm-v1-build-brief-2026-12-03.md
Design: ~/workspace/your_files/wrenchli-crm-design-brief/wrenchli-crm-design-brief.pdf
Target project (NOT touched in this brief): wrenchli-prod (aunrktvltmyrxtdygykt). Migrations are written, never applied here. No production deploy.

## Settled decisions carried in
1. Muse operates the record; Gerrod approves stage changes.
2. Supabase first (option 3), own `crm` schema, carvable at diligence.
3. v1 stays light; weight arrives at five active partners.
4. Seed: Antonio / Royal Auto Clinic, facts only from ~/memory/people/antonio.md; unknowns blank.

## Pre-flight (2026-12-03)
- Test runner proven BEFORE editing: `npx vitest run src/test/example.test.ts` → 1 passed.
- Working tree clean at HEAD 04185ef before first edit.

## Log
- (in progress)
- Migration written: supabase/migrations/20261203120000_crm_v1.sql (schema crm, 12 tables, RLS on all, access-list gated, fee views on founding terms) + 20261203123000_crm_v1_seed_antonio.sql (facts-only seed). NOT applied anywhere.
- TS layer: src/lib/crm/{types,fees,api}.ts. Fees mirror the SQL view as pure functions; owed-list and capacity-freshness logic in the same module.
- Tests: src/lib/crm/__tests__/fees.test.ts (10) + migration-contract.test.ts (5, asserts RLS on all 12 tables, no anon grants, fee terms, nine steps). 15/15 pass.
- UI: src/pages/crm/ (CrmLogin, CrmGuard, CrmLayout, CrmBoard, CrmPipeline, CrmOwed, CrmShop), routes wired in src/App.tsx under /crm, outside the public site chrome. Naming update applied (Gerrod, Dec 3): product name is Pulse in all UI titles/headers and this report.
- Typecheck: full `tsc --noEmit` = 51 errors, identical to the standing baseline; ZERO in any CRM file. Client bundle: `vite build` succeeds.
- LOCAL AUTH/RLS VERIFICATION (scripts/crm-verify-local.sh + .sql, rerun any time): throwaway Postgres 16 cluster, Supabase stubs (auth.users, auth.uid(), anon/authenticated roles), the REAL migration + seed applied, then role-played assertions, ALL PASSED:
  1. Seed landed: Royal Auto Clinic (capacity never confirmed), pursuit at Design with Target + Engage artifacts recorded.
  2. anon: "permission denied for schema crm" (no grants at all).
  3. Authenticated stranger (no crm.access row): SELECT returns 0 rows; INSERT fails the RLS policy.
  4. Viewer: reads the seed; INSERT fails RLS; crm.access shows only the viewer's own row.
  5. Operator: INSERT succeeds; reads all rows.
  6. Fee views: 5 Nov confirmed completions = 5 free / $0 owed; 2 Dec = 2 paid / $100 owed / $199 to cap; 1 unconfirmed completion excluded everywhere; lifetime summary 7 confirmed, 0 free remaining.
  7. Objection log view groups duplicate decline reasons (times_raised = 2).
- NOT done (by brief design): migrations NOT applied to wrenchli-prod, nothing deployed, no production data touched, so no census/cleanup was needed. No DNS or subdomain work (pulse.wrenchli.net is a ship-step item; the build serves Pulse at the protected /crm route on the existing app, which is the brief's stated fallback shape).

## What remains before a ship decision
1. Apply the two migrations to wrenchli-prod (Management API or db push), in order, and record them in supabase_migrations.schema_migrations in the same workstream (standing deploy-pipeline rule).
2. Create Gerrod's Supabase Auth account if none exists for this purpose, then insert his crm.access row (role 'operator') using the commented SQL at the end of the schema migration.
3. Decide placement: pulse.wrenchli.net subdomain (needs DNS + a serving decision, since Pulse currently ships as protected /crm routes inside the main app) vs. staying on the protected route.
4. Ship gate per standing rules: deployed-vs-repo drift check, Deploy Production workflow conclusion for the shipped sha, front-door check, delta FMEA, post-deploy smoke + assurance pass, and an end-to-end sign-in proof with Gerrod's real account.
5. Gerrod's stage-change approval workflow is operational (Muse operates, Gerrod approves); the record enforces artifacts per step but does not yet enforce an approval flag on step changes. Add only if Gerrod wants the system, not just the practice, to hold it.

## Status: SHIPPED Dec 3, 2026 (Gerrod's decision: with the three pre-ship items first)

- Pre-ship items added in commit 8af5204 and migration
  20261203140000_crm_v1_preship.sql: (a) stage-change approval flag
  enforced in the database (crm.step_change_requests, owner-only
  approve/reject functions, guard trigger on current_step, direct
  client step inserts revoked; new 'owner' access role); (b) shop
  photo fields + display (references/links only, Maps + Street View
  fallback); (c) crm.shop_review_snapshots + profile display with
  movement. CRM suite 16/16, tsc at the 51 baseline (zero CRM),
  local harness ASSERT 8/9 pass.
- Ship: migrations applied to wrenchli-prod via the Management API
  and recorded in schema_migrations in the same workstream;
  PostgREST db_schema extended to include crm; code pushed via the
  Git Data API (main 388831c6, then b34ac1fa adding the vercel.json
  /crm rewrites the SPA needed). Deploy Production = success on both
  shas. /crm, /crm/login, /crm/pipeline live (200). Production API
  proof with temporary operator/owner accounts: 11/12 checks pass
  (the census check's start count was read after its own test users
  were created; end state equals the true baseline). Universe loaded
  and verified: 2,132 shops (563 dealers, 1,569 independents),
  2,132 pursuits, 739 review snapshots; staging table dropped.
- Full gate record: ~/workspace/goals/wrenchli-agent-operating-cadence/files/pulse-v1-ship-note-2026-12-03.md
- Open: Gerrod creates his own Supabase Auth account (none exists);
  then his crm.access 'owner' row is inserted. Until then crm.access
  is empty and Pulse admits no one.

## Pulse Voice v1: SHIPPED Dec 3, 2026 (Gerrod: "Build it")

- Talk to Pulse panel in the Pulse layout (all /crm pages): push-to-talk
  and typed queries answered on screen and spoken, from the board's own
  data through the same session and RLS (overdue next steps, owed list,
  pilot shops with no next step, blockers, counts, single-shop state).
- Dictated notes: held in the panel, saved to the shop timeline
  (crm.touches) only on Save; nothing auto-saves, no transcript is
  stored anywhere else.
- Confirmed commands: a spoken or typed stage change is only staged;
  the confirmation card writes it through the existing approval path
  (propose, then owner approve) and Cancel writes nothing at all.
  No sends, no money movement, no new tables, no migrations.
- Reuses the existing voice stack (src/hooks/voice + the deployed
  azure-tts function). Local commits d420277 + bf79a11; pushed via the
  Git Data API onto remote head fde7f3d2 as main 568ffefc, tree diff
  exactly five paths. Deploy Production success on 568ffefc.
- Gate: tsc at the 51 baseline; CRM+voice suites 78 passed with only
  the 2 pre-existing Azure TTS failures; production API proof 14/15
  (the census check's start count included its own test user; end
  state verified equal to the true baseline, zero proof rows remain);
  UI proof of the shipped bundle in a real browser with intercepted
  backend traffic, 9/9, including cancel-writes-nothing at the network
  layer. Full record:
  ~/workspace/goals/wrenchli-agent-operating-cadence/files/pulse-voice-v1-ship-note-2026-12-03.md

## Pulse Engagement Brief (Phase 2): SHIPPED Dec 3, 2026

- New /crm/brief view + Pulse Check card on the board: strategy read,
  weekly decision queue ranked by expected value per founder hour
  (probability x step value / hours), per-item probability WITH
  confidence (decaying, thin-evidence caps, no double counting of
  correlated signals), timing windows, evidence freshness, what would
  change the call, dated scorecard proof points, do-not-pursue list,
  one exploration slot, and a calibration panel fed by the new
  crm.recommendation_log (migration 20261203190000, applied and
  recorded in schema_migrations in the same workstream). Recommends
  only; sends nothing.
- Commits: engine + migration + api 80e1b21, page 7a1c434 (local);
  pushed via the Git Data API as 7f9b42cc, grant fix 7cf59931,
  routing fix eeaaf3a5. Deploy Production success on all three.
- Gate: tsc at the 51 baseline; suites 91 passed with only the 2
  pre-existing Azure TTS failures (+13 new tests); production API
  proof 13/13 with census at baseline (the proof caught a missing
  GRANT on the new table, fixed before ship); browser proof against
  the production-tree bundle 10/10 including the log POST on open.
- ROUTING DEFECT FOUND AND FIXED IN THIS SHIP: production /crm had
  rendered no Pulse content since Pulse v1 (388831c6) because the
  Pulse route block sat in the unreachable public Routes block; local
  rigs were masked by a locally-fixed App.tsx in the build clones.
  Routes moved into the reachable block (eeaaf3a5) and the /crm/brief
  vercel rewrite added. Voice rig re-run on the corrected bundle: 9/9.
  Full record:
  ~/workspace/goals/wrenchli-agent-operating-cadence/files/pulse-engagement-brief-ship-note-2026-12-03.md
