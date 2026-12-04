// Identity matching for the Garage's per-owner vehicle uniqueness rule.
//
// The database enforces one active vehicle per owner per identity via the
// unique index idx_user_vehicles_unique on
//   (user_id, year, make, model, COALESCE(trim, ''))
// so two vehicles are "the same vehicle" for one owner when year, make,
// model, and trim (blank treated as empty) all match. The local-to-cloud
// Garage sync (useGarageSync) already treats the resulting 23505 as
// "already in the garage"; this module gives the Add Vehicle dialog the
// same vocabulary so a duplicate add resolves to the existing vehicle
// instead of surfacing the raw database error.

export interface VehicleIdentity {
  year: number;
  make: string;
  model: string;
  trim?: string | null;
}

export function isSameVehicle(a: VehicleIdentity, b: VehicleIdentity): boolean {
  return (
    a.year === b.year &&
    a.make === b.make &&
    a.model === b.model &&
    (a.trim || "") === (b.trim || "")
  );
}

/** True when a PostgREST/Postgres error is a unique-constraint violation. */
export function isUniqueViolation(
  error: { code?: string } | null | undefined,
): boolean {
  return !!error && error.code === "23505";
}
