import { describe, it, expect } from "vitest";
import {
  normalizeVin,
  findVehicleByVin,
  resolveAddTarget,
  findDuplicateVinGroups,
  pickSurvivor,
  DUPLICATE_VIN_DETECTION_SQL,
  type VehicleIdentityRow,
} from "@/lib/vehicleIdentity";

// One vehicle, one description. These tests pin the identity rules
// every creation path now shares: VIN is conclusive, description is
// not, and an unsettleable match asks instead of duplicating.

const VIN_A = "WBAGV8C0XNCH32006";
const VIN_B = "WBAGV8C07NCJ95091";

function row(patch: Partial<VehicleIdentityRow>): VehicleIdentityRow {
  return {
    id: "veh-1",
    year: 2022,
    make: "BMW",
    model: "M850i",
    trim: "xDrive GC",
    vin: null,
    ...patch,
  };
}

describe("normalizeVin", () => {
  it("uppercases and trims a full VIN", () => {
    expect(normalizeVin("  wbagv8c0xnch32006 ")).toBe(VIN_A);
  });
  it("rejects partial VINs and empty values — they are not identity", () => {
    expect(normalizeVin("WBAGV8C0X")).toBeNull();
    expect(normalizeVin("")).toBeNull();
    expect(normalizeVin(null)).toBeNull();
    expect(normalizeVin(undefined)).toBeNull();
  });
});

describe("findVehicleByVin", () => {
  it("matches on the normalized VIN regardless of stored case", () => {
    const rows = [row({ id: "a", vin: VIN_A.toLowerCase() }), row({ id: "b", vin: VIN_B })];
    expect(findVehicleByVin(rows, VIN_A)?.id).toBe("a");
    expect(findVehicleByVin(rows, VIN_B)?.id).toBe("b");
  });
  it("finds nothing for a partial or absent VIN", () => {
    const rows = [row({ id: "a", vin: VIN_A })];
    expect(findVehicleByVin(rows, "WBAGV8C0X")).toBeUndefined();
    expect(findVehicleByVin(rows, null)).toBeUndefined();
  });
});

describe("resolveAddTarget", () => {
  it("a VIN match is the same vehicle even under a different description", () => {
    const existing = [row({ id: "a", vin: VIN_A, trim: "xDrive GC" })];
    const target = resolveAddTarget(existing, {
      year: 2022, make: "BMW", model: "M850i", trim: "M850i xDrive", vin: VIN_A,
    });
    expect(target).toEqual({ action: "existing", vehicle: existing[0] });
  });

  it("an exact description match with no VINs lands on the existing vehicle", () => {
    const existing = [row({ id: "a" })];
    const target = resolveAddTarget(existing, {
      year: 2022, make: "BMW", model: "M850i", trim: "xDrive GC", vin: null,
    });
    expect(target.action).toBe("existing");
  });

  it("a loose description match with no VIN to decide by prompts", () => {
    const existing = [row({ id: "a", trim: "xDrive GC" })];
    const target = resolveAddTarget(existing, {
      year: 2022, make: "BMW", model: "M850i", trim: null, vin: null,
    });
    expect(target).toEqual({ action: "prompt", vehicle: existing[0] });
  });

  it("differing VINs prove a different vehicle, even with the same description", () => {
    const existing = [row({ id: "a", vin: VIN_A })];
    const target = resolveAddTarget(existing, {
      year: 2022, make: "BMW", model: "M850i", trim: "xDrive GC", vin: VIN_B,
    });
    expect(target.action).toBe("create");
  });

  it("creates when nothing matches", () => {
    const existing = [row({ id: "a", vin: VIN_A })];
    const target = resolveAddTarget(existing, {
      year: 2016, make: "Mercedes-Benz", model: "GLC300", trim: null, vin: null,
    });
    expect(target.action).toBe("create");
  });

  it("adding the same VIN twice yields one record", () => {
    // A minimal stand-in for the dialog flow: resolve, then create only
    // when the target says so.
    const garage: VehicleIdentityRow[] = [];
    const attempt = (candidate: Parameters<typeof resolveAddTarget>[1]) => {
      const target = resolveAddTarget(garage, candidate);
      if (target.action === "create") {
        garage.push(
          row({
            id: `veh-${garage.length + 1}`,
            year: candidate.year,
            make: candidate.make,
            model: candidate.model,
            trim: candidate.trim ?? null,
            vin: candidate.vin ?? null,
          }),
        );
      }
      return target;
    };

    const first = attempt({
      year: 2022, make: "BMW", model: "M850i", trim: "xDrive GC", vin: VIN_A,
    });
    expect(first.action).toBe("create");

    // The same car again, described differently (decoded trim string).
    const second = attempt({
      year: 2022, make: "BMW", model: "M850i", trim: "M850i xDrive Gran Coupe", vin: VIN_A,
    });
    expect(second.action).toBe("existing");
    expect(garage).toHaveLength(1);
  });
});

describe("findDuplicateVinGroups", () => {
  const base = {
    user_id: "user-1",
    make: "BMW",
    model: "M850i",
    year: 2022,
    trim: "xDrive GC",
    is_active: true,
  };

  it("finds a seeded duplicate pair and keeps the oldest as survivor", () => {
    const rows = [
      { ...base, id: "veh-new", vin: VIN_A, created_at: "2026-02-01T00:00:00Z" },
      { ...base, id: "veh-old", vin: VIN_A, created_at: "2026-01-05T00:00:00Z" },
      { ...base, id: "veh-other", vin: VIN_B, created_at: "2026-01-06T00:00:00Z" },
    ];
    const groups = findDuplicateVinGroups(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0].vin).toBe(VIN_A);
    expect(groups[0].survivor.id).toBe("veh-old");
    expect(groups[0].duplicates.map((d) => d.id)).toEqual(["veh-new"]);
  });

  it("groups case-insensitively and ignores inactive rows and other owners", () => {
    const rows = [
      { ...base, id: "a", vin: VIN_A.toLowerCase(), created_at: "2026-01-01T00:00:00Z" },
      { ...base, id: "b", vin: VIN_A, created_at: "2026-01-02T00:00:00Z" },
      { ...base, id: "c", vin: VIN_A, created_at: "2026-01-03T00:00:00Z", is_active: false },
      { ...base, id: "d", user_id: "user-2", vin: VIN_A, created_at: "2026-01-01T00:00:00Z" },
    ];
    const groups = findDuplicateVinGroups(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0].vehicles.map((v) => v.id)).toEqual(["a", "b"]);
  });

  it("pickSurvivor is deterministic on tied timestamps", () => {
    const rows = [
      { ...base, id: "veh-b", vin: VIN_A, created_at: "2026-01-01T00:00:00Z" },
      { ...base, id: "veh-a", vin: VIN_A, created_at: "2026-01-01T00:00:00Z" },
    ];
    expect(pickSurvivor(rows).id).toBe("veh-a");
  });

  it("the detection SQL mirrors the same rule", () => {
    expect(DUPLICATE_VIN_DETECTION_SQL).toContain("user_vehicles");
    expect(DUPLICATE_VIN_DETECTION_SQL).toContain("having count(*) > 1");
    expect(DUPLICATE_VIN_DETECTION_SQL).toContain("is_active");
  });
});
