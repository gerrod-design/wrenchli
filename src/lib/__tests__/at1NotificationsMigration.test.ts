/**
 * Behavioral tests for the AT-1 Ask a Tech notification
 * migration (2026-12-07).
 *
 * Contract under test (all executed against the real
 * migrations replayed on PGlite, real PostgreSQL, via
 * src/test/at1-migration-worker.mjs):
 *  - A driver question enqueues exactly one shop email through
 *    the Brief 6 outbox, addressed to the shop contact, with
 *    the question excerpt, the shop's reply window verbatim,
 *    and the shop portal link; a repeat enqueue adds no row.
 *  - A shop reply enqueues exactly one driver email carrying
 *    the responder's name and role and never the answer body;
 *    the link is the Garage vehicle page when the referral's
 *    session resolves to a vehicle, else the referral link.
 *  - A shop with no resolvable email dead-letters the question
 *    row with the reason recorded; a suppressed shop address
 *    lands suppressed.
 *  - A question unanswered after 24 hours gets exactly one
 *    reminder and exactly one founder flag, however many times
 *    the processor runs; a question answered inside 24 hours
 *    gets neither; an answer after the reminder clears the
 *    flag in the founder summary.
 *  - The founder summary reports the unanswered count, the
 *    oldest unanswered age, and dead-lettered Ask a Tech rows
 *    per shop, and the Brief 6 failure digest covers the new
 *    event types with no schema change.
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
    "src/test/at1-migration-worker.mjs",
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

describe("AT-1 Ask a Tech notification migration (PGlite)", () => {
  it("a question enqueues one shop email with excerpt and window", () => {
    const r = scenario("question-enqueues-shop-email");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a repeat enqueue for the same question adds no row", () => {
    const r = scenario("question-enqueue-idempotent");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a reply enqueues one driver email without the answer body", () => {
    const r = scenario("reply-enqueues-owner-email");
    expect(r.pass, r.detail).toBe(true);
  });

  it("the driver email links to the Garage vehicle when resolvable", () => {
    const r = scenario("reply-owner-link-garage-vehicle");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a shop with no email dead-letters with the reason recorded", () => {
    const r = scenario("no-shop-email-dead-letters");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a suppressed shop address lands suppressed", () => {
    const r = scenario("suppressed-shop-email");
    expect(r.pass, r.detail).toBe(true);
  });

  it("an unanswered question gets one reminder and one flag", () => {
    const r = scenario("reminder-and-flag-exactly-once");
    expect(r.pass, r.detail).toBe(true);
  });

  it("the founder summary reports unanswered count, age, dead letters", () => {
    const r = scenario("admin-summary-unanswered-fields");
    expect(r.pass, r.detail).toBe(true);
  });

  it("a question answered inside 24 hours gets no reminder or flag", () => {
    const r = scenario("answered-before-24h-no-reminder");
    expect(r.pass, r.detail).toBe(true);
  });

  it("an answer after the reminder clears the flag, no second reminder", () => {
    const r = scenario("answer-after-reminder-clears");
    expect(r.pass, r.detail).toBe(true);
  });

  it("the failure digest covers the new event types", () => {
    const r = scenario("failure-digest-covers-at1");
    expect(r.pass, r.detail).toBe(true);
  });
});
