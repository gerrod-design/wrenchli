#!/usr/bin/env node
/**
 * Weekly link sweep runner (Brief 7, Part B).
 *
 * Fetches every target in the sweep config (targets and rubric:
 * src/lib/heartbeat/linkSweepConfig.ts), following redirects, and
 * evaluates each result with src/lib/heartbeat/linkSweep.ts.
 * Prints a JSON report and optionally writes it to a file.
 * Exit code 1 when any target fails. The sweep is read-only and
 * never auto-fixes anything.
 *
 * Usage: node scripts/link-sweep.mjs [report-out.json]
 */
import { writeFileSync } from "node:fs";
import { LINK_SWEEP_TARGETS } from "../src/lib/heartbeat/linkSweepConfig.ts";
import { evaluateSweepResult } from "../src/lib/heartbeat/linkSweep.ts";
import { sortFindingsForBriefing } from "../src/lib/heartbeat/findings.ts";

const outPath = process.argv[2];
const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 WrenchliLinkSweep/1.0";

async function fetchTarget(target) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(target.url, {
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" },
    });
    const body = await res.text();
    return {
      status: res.status,
      finalUrl: res.url,
      bodyText: body.slice(0, 500000),
    };
  } catch (err) {
    return { status: null, finalUrl: null, bodyText: "", error: String(err?.message ?? err) };
  } finally {
    clearTimeout(timer);
  }
}

const now = new Date();
const results = [];
for (const target of LINK_SWEEP_TARGETS) {
  const fetched = await fetchTarget(target);
  const evaluated = evaluateSweepResult(target, fetched, now);
  results.push({
    id: target.id,
    surface: target.surface,
    label: target.label,
    url: target.url,
    outcome: evaluated.outcome,
    status: evaluated.status,
    finalUrl: evaluated.finalUrl,
    finding: evaluated.finding,
  });
  console.error(
    `${evaluated.outcome.toUpperCase().padEnd(12)} ${target.id} -> ${evaluated.finalUrl ?? "(no response)"}`,
  );
}

const findings = sortFindingsForBriefing(
  results.map((r) => r.finding).filter((f) => f !== null),
);
const report = {
  sweptAt: now.toISOString(),
  totals: {
    targets: results.length,
    pass: results.filter((r) => r.outcome === "pass").length,
    fail: results.filter((r) => r.outcome === "fail").length,
    inconclusive: results.filter((r) => r.outcome === "inconclusive").length,
  },
  results,
  findings,
};
const text = JSON.stringify(report, null, 2);
if (outPath) writeFileSync(outPath, text + "\n");
console.log(text);
process.exit(report.totals.fail > 0 ? 1 : 0);
