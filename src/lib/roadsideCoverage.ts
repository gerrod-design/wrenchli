/**
 * Roadside coverage helpers (Mobility Brief 4 — owner-arranged
 * tow via existing roadside coverage, 2026-11-28).
 *
 * The Garage records, per vehicle, only whether the owner has
 * roadside coverage, which provider (a closed enum), and an
 * owner-typed provider NAME. HARD RULE (the brief's, enforced
 * here at entry time): no membership number, policy number, or
 * any account identifier is captured or stored, in any field —
 * including the free-text name, which is why the name is
 * validated before it can be saved. The driver uses their number
 * in the provider's own app or on the card.
 *
 * Provider names are owner-entered data and are always shown AS
 * RECORDED, never as a Wrenchli claim.
 */

export type RoadsideProvider =
  | "aaa"
  | "insurer"
  | "automaker"
  | "credit_card"
  | "other";

export const ROADSIDE_PROVIDERS: ReadonlyArray<{
  value: RoadsideProvider;
  label: string;
}> = [
  { value: "aaa", label: "AAA" },
  { value: "insurer", label: "Insurer" },
  { value: "automaker", label: "Automaker" },
  { value: "credit_card", label: "Credit card" },
  { value: "other", label: "Other" },
];

export function roadsideProviderLabel(
  provider: string | null | undefined
): string | null {
  if (!provider) return null;
  return (
    ROADSIDE_PROVIDERS.find((p) => p.value === provider)?.label ?? null
  );
}

/**
 * The provider as recorded: the owner-typed name when one was
 * recorded (it is the specific name the owner gave, e.g. the
 * insurer's name or an 'other' program), otherwise the enum's
 * label. Null when nothing is recorded.
 */
export function roadsideProviderDisplay(
  provider: string | null | undefined,
  providerName: string | null | undefined
): string | null {
  const name = providerName?.trim();
  if (name) return name;
  return roadsideProviderLabel(provider);
}

/** The brief's hard-rule line, verbatim, shown wherever coverage
 *  is recorded. */
export const ROADSIDE_NO_NUMBER_LINE =
  "Wrenchli doesn't need your membership number. You will use it with your provider directly.";

/** Placeholder guidance at the point of entry (challenge-pass
 *  addendum, mandated wording). */
export const ROADSIDE_PROVIDER_NAME_PLACEHOLDER =
  "e.g. Good Sam, Allstate Motor Club. No numbers, please. Wrenchli never needs your membership number.";

export interface ProviderNameValidation {
  ok: boolean;
  /** Plain-language reason when the entry is rejected. */
  reason: string | null;
}

const NUMBER_REASON =
  "That looks like it includes a number. Wrenchli never needs your membership or policy number, so please enter just the provider name.";
const IDENTIFIER_WORD_REASON =
  "Please enter just the provider name, with no policy, membership, or account details. Wrenchli never needs those numbers.";

/**
 * Entry-time enforcement of the hard rule for the owner-typed
 * provider name (challenge-pass addendum: the name box must not
 * become the place an identifier gets captured and then shown to
 * a shop as recorded). Rejects:
 *  - digit sequences (4 or more digits in a row, e.g. "AAA
 *    12345678" or "policy #88213"),
 *  - number-like patterns (6 or more digits in total across the
 *    entry, e.g. a number broken up with spaces or dashes),
 *  - the words policy / membership / account (case-insensitive)
 *    followed by a value (e.g. "Progressive policy #88213",
 *    "membership 12345", "account: Smith").
 * An empty name is valid: the name is optional except for the
 * 'other' provider kind, which the form enforces separately.
 */
export function validateRoadsideProviderName(
  value: string
): ProviderNameValidation {
  const v = value.trim();
  if (!v) return { ok: true, reason: null };
  if (/\d{4,}/.test(v)) return { ok: false, reason: NUMBER_REASON };
  const digitCount = (v.match(/\d/g) ?? []).length;
  if (digitCount >= 6) return { ok: false, reason: NUMBER_REASON };
  if (/\b(policy|membership|account)\b[\s:#-]*\S/i.test(v)) {
    return { ok: false, reason: IDENTIFIER_WORD_REASON };
  }
  return { ok: true, reason: null };
}

/** The coverage fields as stored on a user_vehicles row. */
export interface RoadsideCoverageFields {
  has_roadside_coverage?: boolean | null;
  roadside_provider?: string | null;
  roadside_provider_name?: string | null;
}

/** Minimal vehicle shape the coverage matching needs. */
export interface CoverageVehicleLike extends RoadsideCoverageFields {
  vin?: string | null;
}

/** Minimal package shape the coverage matching needs. */
export interface CoveragePackageLike {
  vin?: string | null;
}

/**
 * The roadside coverage on file for the car a package describes,
 * as recorded — or null when none can be honestly attributed.
 * Resolution is conservative, mirroring the token RPC: an exact
 * VIN match when the package carries a VIN; when it does not,
 * the owner's covered vehicle only when exactly one is on file.
 * A package whose VIN matches no covered vehicle gets null,
 * never another car's coverage.
 */
export function findRoadsideCoverage(
  vehicles: CoverageVehicleLike[],
  pkg: CoveragePackageLike
): { provider: string | null; providerName: string | null } | null {
  const covered = vehicles.filter((v) => v.has_roadside_coverage === true);
  if (covered.length === 0) return null;
  let match: CoverageVehicleLike | undefined;
  if (pkg.vin) {
    match = covered.find((v) => v.vin != null && v.vin === pkg.vin);
  } else if (covered.length === 1) {
    match = covered[0];
  }
  if (!match) return null;
  return {
    provider: match.roadside_provider ?? null,
    providerName: match.roadside_provider_name ?? null,
  };
}
