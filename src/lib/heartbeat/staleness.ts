/**
 * Staleness flags (Brief 7, Part C; challenge-pass addendum for
 * the day-14 state).
 *
 * Everything here is computed from timestamps that already exist
 * on shop_referrals rows: responded_at (set when a shop accepts),
 * outcome_reported_at, and updated_at (touched on every row
 * update, including transport thread updates made through
 * set_referral_transport). No new shop or owner data entry is
 * required. Note the one approximation this creates: updated_at is
 * the hop's last change of any kind, so the transport clock reads
 * "no change to this referral in over a day" on a hop whose
 * transport thread is still live; that is the brief's intent (a
 * live thread with no status change), read from the only
 * last-change timestamp the schema carries.
 *
 * Thresholds (Gerrod's decisions at build approval, V1, retune
 * after pilot data exists): transport 24 hours, outcome 7 days,
 * day-14 transition per Decision 2 (Nov 27, 2026).
 *
 * Owner copy rules: plain language, factual, no blame, no verdict
 * language. The day-14 wording is Decision 2's corrected claim
 * language: the repair counts as completed and undisputed on the
 * date 14 days after acceptance, and fees may attach only to
 * owner-confirmed completions (that fence binds the future fee
 * machinery; nothing in this module charges anything).
 */
import { makeFinding, type Finding } from "./findings.ts";

export const TRANSPORT_STALE_HOURS = 24;
export const OUTCOME_FLAG_DAYS = 7;
export const OUTCOME_DAY14_DAYS = 14;

/** Owner-facing transport staleness line (Brief 7, Part C wording). */
export const TRANSPORT_STALE_OWNER_MESSAGE = "No update from the shop in over a day";

/** Owner-facing day-7 line (Brief 7, Part C wording). */
export const OUTCOME_DAY7_OWNER_MESSAGE = "The shop has not reported the outcome yet";

/** Decision 2 claim sentence for the day-14 state. The date is the
 *  day the unconfirmed repair counts as completed and undisputed:
 *  14 days after the shop accepted. */
export function outcomeDay14OwnerMessage(countsAsCompletedOn: Date): string {
  const date = countsAsCompletedOn.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
  return `This repair counts as completed and undisputed on ${date}.`;
}

export interface StalenessHopLike {
  id: string;
  status: string;
  preference_order: number;
  transport_status?: string | null;
  responded_at?: string | null;
  outcome_reported_at?: string | null;
  updated_at?: string | null;
}

const LIVE_TRANSPORT_STATUSES = ["requested", "arranged", "picked_up"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface TransportStaleness {
  stale: boolean;
  /** Whole hours since the hop last changed, when known. */
  elapsedHours: number | null;
  ownerMessage: string | null;
}

/** One hop's transport staleness: a live transport thread
 *  (requested, arranged, picked_up) with no change for 24 hours. */
export function hopTransportStaleness(
  hop: StalenessHopLike,
  now: Date,
): TransportStaleness {
  if (
    !hop.transport_status ||
    !(LIVE_TRANSPORT_STATUSES as readonly string[]).includes(hop.transport_status) ||
    !hop.updated_at
  ) {
    return { stale: false, elapsedHours: null, ownerMessage: null };
  }
  const elapsedMs = now.getTime() - new Date(hop.updated_at).getTime();
  const elapsedHours = Math.floor(elapsedMs / (60 * 60 * 1000));
  const stale = elapsedMs > TRANSPORT_STALE_HOURS * 60 * 60 * 1000;
  return {
    stale,
    elapsedHours,
    ownerMessage: stale ? TRANSPORT_STALE_OWNER_MESSAGE : null,
  };
}

/** The chain's transport staleness: the hop that carries the live
 *  thread (accepted / outcome / completed first, then the active
 *  hop, mirroring chainTransportStatus) decides. */
export function chainTransportStaleness(
  hops: StalenessHopLike[],
  transportRequested: boolean,
  now: Date,
): TransportStaleness {
  if (!transportRequested) return { stale: false, elapsedHours: null, ownerMessage: null };
  const ordered = [...hops].sort((a, b) => a.preference_order - b.preference_order);
  const withThread = ordered.filter((h) => h.transport_status != null);
  const pick = (statuses: string[]) => withThread.find((h) => statuses.includes(h.status));
  const hop =
    pick(["accepted", "outcome_reported", "completed"]) ??
    pick(["sent", "viewed"]) ??
    withThread[withThread.length - 1];
  if (!hop) return { stale: false, elapsedHours: null, ownerMessage: null };
  return hopTransportStaleness(hop, now);
}

export type AcceptedOutcomeState = "none" | "day7" | "day14";

export interface AcceptedOutcomeStaleness {
  state: AcceptedOutcomeState;
  /** Whole days since the shop accepted. */
  daysSinceAcceptance: number | null;
  /** For the day-14 state: the date the repair counts as
   *  completed and undisputed (acceptance + 14 days). */
  countsAsCompletedOn: Date | null;
  ownerMessage: string | null;
  /** Founder flag from day 7 onward (matches the existing 7-day
   *  flag rhythm in the escalation processor). */
  founderFlag: boolean;
}

/**
 * Accepted-to-outcome staleness for one hop. The escalation
 * processor clocks the response window and the unconfirmed window;
 * this watches the transition it does not: a shop that accepted
 * and never files an outcome.
 *  - day 7: founder flag; owner sees the factual day-7 state.
 *  - day 14: owner sees the day-14 state with Decision 2's claim
 *    language and the exact date.
 */
export function acceptedOutcomeStaleness(
  hop: StalenessHopLike,
  now: Date,
): AcceptedOutcomeStaleness {
  const none: AcceptedOutcomeStaleness = {
    state: "none",
    daysSinceAcceptance: null,
    countsAsCompletedOn: null,
    ownerMessage: null,
    founderFlag: false,
  };
  if (hop.status !== "accepted" || hop.outcome_reported_at || !hop.responded_at) {
    return none;
  }
  const acceptedAt = new Date(hop.responded_at);
  const days = Math.floor((now.getTime() - acceptedAt.getTime()) / DAY_MS);
  if (days < OUTCOME_FLAG_DAYS) return { ...none, daysSinceAcceptance: days };
  const countsAsCompletedOn = new Date(acceptedAt.getTime() + OUTCOME_DAY14_DAYS * DAY_MS);
  if (days < OUTCOME_DAY14_DAYS) {
    return {
      state: "day7",
      daysSinceAcceptance: days,
      countsAsCompletedOn,
      ownerMessage: OUTCOME_DAY7_OWNER_MESSAGE,
      founderFlag: true,
    };
  }
  return {
    state: "day14",
    daysSinceAcceptance: days,
    countsAsCompletedOn,
    ownerMessage: `${OUTCOME_DAY7_OWNER_MESSAGE}. ${outcomeDay14OwnerMessage(countsAsCompletedOn)}`,
    founderFlag: true,
  };
}

/** Founder-visible findings for one hop, as briefing records. */
export function stalenessFindingsForHop(
  hop: StalenessHopLike,
  transportRequested: boolean,
  now: Date,
): Finding[] {
  const findings: Finding[] = [];
  const detectedAt = now.toISOString();
  if (transportRequested) {
    const t = hopTransportStaleness(hop, now);
    if (t.stale) {
      findings.push(
        makeFinding({
          id: `staleness:${hop.id}:transport`,
          source: "staleness",
          severity: "medium",
          title: "Transport thread has had no update in over a day",
          detail:
            `Referral hop ${hop.id} has a live transport thread (${hop.transport_status}) ` +
            `with no change for ${t.elapsedHours} hours (threshold ${TRANSPORT_STALE_HOURS} hours).`,
          subject: hop.id,
          detectedAt,
        }),
      );
    }
  }
  const o = acceptedOutcomeStaleness(hop, now);
  if (o.state === "day7") {
    findings.push(
      makeFinding({
        id: `staleness:${hop.id}:outcome_day7`,
        source: "staleness",
        severity: "medium",
        title: "Shop accepted and has not reported the outcome after 7 days",
        detail:
          `Referral hop ${hop.id} was accepted ${o.daysSinceAcceptance} days ago and no outcome ` +
          `has been reported. If none arrives, the repair counts as completed and undisputed on ` +
          `${o.countsAsCompletedOn?.toISOString().slice(0, 10)}.`,
        subject: hop.id,
        detectedAt,
      }),
    );
  }
  if (o.state === "day14") {
    findings.push(
      makeFinding({
        id: `staleness:${hop.id}:outcome_day14`,
        source: "staleness",
        severity: "high",
        title: "Shop accepted and never reported the outcome; day 14 reached",
        detail:
          `Referral hop ${hop.id} was accepted ${o.daysSinceAcceptance} days ago and no outcome ` +
          `has been reported. Under the standing rule the repair counts as completed and ` +
          `undisputed on ${o.countsAsCompletedOn?.toISOString().slice(0, 10)}; fees may attach ` +
          `only to owner-confirmed completions, never to this count.`,
        subject: hop.id,
        detectedAt,
      }),
    );
  }
  return findings;
}
