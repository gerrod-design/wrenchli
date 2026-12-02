/**
 * Processor proof (Brief 7, Part A).
 *
 * A daily check that the time-based processors the referral system
 * depends on actually exist, are active, and are succeeding on
 * schedule. It reads cron.job and cron.job_run_details in whichever
 * database it is configured for. It is NEVER pointed at production
 * from a build or a test: production runs are a ship-gate item,
 * executed and read back at ship time.
 *
 * Monitor-the-monitors (challenge-pass addendum): the watched set
 * includes the heartbeat jobs themselves, the daily processor proof
 * and the weekly link sweep, so a silently dead checker is itself a
 * finding. The proof's own entry is checked for schedule presence
 * and for a last success within its grace window (its previous
 * daily run); a fully independent watcher is out of scope for V1.
 *
 * The evaluation below is a pure function over rows shaped like the
 * query result, so it is testable against fixtures and against a
 * local Postgres (PGlite) without any production access.
 */
import { makeFinding, type Finding } from "./findings.ts";

export interface WatchedJob {
  jobname: string;
  /** Expected maximum minutes between successful runs. */
  expectedIntervalMinutes: number;
  /** Grace multiplier on the interval before a missing success is
   *  a finding. 2 means two full intervals may pass (one missed or
   *  delayed run is tolerated, a pattern is not). */
  graceMultiplier: number;
  /** A missing required job is a critical finding. A non-required
   *  job that is absent is noted in the summary only. */
  required: boolean;
  /** True for the heartbeat jobs themselves. */
  heartbeat?: boolean;
  description: string;
}

export const WATCHED_JOBS: WatchedJob[] = [
  {
    jobname: "referral-escalations-15min",
    expectedIntervalMinutes: 15,
    graceMultiplier: 4,
    required: true,
    description:
      "Referral escalation processor: expiry, escalation, founder flags, and the 14-day unconfirmed counting all advance only when this runs.",
  },
  {
    // Brief 6 (notification layer) is not shipped yet; its send
    // worker joins the required set when Brief 6 names the job at
    // its ship. Until then its absence is expected, not a finding.
    jobname: "notification-send-worker",
    expectedIntervalMinutes: 5,
    graceMultiplier: 4,
    required: false,
    description:
      "Brief 6 notification send worker (joins the required set when Brief 6 ships).",
  },
  {
    jobname: "heartbeat-processor-proof-daily",
    expectedIntervalMinutes: 24 * 60,
    graceMultiplier: 2,
    required: true,
    heartbeat: true,
    description:
      "This check itself, on its daily schedule (monitor-the-monitors).",
  },
  {
    jobname: "heartbeat-link-sweep-weekly",
    expectedIntervalMinutes: 7 * 24 * 60,
    graceMultiplier: 2,
    required: true,
    heartbeat: true,
    description: "The weekly link sweep, on its schedule (monitor-the-monitors).",
  },
];

/**
 * The one query the proof runs, against the database it is
 * configured for. Aggregates cron.job with the last 14 days of
 * cron.job_run_details. Parameter $1 is the array of watched
 * jobnames. Returns one row per watched job that exists, shaped
 * like CronJobProofRow (jobs that do not exist return no row, which
 * the evaluator treats as missing).
 */
export const PROCESSOR_PROOF_SQL = `
SELECT
  j.jobname AS jobname,
  j.active AS active,
  j.schedule AS schedule,
  max(d.end_time) FILTER (WHERE d.status = 'succeeded') AS last_success_at,
  max(d.end_time) AS last_run_at,
  (SELECT d2.status FROM cron.job_run_details d2
     WHERE d2.jobid = j.jobid
     ORDER BY d2.end_time DESC NULLS LAST
     LIMIT 1) AS last_run_status,
  count(*) FILTER (
    WHERE d.start_time > now() - interval '14 days') AS recent_runs,
  count(*) FILTER (
    WHERE d.start_time > now() - interval '14 days'
      AND d.status <> 'succeeded') AS recent_failures,
  (SELECT count(*) FROM (
     SELECT d3.status,
            row_number() OVER (ORDER BY d3.end_time DESC NULLS LAST) AS rn
       FROM cron.job_run_details d3
      WHERE d3.jobid = j.jobid
   ) latest
   WHERE latest.rn <= coalesce(
     (SELECT min(rn) FROM (
        SELECT row_number() OVER (ORDER BY d4.end_time DESC NULLS LAST) AS rn,
               d4.status AS st
          FROM cron.job_run_details d4
         WHERE d4.jobid = j.jobid) s
      WHERE s.st = 'succeeded'), 1000000)
     AND latest.status <> 'succeeded') AS consecutive_failures
FROM cron.job j
LEFT JOIN cron.job_run_details d ON d.jobid = j.jobid
WHERE j.jobname = ANY($1::text[])
GROUP BY j.jobid, j.jobname, j.active, j.schedule
`;

export interface CronJobProofRow {
  jobname: string;
  active: boolean;
  schedule: string | null;
  last_success_at: string | null;
  last_run_at: string | null;
  last_run_status: string | null;
  recent_runs: number;
  recent_failures: number;
  consecutive_failures: number;
}

export interface ProcessorProofResult {
  findings: Finding[];
  /** Watched jobnames that are not required and absent: expected
   *  absences, reported for completeness, never findings. */
  absentOptional: string[];
  /** Jobs checked and healthy. */
  healthy: string[];
}

const FAILURE_STREAK_THRESHOLD = 3;

export function evaluateProcessorProof(
  rows: CronJobProofRow[],
  now: Date,
  watched: WatchedJob[] = WATCHED_JOBS,
): ProcessorProofResult {
  const findings: Finding[] = [];
  const absentOptional: string[] = [];
  const healthy: string[] = [];
  const detectedAt = now.toISOString();
  const byName = new Map(rows.map((r) => [r.jobname, r]));

  for (const spec of watched) {
    const source = spec.heartbeat ? "heartbeat_self" : "processor_proof";
    const row = byName.get(spec.jobname);
    if (!row) {
      if (spec.required) {
        findings.push(
          makeFinding({
            id: `processor_proof:${spec.jobname}:missing`,
            source,
            severity: "critical",
            title: `Processor job ${spec.jobname} is missing`,
            detail: `${spec.description} The job does not exist in cron.job, so nothing is running it.`,
            subject: spec.jobname,
            detectedAt,
          }),
        );
      } else {
        absentOptional.push(spec.jobname);
      }
      continue;
    }
    if (!row.active) {
      findings.push(
        makeFinding({
          id: `processor_proof:${spec.jobname}:inactive`,
          source,
          severity: "critical",
          title: `Processor job ${spec.jobname} is not active`,
          detail: `${spec.description} The job exists in cron.job but is marked inactive, so it is not running.`,
          subject: spec.jobname,
          detectedAt,
        }),
      );
      continue;
    }
    const graceMinutes = spec.expectedIntervalMinutes * spec.graceMultiplier;
    const lastSuccess = row.last_success_at ? new Date(row.last_success_at) : null;
    const minutesSinceSuccess = lastSuccess
      ? (now.getTime() - lastSuccess.getTime()) / 60000
      : null;
    if (minutesSinceSuccess === null || minutesSinceSuccess > graceMinutes) {
      findings.push(
        makeFinding({
          id: `processor_proof:${spec.jobname}:no_recent_success`,
          source,
          severity: "critical",
          title: `Processor job ${spec.jobname} has no recent successful run`,
          detail:
            `${spec.description} Expected a successful run at least every ` +
            `${spec.expectedIntervalMinutes} minutes (grace ${graceMinutes} minutes). ` +
            (lastSuccess
              ? `Last success was ${Math.round(minutesSinceSuccess as number)} minutes ago.`
              : `No successful run is on record.`),
          subject: spec.jobname,
          detectedAt,
        }),
      );
      continue;
    }
    if (row.consecutive_failures >= FAILURE_STREAK_THRESHOLD) {
      findings.push(
        makeFinding({
          id: `processor_proof:${spec.jobname}:failure_streak`,
          source,
          severity: "medium",
          title: `Processor job ${spec.jobname} has failed ${row.consecutive_failures} runs in a row`,
          detail:
            `${spec.description} The job is still succeeding within its grace window, ` +
            `but the last ${row.consecutive_failures} runs failed. ` +
            `${row.recent_failures} of the last ${row.recent_runs} runs (14 days) failed.`,
          subject: spec.jobname,
          detectedAt,
        }),
      );
      continue;
    }
    healthy.push(spec.jobname);
  }

  return { findings, absentOptional, healthy };
}
