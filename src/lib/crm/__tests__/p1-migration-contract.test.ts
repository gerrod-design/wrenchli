import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Contract test on the Pulse P1 migration: the three new tables must
// exist with RLS on, anon must hold no grants on them, saved views must
// be scoped to their owner, and the outreach drafts table must carry no
// send machinery (Pulse drafts only, never sends).

const sql = readFileSync(
  resolve(__dirname, "../../../../supabase/migrations/20261205120000_crm_p1_bundle.sql"),
  "utf8",
);

const TABLES = ["saved_views", "pre_call_plans", "outreach_drafts"];

describe("crm P1 bundle migration contract", () => {
  it("creates the three P1 tables inside the crm schema", () => {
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

  it("gives anon nothing on the new tables", () => {
    expect(sql).toContain("REVOKE ALL ON crm.saved_views, crm.pre_call_plans, crm.outreach_drafts FROM anon");
    expect(sql).not.toMatch(/GRANT[^;]*TO anon/);
  });

  it("scopes saved views to their owner on top of CRM access", () => {
    expect(sql).toContain("user_id = auth.uid() AND crm.has_access()");
    expect(sql).toContain("user_id = auth.uid() AND crm.can_write()");
  });

  it("keeps plans and drafts on the standard approved-read / operator-write pattern", () => {
    expect(sql).toContain("crm.has_access()");
    expect(sql).toContain("crm.can_write()");
  });

  it("outreach drafts carry no send machinery", () => {
    const draftsStart = sql.indexOf("CREATE TABLE IF NOT EXISTS crm.outreach_drafts");
    const draftsEnd = sql.indexOf("ALTER TABLE crm.outreach_drafts ENABLE ROW LEVEL SECURITY");
    const ddl = sql.slice(draftsStart, draftsEnd).toLowerCase();
    for (const banned of ["sent_at", "send_", "recipient", "delivered", "status"]) {
      expect(ddl, `outreach_drafts must not have a ${banned} column`).not.toContain(banned);
    }
    expect(ddl).toContain("kind in ('email', 'call_script')");
  });
});
