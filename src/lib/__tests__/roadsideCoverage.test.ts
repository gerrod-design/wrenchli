/**
 * Mobility Brief 4 — roadside coverage helpers.
 *
 * Contract under test:
 *  - The provider display is always the value AS RECORDED (the
 *    owner-typed name when one exists, else the enum label).
 *  - The hard rule is enforced at entry time: the provider-name
 *    validator rejects digit sequences, number-like patterns,
 *    and policy/membership/account followed by a value, with a
 *    plain-language reason. (The challenge-pass blocker: the
 *    name box must not capture exactly what the rule forbids.)
 *  - Coverage matching for a package is conservative: VIN match,
 *    or the single covered vehicle when the package has no VIN;
 *    never another car's coverage.
 */
import { describe, expect, it } from "vitest";
import {
  ROADSIDE_NO_NUMBER_LINE,
  ROADSIDE_PROVIDER_NAME_PLACEHOLDER,
  findRoadsideCoverage,
  roadsideProviderDisplay,
  roadsideProviderLabel,
  validateRoadsideProviderName,
} from "../roadsideCoverage";

describe("roadsideProviderDisplay", () => {
  it("shows the enum label for a plain provider", () => {
    expect(roadsideProviderDisplay("aaa", null)).toBe("AAA");
    expect(roadsideProviderDisplay("credit_card", null)).toBe("Credit card");
    expect(roadsideProviderLabel("insurer")).toBe("Insurer");
  });

  it("shows the owner-typed name as recorded when one exists", () => {
    expect(roadsideProviderDisplay("insurer", "Progressive")).toBe("Progressive");
    expect(roadsideProviderDisplay("other", "Good Sam")).toBe("Good Sam");
    expect(roadsideProviderDisplay("aaa", "  AAA Motor Club  ")).toBe("AAA Motor Club");
  });

  it("is null when nothing is recorded", () => {
    expect(roadsideProviderDisplay(null, null)).toBeNull();
    expect(roadsideProviderDisplay(undefined, "   ")).toBeNull();
    expect(roadsideProviderDisplay("bogus", null)).toBeNull();
  });
});

describe("validateRoadsideProviderName — hard-rule enforcement", () => {
  it("accepts plain provider names", () => {
    for (const name of [
      "Good Sam",
      "Allstate Motor Club",
      "Progressive",
      "AAA",
      "Route 66 Motor Club",
      "State Farm",
      "",
    ]) {
      expect(validateRoadsideProviderName(name).ok, name).toBe(true);
    }
  });

  it("rejects a name carrying a policy number", () => {
    const result = validateRoadsideProviderName("Progressive policy #88213");
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
  });

  it("rejects a bare membership number after a provider name", () => {
    const result = validateRoadsideProviderName("AAA 12345678");
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
  });

  it("rejects number-like patterns broken up with spaces or dashes", () => {
    expect(validateRoadsideProviderName("Club 123 456 78").ok).toBe(false);
    expect(validateRoadsideProviderName("Motor Club 12-34-5678").ok).toBe(false);
  });

  it("rejects identifier words followed by a value, even without digits", () => {
    expect(validateRoadsideProviderName("My membership: Smith").ok).toBe(false);
    expect(validateRoadsideProviderName("Account - Gold Plan").ok).toBe(false);
    expect(validateRoadsideProviderName("POLICY 88").ok).toBe(false);
  });

  it("does not reject identifier words with no value after them", () => {
    expect(validateRoadsideProviderName("Policyholders Mutual").ok).toBe(true);
  });

  it("carries the brief's mandated copy verbatim", () => {
    expect(ROADSIDE_NO_NUMBER_LINE).toBe(
      "Wrenchli doesn't need your membership number. You will use it with your provider directly."
    );
    expect(ROADSIDE_PROVIDER_NAME_PLACEHOLDER).toBe(
      "e.g. Good Sam, Allstate Motor Club. No numbers, please. Wrenchli never needs your membership number."
    );
  });
});

describe("findRoadsideCoverage", () => {
  const vehicles = [
    { vin: "VIN-1", has_roadside_coverage: true, roadside_provider: "aaa", roadside_provider_name: null },
    { vin: "VIN-2", has_roadside_coverage: true, roadside_provider: "insurer", roadside_provider_name: "Progressive" },
    { vin: "VIN-3", has_roadside_coverage: false, roadside_provider: null, roadside_provider_name: null },
  ];

  it("matches by VIN", () => {
    expect(findRoadsideCoverage(vehicles, { vin: "VIN-2" })).toEqual({
      provider: "insurer",
      providerName: "Progressive",
    });
  });

  it("never returns another car's coverage for an unmatched VIN", () => {
    expect(findRoadsideCoverage(vehicles, { vin: "VIN-UNKNOWN" })).toBeNull();
    expect(findRoadsideCoverage(vehicles, { vin: "VIN-3" })).toBeNull();
  });

  it("uses the single covered vehicle when the package has no VIN", () => {
    expect(findRoadsideCoverage([vehicles[0]], { vin: null })).toEqual({
      provider: "aaa",
      providerName: null,
    });
  });

  it("is null with no VIN and more than one covered vehicle", () => {
    expect(findRoadsideCoverage(vehicles, { vin: null })).toBeNull();
  });

  it("is null when nothing is covered", () => {
    expect(findRoadsideCoverage([vehicles[2]], { vin: "VIN-3" })).toBeNull();
    expect(findRoadsideCoverage([], { vin: null })).toBeNull();
  });
});
