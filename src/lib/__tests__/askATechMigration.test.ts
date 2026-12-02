/**
 * Behavioral tests for the Ask a Tech V1 migration (Brief 9).
 *
 * Contract under test (all executed against the real migration
 * replayed on PGlite, real PostgreSQL, via
 * src/test/askatech-migration-worker.mjs):
 *  - Shop settings default to off; enabling requires at least
 *    one named responder; the reply-window text round-trips
 *    verbatim and half-filled responders are dropped.
 *  - The driver can ask only after the shop has accepted, and
 *    asking logs a question_asked feedback event.
 *  - A user who is neither the owner nor the shop is locked out.
 *  - A shop reply must use a configured responder; the first
 *    reply logs exactly one first_reply event with a measured
 *    time in minutes.
 *  - Helpfulness requires a shop reply first, is logged once,
 *    and a re-rating replaces the earlier rating.
 *  - The founder summary is admin-only and aggregates the
 *    pilot evidence per shop.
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
  const workerPath = resolve(
    process.cwd(),
    "src/test/askatech-migration-worker.mjs",
  );
  const { stdout } = await execFileAsync("node", [workerPath], {
    timeout: 180_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as ScenarioResult[];
  for (const r of parsed) results.set(r.id, r);
}, 200_000);

function scenario(id: string) {
  const r = results.get(id);
  expect(r, `worker did not report scenario ${id}`).toBeDefined();
  return r!;
}

describe("Ask a Tech V1 migration (PGlite)", () => {
  it("settings default to off with no responders", () => {
    const r = scenario("settings-default-off");
    expect(r.pass, r.detail).toBe(true);
  });

  it("enabling requires a named responder", () => {
    const r = scenario("enable-requires-responder");
    expect(r.pass, r.detail).toBe(true);
  });

  it("settings save round-trips, window text verbatim", () => {
    const r = scenario("settings-save-roundtrip");
    expect(r.pass, r.detail).toBe(true);
  });

  it("the driver cannot ask before the shop accepts", () => {
    const r = scenario("ask-before-acceptance-refused");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a question after acceptance is stored and logged", () => {
    const r = scenario("question-asked-logged");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a stranger can neither read nor post on the thread", () => {
    const r = scenario("stranger-locked-out");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a shop reply requires a configured responder", () => {
    const r = scenario("reply-requires-configured-responder");
    expect(r.pass, r.detail).toBe(true);
  });

  it("the first reply logs one first_reply event with minutes", () => {
    const r = scenario("first-reply-logged-once");
    expect(r.pass, r.detail).toBe(true);
  });

  it("helpfulness requires a shop reply first", () => {
    const r = scenario("rating-requires-reply");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a helpfulness re-rating replaces the earlier rating", () => {
    const r = scenario("rating-replaces");
    expect(r.pass, r.detail).toBe(true);
  });

  it("the founder summary refuses a non-admin", () => {
    const r = scenario("admin-summary-gated");
    expect(r.pass, r.detail).toBe(true);
  });

  it("the founder summary aggregates pilot evidence per shop", () => {
    const r = scenario("admin-summary-aggregates");
    expect(r.pass, r.detail).toBe(true);
  });
});
