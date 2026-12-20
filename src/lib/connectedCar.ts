// Connected-car (Smartcar) client library: the safe view of a
// vehicle_connections row, the plain-language permission list shown
// before the Connect button, and the fallback rule the Garage lives by —
// anything other than a live "connected" status means manual mileage,
// silently. Token fields do not exist in this module's types on purpose:
// the database never grants them to clients (see the 20261219120000
// migration), and this code never asks for them.

export interface ConnectedReadingsSnapshot {
  odometerMiles: number;
  fuel: {
    percentRemaining: number | null;
    rangeMiles: number | null;
    amountRemainingGallons: number | null;
  } | null;
  battery: {
    percentRemaining: number | null;
    rangeMiles: number | null;
  } | null;
  tires: {
    frontLeftPsi: number | null;
    frontRightPsi: number | null;
    backLeftPsi: number | null;
    backRightPsi: number | null;
  } | null;
  dataAge: string | null;
  fetchedAt: string;
}

export type ConnectionStatus = "connected" | "disconnected" | "error";

export interface VehicleConnectionView {
  id: string;
  vehicle_id: string;
  provider: string;
  provider_vehicle_id: string | null;
  scopes: string[];
  status: ConnectionStatus;
  last_readings: ConnectedReadingsSnapshot | null;
  last_reading_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

/** Columns the client is allowed to read — the token columns are not
 *  granted to any client role, and are never listed here. */
export const CONNECTION_SAFE_COLUMNS =
  "id, vehicle_id, provider, provider_vehicle_id, scopes, status, " +
  "last_readings, last_reading_at, last_error, created_at, updated_at";

/** The whole permission ask, in the order and words the driver sees it.
 *  Mirrors SMARTCAR_SCOPES in the edge function; the proofs assert the
 *  two lists agree. */
export const CONNECTION_PERMISSIONS: Array<{
  scope: string;
  label: string;
}> = [
  { scope: "read_vehicle_info", label: "Which car you connected" },
  { scope: "read_odometer", label: "Your mileage" },
  { scope: "read_fuel", label: "Your fuel level and range" },
  { scope: "read_battery", label: "Your battery level and range, if your car is electric or a hybrid" },
  { scope: "read_tires", label: "Your tire pressure" },
];

/** True only for a live connection. Every other state — no row,
 *  disconnected, error — is manual mode, and the UI must not treat it
 *  as a failure. */
export function isLiveConnection(
  view: VehicleConnectionView | null | undefined,
): boolean {
  return !!view && view.status === "connected";
}

export function formatSnapshotTime(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatPercent(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  return `${Math.round(value * 100)}%`;
}

export function formatRangeMiles(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  return `${Math.round(value)} mi`;
}

export function formatPsi(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  return `${Math.round(value)} psi`;
}
