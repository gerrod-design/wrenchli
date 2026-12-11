import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Contract test on the P2-1 migration itself. Session media columns hold
// storage paths (never signed URLs); the dossier share stores only a token
// hash; the public read path is an edge function with the service role, so
// the migration must grant nothing to anon and scope every policy to the
// share owner.

const sql = readFileSync(
  resolve(
    __dirname,
    "../../../supabase/migrations/20261211190000_shop_dossier_and_session_media.sql",
  ),
  "utf8",
);

describe("shop dossier + session media migration contract", () => {
  it("adds the media path columns to diagnostic_sessions", () => {
    expect(sql).toContain(
      "add column if not exists symptom_frame_paths text[] not null default '{}'",
    );
    expect(sql).toContain(
      "add column if not exists symptom_audio_path text",
    );
  });

  it("creates the dossier share table with a token hash, never a raw token", () => {
    expect(sql).toContain("create table if not exists public.shop_dossier_shares");
    expect(sql).toContain("token_hash text not null");
    expect(sql).not.toMatch(/\btoken text/);
    expect(sql).toContain(
      "create unique index if not exists idx_shop_dossier_shares_token_hash",
    );
  });

  it("links shares to an owner, a package, and optionally a Garage vehicle", () => {
    expect(sql).toContain("references auth.users(id) on delete cascade");
    expect(sql).toContain(
      "references public.referral_packages(id) on delete cascade",
    );
    expect(sql).toContain(
      "references public.user_vehicles(id) on delete set null",
    );
  });

  it("defaults shares to active with a 30-day expiry", () => {
    expect(sql).toContain("default 'active'");
    expect(sql).toContain("now() + interval '30 days'");
  });

  it("creates the access log with view/revoked/expired outcomes", () => {
    expect(sql).toContain("create table if not exists public.shop_dossier_access_log");
    expect(sql).toContain("('view', 'revoked', 'expired')");
  });

  it("enables RLS on both new tables and scopes policies to the owner", () => {
    expect(sql).toContain(
      "alter table public.shop_dossier_shares enable row level security",
    );
    expect(sql).toContain(
      "alter table public.shop_dossier_access_log enable row level security",
    );
    expect(sql).toContain("owner_user_id = auth.uid()");
    expect(sql).toContain("s.owner_user_id = auth.uid()");
  });

  it("grants nothing to anon and adds no anon policies", () => {
    expect(sql).not.toMatch(/TO anon/);
    expect(sql).not.toMatch(/create policy[^;]*anon/i);
  });
});
