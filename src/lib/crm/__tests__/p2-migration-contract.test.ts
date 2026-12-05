import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Contract test on the Pulse P2 migration: the four new tables must exist
// with RLS on, anon must hold no grants on them, board preferences and
// queue completions must be scoped to their owner, and declines must gain
// the revisit columns. Nothing in the bundle may add send machinery.

const sql = readFileSync(
  resolve(__dirname, "../../../../supabase/migrations/20261205180000_crm_p2_bundle.sql"),
  "utf8",
);

const TABLES = ["board_preferences", "call_list_entries", "queue_completions", "shop_reviews"];

describe("crm P2 bundle migration contract", () => {
  it("creates the four P2 tables inside the crm schema", () => {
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
    expect(sql).toContain(
      "REVOKE ALL ON crm.board_preferences, crm.call_list_entries, crm.queue_completions, crm.shop_reviews FROM anon",
    );
    expect(sql).not.toMatch(/GRANT[^;]*TO anon/);
  });

  it("scopes board preferences and queue completions to their owner", () => {
    expect(sql).toContain("crm_board_preferences_read_own");
    expect(sql).toContain("crm_queue_completions_read_own");
    expect(sql).toContain("user_id = auth.uid() AND crm.has_access()");
    expect(sql).toContain("user_id = auth.uid() AND crm.can_write()");
  });

  it("keeps call list entries and shop reviews on the approved-read / operator-write pattern", () => {
    expect(sql).toContain("crm.has_access()");
    expect(sql).toContain("crm.can_write()");
  });

  it("adds the decline revisit columns and the due-revisit index", () => {
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS revisit_after date");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS revisit_resolved_at timestamptz");
    expect(sql).toContain("idx_crm_declines_revisit");
    expect(sql).toContain("WHERE revisit_after IS NOT NULL AND revisit_resolved_at IS NULL");
  });

  it("keeps the call list unique per shop per week and reviews unique per shop per user", () => {
    expect(sql).toContain("ON crm.call_list_entries (shop_id, cycle_week)");
    expect(sql).toContain("ON crm.shop_reviews (shop_id, user_id)");
    expect(sql).toContain("ON crm.queue_completions (user_id, item_key, completed_on)");
  });

  it("adds no send machinery anywhere in the bundle", () => {
    const ddl = sql.toLowerCase();
    for (const banned of ["sent_at", "send_at", "recipient", "delivered_at", "sequence"]) {
      expect(ddl, `P2 migration must not mention ${banned}`).not.toContain(banned);
    }
  });
});
