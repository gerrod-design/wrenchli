// Founding fee terms, as pure functions (mirrors crm.fee_state_monthly in
// supabase/migrations/20261203120000_crm_v1.sql; the SQL view is the source
// of truth in production, this mirror exists for the UI and for tests):
//   - A completion counts only when the owner confirms it.
//   - The first five owner-confirmed completions (lifetime, per shop) are free.
//   - After that, $50 per owner-confirmed completion.
//   - Capped at $299 per month per shop.
//   - No fee is ever charged on an unconfirmed completion.

import type { Outcome, Pursuit, CrmTask } from "./types";

export const FREE_COMPLETIONS_LIFETIME = 5;
export const FEE_PER_COMPLETION = 50;
export const MONTHLY_FEE_CAP = 299;

export interface FeeState {
  /** Confirmed completions inside the requested month. */
  confirmedInMonth: number;
  /** Of those, how many fell inside the lifetime free five. */
  freeInMonth: number;
  /** Of those, how many are billable. */
  paidInMonth: number;
  feeOwed: number;
  distanceToCap: number;
  /** Lifetime confirmed completions across all months. */
  totalConfirmed: number;
  /** Free completions still unused (lifetime). */
  freeRemaining: number;
}

function isConfirmedCompletion(o: Outcome): boolean {
  return o.status === "completed" && o.owner_confirmed && !!o.confirmed_at;
}

function monthKey(iso: string): string {
  return iso.slice(0, 7); // YYYY-MM
}

/**
 * Fee state for one shop in one month ("YYYY-MM").
 * Chronological order decides which completions are free: lifetime
 * positions 1-5, ordered by confirmed_at (id breaks ties, as in SQL).
 */
export function computeFeeState(outcomes: Outcome[], month: string): FeeState {
  const confirmed = outcomes
    .filter(isConfirmedCompletion)
    .sort((a, b) => {
      const t = (a.confirmed_at as string).localeCompare(b.confirmed_at as string);
      return t !== 0 ? t : a.id.localeCompare(b.id);
    });

  let freeInMonth = 0;
  let paidInMonth = 0;
  confirmed.forEach((o, idx) => {
    if (monthKey(o.confirmed_at as string) !== month) return;
    if (idx < FREE_COMPLETIONS_LIFETIME) freeInMonth += 1;
    else paidInMonth += 1;
  });

  const feeOwed = Math.min(MONTHLY_FEE_CAP, FEE_PER_COMPLETION * paidInMonth);
  return {
    confirmedInMonth: freeInMonth + paidInMonth,
    freeInMonth,
    paidInMonth,
    feeOwed,
    distanceToCap: MONTHLY_FEE_CAP - feeOwed,
    totalConfirmed: confirmed.length,
    freeRemaining: Math.max(0, FREE_COMPLETIONS_LIFETIME - confirmed.length),
  };
}

/**
 * The owed list: an open pursuit with no open, DATED next step.
 * An undated task does not clear a pursuit from the owed list; the record
 * says so, and that itself is the problem to fix.
 */
export function isOwed(pursuit: Pursuit, tasks: CrmTask[]): boolean {
  if (pursuit.status !== "open") return false;
  return !tasks.some(
    (t) => t.pursuit_id === pursuit.id && t.status === "open" && !!t.due_date,
  );
}

export function owedPursuits(pursuits: Pursuit[], tasks: CrmTask[]): Pursuit[] {
  return pursuits.filter((p) => isOwed(p, tasks));
}

/** Capacity freshness: never confirmed, or older than `staleDays`, is stale. */
export function capacityFreshness(
  confirmedAt: string | null,
  now: Date = new Date(),
  staleDays = 30,
): "never" | "fresh" | "stale" {
  if (!confirmedAt) return "never";
  const ageMs = now.getTime() - new Date(confirmedAt).getTime();
  return ageMs <= staleDays * 24 * 60 * 60 * 1000 ? "fresh" : "stale";
}
