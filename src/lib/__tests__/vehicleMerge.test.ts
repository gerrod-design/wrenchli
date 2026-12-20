import { describe, it, expect } from "vitest";
import {
  mergeVehicleInto,
  mergeDuplicateGroup,
  type MergeChildRow,
  type MergeVehicleRow,
  type VehicleMergeStore,
} from "@/lib/vehicleMerge";

// The merge is the repair half of "one vehicle, one description": fold
// a duplicate row into the oldest record, keep every child record, and
// drop only the rows that are provably the same fact twice. The store
// below is an in-memory stand-in for the Supabase runner a cleanup job
// would use; the merge logic under test is the real code.

class MemoryStore implements VehicleMergeStore {
  vehicles = new Map<string, MergeVehicleRow>();
  children = new Map<string, MergeChildRow[]>();
  storageMoves: { from: string; to: string }[] = [];
  withStorage: boolean;

  constructor(withStorage = true) {
    this.withStorage = withStorage;
    if (withStorage) {
      this.moveStorageObject = async (from: string, to: string) => {
        this.storageMoves.push({ from, to });
      };
    }
  }

  moveStorageObject?: (from: string, to: string) => Promise<void>;

  addVehicle(v: MergeVehicleRow) {
    this.vehicles.set(v.id, { ...v });
  }
  addChildren(table: string, rows: MergeChildRow[]) {
    this.children.set(table, [...(this.children.get(table) ?? []), ...rows]);
  }
  rowsOn(table: string, column: string, vehicleId: string) {
    return (this.children.get(table) ?? []).filter(
      (r) => r[column] === vehicleId,
    );
  }

  async listChildren(table: string, column: string, vehicleId: string) {
    return this.rowsOn(table, column, vehicleId).map((r) => ({ ...r }));
  }
  async repointChildren(
    table: string,
    column: string,
    rowIds: string[],
    toVehicleId: string,
  ) {
    for (const row of this.children.get(table) ?? []) {
      if (rowIds.includes(row.id)) row[column] = toVehicleId;
    }
  }
  async deleteChildren(table: string, rowIds: string[]) {
    this.children.set(
      table,
      (this.children.get(table) ?? []).filter((r) => !rowIds.includes(r.id)),
    );
  }
  async updateVehicle(vehicleId: string, patch: Record<string, unknown>) {
    Object.assign(this.vehicles.get(vehicleId)!, patch);
  }
  async deleteVehicle(vehicleId: string) {
    this.vehicles.delete(vehicleId);
  }
}

const VIN = "WBAGV8C0XNCH32006";

function vehicle(patch: Partial<MergeVehicleRow>): MergeVehicleRow {
  return {
    id: "veh-old",
    user_id: "user-1",
    year: 2022,
    make: "BMW",
    model: "M850i",
    trim: "xDrive GC",
    vin: VIN,
    nickname: null,
    photo_url: null,
    vin_decoded_at: null,
    created_at: "2026-01-05T00:00:00Z",
    ...patch,
  };
}

function seededStore(withStorage = true) {
  const store = new MemoryStore(withStorage);
  const survivor = vehicle({});
  const duplicate = vehicle({
    id: "veh-new",
    created_at: "2026-02-01T00:00:00Z",
    nickname: "Daily",
    photo_url: "user-1/veh-new/photo.jpg",
  });
  store.addVehicle(survivor);
  store.addVehicle(duplicate);

  store.addChildren("maintenance_records", [
    { id: "m1", vehicle_id: "veh-old" },
    { id: "m2", vehicle_id: "veh-new" },
    { id: "m3", vehicle_id: "veh-new" },
  ]);
  store.addChildren("vehicle_mileage_readings", [
    { id: "r1", vehicle_id: "veh-new" },
    { id: "r2", vehicle_id: "veh-new" },
  ]);
  store.addChildren("vehicle_timeline_events", [
    { id: "t1", vehicle_id: "veh-new" },
  ]);
  store.addChildren("vehicle_baselines", [{ id: "b1", vehicle_id: "veh-new" }]);
  store.addChildren("recall_alerts", [
    { id: "ra1", vehicle_id: "veh-old", campaign_number: "C1" },
    { id: "ra2", vehicle_id: "veh-new", campaign_number: "C1" },
    { id: "ra3", vehicle_id: "veh-new", campaign_number: "C2" },
  ]);
  store.addChildren("vehicle_condition_checks", [
    { id: "cc1", vehicle_id: "veh-old", check_key: "brakes", baseline_id: null },
    { id: "cc2", vehicle_id: "veh-new", check_key: "brakes", baseline_id: null },
    { id: "cc3", vehicle_id: "veh-new", check_key: "lights", baseline_id: null },
    { id: "cc4", vehicle_id: "veh-new", check_key: "engine", baseline_id: "b1" },
  ]);
  store.addChildren("assessment_handoffs", [
    { id: "h1", user_vehicle_id: "veh-new" },
  ]);
  store.addChildren("vehicle_connections", [
    { id: "conn-old", vehicle_id: "veh-old" },
    { id: "conn-new", vehicle_id: "veh-new" },
  ]);
  return { store, survivor, duplicate };
}

describe("mergeVehicleInto", () => {
  it("folds the duplicate into the oldest record and preserves child records", async () => {
    const { store, survivor, duplicate } = seededStore();
    const report = await mergeVehicleInto(store, survivor, duplicate);

    expect(store.vehicles.has("veh-new")).toBe(false);
    expect(store.vehicles.has("veh-old")).toBe(true);

    // Plain re-points: every child row survives, now on the survivor.
    expect(store.rowsOn("maintenance_records", "vehicle_id", "veh-old")).toHaveLength(3);
    expect(store.rowsOn("vehicle_mileage_readings", "vehicle_id", "veh-old")).toHaveLength(2);
    expect(store.rowsOn("vehicle_timeline_events", "vehicle_id", "veh-old")).toHaveLength(1);
    expect(store.rowsOn("vehicle_baselines", "vehicle_id", "veh-old")).toHaveLength(1);
    expect(store.rowsOn("assessment_handoffs", "user_vehicle_id", "veh-old")).toHaveLength(1);

    expect(report.repointed["maintenance_records"]).toBe(2);
    expect(report.repointed["vehicle_mileage_readings"]).toBe(2);
    expect(report.repointed["assessment_handoffs"]).toBe(1);
  });

  it("drops only provably duplicated facts (recall campaigns, current checks)", async () => {
    const { store, survivor, duplicate } = seededStore();
    const report = await mergeVehicleInto(store, survivor, duplicate);

    const alerts = store.rowsOn("recall_alerts", "vehicle_id", "veh-old");
    expect(alerts.map((a) => a.campaign_number).sort()).toEqual(["C1", "C2"]);
    expect(report.droppedDuplicateRows["recall_alerts"]).toBe(1);

    const checks = store.rowsOn("vehicle_condition_checks", "vehicle_id", "veh-old");
    expect(checks.map((c) => c.check_key).sort()).toEqual([
      "brakes",
      "engine",
      "lights",
    ]);
    expect(report.droppedDuplicateRows["vehicle_condition_checks"]).toBe(1);
  });

  it("keeps the survivor's car connection and drops the duplicate's", async () => {
    const { store, survivor, duplicate } = seededStore();
    const report = await mergeVehicleInto(store, survivor, duplicate);
    const conns = store.rowsOn("vehicle_connections", "vehicle_id", "veh-old");
    expect(conns).toHaveLength(1);
    expect(conns[0].id).toBe("conn-old");
    expect(report.droppedConnections).toBe(1);
  });

  it("moves the duplicate's connection over when the survivor has none", async () => {
    const { store, survivor, duplicate } = seededStore();
    store.children.set(
      "vehicle_connections",
      (store.children.get("vehicle_connections") ?? []).filter(
        (r) => r.id !== "conn-old",
      ),
    );
    const report = await mergeVehicleInto(store, survivor, duplicate);
    const conns = store.rowsOn("vehicle_connections", "vehicle_id", "veh-old");
    expect(conns).toHaveLength(1);
    expect(conns[0].id).toBe("conn-new");
    expect(report.repointed["vehicle_connections"]).toBe(1);
    expect(report.droppedConnections).toBe(0);
  });

  it("fills the survivor's gaps and carries the photo over with a storage move", async () => {
    const { store, survivor, duplicate } = seededStore();
    const report = await mergeVehicleInto(store, survivor, duplicate);
    const kept = store.vehicles.get("veh-old")!;
    expect(kept.nickname).toBe("Daily");
    expect(kept.photo_url).toBe("user-1/veh-old/photo.jpg");
    expect(store.storageMoves).toEqual([
      { from: "user-1/veh-new/photo.jpg", to: "user-1/veh-old/photo.jpg" },
    ]);
    expect(report.filledFields).toContain("nickname");
    expect(report.filledFields).toContain("photo_url");
  });

  it("without a storage mover the photo path is kept and noted, never lost", async () => {
    const { store, survivor, duplicate } = seededStore(false);
    const report = await mergeVehicleInto(store, survivor, duplicate);
    const kept = store.vehicles.get("veh-old")!;
    expect(kept.photo_url).toBe("user-1/veh-new/photo.jpg");
    expect(report.storageMoves).toEqual([]);
    expect(report.notes.join(" ")).toMatch(/existing storage path/);
  });

  it("never overwrites a survivor field that already has a value", async () => {
    const { store, survivor, duplicate } = seededStore();
    survivor.nickname = "Track Car";
    store.addVehicle(survivor);
    await mergeVehicleInto(store, survivor, duplicate);
    expect(store.vehicles.get("veh-old")!.nickname).toBe("Track Car");
  });
});

describe("mergeDuplicateGroup", () => {
  it("folds a three-row group into the oldest record", async () => {
    const store = new MemoryStore();
    const survivor = vehicle({});
    const dup1 = vehicle({ id: "veh-mid", created_at: "2026-01-20T00:00:00Z" });
    const dup2 = vehicle({ id: "veh-new", created_at: "2026-02-01T00:00:00Z" });
    store.addVehicle(survivor);
    store.addVehicle(dup1);
    store.addVehicle(dup2);
    store.addChildren("vehicle_mileage_readings", [
      { id: "r1", vehicle_id: "veh-mid" },
      { id: "r2", vehicle_id: "veh-new" },
    ]);
    const reports = await mergeDuplicateGroup(store, {
      survivor,
      duplicates: [dup1, dup2],
    });
    expect(reports).toHaveLength(2);
    expect([...store.vehicles.keys()]).toEqual(["veh-old"]);
    expect(store.rowsOn("vehicle_mileage_readings", "vehicle_id", "veh-old")).toHaveLength(2);
  });
});
