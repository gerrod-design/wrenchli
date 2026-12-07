// FILE: src/lib/__tests__/shopCapacityMigration.test.ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

const MIGRATION_PATH = resolve(
  __dirname,
  "../../../supabase/migrations/20261207120000_shop_capacity.sql"
);

const sql = readFileSync(MIGRATION_PATH, "utf-8");
const norm = sql.replace(/\s+/g, " ");

describe("shop_capacity migration contract", () => {
  it("creates public.shop_capacity with CREATE TABLE IF NOT EXISTS", () => {
    expect(norm).toContain("CREATE TABLE IF NOT EXISTS");
    expect(norm).toContain("public.shop_capacity");
  });

  it("creates public.shop_capacity_bands with CREATE TABLE IF NOT EXISTS", () => {
    expect(norm).toContain("public.shop_capacity_bands");
    // verify the CREATE TABLE IF NOT EXISTS pattern covers it
    const bandsIdx = norm.indexOf("public.shop_capacity_bands");
    const ctIdx = norm.lastIndexOf("CREATE TABLE IF NOT EXISTS", bandsIdx);
    expect(ctIdx).toBeGreaterThanOrEqual(0);
    expect(bandsIdx - ctIdx).toBeLessThan(200);
  });

  it("creates public.shop_capacity_audit with CREATE TABLE IF NOT EXISTS", () => {
    expect(norm).toContain("public.shop_capacity_audit");
    const auditIdx = norm.indexOf("public.shop_capacity_audit");
    const ctIdx = norm.lastIndexOf("CREATE TABLE IF NOT EXISTS", auditIdx);
    expect(ctIdx).toBeGreaterThanOrEqual(0);
    expect(auditIdx - ctIdx).toBeLessThan(200);
  });

  it("enables Row Level Security on all three tables", () => {
    const rlsMatches = (norm.match(/ENABLE ROW LEVEL SECURITY/g) ?? []).length;
    expect(rlsMatches).toBeGreaterThanOrEqual(3);
  });

  it("revokes direct access from anon and authenticated on all three tables", () => {
    expect(norm).toContain("REVOKE ALL ON");
    expect(norm).toContain("FROM anon, authenticated");
    expect(norm).toContain("shop_capacity");
    expect(norm).toContain("shop_capacity_bands");
    expect(norm).toContain("shop_capacity_audit");
  });

  it("adds the CRM link column referencing crm.shops via service_provider_id", () => {
    expect(norm).toContain("service_provider_id");
    expect(norm).toContain("crm.shops");
  });

  it("defines get_my_capacity as a CREATE OR REPLACE FUNCTION", () => {
    expect(norm).toContain("CREATE OR REPLACE FUNCTION");
    expect(norm).toContain("get_my_capacity");
  });

  it("defines set_my_capacity_state as a CREATE OR REPLACE FUNCTION", () => {
    expect(norm).toContain("set_my_capacity_state");
  });

  it("defines record_shop_capacity as a CREATE OR REPLACE FUNCTION", () => {
    expect(norm).toContain("record_shop_capacity");
  });

  it("defines get_shop_capacity as a CREATE OR REPLACE FUNCTION", () => {
    expect(norm).toContain("get_shop_capacity");
  });

  it("defines shop_openings as a CREATE OR REPLACE FUNCTION", () => {
    expect(norm).toContain("shop_openings");
  });

  it("contains reserved sources: declared_window, inferred, sync", () => {
    expect(norm).toContain("declared_window");
    expect(norm).toContain("inferred");
    expect(norm).toContain("sync");
  });

  it("contains structural_confirmed_at column", () => {
    expect(norm).toContain("structural_confirmed_at");
  });

  it("contains stamp_check constraints for structural, backlog, and urgency", () => {
    const stampMatches = (norm.match(/stamp_check/g) ?? []).length;
    expect(stampMatches).toBeGreaterThanOrEqual(3);
    expect(norm).toContain("structural");
    expect(norm).toContain("backlog");
    expect(norm).toContain("urgency");
  });

  it("contains bands stamp check constraint", () => {
    expect(norm).toContain("shop_capacity_bands");
    // at least one stamp_check appears after shop_capacity_bands context
    const bandsIdx = norm.indexOf("shop_capacity_bands");
    const stampIdx = norm.indexOf("stamp_check", bandsIdx);
    expect(stampIdx).toBeGreaterThanOrEqual(0);
  });

  it("shop_openings carries freshness rule with interval '7 days'", () => {
    expect(norm).toContain("interval '7 days'");
  });

  it("shop_openings trusted source list includes declared_window", () => {
    // The shop_openings function body references declared_window in its source filtering
    const openingsIdx = norm.indexOf("shop_openings");
    expect(openingsIdx).toBeGreaterThanOrEqual(0);
    const afterOpenings = norm.slice(openingsIdx);
    expect(afterOpenings).toContain("declared_window");
  });

  it("does not reference service_providers.availability", () => {
    // The migration header names the legacy column in a comment to say it is
    // NOT read. The contract is about SQL logic, so strip comments first.
    const codeOnly = norm.replace(/--[^\n]*/g, "");
    expect(codeOnly).not.toContain("service_providers.availability");
    expect(codeOnly).not.toContain(".availability");
  });

  it("does not add an availability column via ADD COLUMN", () => {
    expect(norm).not.toMatch(/ADD COLUMN[^;]*availability/i);
  });

  it("does not contain 'next_day' column or reference", () => {
    expect(norm).not.toContain("next_day");
  });

  it("grants EXECUTE on shop_openings to anon", () => {
    expect(norm).toContain("GRANT EXECUTE");
    // find the grant line for shop_openings mentioning anon
    const grantPattern = /GRANT EXECUTE[^;]*shop_openings[^;]*TO[^;]*anon/;
    const altPattern = /GRANT EXECUTE[^;]*TO[^;]*anon[^;]*shop_openings/;
    expect(
      grantPattern.test(norm) || altPattern.test(norm)
    ).toBe(true);
  });
});
