/**
 * src/lib/capacity.ts
 *
 * Shared capacity module for Wrenchli.
 *
 * CAPACITY_FRESHNESS is the single home of the freshness windows:
 *   - structural: 30 days
 *   - state (backlog, urgency, bands): 7 days
 *
 * Stale data is treated as unknown everywhere in the system.
 * Owner-facing text derived here never contains the shop's raw numbers.
 * The legacy service_providers availability column is directory data
 * and is never read here.
 */

import { supabase } from "@/integrations/supabase/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CapacitySource =
  | "shop_override"
  | "specialist_recorded"
  | "declared_window"
  | "inferred"
  | "sync";

export type BacklogState = "taking_work" | "tight" | "full" | "unknown";

export type BandState = "open" | "tight" | "full" | "unknown";

export type BandName = "small" | "large";

export type UrgencyCapacity =
  | "can_take_emergency_today"
  | "no_emergency_today"
  | "unknown";

export interface BandCapacity {
  state: BandState;
  source: CapacitySource | null;
  confirmedAt: string | null;
}

export interface CapacityRecord {
  shopId: string;
  bays: number | null;
  technicians: number | null;
  weeklyJobCeiling: number | null;
  referralCeilingOverride: number | null;
  structuralSource: CapacitySource | null;
  structuralConfirmedAt: string | null;
  backlogState: BacklogState;
  nextOpening: string | null;
  backlogSource: CapacitySource | null;
  backlogConfirmedAt: string | null;
  urgencyCapacity: UrgencyCapacity;
  urgencySource: CapacitySource | null;
  urgencyConfirmedAt: string | null;
  bands: Record<BandName, BandCapacity | null>;
}

export interface ShopOpening {
  shopId: string;
  kind: "dated" | "open_band" | "stale";
  openingDate: string | null;
  band: BandName | null;
  confirmedAt: string | null;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * CAPACITY_FRESHNESS is the single home of the freshness windows.
 * The gate retunes them here only.
 */
export const CAPACITY_FRESHNESS = {
  structuralDays: 30,
  stateDays: 7,
} as const;

/**
 * An inferred value is never the sole basis for an owner-facing opening.
 */
export const OPENING_SOURCES: readonly CapacitySource[] = [
  "shop_override",
  "specialist_recorded",
  "declared_window",
  "sync",
];

export const INTERIM_HONESTY_LINE =
  "The shop confirms timing when it responds.";

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

function parseBandJson(raw: unknown): BandCapacity | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  return {
    state: (obj.state as BandState) ?? "unknown",
    source: (obj.source as CapacitySource) ?? null,
    confirmedAt: typeof obj.confirmed_at === "string" ? obj.confirmed_at : null,
  };
}

export function parseCapacityRecord(json: unknown): CapacityRecord | null {
  if (json === null || json === undefined) return null;
  if (typeof json !== "object") return null;
  const r = json as Record<string, unknown>;
  if (typeof r.shop_id !== "string") return null;

  const rawBands =
    r.bands && typeof r.bands === "object"
      ? (r.bands as Record<string, unknown>)
      : {};

  return {
    shopId: r.shop_id as string,
    bays: typeof r.bays === "number" ? r.bays : null,
    technicians: typeof r.technicians === "number" ? r.technicians : null,
    weeklyJobCeiling:
      typeof r.weekly_job_ceiling === "number" ? r.weekly_job_ceiling : null,
    referralCeilingOverride:
      typeof r.referral_ceiling_override === "number"
        ? r.referral_ceiling_override
        : null,
    structuralSource:
      typeof r.structural_source === "string"
        ? (r.structural_source as CapacitySource)
        : null,
    structuralConfirmedAt:
      typeof r.structural_confirmed_at === "string"
        ? r.structural_confirmed_at
        : null,
    backlogState:
      typeof r.backlog_state === "string"
        ? (r.backlog_state as BacklogState)
        : "unknown",
    nextOpening:
      typeof r.next_opening === "string" ? r.next_opening : null,
    backlogSource:
      typeof r.backlog_source === "string"
        ? (r.backlog_source as CapacitySource)
        : null,
    backlogConfirmedAt:
      typeof r.backlog_confirmed_at === "string"
        ? r.backlog_confirmed_at
        : null,
    urgencyCapacity:
      typeof r.urgency_capacity === "string"
        ? (r.urgency_capacity as UrgencyCapacity)
        : "unknown",
    urgencySource:
      typeof r.urgency_source === "string"
        ? (r.urgency_source as CapacitySource)
        : null,
    urgencyConfirmedAt:
      typeof r.urgency_confirmed_at === "string"
        ? r.urgency_confirmed_at
        : null,
    bands: {
      small: parseBandJson(rawBands.small ?? null),
      large: parseBandJson(rawBands.large ?? null),
    },
  };
}

// ---------------------------------------------------------------------------
// Freshness
// ---------------------------------------------------------------------------

export function groupFreshness(
  confirmedAt: string | null,
  windowDays: number,
  now: Date
): "never" | "fresh" | "stale" {
  if (confirmedAt === null) return "never";
  const confirmedMs = new Date(confirmedAt).getTime();
  const ageMs = now.getTime() - confirmedMs;
  if (ageMs <= windowDays * 86400000) return "fresh";
  return "stale";
}

// ---------------------------------------------------------------------------
// Opening derivation
// ---------------------------------------------------------------------------

function calendarDateFromIso(iso: string): { y: number; m: number; d: number } {
  const parts = iso.slice(0, 10).split("-");
  return {
    y: parseInt(parts[0], 10),
    m: parseInt(parts[1], 10),
    d: parseInt(parts[2], 10),
  };
}

function localCalendarDate(date: Date): { y: number; m: number; d: number } {
  return {
    y: date.getFullYear(),
    m: date.getMonth() + 1,
    d: date.getDate(),
  };
}

function isoDateOnOrAfterToday(isoDate: string, now: Date): boolean {
  const opening = calendarDateFromIso(isoDate);
  const today = localCalendarDate(now);
  if (opening.y !== today.y) return opening.y > today.y;
  if (opening.m !== today.m) return opening.m > today.m;
  return opening.d >= today.d;
}

function latestConfirmedAt(values: (string | null)[]): string | null {
  let best: string | null = null;
  for (const v of values) {
    if (v === null) continue;
    if (best === null || v > best) best = v;
  }
  return best;
}

export function deriveOpening(
  record: CapacityRecord | null,
  now: Date
): ShopOpening | null {
  if (record === null) return null;

  const stateDays = CAPACITY_FRESHNESS.stateDays;

  // Backlog group
  const backlogFresh =
    groupFreshness(record.backlogConfirmedAt, stateDays, now) === "fresh";
  const backlogSourceTrusted =
    record.backlogSource !== null &&
    OPENING_SOURCES.includes(record.backlogSource);

  if (
    backlogFresh &&
    backlogSourceTrusted &&
    record.nextOpening !== null &&
    isoDateOnOrAfterToday(record.nextOpening, now)
  ) {
    return {
      shopId: record.shopId,
      kind: "dated",
      openingDate: record.nextOpening,
      band: null,
      confirmedAt: record.backlogConfirmedAt,
    };
  }

  // Open bands
  const bandNames: BandName[] = ["small", "large"];
  for (const bandName of bandNames) {
    const band = record.bands[bandName];
    if (band === null) continue;
    if (band.state !== "open") continue;
    if (band.source === null || !OPENING_SOURCES.includes(band.source))
      continue;
    if (groupFreshness(band.confirmedAt, stateDays, now) !== "fresh") continue;
    return {
      shopId: record.shopId,
      kind: "open_band",
      openingDate: null,
      band: bandName,
      confirmedAt: band.confirmedAt,
    };
  }

  // Stale
  const allConfirmedAts: (string | null)[] = [
    record.structuralConfirmedAt,
    record.backlogConfirmedAt,
    record.urgencyConfirmedAt,
    record.bands.small?.confirmedAt ?? null,
    record.bands.large?.confirmedAt ?? null,
  ];

  return {
    shopId: record.shopId,
    kind: "stale",
    openingDate: null,
    band: null,
    confirmedAt: latestConfirmedAt(allConfirmedAts),
  };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function weekdayName(isoDate: string): string {
  const { y, m, d } = calendarDateFromIso(isoDate);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString("en-US", { weekday: "long" });
}

function sameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function calendarDayBefore(candidate: Date, reference: Date): boolean {
  const prev = new Date(
    reference.getFullYear(),
    reference.getMonth(),
    reference.getDate() - 1
  );
  return sameCalendarDay(candidate, prev);
}

export function confirmedPhrase(confirmedAt: string, now: Date): string {
  const stamp = new Date(confirmedAt);
  const stampLocal = new Date(
    stamp.getFullYear(),
    stamp.getMonth(),
    stamp.getDate()
  );
  if (sameCalendarDay(stampLocal, now)) return "today";
  if (calendarDayBefore(stampLocal, now)) return "yesterday";
  return weekdayName(
    [
      String(stamp.getFullYear()).padStart(4, "0"),
      String(stamp.getMonth() + 1).padStart(2, "0"),
      String(stamp.getDate()).padStart(2, "0"),
    ].join("-")
  );
}

export function openingLine(opening: ShopOpening, now: Date): string {
  if (opening.kind === "dated") {
    const dateStr = opening.openingDate as string;
    const confirmedStr = opening.confirmedAt as string;
    return `Next opening ${weekdayName(dateStr)}, confirmed ${confirmedPhrase(confirmedStr, now)}.`;
  }
  if (opening.kind === "open_band") {
    const confirmedStr = opening.confirmedAt as string;
    return `Taking new work this week, confirmed ${confirmedPhrase(confirmedStr, now)}.`;
  }
  // stale
  if (opening.confirmedAt !== null) {
    return `Timing was last confirmed ${confirmedPhrase(opening.confirmedAt, now)}. ${INTERIM_HONESTY_LINE}`;
  }
  return INTERIM_HONESTY_LINE;
}

export function agePhrase(confirmedAt: string | null, now: Date): string {
  if (confirmedAt === null) return "not confirmed yet";
  const stamp = new Date(confirmedAt);
  const stampMidnight = new Date(
    stamp.getFullYear(),
    stamp.getMonth(),
    stamp.getDate()
  );
  const nowMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const diffMs = nowMidnight.getTime() - stampMidnight.getTime();
  const diffDays = Math.round(diffMs / 86400000);

  if (diffDays <= 0) return "confirmed today";
  if (diffDays === 1) return "confirmed yesterday";
  if (diffDays <= 13) return `confirmed ${diffDays} days ago`;

  const longDate = stamp.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
  });
  return `confirmed on ${longDate}`;
}

// ---------------------------------------------------------------------------
// RPC wrappers
// ---------------------------------------------------------------------------

export async function fetchMyCapacity(): Promise<CapacityRecord | null> {
  const { data, error } = await (supabase as any).rpc("get_my_capacity");
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (!data.ok) return null;
  return parseCapacityRecord(data.capacity);
}

export async function setMyCapacityState(
  patch: Record<string, unknown>
): Promise<CapacityRecord | null> {
  const { data, error } = await (supabase as any).rpc(
    "set_my_capacity_state",
    { p_patch: patch }
  );
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (!data.ok) {
    throw new Error(
      typeof data.reason === "string" ? data.reason : "set_my_capacity_state failed"
    );
  }
  return parseCapacityRecord(data.capacity);
}

export async function recordShopCapacity(
  shopId: string,
  patch: Record<string, unknown>
): Promise<CapacityRecord | null> {
  const { data, error } = await (supabase as any).rpc(
    "record_shop_capacity",
    { p_shop_id: shopId, p_patch: patch }
  );
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (!data.ok) {
    throw new Error(
      typeof data.reason === "string" ? data.reason : "record_shop_capacity failed"
    );
  }
  return parseCapacityRecord(data.capacity);
}

export async function fetchOperatingCapacity(
  shopId: string
): Promise<CapacityRecord | null> {
  const { data, error } = await (supabase as any).rpc(
    "get_shop_capacity",
    { p_shop_id: shopId }
  );
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (!data.ok) return null;
  return parseCapacityRecord(data.capacity);
}

export async function fetchShopOpenings(
  shopIds: string[]
): Promise<Map<string, ShopOpening>> {
  if (shopIds.length === 0) return new Map();

  const { data, error } = await (supabase as any).rpc("shop_openings", {
    p_shop_ids: shopIds,
  });

  if (error) throw new Error(error.message);

  const result = new Map<string, ShopOpening>();
  if (!Array.isArray(data)) return result;

  for (const row of data) {
    if (!row || typeof row.shop_id !== "string") continue;
    const opening: ShopOpening = {
      shopId: row.shop_id,
      kind: row.kind as "dated" | "open_band" | "stale",
      openingDate:
        typeof row.opening_date === "string" ? row.opening_date : null,
      band: row.band ? (row.band as BandName) : null,
      confirmedAt:
        typeof row.confirmed_at === "string" ? row.confirmed_at : null,
    };
    result.set(row.shop_id, opening);
  }

  return result;
}
