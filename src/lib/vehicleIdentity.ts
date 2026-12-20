// VIN identity for the Garage: one vehicle, one description.
//
// The database's per-owner uniqueness rule (idx_user_vehicles_unique)
// keys on year/make/model/trim. That stops exact re-typing, but it does
// not stop the same physical vehicle arriving twice under two
// descriptions — a VIN decoded with one trim string and typed by hand
// with another, an assessment handoff whose model string differs, a
// local garage synced after the vehicle was already added in the app.
// A VIN is the vehicle's actual identity; year/make/model is only its
// description. This module gives every creation path the same VIN-first
// vocabulary, plus the duplicate detection a later cleanup runs on.
//
// Companion: src/lib/vehicleMatch.ts (the year/make/model/trim rule) and
// src/lib/vehicleMerge.ts (the merge that repairs duplicates).

import { isSameVehicle, type VehicleIdentity } from "@/lib/vehicleMatch";

/** A full VIN is exactly 17 characters. Anything shorter is not an identity. */
export function normalizeVin(
  vin: string | null | undefined,
): string | null {
  if (!vin) return null;
  const v = vin.trim().toUpperCase();
  return v.length === 17 ? v : null;
}

export interface VehicleVinRow {
  id: string;
  vin?: string | null;
}

/**
 * The owner's existing vehicle carrying this VIN, if any. Comparison is
 * on normalized VINs, so case and stray whitespace never split one
 * vehicle into two.
 */
export function findVehicleByVin<T extends VehicleVinRow>(
  vehicles: readonly T[],
  vin: string | null | undefined,
): T | undefined {
  const target = normalizeVin(vin);
  if (!target) return undefined;
  return vehicles.find((v) => normalizeVin(v.vin) === target);
}

export type AddTarget =
  | { action: "existing"; vehicle: VehicleIdentityRow }
  | { action: "prompt"; vehicle: VehicleIdentityRow }
  | { action: "create" };

export interface VehicleIdentityRow extends VehicleIdentity {
  id: string;
  vin?: string | null;
}

/**
 * Decide what an "add this vehicle" attempt should do against the
 * owner's existing vehicles:
 *
 * - "existing" — the vehicle is already in the Garage. A VIN match is
 *   conclusive (same physical vehicle, whatever description the new
 *   attempt carries); an exact year/make/model/trim match is the
 *   database rule restated, unless both sides carry VINs that differ.
 *   The caller lands on the existing record and tells the owner plainly
 *   that the vehicle is already in their Garage.
 * - "prompt" — identity cannot be settled: a vehicle with the same
 *   year/make/model but a different trim is already there, and at least
 *   one side has no VIN to prove sameness or difference. It might be
 *   the same vehicle described loosely, or a genuinely different one
 *   (two cars of the same model in one household). Ask; never silently
 *   duplicate and never silently merge.
 * - "create" — nothing matches, or the VINs prove this is a different
 *   physical vehicle that merely shares a description. Add it.
 */
export function resolveAddTarget(
  existing: readonly VehicleIdentityRow[],
  candidate: VehicleIdentity & { vin?: string | null },
): AddTarget {
  const candidateVin = normalizeVin(candidate.vin);

  const byVin = findVehicleByVin(existing, candidate.vin);
  if (byVin) return { action: "existing", vehicle: byVin };

  const exact = existing.find((v) => isSameVehicle(v, candidate));
  if (exact) {
    const exactVin = normalizeVin(exact.vin);
    // Both sides carry VINs and they differ: a different physical
    // vehicle wearing the same description — not a duplicate.
    if (!candidateVin || !exactVin || candidateVin === exactVin) {
      return { action: "existing", vehicle: exact };
    }
  }

  const sameDescription = existing.find(
    (v) =>
      v.year === candidate.year &&
      v.make === candidate.make &&
      v.model === candidate.model,
  );
  if (sameDescription) {
    const rowVin = normalizeVin(sameDescription.vin);
    if (candidateVin && rowVin && candidateVin !== rowVin) {
      return { action: "create" };
    }
    return { action: "prompt", vehicle: sameDescription };
  }

  return { action: "create" };
}

// ─── Duplicate detection (for the later cleanup) ────────────────────

export interface DuplicateVehicleRow extends VehicleVinRow {
  user_id: string;
  created_at: string;
  is_active?: boolean | null;
}

export interface DuplicateVinGroup<T extends DuplicateVehicleRow> {
  userId: string;
  vin: string;
  /** All rows in the group, oldest first. */
  vehicles: T[];
  /** The row a merge keeps: the oldest record. */
  survivor: T;
  /** The rows a merge folds into the survivor and removes. */
  duplicates: T[];
}

/** The oldest row wins; id order breaks ties so the choice is stable. */
export function pickSurvivor<T extends DuplicateVehicleRow>(rows: T[]): T {
  return [...rows].sort((a, b) =>
    a.created_at === b.created_at
      ? a.id.localeCompare(b.id)
      : a.created_at.localeCompare(b.created_at),
  )[0];
}

/**
 * Group one owner's (or many owners') vehicle rows by normalized VIN
 * and return only the groups with more than one ACTIVE row — the
 * duplicates an owner could actually see twice in their Garage.
 */
export function findDuplicateVinGroups<T extends DuplicateVehicleRow>(
  rows: readonly T[],
): DuplicateVinGroup<T>[] {
  const byKey = new Map<string, T[]>();
  for (const row of rows) {
    if (row.is_active === false) continue;
    const vin = normalizeVin(row.vin);
    if (!vin) continue;
    const key = `${row.user_id}::${vin}`;
    const list = byKey.get(key) ?? [];
    list.push(row);
    byKey.set(key, list);
  }
  const groups: DuplicateVinGroup<T>[] = [];
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) =>
      a.created_at === b.created_at
        ? a.id.localeCompare(b.id)
        : a.created_at.localeCompare(b.created_at),
    );
    groups.push({
      userId: sorted[0].user_id,
      vin: normalizeVin(sorted[0].vin)!,
      vehicles: sorted,
      survivor: sorted[0],
      duplicates: sorted.slice(1),
    });
  }
  return groups;
}

/**
 * The same detection as SQL, for a cleanup job or a dashboard query
 * against production. Mirrors findDuplicateVinGroups exactly: active
 * rows only, VIN normalized, grouped per owner.
 */
export const DUPLICATE_VIN_DETECTION_SQL = `
select user_id,
       upper(btrim(vin)) as vin,
       count(*) as duplicate_count,
       array_agg(id order by created_at, id) as vehicle_ids,
       (array_agg(id order by created_at, id))[1] as survivor_id
from public.user_vehicles
where vin is not null
  and length(btrim(vin)) = 17
  and is_active
group by user_id, upper(btrim(vin))
having count(*) > 1
order by user_id, vin;
`.trim();
