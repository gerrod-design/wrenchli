import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Contract test on the Garage share-link migration itself. The public read
// path is an edge function with the service role; the migration must never
// open the Garage tables to anonymous callers, must store only token hashes,
// and must give owners (and only owners) read access to selection rows and
// access logs for their own shares.

const sql = readFileSync(
  resolve(
    __dirname,
    "../../../supabase/migrations/20261211140000_garage_share_links.sql",
  ),
  "utf8",
);

describe("garage share links migration contract", () => {
  it("adds a token hash column and the purchase-price switch", () => {
    expect(sql).toContain("add column if not exists token_hash text");
    expect(sql).toContain(
      "add column if not exists include_purchase_price boolean not null default false",
    );
  });

  it("indexes the token hash uniquely, only where present", () => {
    expect(sql).toContain("create unique index if not exists idx_vehicle_share_permissions_token_hash");
    expect(sql).toContain("where token_hash is not null");
  });

  it("creates the included-records and access-log tables with RLS on", () => {
    expect(sql).toContain("create table if not exists public.vehicle_share_included_records");
    expect(sql).toContain("create table if not exists public.vehicle_share_access_log");
    expect(sql).toContain(
      "alter table public.vehicle_share_included_records enable row level security",
    );
    expect(sql).toContain(
      "alter table public.vehicle_share_access_log enable row level security",
    );
  });

  it("scopes owner policies to the share owner", () => {
    expect(sql).toContain("p.owner_user_id = auth.uid()");
  });

  it("grants nothing to anon and adds no anon policies", () => {
    expect(sql).not.toMatch(/TO anon/);
    expect(sql).not.toMatch(/create policy[^;]*anon/i);
  });

  it("never stores or references a raw token column", () => {
    expect(sql).not.toMatch(/\btoken text/);
    expect(sql).not.toContain("share_token");
  });
});
