import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Contract test on the prep_notes migration, same discipline as the crm_v1
// contract: the ship gate should never have to trust that RLS was remembered.

const sql = readFileSync(
  resolve(
    __dirname,
    "../../../../supabase/migrations/20261214120000_crm_prep_notes.sql",
  ),
  "utf8",
);

describe("crm prep_notes migration contract", () => {
  it("creates the table idempotently inside the crm schema", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS crm.prep_notes");
    expect(sql).toContain("REFERENCES crm.shops (id) ON DELETE CASCADE");
    expect(sql).toContain("brief      jsonb NOT NULL");
  });

  it("enables Row Level Security", () => {
    expect(sql).toContain("ALTER TABLE crm.prep_notes ENABLE ROW LEVEL SECURITY");
  });

  it("gates reads on has_access and writes on can_write", () => {
    expect(sql).toContain("crm.has_access()");
    expect(sql).toContain("crm.can_write()");
    for (const policy of [
      "crm_read_approved",
      "crm_write_operator",
      "crm_update_operator",
      "crm_delete_operator",
    ]) {
      expect(sql, policy).toContain(`DROP POLICY IF EXISTS ${policy} ON crm.prep_notes`);
      expect(sql, policy).toContain(`CREATE POLICY ${policy} ON crm.prep_notes`);
    }
  });

  it("gives anon nothing", () => {
    expect(sql).toContain("REVOKE ALL ON crm.prep_notes FROM anon");
    expect(sql).not.toMatch(/GRANT[^;]*TO anon/);
    expect(sql).toContain("GRANT SELECT, INSERT, UPDATE, DELETE ON crm.prep_notes TO authenticated");
  });
});
