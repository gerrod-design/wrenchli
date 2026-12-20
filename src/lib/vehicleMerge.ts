// Merging duplicate Garage vehicles: one vehicle, one description.
//
// Detection lives in src/lib/vehicleIdentity.ts (findDuplicateVinGroups
// / DUPLICATE_VIN_DETECTION_SQL). This module is the repair: fold a
// duplicate user_vehicles row into the survivor (the oldest record),
// re-pointing every child record first so nothing the owner collected
// is lost, and only then remove the duplicate row.
//
// Safety rules baked in:
// - The survivor is never deleted and never has a non-null field
//   overwritten; the duplicate only fills gaps.
// - Child tables whose rows are unique per vehicle on some key
//   (recall alerts per campaign, current condition checks per key,
//   the connected-car connection) are de-duplicated, not blindly
//   re-pointed: a blind UPDATE would fail on the unique index, and
//   the survivor's copy of the same fact is the one that stays.
// - Tables whose foreign key is ON DELETE SET NULL (assessment
//   handoffs, dossier shares, proactive messages) are re-pointed too —
//   letting the delete null them would silently unlink assessments
//   from the vehicle they belong to.
// - The duplicate row is deleted LAST, after every re-point succeeds.
// - Diagnostic sessions themselves reference the legacy `vehicles`
//   table; the Garage-facing link from a session to a vehicle is
//   assessment_handoffs.user_vehicle_id, which is re-pointed here.
//
// The executor runs against a small store interface so the whole merge
// is testable without a database; a production runner implements the
// same interface over Supabase. Storage objects (the owner photo lives
// at <user-id>/<vehicle-id>/<file>) are moved through the optional
// moveStorageObject step; without it the photo path is left as-is —
// the object still exists, only its folder name keeps the old id.

export interface MergeVehicleRow {
  id: string;
  created_at: string;
  photo_url?: string | null;
  vin_decoded_at?: string | null;
  [key: string]: unknown;
}

export type MergeChildRow = { id: string; [key: string]: unknown };

export interface VehicleMergeStore {
  /** All rows in `table` whose `column` points at `vehicleId`. */
  listChildren(
    table: string,
    column: string,
    vehicleId: string,
  ): Promise<MergeChildRow[]>;
  /** Point the given rows at another vehicle. */
  repointChildren(
    table: string,
    column: string,
    rowIds: string[],
    toVehicleId: string,
  ): Promise<void>;
  /** Remove rows outright (used only for proven duplicate facts). */
  deleteChildren(table: string, rowIds: string[]): Promise<void>;
  updateVehicle(vehicleId: string, patch: Record<string, unknown>): Promise<void>;
  deleteVehicle(vehicleId: string): Promise<void>;
  /** Optional: move a storage object (owner photo) to a new path. */
  moveStorageObject?(fromPath: string, toPath: string): Promise<void>;
}

interface ChildTableSpec {
  table: string;
  column: string;
  /**
   * For tables unique per vehicle on a fact key: return the key two
   * rows must share to be the same fact, or null when the row always
   * re-points. On a key collision the duplicate's row is dropped and
   * the survivor's stays.
   */
  dedupeKey?: (row: MergeChildRow) => string | null;
}

const REPOINT_TABLES: ChildTableSpec[] = [
  { table: "maintenance_records", column: "vehicle_id" },
  { table: "vehicle_value_history", column: "vehicle_id" },
  { table: "proactive_insights", column: "vehicle_id" },
  { table: "market_value_alerts", column: "vehicle_id" },
  { table: "maintenance_alerts", column: "vehicle_id" },
  { table: "vehicle_timeline_events", column: "vehicle_id" },
  { table: "vehicle_baselines", column: "vehicle_id" },
  { table: "vehicle_baseline_responses", column: "vehicle_id" },
  { table: "vehicle_documents", column: "vehicle_id" },
  { table: "vehicle_share_permissions", column: "vehicle_id" },
  { table: "journey_plans", column: "vehicle_id" },
  { table: "vehicle_service_contracts", column: "vehicle_id" },
  { table: "vehicle_recall_checks", column: "vehicle_id" },
  { table: "vehicle_mileage_readings", column: "vehicle_id" },
  { table: "vehicle_mileage_reading_disputes", column: "vehicle_id" },
  { table: "scan_reports", column: "vehicle_id" },
  // ON DELETE SET NULL in the schema — re-pointed so the link survives.
  { table: "assessment_handoffs", column: "user_vehicle_id" },
  { table: "shop_dossier_shares", column: "user_vehicle_id" },
  { table: "proactive_messages", column: "vehicle_id" },
];

const DEDUPE_TABLES: ChildTableSpec[] = [
  {
    table: "recall_alerts",
    column: "vehicle_id",
    // UNIQUE(vehicle_id, campaign_number) and UNIQUE(vehicle_id, nhtsa_id).
    dedupeKey: (row) =>
      row.campaign_number
        ? `campaign:${row.campaign_number}`
        : row.nhtsa_id
          ? `nhtsa:${row.nhtsa_id}`
          : null,
  },
  {
    table: "vehicle_condition_checks",
    column: "vehicle_id",
    // UNIQUE(vehicle_id, check_key) only where baseline_id is null;
    // baseline-linked checks key on their baseline and move freely.
    dedupeKey: (row) =>
      row.baseline_id == null && row.check_key
        ? `check:${row.check_key}`
        : null,
  },
];

/** Scalar fields the duplicate may fill when the survivor's are empty. */
const FILL_FIELDS = [
  "nickname",
  "color",
  "body_type",
  "engine",
  "transmission",
  "drive_type",
  "fuel_type",
  "location_zip",
  "purchase_date",
  "purchase_price",
  "purchase_mileage",
  "driving_style",
  "annual_mileage_estimate",
  "usage_type",
  "trim",
] as const;

/** The VIN-decode identity block, carried over as one unit. */
const DECODE_FIELDS = [
  "vin_decoded_line",
  "vin_decoded_trim",
  "vin_decoded_series",
  "vin_decoded_body",
  "vin_decoded_drivetrain",
  "vin_decoded_year",
  "vin_decoded_make",
  "vin_decode_provider",
  "vin_decoded_at",
  "vin_trim_known_gap",
] as const;

export interface MergeReport {
  survivorId: string;
  removedVehicleId: string;
  repointed: Record<string, number>;
  droppedDuplicateRows: Record<string, number>;
  droppedConnections: number;
  filledFields: string[];
  storageMoves: { from: string; to: string }[];
  notes: string[];
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === "";
}

async function repointTable(
  store: VehicleMergeStore,
  spec: ChildTableSpec,
  survivor: MergeVehicleRow,
  duplicate: MergeVehicleRow,
  report: MergeReport,
): Promise<void> {
  const dupRows = await store.listChildren(spec.table, spec.column, duplicate.id);
  if (dupRows.length === 0) return;

  let toMove = dupRows;
  if (spec.dedupeKey) {
    const survivorRows = await store.listChildren(
      spec.table,
      spec.column,
      survivor.id,
    );
    const survivorKeys = new Set(
      survivorRows
        .map((r) => spec.dedupeKey!(r))
        .filter((k): k is string => k !== null),
    );
    const toDrop: MergeChildRow[] = [];
    toMove = [];
    for (const row of dupRows) {
      const key = spec.dedupeKey(row);
      if (key !== null && survivorKeys.has(key)) toDrop.push(row);
      else toMove.push(row);
    }
    if (toDrop.length > 0) {
      await store.deleteChildren(
        spec.table,
        toDrop.map((r) => r.id),
      );
      report.droppedDuplicateRows[spec.table] = toDrop.length;
    }
  }

  if (toMove.length > 0) {
    await store.repointChildren(
      spec.table,
      spec.column,
      toMove.map((r) => r.id),
      survivor.id,
    );
    report.repointed[spec.table] = toMove.length;
  }
}

/**
 * Fold `duplicate` into `survivor` and remove the duplicate row.
 * Callers pick the survivor with pickSurvivor (oldest record) from
 * vehicleIdentity. The two rows must belong to the same owner and carry
 * the same VIN — this function trusts the detection that produced them
 * and does not re-check identity.
 */
export async function mergeVehicleInto(
  store: VehicleMergeStore,
  survivor: MergeVehicleRow,
  duplicate: MergeVehicleRow,
): Promise<MergeReport> {
  const report: MergeReport = {
    survivorId: survivor.id,
    removedVehicleId: duplicate.id,
    repointed: {},
    droppedDuplicateRows: {},
    droppedConnections: 0,
    filledFields: [],
    storageMoves: [],
    notes: [],
  };

  // 1. Connected-car connection: unique per vehicle. The survivor's
  //    connection wins; the duplicate's is dropped (its tokens die
  //    with the row, which is the safe direction). If only the
  //    duplicate is connected, its connection moves over.
  const survivorConns = await store.listChildren(
    "vehicle_connections",
    "vehicle_id",
    survivor.id,
  );
  const dupConns = await store.listChildren(
    "vehicle_connections",
    "vehicle_id",
    duplicate.id,
  );
  if (dupConns.length > 0) {
    if (survivorConns.length > 0) {
      await store.deleteChildren(
        "vehicle_connections",
        dupConns.map((r) => r.id),
      );
      report.droppedConnections = dupConns.length;
      report.notes.push(
        "Both records had a car connection; the survivor's was kept and the duplicate's was removed. Reconnecting is not needed.",
      );
    } else {
      await store.repointChildren(
        "vehicle_connections",
        "vehicle_id",
        dupConns.map((r) => r.id),
        survivor.id,
      );
      report.repointed["vehicle_connections"] = dupConns.length;
    }
  }

  // 2. De-duplicating tables, then plain re-point tables.
  for (const spec of DEDUPE_TABLES) {
    await repointTable(store, spec, survivor, duplicate, report);
  }
  for (const spec of REPOINT_TABLES) {
    await repointTable(store, spec, survivor, duplicate, report);
  }

  // 3. Fill the survivor's gaps from the duplicate, including the
  //    owner photo and the VIN-decode block.
  const patch: Record<string, unknown> = {};
  for (const field of FILL_FIELDS) {
    if (isEmpty(survivor[field]) && !isEmpty(duplicate[field])) {
      patch[field] = duplicate[field];
      report.filledFields.push(field);
    }
  }
  if (isEmpty(survivor.vin_decoded_at) && !isEmpty(duplicate.vin_decoded_at)) {
    for (const field of DECODE_FIELDS) {
      if (!isEmpty(duplicate[field])) patch[field] = duplicate[field];
    }
    report.filledFields.push("vin_decoded_*");
  }
  if (isEmpty(survivor.photo_url) && !isEmpty(duplicate.photo_url)) {
    const from = String(duplicate.photo_url);
    let to = from;
    if (store.moveStorageObject && from.includes(`/${duplicate.id}/`)) {
      to = from.replace(`/${duplicate.id}/`, `/${survivor.id}/`);
      await store.moveStorageObject(from, to);
      report.storageMoves.push({ from, to });
    } else if (!store.moveStorageObject) {
      report.notes.push(
        "The duplicate's photo was kept at its existing storage path; the file still exists, only its folder keeps the removed vehicle's id.",
      );
    }
    patch.photo_url = to;
    report.filledFields.push("photo_url");
  } else if (!isEmpty(survivor.photo_url) && !isEmpty(duplicate.photo_url)) {
    report.notes.push(
      "Both records had a photo; the survivor's was kept. The duplicate's photo file remains in storage, unlinked, for manual review.",
    );
  }
  if (Object.keys(patch).length > 0) {
    await store.updateVehicle(survivor.id, patch);
  }

  // 4. Only now — every child re-pointed — remove the duplicate row.
  await store.deleteVehicle(duplicate.id);

  return report;
}

/**
 * Fold a whole duplicate group (from findDuplicateVinGroups) into its
 * survivor, one duplicate at a time. Returns one report per duplicate.
 */
export async function mergeDuplicateGroup(
  store: VehicleMergeStore,
  group: { survivor: MergeVehicleRow; duplicates: MergeVehicleRow[] },
): Promise<MergeReport[]> {
  const reports: MergeReport[] = [];
  for (const duplicate of group.duplicates) {
    reports.push(await mergeVehicleInto(store, group.survivor, duplicate));
  }
  return reports;
}
