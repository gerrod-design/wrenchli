/**
 * Tests for the Mobility Brief 4 migration (owner-arranged tow
 * via existing roadside coverage, 2026-11-28).
 *
 * Contract under test:
 *  - user_vehicles gains has_roadside_coverage (boolean, default
 *    false), roadside_provider (checked enum), and
 *    roadside_provider_name. The schema has NO column that could
 *    hold a membership, policy, or account identifier (the
 *    brief's hard rule, enforced at the schema level).
 *  - referral_packages gains transport_mode ('shop_arranged'
 *    default, or 'owner_arranged'); shop_referrals'
 *    transport_status check gains 'owner_booked'.
 *  - The token view serves the mode and the owner's roadside
 *    coverage AS RECORDED (VIN-matched vehicle only; an unmatched
 *    package serves no coverage rather than another car's).
 *  - The shop's transport RPC refuses owner-arranged packages
 *    (no double dispatch); the owner advances the owner branch
 *    (owner_booked, then picked_up) through the owner RPC, in
 *    order, owner only.
 *  - The unable fallback switch flips the mode, reopens the
 *    thread at 'requested', and clears the shop's stated charge.
 *  - An owner-arranged outcome records no shop transport cost
 *    and closes the thread as delivered; plain flows unchanged.
 *
 * The scenarios run against the real migrations (Phase 1, Brief
 * 3, Brief 2 + checklist v3, then Brief 4) replayed on PGlite
 * (real PostgreSQL) with the platform stubs in
 * src/test/referral-migration-stubs.sql. They execute in a Node
 * child process (src/test/roadside-migration-worker.mjs) because
 * this repo's Vitest environment is jsdom while PGlite needs a
 * Node filesystem; each `it` below asserts one scenario's
 * recorded outcome.
 */
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);

interface ScenarioResult {
  id: string;
  name: string;
  pass: boolean;
  detail: string;
}

const results = new Map<string, ScenarioResult>();

beforeAll(async () => {
  // Vitest serves test modules over http URLs, so import.meta.url cannot be
  // resolved to a filesystem path here; tests run from the repo root.
  const workerPath = resolve(
    process.cwd(),
    "src/test/roadside-migration-worker.mjs",
  );
  const { stdout } = await execFileAsync("node", [workerPath], {
    timeout: 180_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as ScenarioResult[];
  for (const result of parsed) results.set(result.id, result);
}, 200_000);

function scenario(id: string): ScenarioResult {
  const result = results.get(id);
  if (!result) throw new Error(`worker did not report scenario "${id}"`);
  return result;
}

describe("Mobility Brief 4 — roadside coverage migration", () => {
  it("adds the roadside columns with the brief's types, defaults, and checks, and no identifier column", () => {
    const result = scenario("columns");
    expect(result.pass, result.detail).toBe(true);
  });

  it("serves the mode and the VIN-matched coverage as recorded in the token view", () => {
    const result = scenario("token-view-mode");
    expect(result.pass, result.detail).toBe(true);
  });

  it("refuses shop transport updates on an owner-arranged package", () => {
    const result = scenario("shop-rpc-refuses-owner-arranged");
    expect(result.pass, result.detail).toBe(true);
  });

  it("lets the owner advance the owner-arranged thread in order, and only the owner", () => {
    const result = scenario("owner-advances-thread");
    expect(result.pass, result.detail).toBe(true);
  });

  it("switches a failed shop-arranged request to owner-arranged in one call", () => {
    const result = scenario("switch-on-unable");
    expect(result.pass, result.detail).toBe(true);
  });

  it("records no shop transport cost on an owner-arranged outcome and closes the thread as delivered", () => {
    const result = scenario("outcome-closes-owner-thread");
    expect(result.pass, result.detail).toBe(true);
  });

  it("leaves the plain Phase 1 flow unchanged", () => {
    const result = scenario("phase1-regression");
    expect(result.pass, result.detail).toBe(true);
  });
});
