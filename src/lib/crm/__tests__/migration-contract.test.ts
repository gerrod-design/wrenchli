import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Contract test on the CRM migration itself: the ship gate should never
// have to trust that RLS was remembered. Every crm table must appear in an
// ENABLE ROW LEVEL SECURITY statement, anon must hold no grants, and the
// founding fee terms must be the ones in the SQL.

const sql = readFileSync(
  resolve(__dirname, "../../../../supabase/migrations/20261203120000_crm_v1.sql"),
  "utf8",
);

const TABLES = [
  "access",
  "shops",
  "people",
  "person_profiles",
  "shop_profiles",
  "pursuits",
  "pursuit_steps",
  "tasks",
  "success_criteria",
  "touches",
  "outcomes",
  "declines",
];

describe("crm v1 migration contract", () => {
  it("creates the crm schema and every v1 table inside it", () => {
    expect(sql).toContain("CREATE SCHEMA IF NOT EXISTS crm");
    for (const t of TABLES) {
      expect(sql, `table crm.${t}`).toContain(`CREATE TABLE IF NOT EXISTS crm.${t}`);
    }
  });

  it("enables Row Level Security on every table", () => {
    for (const t of TABLES) {
      expect(sql, `RLS on crm.${t}`).toContain(
        `ALTER TABLE crm.${t} ENABLE ROW LEVEL SECURITY`,
      );
    }
  });

  it("gives anon nothing and gates reads on the access list", () => {
    expect(sql).toContain("REVOKE ALL ON SCHEMA crm FROM anon");
    expect(sql).not.toMatch(/GRANT[^;]*TO anon/);
    expect(sql).toContain("crm.has_access()");
    expect(sql).toContain("crm.can_write()");
  });

  it("carries the founding fee terms ($50 after five free, $299 cap)", () => {
    expect(sql).toContain("lifetime_seq <= 5");
    expect(sql).toContain("least(299.00, 50.00");
  });

  it("pre-ship migration enforces the approval flag, photo fields, and review snapshots", () => {
    const pre = readFileSync(
      resolve(__dirname, "../../../../supabase/migrations/20261203140000_crm_v1_preship.sql"),
      "utf8",
    );
    // (a) approval flag: requests table, owner-only decision functions,
    // a guard trigger on current_step, and no direct client step inserts.
    expect(pre).toContain("CREATE TABLE IF NOT EXISTS crm.step_change_requests");
    expect(pre).toContain("ALTER TABLE crm.step_change_requests ENABLE ROW LEVEL SECURITY");
    expect(pre).toContain("crm.is_owner()");
    expect(pre).toContain("crm.approve_step_change");
    expect(pre).toContain("trg_crm_pursuits_step_guard");
    expect(pre).toContain("REVOKE INSERT ON crm.pursuit_steps FROM authenticated");
    expect(pre).toContain("'owner'");
    // (b) photo fields: references and links only.
    expect(pre).toContain("google_photo_reference");
    expect(pre).toContain("google_maps_url");
    expect(pre).toContain("street_view_url");
    // (c) review snapshots with RLS.
    expect(pre).toContain("CREATE TABLE IF NOT EXISTS crm.shop_review_snapshots");
    expect(pre).toContain("ALTER TABLE crm.shop_review_snapshots ENABLE ROW LEVEL SECURITY");
  });

  it("keeps the nine lifecycle steps", () => {
    for (const step of [
      "target", "engage", "qualify", "design", "sign",
      "activate", "prove", "expand", "renew",
    ]) {
      expect(sql).toContain(`'${step}'`);
    }
  });
});
