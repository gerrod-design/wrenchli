// smartcar-connect handler: every action the Garage UI can take on a
// connected car. Pure and dependency-injected (database + fetch + clock)
// so it is proof-tested under proofs/ with mocked wiring, the same style
// as the MCP key-flow handler. index.ts wires the real Supabase clients.
//
// Security invariants (spec sections 5-6):
// - The caller is an authenticated user id resolved by index.ts; every
//   action re-checks that the caller owns the Garage vehicle.
// - Tokens are read and written here (service role) only. Every response
//   is the safe view: no token fields, ever.
// - Exchange fails closed: if the connected car does not match the Garage
//   vehicle, the tokens are discarded and nothing is stored.
// - Disconnect always revokes locally, even if Smartcar is unreachable.

import {
  buildConnectUrl,
  createStateToken,
  disconnectVehicle,
  exchangeCode,
  getBattery,
  getFuel,
  getOdometer,
  getPermissions,
  getTirePressure,
  getVehicleAttributes,
  listVehicles,
  refreshTokens,
  SmartcarError,
  SMARTCAR_SCOPES,
  verifyStateToken,
  type BatteryValue,
  type FetchFn,
  type FuelValue,
  type SmartcarMode,
  type TirePressureValue,
  type TokenSet,
  type VehicleAttributes,
} from "./smartcar.ts";

export interface ConnectionRow {
  id: string;
  user_id: string;
  vehicle_id: string;
  provider: string;
  provider_vehicle_id: string | null;
  access_token: string | null;
  refresh_token: string | null;
  token_expires_at: string | null;
  scopes: string[];
  status: "connected" | "disconnected" | "error";
  last_readings: ReadingsSnapshot | null;
  last_reading_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface GarageVehicleInfo {
  id: string;
  user_id: string;
  year: number;
  make: string;
  model: string;
}

export interface MileageReadingInsert {
  vehicle_id: string;
  owner_user_id: string;
  odometer_value: number;
  unit: "mi";
  odometer_miles: number;
  reading_date: string;
  source: "connected_car";
  source_detail: string;
  layer: "observed";
}

export interface ReadingsSnapshot {
  odometerMiles: number;
  fuel: FuelValue | null;
  battery: BatteryValue | null;
  tires: TirePressureValue | null;
  dataAge: string | null;
  fetchedAt: string;
}

export interface SmartcarDb {
  getVehicle(vehicleId: string): Promise<GarageVehicleInfo | null>;
  getConnectionByVehicle(
    vehicleId: string,
  ): Promise<ConnectionRow | null>;
  upsertConnection(
    row: Omit<ConnectionRow, "id" | "created_at" | "updated_at">,
  ): Promise<ConnectionRow>;
  updateConnection(
    id: string,
    patch: Partial<ConnectionRow>,
  ): Promise<ConnectionRow>;
  getLatestConnectedReading(
    vehicleId: string,
  ): Promise<{ odometer_miles: number; reading_date: string } | null>;
  insertMileageReading(reading: MileageReadingInsert): Promise<void>;
}

export interface SmartcarDeps {
  fetchFn: FetchFn;
  db: SmartcarDb;
  clientId: string | null;
  clientSecret: string | null;
  redirectUri: string | null;
  stateSecret: string | null;
  mode: SmartcarMode;
  now: () => Date;
}

export interface SafeConnectionView {
  id: string;
  vehicleId: string;
  provider: string;
  providerVehicleId: string | null;
  scopes: string[];
  status: ConnectionRow["status"];
  lastReadings: ReadingsSnapshot | null;
  lastReadingAt: string | null;
  lastError: string | null;
}

export function safeView(row: ConnectionRow): SafeConnectionView {
  return {
    id: row.id,
    vehicleId: row.vehicle_id,
    provider: row.provider,
    providerVehicleId: row.provider_vehicle_id,
    scopes: row.scopes,
    status: row.status,
    lastReadings: row.last_readings,
    lastReadingAt: row.last_reading_at,
    lastError: row.last_error,
  };
}

interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

const NOT_AVAILABLE =
  "Connected-car linking is not available yet. You can keep adding mileage by hand.";
const PLAIN_UNREACHABLE =
  "We could not reach your car just now. You can keep adding mileage by hand.";

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function dateOf(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : "";
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function vehicleMatches(
  garage: GarageVehicleInfo,
  attrs: VehicleAttributes,
): boolean {
  if (attrs.year !== garage.year) return false;
  if (norm(attrs.make) !== norm(garage.make)) return false;
  const a = norm(attrs.model);
  const b = norm(garage.model);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export function createSmartcarHandler(deps: SmartcarDeps) {
  const configured = Boolean(
    deps.clientId && deps.clientSecret && deps.redirectUri &&
      deps.stateSecret,
  );

  async function ownVehicle(
    userId: string,
    vehicleId: string,
  ): Promise<
    | { vehicle: GarageVehicleInfo }
    | { error: HandlerResult }
  > {
    const vehicle = await deps.db.getVehicle(vehicleId);
    if (!vehicle) {
      return {
        error: { status: 404, body: { error: "Vehicle not found." } },
      };
    }
    if (vehicle.user_id !== userId) {
      return {
        error: { status: 403, body: { error: "Not your vehicle." } },
      };
    }
    return { vehicle };
  }

  async function freshTokens(row: ConnectionRow): Promise<TokenSet> {
    const nowMs = deps.now().getTime();
    const expiresMs = row.token_expires_at
      ? new Date(row.token_expires_at).getTime()
      : 0;
    if (
      row.access_token &&
      row.refresh_token &&
      expiresMs - nowMs > 60_000
    ) {
      return {
        accessToken: row.access_token,
        refreshToken: row.refresh_token,
        expiresIn: Math.max(0, Math.floor((expiresMs - nowMs) / 1000)),
      };
    }
    if (!row.refresh_token) {
      throw new SmartcarError(401, "Connection has no refresh token");
    }
    const tokens = await refreshTokens(deps.fetchFn, {
      clientId: deps.clientId!,
      clientSecret: deps.clientSecret!,
      refreshToken: row.refresh_token,
    });
    await deps.db.updateConnection(row.id, {
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      token_expires_at: new Date(
        nowMs + tokens.expiresIn * 1000,
      ).toISOString(),
    });
    return tokens;
  }

  /** Fetch all readings and persist them. Throws only when the odometer
   *  read itself fails; fuel/battery/tires are independently optional. */
  async function pullReadings(
    vehicle: GarageVehicleInfo,
    row: ConnectionRow,
    tokens: TokenSet,
  ): Promise<ReadingsSnapshot> {
    const providerVehicleId = row.provider_vehicle_id!;
    const odo = await getOdometer(
      deps.fetchFn,
      tokens.accessToken,
      providerVehicleId,
    );
    const optional = async <T>(
      fn: () => Promise<{ value: T }>,
    ): Promise<T | null> => {
      try {
        return (await fn()).value;
      } catch {
        return null;
      }
    };
    const fuel = await optional(() =>
      getFuel(deps.fetchFn, tokens.accessToken, providerVehicleId)
    );
    const battery = await optional(() =>
      getBattery(deps.fetchFn, tokens.accessToken, providerVehicleId)
    );
    const tires = await optional(() =>
      getTirePressure(deps.fetchFn, tokens.accessToken, providerVehicleId)
    );

    const nowIso = deps.now().toISOString();
    const snapshot: ReadingsSnapshot = {
      odometerMiles: round2(odo.value.distanceMiles),
      fuel,
      battery,
      tires,
      dataAge: odo.dataAge,
      fetchedAt: nowIso,
    };

    const readingDate =
      dateOf(odo.dataAge ?? "") || dateOf(nowIso);
    const latest = await deps.db.getLatestConnectedReading(vehicle.id);
    const isDuplicate =
      latest !== null &&
      round2(Number(latest.odometer_miles)) === snapshot.odometerMiles &&
      latest.reading_date === readingDate;
    if (!isDuplicate) {
      await deps.db.insertMileageReading({
        vehicle_id: vehicle.id,
        owner_user_id: vehicle.user_id,
        odometer_value: snapshot.odometerMiles,
        unit: "mi",
        odometer_miles: snapshot.odometerMiles,
        reading_date: readingDate,
        source: "connected_car",
        source_detail:
          `Smartcar — ${vehicle.year} ${vehicle.make} ${vehicle.model}`,
        layer: "observed",
      });
    }

    await deps.db.updateConnection(row.id, {
      last_readings: snapshot,
      last_reading_at: nowIso,
      last_error: null,
      status: "connected",
    });
    return snapshot;
  }

  async function connectUrl(
    userId: string,
    body: Record<string, unknown>,
  ): Promise<HandlerResult> {
    if (!configured) {
      return { status: 503, body: { error: NOT_AVAILABLE } };
    }
    const vehicleId = body.vehicleId;
    if (typeof vehicleId !== "string") {
      return { status: 400, body: { error: "vehicleId is required." } };
    }
    const owned = await ownVehicle(userId, vehicleId);
    if ("error" in owned) return owned.error;
    const state = await createStateToken(
      {
        uid: userId,
        vid: vehicleId,
        exp: deps.now().getTime() + 10 * 60 * 1000,
      },
      deps.stateSecret!,
    );
    return {
      status: 200,
      body: {
        url: buildConnectUrl({
          clientId: deps.clientId!,
          redirectUri: deps.redirectUri!,
          state,
          mode: deps.mode,
        }),
      },
    };
  }

  async function exchange(
    userId: string,
    body: Record<string, unknown>,
  ): Promise<HandlerResult> {
    if (!configured) {
      return { status: 503, body: { error: NOT_AVAILABLE } };
    }
    const code = body.code;
    const state = body.state;
    if (typeof code !== "string" || typeof state !== "string") {
      return {
        status: 400,
        body: { error: "That connection link is incomplete. Please try again." },
      };
    }
    const payload = await verifyStateToken(
      state,
      deps.stateSecret!,
      deps.now().getTime(),
    );
    if (!payload) {
      return {
        status: 400,
        body: {
          error: "That connection link has expired. Please try again.",
        },
      };
    }
    if (payload.uid !== userId) {
      return { status: 403, body: { error: "Not your connection link." } };
    }
    const owned = await ownVehicle(userId, payload.vid);
    if ("error" in owned) return owned.error;
    const vehicle = owned.vehicle;

    let tokens: TokenSet;
    try {
      tokens = await exchangeCode(deps.fetchFn, {
        clientId: deps.clientId!,
        clientSecret: deps.clientSecret!,
        redirectUri: deps.redirectUri!,
        code,
      });
    } catch {
      return {
        status: 502,
        body: {
          error:
            "We could not complete the connection with your car maker. Nothing was saved.",
        },
      };
    }

    // Fail closed: the connected car must be the Garage vehicle on this
    // page. Tokens are discarded (never stored) unless exactly one
    // connected vehicle matches.
    let matched: VehicleAttributes | null = null;
    try {
      const ids = await listVehicles(deps.fetchFn, tokens.accessToken);
      const candidates: VehicleAttributes[] = [];
      for (const id of ids) {
        try {
          candidates.push(
            await getVehicleAttributes(deps.fetchFn, tokens.accessToken, id),
          );
        } catch {
          // An unreadable candidate cannot match; skip it.
        }
      }
      const matches = candidates.filter((c) => vehicleMatches(vehicle, c));
      if (matches.length === 1) matched = matches[0];
    } catch {
      matched = null;
    }
    if (!matched) {
      return {
        status: 422,
        body: {
          error:
            "The car you connected does not match this Garage vehicle, so nothing was saved. Please connect the car shown on this page.",
        },
      };
    }

    let scopes: string[] = [...SMARTCAR_SCOPES];
    try {
      scopes = await getPermissions(
        deps.fetchFn,
        tokens.accessToken,
        matched.id,
      );
    } catch {
      // Permissions read is informational; the requested set stands.
    }

    const nowIso = deps.now().toISOString();
    const row = await deps.db.upsertConnection({
      user_id: userId,
      vehicle_id: vehicle.id,
      provider: "smartcar",
      provider_vehicle_id: matched.id,
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      token_expires_at: new Date(
        deps.now().getTime() + tokens.expiresIn * 1000,
      ).toISOString(),
      scopes,
      status: "connected",
      last_readings: null,
      last_reading_at: null,
      last_error: null,
    });

    // First readings pull is best-effort: the connection stands even if
    // the car is asleep; the driver can refresh from the vehicle page.
    try {
      await pullReadings(vehicle, row, tokens);
    } catch {
      await deps.db.updateConnection(row.id, {
        last_error: PLAIN_UNREACHABLE,
      });
    }
    const fresh = await deps.db.getConnectionByVehicle(vehicle.id);
    return {
      status: 200,
      body: {
        vehicleId: vehicle.id,
        connection: fresh ? safeView(fresh) : safeView(row),
        connectedAt: nowIso,
      },
    };
  }

  async function refresh(
    userId: string,
    body: Record<string, unknown>,
  ): Promise<HandlerResult> {
    const vehicleId = body.vehicleId;
    if (typeof vehicleId !== "string") {
      return { status: 400, body: { error: "vehicleId is required." } };
    }
    const owned = await ownVehicle(userId, vehicleId);
    if ("error" in owned) return owned.error;

    const row = await deps.db.getConnectionByVehicle(vehicleId);
    if (!row || row.status !== "connected" || !row.refresh_token) {
      // Fallback: no live connection — the Garage stays on manual entry
      // and Smartcar is never called.
      return {
        status: 200,
        body: { connection: row ? safeView(row) : null, manual: true },
      };
    }
    if (!configured) {
      return {
        status: 200,
        body: { connection: safeView(row), manual: true },
      };
    }
    try {
      const tokens = await freshTokens(row);
      await pullReadings(owned.vehicle, row, tokens);
    } catch (err) {
      const authFailure =
        err instanceof SmartcarError &&
        (err.status === 400 || err.status === 401 || err.status === 403);
      const updated = await deps.db.updateConnection(row.id, {
        status: authFailure ? "error" : row.status,
        last_error: authFailure
          ? "Your car connection needs to be reconnected."
          : PLAIN_UNREACHABLE,
      });
      return {
        status: 200,
        body: { connection: safeView(updated), manual: true },
      };
    }
    const fresh = await deps.db.getConnectionByVehicle(vehicleId);
    return {
      status: 200,
      body: {
        connection: fresh ? safeView(fresh) : null,
        manual: false,
      },
    };
  }

  async function disconnect(
    userId: string,
    body: Record<string, unknown>,
  ): Promise<HandlerResult> {
    const vehicleId = body.vehicleId;
    if (typeof vehicleId !== "string") {
      return { status: 400, body: { error: "vehicleId is required." } };
    }
    const owned = await ownVehicle(userId, vehicleId);
    if ("error" in owned) return owned.error;

    const row = await deps.db.getConnectionByVehicle(vehicleId);
    if (!row) {
      return { status: 200, body: { connection: null } };
    }
    // Best-effort revocation at Smartcar. Local revocation below is
    // authoritative and happens regardless of the outcome here.
    if (configured && row.access_token && row.provider_vehicle_id) {
      try {
        const tokens = await freshTokens(row);
        await disconnectVehicle(
          deps.fetchFn,
          tokens.accessToken,
          row.provider_vehicle_id,
        );
      } catch {
        // Ignored: local revocation still stands.
      }
    }
    const updated = await deps.db.updateConnection(row.id, {
      access_token: null,
      refresh_token: null,
      token_expires_at: null,
      status: "disconnected",
      last_error: null,
    });
    return { status: 200, body: { connection: safeView(updated) } };
  }

  return async (
    userId: string,
    rawBody: unknown,
  ): Promise<HandlerResult> => {
    const body = (rawBody ?? {}) as Record<string, unknown>;
    const action = body.action;
    switch (action) {
      case "connect_url":
        return connectUrl(userId, body);
      case "exchange":
        return exchange(userId, body);
      case "refresh":
        return refresh(userId, body);
      case "disconnect":
        return disconnect(userId, body);
      default:
        return { status: 400, body: { error: "Unknown action." } };
    }
  };
}
