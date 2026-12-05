import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Contract test on the Pulse valuation scorecard migration: the three new
// tables must exist with RLS on, every policy must be owner-only
// (crm.is_owner()), anon must hold no grants, the basis CHECK must keep
// 409A/FMV records out of valuation_goals by construction, and the adopted
// goals, dated proof points, and seed partners must be present. This test
// asserts the migration TEXT; live RLS behavior is proven separately in the
// ship gate's role-matrix render proof.

const sql = readFileSync(
  resolve(__dirname, "../../../../supabase/migrations/20261205220000_crm_valuation_scorecard.sql"),
  "utf8",
);

const TABLES = ["valuation_goals", "proof_points", "strategic_partners"];

describe("crm valuation scorecard migration contract", () => {
  it("creates the three scorecard tables inside the crm schema", () => {
    for (const t of TABLES) {
      expect(sql, `table crm.${t}`).toContain(`CREATE TABLE IF NOT EXISTS crm.${t}`);
    }
  });

  it("enables Row Level Security on every new table", () => {
    for (const t of TABLES) {
      expect(sql, `RLS on crm.${t}`).toContain(
        `ALTER TABLE crm.${t} ENABLE ROW LEVEL SECURITY`,
      );
    }
  });

  it("gates every policy on crm.is_owner() and nothing weaker", () => {
    for (const t of TABLES) {
      for (const op of ["select", "insert", "update", "delete"]) {
        expect(sql, `policy crm_${t}_owner_${op}`).toContain(`crm_${t}_owner_${op}`);
      }
    }
    expect(sql).toContain("USING (crm.is_owner())");
    expect(sql).toContain("WITH CHECK (crm.is_owner())");
    // The scorecard must never fall back to the shared access gates.
    expect(sql).not.toContain("crm.has_access()");
    expect(sql).not.toContain("crm.can_write()");
  });

  it("gives anon nothing on the new tables", () => {
    for (const t of TABLES) {
      expect(sql, `revoke on crm.${t}`).toContain(`REVOKE ALL ON crm.${t} FROM anon`);
    }
    expect(sql).not.toMatch(/GRANT[^;]*TO anon/);
  });

  it("constrains valuation_goals.basis to goal-planning figures only", () => {
    expect(sql).toContain("CHECK (basis = 'goal_planning')");
    expect(sql).toContain("CHECK (kind IN ('current', 'target', 'accelerated', 'stretch', 'exit_reference'))");
  });

  it("constrains the partner and proof point vocabularies in Postgres", () => {
    expect(sql).toContain("'mission_critical', 'strategic', 'core', 'standard'");
    expect(sql).toContain("'prospect', 'in_talks', 'committed', 'signed', 'paused', 'dropped'");
    expect(sql).toContain("CHECK (status IN ('pending', 'at_risk', 'met', 'missed'))");
    expect(sql).toContain("ON crm.strategic_partners (name, category)");
  });

  it("seeds the adopted valuation goals", () => {
    expect(sql).toContain("'current-defensible'");
    expect(sql).toContain("'target-10m-2027'");
    expect(sql).toContain("10000000");
    expect(sql).toContain("15000000");
    expect(sql).toContain("40000000");
    expect(sql).toContain("80000000");
    expect(sql).toContain("'exit-reference-80m'");
    expect(sql).toContain("Not a forecast and not a goal.");
  });

  it("seeds the sixteen dated proof points linked to the $10M goal", () => {
    const slugs = [
      "baseline-2026", "five-pilot-shops", "ten-shops", "fifty-repairs",
      "outcome-graph-v1", "first-accuracy-report", "twentyfive-shops",
      "onefifty-repairs", "first-capacity-integration", "forty-shops",
      "threehundred-repairs", "first-strategic-partner", "fifty-shops",
      "fivehundred-repairs", "outcome-completeness-70", "first-fee-revenue",
    ];
    for (const s of slugs) {
      expect(sql, `proof point ${s}`).toContain(`'${s}'`);
    }
    expect(sql).toContain("WHERE slug = 'target-10m-2027'");
  });

  it("seeds the strategic partners with placeholder flags", () => {
    const names = [
      "MarketCheck", "Tekmetric", "RepairPal", "AutoOps", "MCP Registry",
      "LLM platforms", "Position B financing and warranty bench",
      "Steve''s European Automotive", "Royal Auto Clinic", "TechTown",
      "CES connections", "Future seed investors",
    ];
    for (const n of names) {
      expect(sql, `partner ${n}`).toContain(n);
    }
    expect(sql).toContain("Second live-data partner (to identify)");
    expect(sql).toContain("Dealer group design partner (to identify)");
  });
});
