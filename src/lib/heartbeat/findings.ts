/**
 * Heartbeat findings (Brief 7, 2026-11-27; challenge-pass addendum
 * 2026-11-28).
 *
 * Every heartbeat check (processor proof, link sweep, staleness
 * flags) reports problems as Finding records. A finding is a plain
 * JSON-serializable record so the standing agent briefing can read
 * findings directly; there is deliberately no admin UI in V1
 * (Gerrod's Decision 3 at build approval: flags surface in the
 * standing briefing).
 *
 * Severity tiers (challenge-pass addendum): a dead cron job is not
 * a link-marker miss. Severities, highest first:
 *  - critical: a time-based processor is missing, inactive, or has
 *    not succeeded well past its interval; the system is silently
 *    not running.
 *  - high: a user-facing planner link no longer lands on a planner,
 *    or a repair has crossed the day-14 unconfirmed line.
 *  - medium: a stale transport thread, a day-7 unreported outcome,
 *    a non-planner link failure, a failure streak on a live job.
 *  - low: a content-marker miss on a page that still resolves to
 *    the right destination, or a bot-blocked check that could not
 *    be completed from the sweep runner.
 */

export type FindingSeverity = "critical" | "high" | "medium" | "low";

export const SEVERITY_RANK: Record<FindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export type FindingSource =
  | "processor_proof"
  | "link_sweep"
  | "staleness"
  | "heartbeat_self";

export interface Finding {
  /** Stable id: source + subject, so the same problem re-detected
   *  tomorrow is the same finding, not a new one. */
  id: string;
  source: FindingSource;
  severity: FindingSeverity;
  /** Short factual title. States what was observed; no blame. */
  title: string;
  /** Factual detail: what was expected, what was seen, since when. */
  detail: string;
  /** The thing the finding is about (a cron jobname, a URL, a
   *  referral hop id), when one applies. */
  subject?: string;
  /** ISO timestamp of the check that produced this record. */
  detectedAt: string;
  status: "open";
}

export function makeFinding(
  partial: Omit<Finding, "status">,
): Finding {
  return { ...partial, status: "open" };
}

/** Briefing order: most severe first, then oldest detection first
 *  (a long-open critical outranks a fresh one of the same tier). */
export function sortFindingsForBriefing(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (bySeverity !== 0) return bySeverity;
    return a.detectedAt.localeCompare(b.detectedAt);
  });
}
