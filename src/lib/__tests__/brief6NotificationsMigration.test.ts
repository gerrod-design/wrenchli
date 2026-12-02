/**
 * Tests for the Brief 6 notifications migration (Unit A):
 * the notification outbox, suppression list, owner preferences,
 * trigger emitters, the processor's time-based emissions, and
 * Gerrod's ruled pause rule (option (a)): the 14-day undisputed
 * count pauses while a referral's confirmation-window-closing
 * email is dead-lettered, resuming on delivery or on a manual
 * pause resolution.
 *
 * The scenarios run against the real migrations (Referral
 * Phase 1, Mobility Brief 3 transport, Brief 6) replayed on
 * PGlite (real PostgreSQL) with the platform stubs in
 * src/test/referral-migration-stubs.sql. They execute in a Node
 * child process (src/test/brief6-migration-worker.mjs) because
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
    "src/test/brief6-migration-worker.mjs",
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

describe("Brief 6 notifications — outbox, emitters, pause rule", () => {
  it("S1: enqueues one shop_referral_received row with the minimal payload on hop insert", () => {
    const result = scenario("s1-received");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S2: stays idempotent per dedupe_key across processor re-runs and re-fired transitions", () => {
    const result = scenario("s2-idempotent");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S3: enqueues the owner and shop events for viewed, accepted, transport, and outcome transitions", () => {
    const result = scenario("s3-transitions");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S4: emits half-spent, expiring, and confirmation-window-closing events from the processor", () => {
    const result = scenario("s4-time-events");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S5: pauses the 14-day count while the closing email is dead-lettered", () => {
    const result = scenario("s5-pause");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S6: resumes the count after a manual pause resolution", () => {
    const result = scenario("s6-pause-human-resume");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S7: resumes the count after a requeued closing email is delivered", () => {
    const result = scenario("s7-pause-delivery-resume");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S8: suppresses enqueue for a suppressed address and restores pending after the lift", () => {
    const result = scenario("s8-suppression");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S9: emits owner_chain_exhausted exactly once when the last hop expires", () => {
    const result = scenario("s9-chain-exhausted");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S10: emits owner_dispute_window_closed once for an undisputed owner-unconfirmed completion", () => {
    const result = scenario("s10-dispute-closed");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S11: purges old delivered rows but never dead_letter rows", () => {
    const result = scenario("s11-retention");
    expect(result.pass, result.detail).toBe(true);
  });

  it("S12: dead-letters with no_recipient_email when a shop has no resolvable email", () => {
    const result = scenario("s12-no-recipient");
    expect(result.pass, result.detail).toBe(true);
  });
});
