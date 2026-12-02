/**
 * Worker for processorProof.test.ts (Brief 7, Part A).
 *
 * Boots PGlite (real PostgreSQL), creates stub cron.job and
 * cron.job_run_details tables (the pg_cron catalog shape the proof
 * query reads), inserts fixture runs, then runs the REAL
 * PROCESSOR_PROOF_SQL from src/lib/heartbeat/processorProof.ts and
 * the real evaluator over the returned rows. Prints a JSON array of
 * scenario results: [{ id, name, pass, detail }].
 *
 * This never touches production: the database is an in-process
 * PGlite instance with fixture data only.
 */
import { PGlite } from "@electric-sql/pglite";
import {
  PROCESSOR_PROOF_SQL,
  evaluateProcessorProof,
  WATCHED_JOBS,
} from "../lib/heartbeat/processorProof.ts";

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: Boolean(pass), detail: String(detail) });
}

async function bootDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE SCHEMA cron;
    CREATE TABLE cron.job (
      jobid bigint PRIMARY KEY,
      jobname text,
      active boolean NOT NULL DEFAULT true,
      schedule text
    );
    CREATE TABLE cron.job_run_details (
      jobid bigint,
      status text,
      start_time timestamptz,
      end_time timestamptz
    );
  `);
  return db;
}

async function runQuery(db) {
  const names = WATCHED_JOBS.map((j) => j.jobname);
  try {
    const res = await db.query(PROCESSOR_PROOF_SQL, [names]);
    return res.rows;
  } catch {
    // PGlite array-parameter fallback: same query body, jobnames
    // inlined as an ARRAY literal built from the watched list.
    const literal =
      "ARRAY[" + names.map((n) => `'${n.replace(/'/g, "''")}'`).join(",") + "]";
    const res = await db.query(PROCESSOR_PROOF_SQL.replace("$1::text[]", literal + "::text[]"));
    return res.rows;
  }
}

async function addRun(db, jobid, minutesAgo, status) {
  await db.query(
    `INSERT INTO cron.job_run_details (jobid, status, start_time, end_time)
     VALUES ($1, $2, now() - ($3 || ' minutes')::interval, now() - ($3 || ' minutes')::interval)`,
    [jobid, status, String(minutesAgo)],
  );
}

// Scenario 1: escalation healthy, heartbeat self healthy within
// grace, link sweep job missing (critical), optional Brief 6
// worker absent (noted, not a finding).
{
  const db = await bootDb();
  await db.query(`INSERT INTO cron.job (jobid, jobname, active, schedule) VALUES
    (1, 'referral-escalations-15min', true, '*/15 * * * *'),
    (2, 'heartbeat-processor-proof-daily', true, '0 6 * * *')`);
  await addRun(db, 1, 5, "succeeded");
  await addRun(db, 1, 20, "succeeded");
  await addRun(db, 2, 60 * 25, "succeeded"); // 25h ago, grace is 48h
  const rows = await runQuery(db);
  const out = evaluateProcessorProof(rows, new Date());
  const sweep = out.findings.find((f) => f.subject === "heartbeat-link-sweep-weekly");
  record(
    "healthy_plus_missing_sweep",
    "Healthy jobs pass; a missing heartbeat job is a critical finding",
    out.healthy.includes("referral-escalations-15min") &&
      out.healthy.includes("heartbeat-processor-proof-daily") &&
      sweep?.severity === "critical" &&
      sweep?.source === "heartbeat_self",
    JSON.stringify(out),
  );
  record(
    "optional_absent_not_a_finding",
    "Absent optional Brief 6 worker is noted, not a finding",
    out.absentOptional.includes("notification-send-worker") &&
      !out.findings.some((f) => f.subject === "notification-send-worker"),
    JSON.stringify(out.absentOptional),
  );
  await db.close();
}

// Scenario 2: escalation job stale (no success inside grace) and
// the proof's own job on a failure streak but still succeeding
// inside grace (medium).
{
  const db = await bootDb();
  await db.query(`INSERT INTO cron.job (jobid, jobname, active, schedule) VALUES
    (1, 'referral-escalations-15min', true, '*/15 * * * *'),
    (2, 'heartbeat-processor-proof-daily', true, '0 6 * * *'),
    (3, 'heartbeat-link-sweep-weekly', true, '0 7 * * 1')`);
  await addRun(db, 1, 60 * 3, "succeeded"); // 3h ago; grace is 60 min
  await addRun(db, 2, 60, "succeeded");
  await addRun(db, 2, 30, "failed");
  await addRun(db, 2, 20, "failed");
  await addRun(db, 2, 10, "failed");
  await addRun(db, 3, 60 * 24, "succeeded");
  const rows = await runQuery(db);
  const out = evaluateProcessorProof(rows, new Date());
  const esc = out.findings.find((f) => f.subject === "referral-escalations-15min");
  const self = out.findings.find((f) => f.subject === "heartbeat-processor-proof-daily");
  record(
    "stale_escalation_is_critical",
    "Escalation job with no success inside grace is critical",
    esc?.severity === "critical" && esc.id.endsWith(":no_recent_success"),
    JSON.stringify(out.findings),
  );
  record(
    "self_failure_streak_is_medium",
    "Heartbeat self job with a 3-run failure streak (but a recent success) is medium",
    self?.severity === "medium" && self.id.endsWith(":failure_streak"),
    JSON.stringify(out.findings),
  );
  await db.close();
}

console.log(JSON.stringify(results));
