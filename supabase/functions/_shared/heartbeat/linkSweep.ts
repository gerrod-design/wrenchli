/**
 * Link sweep evaluation (Brief 7, Part B).
 *
 * Pure evaluation of one fetched target against the rubric in
 * linkSweepConfig.ts. The runner (scripts/link-sweep.mjs) does the
 * fetching; this decides what the result means:
 *  - HTTP success is required;
 *  - the final URL after redirects must match the target's pattern
 *    (a planner link landing on a marketing page is a failure even
 *    when the page itself loads fine);
 *  - a defined content marker must appear in the page;
 *  - a 401 / 403 / 429 from a bot-protected destination is reported
 *    as an inconclusive low finding, never silently as a pass.
 */
import { makeFinding, type Finding } from "./findings.ts";
import type { LinkSweepTarget } from "./linkSweepConfig.ts";

export interface FetchResult {
  /** HTTP status, or null when the fetch itself failed. */
  status: number | null;
  /** Final URL after redirects, or null when unknown. */
  finalUrl: string | null;
  /** Page body text (may be truncated by the runner). */
  bodyText: string;
  /** Fetch error message when status is null. */
  error?: string;
}

export type SweepOutcome = "pass" | "fail" | "inconclusive";

export interface SweepTargetResult {
  targetId: string;
  outcome: SweepOutcome;
  finalUrl: string | null;
  status: number | null;
  finding: Finding | null;
}

const BOT_LIMITED_STATUSES = [401, 403, 429];

export function evaluateSweepResult(
  target: LinkSweepTarget,
  result: FetchResult,
  now: Date,
): SweepTargetResult {
  const detectedAt = now.toISOString();
  const base = { targetId: target.id, finalUrl: result.finalUrl, status: result.status };

  if (result.status === null) {
    return {
      ...base,
      outcome: "fail",
      finding: makeFinding({
        id: `link_sweep:${target.id}:unreachable`,
        source: "link_sweep",
        severity: target.severityOnFail,
        title: `Link check failed for ${target.label}`,
        detail: `The sweep could not fetch ${target.url}: ${result.error ?? "unknown error"}.`,
        subject: target.url,
        detectedAt,
      }),
    };
  }

  if (BOT_LIMITED_STATUSES.includes(result.status)) {
    return {
      ...base,
      outcome: "inconclusive",
      finding: makeFinding({
        id: `link_sweep:${target.id}:access_limited`,
        source: "link_sweep",
        severity: "low",
        title: `Link check could not complete for ${target.label}`,
        detail:
          `${target.url} answered HTTP ${result.status} to the sweep runner, ` +
          `which usually means bot protection. The link was not verified in this run.`,
        subject: target.url,
        detectedAt,
      }),
    };
  }

  if (result.status >= 400) {
    return {
      ...base,
      outcome: "fail",
      finding: makeFinding({
        id: `link_sweep:${target.id}:http_${result.status}`,
        source: "link_sweep",
        severity: target.severityOnFail,
        title: `Link is broken for ${target.label}`,
        detail: `${target.url} answered HTTP ${result.status}.`,
        subject: target.url,
        detectedAt,
      }),
    };
  }

  const pattern = new RegExp(target.expectedFinalUrlPattern);
  if (!result.finalUrl || !pattern.test(result.finalUrl)) {
    return {
      ...base,
      outcome: "fail",
      finding: makeFinding({
        id: `link_sweep:${target.id}:redirect_mismatch`,
        source: "link_sweep",
        severity: target.severityOnFail,
        title: `Link no longer lands where it should for ${target.label}`,
        detail:
          `${target.url} now resolves to ${result.finalUrl ?? "an unknown destination"}, ` +
          `which does not match the expected destination pattern ${target.expectedFinalUrlPattern}. ` +
          `The sweep never auto-fixes; a correction ships through the normal gate.`,
        subject: target.url,
        detectedAt,
      }),
    };
  }

  if (
    target.contentMarker &&
    !result.bodyText.toLowerCase().includes(target.contentMarker.toLowerCase())
  ) {
    return {
      ...base,
      outcome: "fail",
      finding: makeFinding({
        id: `link_sweep:${target.id}:marker_missing`,
        source: "link_sweep",
        severity: "low",
        title: `Expected content not found for ${target.label}`,
        detail:
          `${result.finalUrl} loaded, but the marker "${target.contentMarker}" was not in the page. ` +
          `The destination may have changed shape; the URL itself still matches its pattern.`,
        subject: target.url,
        detectedAt,
      }),
    };
  }

  return { ...base, outcome: "pass", finding: null };
}
