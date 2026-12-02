/**
 * Tests for the Brief 7 processor proof (Part A).
 *
 * Two layers:
 *  - Pure evaluator tests over fixture rows shaped like
 *    cron.job / cron.job_run_details aggregates.
 *  - A PGlite worker (src/test/brief7-processor-proof-worker.mjs)
 *    that runs the real PROCESSOR_PROOF_SQL against stub pg_cron
 *    catalog tables with fixture runs, in a Node child process
 *    (this repo's Vitest environment is jsdom; PGlite needs a Node
 *    filesystem). Nothing here touches production.
 */
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import {
  evaluateProcessorProof,
  WATCHED_JOBS,
  type CronJobProofRow,
} from "@/lib/heartbeat/processorProof";
import { sortFindingsForBriefing } from "@/lib/heartbeat/findings";

const execFileAsync = promisify(execFile);
const NOW = new Date("2026-11-28T12:00:00.000Z");

function row(partial: Partial<CronJobProofRow>): CronJobProofRow {
  return {
    jobname: "referral-escalations-15min",
    active: true,
    schedule: "*/15 * * * *",
    last_success_at: "2026-11-28T11:55:00.000Z",
    last_run_at: "2026-11-28T11:55:00.000Z",
    last_run_status: "succeeded",
    recent_runs: 100,
    recent_failures: 0,
    consecutive_failures: 0,
    ...partial,
  };
}

function healthyRows(): CronJobProofRow[] {
  return [
    row({}),
    row({
      jobname: "heartbeat-processor-proof-daily",
      schedule: "0 6 * * *",
      last_success_at: "2026-11-28T06:00:00.000Z",
      last_run_at: "2026-11-28T06:00:00.000Z",
    }),
    row({
      jobname: "heartbeat-link-sweep-weekly",
      schedule: "0 7 * * 1",
      last_success_at: "2026-11-24T07:00:00.000Z",
      last_run_at: "2026-11-24T07:00:00.000Z",
    }),
  ];
}

describe("processor proof evaluator", () => {
  it("passes when every required job is active and succeeding on schedule", () => {
    const out = evaluateProcessorProof(healthyRows(), NOW);
    expect(out.findings).toEqual([]);
    expect(out.healthy).toContain("referral-escalations-15min");
    expect(out.absentOptional).toContain("notification-send-worker");
  });

  it("flags a missing required job as critical", () => {
    const rows = healthyRows().filter(
      (r) => r.jobname !== "referral-escalations-15min",
    );
    const out = evaluateProcessorProof(rows, NOW);
    const f = out.findings.find((x) => x.subject === "referral-escalations-15min");
    expect(f?.severity).toBe("critical");
    expect(f?.id).toContain(":missing");
  });

  it("flags an inactive job as critical", () => {
    const rows = healthyRows();
    rows[0] = row({ active: false });
    const out = evaluateProcessorProof(rows, NOW);
    expect(
      out.findings.some(
        (x) => x.subject === "referral-escalations-15min" && x.id.includes(":inactive"),
      ),
    ).toBe(true);
  });

  it("flags a job whose last success is beyond grace as critical (monitor-the-monitors covers the sweep)", () => {
    const rows = healthyRows();
    rows[2] = row({
      jobname: "heartbeat-link-sweep-weekly",
      last_success_at: "2026-11-01T07:00:00.000Z",
      last_run_at: "2026-11-01T07:00:00.000Z",
    });
    const out = evaluateProcessorProof(rows, NOW);
    const f = out.findings.find((x) => x.subject === "heartbeat-link-sweep-weekly");
    expect(f?.severity).toBe("critical");
    expect(f?.source).toBe("heartbeat_self");
  });

  it("flags a failure streak as medium while the job still succeeds inside grace", () => {
    const rows = healthyRows();
    rows[0] = row({ consecutive_failures: 4, recent_failures: 9 });
    const out = evaluateProcessorProof(rows, NOW);
    const f = out.findings.find((x) => x.subject === "referral-escalations-15min");
    expect(f?.severity).toBe("medium");
    expect(f?.id).toContain(":failure_streak");
  });

  it("watches the escalation job and both heartbeat jobs", () => {
    const names = WATCHED_JOBS.filter((j) => j.required).map((j) => j.jobname);
    expect(names).toEqual([
      "referral-escalations-15min",
      "heartbeat-processor-proof-daily",
      "heartbeat-link-sweep-weekly",
    ]);
  });
});

describe("findings severity ordering", () => {
  it("sorts critical before high before medium before low for the briefing", () => {
    const mk = (severity: "critical" | "high" | "medium" | "low", at: string) => ({
      id: severity,
      source: "processor_proof" as const,
      severity,
      title: severity,
      detail: severity,
      detectedAt: at,
      status: "open" as const,
    });
    const sorted = sortFindingsForBriefing([
      mk("low", "2026-11-28T00:00:00.000Z"),
      mk("medium", "2026-11-28T00:00:00.000Z"),
      mk("critical", "2026-11-28T01:00:00.000Z"),
      mk("high", "2026-11-28T00:00:00.000Z"),
    ]);
    expect(sorted.map((f) => f.severity)).toEqual([
      "critical",
      "high",
      "medium",
      "low",
    ]);
  });
});

interface WorkerResult {
  id: string;
  name: string;
  pass: boolean;
  detail: string;
}

describe("processor proof SQL against PGlite fixtures", () => {
  let results: WorkerResult[] = [];
  beforeAll(async () => {
    const workerPath = resolve(
      __dirname,
      "../../test/brief7-processor-proof-worker.mjs",
    );
    const { stdout } = await execFileAsync("node", [workerPath], {
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
    });
    results = JSON.parse(stdout.trim().split("\n").pop() as string);
  }, 180000);

  it("runs every worker scenario", () => {
    expect(results.length).toBeGreaterThanOrEqual(4);
  });

  it("healthy jobs pass and a missing sweep job is critical", () => {
    const r = results.find((x) => x.id === "healthy_plus_missing_sweep");
    expect(r?.pass, r?.detail).toBe(true);
  });

  it("absent optional worker is noted, not a finding", () => {
    const r = results.find((x) => x.id === "optional_absent_not_a_finding");
    expect(r?.pass, r?.detail).toBe(true);
  });

  it("stale escalation job is critical", () => {
    const r = results.find((x) => x.id === "stale_escalation_is_critical");
    expect(r?.pass, r?.detail).toBe(true);
  });

  it("heartbeat self failure streak is medium", () => {
    const r = results.find((x) => x.id === "self_failure_streak_is_medium");
    expect(r?.pass, r?.detail).toBe(true);
  });
});
