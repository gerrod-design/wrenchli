/**
 * AI-traffic recorder — production-shaped round-trip gate (fix, 2026-12-01).
 *
 * Thin Vitest wrapper over src/test/ai-traffic-roundtrip-worker.mjs,
 * which runs the REAL middleware handler over REAL HTTP against a REAL
 * PostgreSQL (PGlite + the real migration), with 250ms of write latency
 * creating the response-closing race that sank the first ship. See the
 * worker's header for the full rationale and scenario list. A synchronous
 * fetch mock can never pass this gate; that is the point of it.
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

const scenarioResults = new Map<string, ScenarioResult>();

describe("ai-traffic recorder production-shaped round trip (worker)", () => {
  beforeAll(async () => {
    const worker = resolve(__dirname, "../../test/ai-traffic-roundtrip-worker.mjs");
    const { stdout } = await execFileAsync("node", [worker], { timeout: 240_000 });
    for (const line of stdout.trim().split("\n")) {
      const r = JSON.parse(line) as ScenarioResult;
      scenarioResults.set(r.id, r);
    }
  }, 300_000);

  it.each(["R1", "R2", "R3", "R4"])("scenario %s passes", (id) => {
    const r = scenarioResults.get(id);
    expect(r, `missing scenario ${id}`).toBeDefined();
    expect(r!.pass, `${id} ${r!.name}: ${r!.detail}`).toBe(true);
  });
});
