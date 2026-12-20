import { describe, expect, it } from "vitest";
import {
  CONNECTION_PERMISSIONS,
  formatPercent,
  formatPsi,
  formatRangeMiles,
  isLiveConnection,
  type VehicleConnectionView,
} from "@/lib/connectedCar";
import {
  formatReadingLabel,
  SOURCE_LABELS,
  type MileageReading,
} from "@/lib/mileage";

function view(
  patch: Partial<VehicleConnectionView>,
): VehicleConnectionView {
  return {
    id: "conn-1",
    vehicle_id: "veh-1",
    provider: "smartcar",
    provider_vehicle_id: "sc-veh-1",
    scopes: [],
    status: "connected",
    last_readings: null,
    last_reading_at: null,
    last_error: null,
    created_at: "2026-12-19T00:00:00Z",
    updated_at: "2026-12-19T00:00:00Z",
    ...patch,
  };
}

describe("isLiveConnection (the fallback rule)", () => {
  it("is true only for a connected row", () => {
    expect(isLiveConnection(view({ status: "connected" }))).toBe(true);
    expect(isLiveConnection(view({ status: "disconnected" }))).toBe(false);
    expect(isLiveConnection(view({ status: "error" }))).toBe(false);
    expect(isLiveConnection(null)).toBe(false);
    expect(isLiveConnection(undefined)).toBe(false);
  });
});

describe("CONNECTION_PERMISSIONS", () => {
  it("lists exactly the five read-only scopes with driver-facing labels", () => {
    expect(CONNECTION_PERMISSIONS.map((p) => p.scope)).toEqual([
      "read_vehicle_info",
      "read_odometer",
      "read_fuel",
      "read_battery",
      "read_tires",
    ]);
    for (const p of CONNECTION_PERMISSIONS) {
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.scope).not.toMatch(/location|control/);
    }
  });
});

describe("snapshot formatting", () => {
  it("formats percent, range, and psi, and hides missing values", () => {
    expect(formatPercent(0.62)).toBe("62%");
    expect(formatPercent(null)).toBeNull();
    expect(formatRangeMiles(231.4)).toBe("231 mi");
    expect(formatRangeMiles(null)).toBeNull();
    expect(formatPsi(36.2)).toBe("36 psi");
    expect(formatPsi(null)).toBeNull();
  });
});

describe("mileage ledger label for connected readings", () => {
  it("labels the connected_car source as 'from your car'", () => {
    expect(SOURCE_LABELS.connected_car).toBe("from your car");
    const reading: MileageReading = {
      id: "r-1",
      vehicle_id: "veh-1",
      owner_user_id: "user-a",
      odometer_value: 28123,
      unit: "mi",
      odometer_miles: 28123,
      reading_date: "2026-12-19",
      source: "connected_car",
      source_detail: null,
      layer: "observed",
      status: "current",
      superseded_by: null,
      unsupported: false,
      outlier_confirmed: false,
      evidence_media: [],
      created_at: "2026-12-19T15:00:00Z",
    };
    expect(formatReadingLabel(reading, "mi")).toBe(
      "28,123 mi — Dec 19, 2026, from your car",
    );
  });
});
