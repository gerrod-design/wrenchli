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

## Status: GATE-READY, awaiting Muse's gate and Gerrod's ship approval.
