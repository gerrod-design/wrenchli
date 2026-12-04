import { describe, it, expect } from "vitest";
import { isSameVehicle, isUniqueViolation } from "../vehicleMatch";

describe("isSameVehicle", () => {
  const civic = { year: 2018, make: "Honda", model: "Civic", trim: "EX" };

  it("matches identical identities", () => {
    expect(isSameVehicle(civic, { ...civic })).toBe(true);
  });

  it("treats null, undefined, and empty trim as the same (COALESCE semantics)", () => {
    const noTrim = { year: 2018, make: "Honda", model: "Civic", trim: null };
    expect(isSameVehicle(noTrim, { ...noTrim, trim: "" })).toBe(true);
    expect(isSameVehicle(noTrim, { ...noTrim, trim: undefined })).toBe(true);
  });

  it("distinguishes different trims", () => {
    expect(isSameVehicle(civic, { ...civic, trim: "LX" })).toBe(false);
    expect(isSameVehicle(civic, { ...civic, trim: null })).toBe(false);
  });

  it("distinguishes year, make, and model differences", () => {
    expect(isSameVehicle(civic, { ...civic, year: 2019 })).toBe(false);
    expect(isSameVehicle(civic, { ...civic, make: "Toyota" })).toBe(false);
    expect(isSameVehicle(civic, { ...civic, model: "Accord" })).toBe(false);
  });
});

describe("isUniqueViolation", () => {
  it("recognizes the Postgres unique-violation code", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
  });

  it("rejects other errors and empty values", () => {
    expect(isUniqueViolation({ code: "42501" })).toBe(false);
    expect(isUniqueViolation({})).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
  });
});
