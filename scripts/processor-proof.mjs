#!/usr/bin/env node
/**
 * Processor proof runner (Brief 7, Part A).
 *
 * Usage:
 *   1. Run PROCESSOR_PROOF_SQL (src/lib/heartbeat/processorProof.ts)
 *      against the database this check is configured for, saving
 *      the result rows as a JSON array.
 *   2. node scripts/processor-proof.mjs <rows.json> [findings-out.json]
 *
 * The runner evaluates the rows and writes the findings as
 * briefing-readable records (severity-sorted). Exit code 1 when any
 * critical or high finding exists, so a scheduler can surface it
 * the same day. The first LIVE run against production, and its read
 * back, are ship-gate items; this runner is never pointed at
 * production from a build.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { evaluateProcessorProof } from "../src/lib/heartbeat/processorProof.ts";
import { sortFindingsForBriefing } from "../src/lib/heartbeat/findings.ts";

const [rowsPath, outPath] = process.argv.slice(2);
if (!rowsPath) {
  console.error("usage: node scripts/processor-proof.mjs <rows.json> [findings-out.json]");
  process.exit(2);
}
const rows = JSON.parse(readFileSync(rowsPath, "utf8"));
const result = evaluateProcessorProof(rows, new Date());
const findings = sortFindingsForBriefing(result.findings);
const report = {
  checkedAt: new Date().toISOString(),
  healthy: result.healthy,
  absentOptional: result.absentOptional,
  findings,
};
const text = JSON.stringify(report, null, 2);
if (outPath) writeFileSync(outPath, text + "\n");
console.log(text);
process.exit(findings.some((f) => f.severity === "critical" || f.severity === "high") ? 1 : 0);
