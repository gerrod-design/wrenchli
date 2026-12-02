/**
 * Ask a Tech V1 (Brief 9) -- wiring and copy-rule assertions.
 *
 * Pins:
 *  - ShopPortal mounts the settings card and the shop-side
 *    thread in the job view.
 *  - OwnerReferralStatus mounts the driver-side thread on the
 *    engaged hop (accepted or later, via ASKABLE_STATUSES).
 *  - AdminDashboard mounts the founder feedback summary.
 *  - The price-integrity notice has exactly one source
 *    (src/lib/askATech.ts) and the thread renders it from there.
 *  - No em-dash or en-dash characters appear in any new shipped
 *    file for this feature (Brief 9 copy rule).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
function read(rel: string): string {
  return readFileSync(resolve(root, rel), "utf8");
}

const NEW_FILES = [
  "src/lib/askATech.ts",
  "src/components/askatech/AskATechSettings.tsx",
  "src/components/askatech/AskATechThread.tsx",
  "src/components/askatech/AskATechAdminSummary.tsx",
  "supabase/migrations/20261127120000_ask_a_tech_v1.sql",
];

describe("Ask a Tech wiring", () => {
  it("ShopPortal mounts settings and the shop-side thread", () => {
    const src = read("src/pages/ShopPortal.tsx");
    expect(src).toContain("AskATechSettings");
    expect(src).toContain("<AskATechSettings />");
    expect(src).toContain("AskATechThread");
    expect(src).toContain('side="shop"');
  });

  it("OwnerReferralStatus mounts the driver-side thread on the engaged hop", () => {
    const src = read("src/components/OwnerReferralStatus.tsx");
    expect(src).toContain("AskATechThread");
    expect(src).toContain('side="owner"');
    expect(src).toContain("ASKABLE_STATUSES");
  });

  it("AdminDashboard mounts the founder feedback summary", () => {
    const src = read("src/pages/AdminDashboard.tsx");
    expect(src).toContain("AskATechAdminSummary");
    expect(src).toContain("<AskATechAdminSummary />");
  });

  it("the price-integrity notice is single-sourced in the lib", () => {
    const notice = "Prices discussed in this chat are conversation, not commitments.";
    const filesWithNotice = NEW_FILES.filter((f) => read(f).includes(notice));
    expect(filesWithNotice).toEqual(["src/lib/askATech.ts"]);
    const thread = read("src/components/askatech/AskATechThread.tsx");
    expect(thread).toContain("PRICE_INTEGRITY_NOTICE");
    expect(thread).toContain('data-testid="price-integrity-notice"');
  });

  it("no em-dash or en-dash characters in the new shipped files", () => {
    for (const f of NEW_FILES) {
      const content = read(f);
      expect(content, f).not.toContain("—");
      expect(content, f).not.toContain("–");
    }
  });

  it("the migration creates the settings, messages, and events tables with RLS", () => {
    const sql = read("supabase/migrations/20261127120000_ask_a_tech_v1.sql");
    for (const table of [
      "shop_ask_a_tech_settings",
      "ask_a_tech_messages",
      "ask_a_tech_events",
    ]) {
      expect(sql).toContain(`public.${table}`);
      expect(sql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    }
    for (const fn of [
      "get_ask_a_tech_settings",
      "update_ask_a_tech_settings",
      "get_ask_a_tech_thread",
      "post_ask_a_tech_message",
      "rate_ask_a_tech_helpfulness",
      "get_ask_a_tech_admin_summary",
    ]) {
      expect(sql).toContain(`public.${fn}`);
    }
  });
});
