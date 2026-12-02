/**
 * Referral transport helpers (Mobility Brief 3 — Option A:
 * shop-arranged tow / flatbed pickup and delivery, 2026-11-13;
 * Mobility Brief 4 — owner-arranged branch, 2026-11-28).
 *
 * The transport request lives on the referral package; the status
 * thread lives on each shop_referrals hop. Copy rules locked in the
 * brief: no generic tow prices anywhere (the only charge ever shown
 * is the addressed shop's own stated charge, labeled as the shop's),
 * and the owner-facing liability line is exactly
 * TRANSPORT_LIABILITY_LINE and no more.
 *
 * Brief 4 adds the arrangement MODE (on the package) and one status
 * (owner_booked). The owner-arranged branch resolves through the
 * SAME chainTransportStatus derivation from the same hop data —
 * there is no parallel status system. The escalation cron's
 * existing timers (process_referral_escalations: the response
 * window, the 7-day founder flag, the 14-day owner-unconfirmed
 * fallback) apply unchanged to the owner-arranged branch; the mode
 * changes who books the tow, not the chain's timing, and nothing
 * in this module adds a timer of its own.
 */

export const TRANSPORT_LIABILITY_LINE =
  "The shop arranges pickup and delivery; you'll confirm the details and any charge with the shop before pickup";

/** Brief 4: the owner-facing line for the owner-arranged branch,
 *  replacing TRANSPORT_LIABILITY_LINE there (the brief's string). */
export const TRANSPORT_OWNER_ARRANGED_LIABILITY_LINE =
  "You arrange the tow with your provider; the shop is expecting your vehicle.";

/** Safety basics shown at the "arranged" state — informational
 *  only (Brief 3). */
export const TRANSPORT_SAFETY_LINE =
  "Before pickup: confirm the name of the towing operator with the shop, remove valuables from the car, and note how the keys will change hands.";

/** Brief 4: the safety line for the owner-arranged branch — the
 *  Brief 3 line with the confirmation addressed to the owner's
 *  roadside provider instead of the shop (brief section 3). Shown
 *  at the "owner_booked" state, the branch's arranged equivalent. */
export const TRANSPORT_OWNER_SAFETY_LINE =
  "Before pickup: confirm the name of the towing operator with your provider, remove valuables from the car, and note how the keys will change hands.";

/** How the car gets to the shop when transport is requested
 *  (referral_packages.transport_mode). */
export type TransportMode = "shop_arranged" | "owner_arranged";

export type TransportStatus =
  | "requested"
  | "arranged"
  | "owner_booked"
  | "picked_up"
  | "delivered"
  | "unable";

/** Owner-facing plain-language label for each transport status. */
export const TRANSPORT_STATUS_LABELS: Record<TransportStatus, string> = {
  requested: "Pickup requested",
  arranged: "Shop has arranged pickup",
  owner_booked: "Tow booked with your provider",
  picked_up: "Car picked up",
  delivered: "Car delivered to the shop",
  unable: "Shop could not arrange pickup",
};

/** Minimal hop shape the transport derivations need. */
export interface TransportHopLike {
  status: string;
  preference_order: number;
  transport_status?: string | null;
  transport_charge_stated?: number | null;
  outcome_transport_cost?: number | null;
}

const LIVE_TRANSPORT_STATUSES = [
  "accepted",
  "outcome_reported",
  "completed",
] as const;

/**
 * The transport status an owner should see for a chain: the hop
 * that actually took (or is taking) the car wins — accepted, then
 * outcome/completion — then the active hop awaiting a decision,
 * then the latest hop. When the package requests transport but no
 * hop carries a thread yet, the request itself is the status.
 *
 * Brief 4: the mode-aware part of the derivation. The hop
 * resolution above is identical for both modes (same hop data, no
 * parallel system). The one mode-specific rule: in the
 * owner-arranged branch, delivery confirms the same way the
 * shop-arranged branch closes — the shop's outcome report is the
 * closing act — so a hop that reached outcome/completion with its
 * thread still at requested / owner_booked / picked_up reads as
 * delivered. (The outcome RPC also writes 'delivered' on the
 * token path; this covers outcome paths that never touch the
 * thread, such as the shop portal's.)
 */
export function chainTransportStatus(
  hops: TransportHopLike[],
  transportRequested: boolean,
  transportMode: TransportMode = "shop_arranged"
): TransportStatus | null {
  if (!transportRequested) return null;
  const ordered = [...hops].sort((a, b) => a.preference_order - b.preference_order);
  const withThread = ordered.filter((h) => h.transport_status != null);
  const pick = (statuses: readonly string[]) =>
    withThread.find((h) => statuses.includes(h.status));
  const hop =
    pick(LIVE_TRANSPORT_STATUSES) ??
    pick(["sent", "viewed"]) ??
    withThread[withThread.length - 1];
  if (hop?.transport_status) {
    const status = hop.transport_status as TransportStatus;
    if (
      transportMode === "owner_arranged" &&
      (hop.status === "outcome_reported" || hop.status === "completed") &&
      (status === "requested" || status === "owner_booked" || status === "picked_up")
    ) {
      return "delivered";
    }
    return status;
  }
  return "requested";
}

/** The shop-stated charge that belongs to the same hop the chain
 *  status came from (accepted / outcome / completed first). */
export function chainTransportCharge(
  hops: TransportHopLike[]
): number | null {
  const ordered = [...hops].sort((a, b) => a.preference_order - b.preference_order);
  const pick = (statuses: readonly string[]) =>
    ordered.find(
      (h) => statuses.includes(h.status) && h.transport_charge_stated != null
    );
  const hop = pick(LIVE_TRANSPORT_STATUSES) ?? pick(["sent", "viewed"]);
  return hop?.transport_charge_stated ?? null;
}

/** The filed outcome transport cost, from the hop that reported an
 *  outcome (or completed). */
export function chainOutcomeTransportCost(
  hops: TransportHopLike[]
): number | null {
  const ordered = [...hops].sort((a, b) => a.preference_order - b.preference_order);
  const hop = ordered.find(
    (h) =>
      (h.status === "outcome_reported" || h.status === "completed") &&
      h.outcome_transport_cost != null
  );
  return hop?.outcome_transport_cost ?? null;
}

/** True when every hop of the chain ended without a shop taking
 *  the referral (all declined / expired): the request could not be
 *  fulfilled inside the owner's list. */
export function chainExhausted(hops: TransportHopLike[]): boolean {
  return (
    hops.length > 0 &&
    hops.every((h) => h.status === "declined" || h.status === "expired")
  );
}
