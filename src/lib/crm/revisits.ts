/**
 * Decline revisit queue.
 *
 * A timing decline ("not now", "no capacity this month") is different from a
 * verdict decline ("never"): it can expire and return to the operator's
 * attention on its revisit-after date. Verdict declines do not receive revisit
 * dates unless the operator deliberately sets one.
 *
 * Reaching the revisit-after date never resolves a revisit. Resolution is an
 * explicit operator action, recorded in revisit_resolved_at.
 */

import type { Decline } from "./types";

export function isRevisitDue(decline: Decline, today: string): boolean {
  return (
    decline.revisit_after !== null &&
    decline.revisit_after <= today &&
    decline.revisit_resolved_at === null
  );
}

export function dueRevisits(declines: Decline[], today: string): Decline[] {
  return declines
    .filter((decline) => isRevisitDue(decline, today))
    .sort((a, b) => {
      const revisitOrder = (a.revisit_after ?? "").localeCompare(
        b.revisit_after ?? "",
      );

      return revisitOrder !== 0
        ? revisitOrder
        : a.declined_on.localeCompare(b.declined_on);
    });
}

export function revisitState(
  decline: Decline,
  today: string,
): "none" | "scheduled" | "due" | "resolved" {
  if (decline.revisit_resolved_at !== null) {
    return "resolved";
  }

  if (decline.revisit_after === null) {
    return "none";
  }

  return isRevisitDue(decline, today) ? "due" : "scheduled";
}
