// End-to-end proofs for the Smartcar connected-car build, run against
// the built handler with the wiring layer mocked: no network, no real
// Smartcar account, no database. The mock fetch plays Smartcar's v2.0
// API from the public docs; the mock DB is an in-memory stand-in for the
// vehicle_connections table + the mileage ledger.
//
// Census note: every token and row in this file exists only in memory.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createSmartcarHandler,
  type ConnectionRow,
  type GarageVehicleInfo,
  type MileageReadingInsert,
  type SmartcarDb,
} from "../supabase/functions/smartcar-connect/handler.ts";
import {
  createStateToken,
  SMARTCAR_SCOPES,
  verifyStateToken,
} from "../supabase/functions/smartcar-connect/smartcar.ts";
import { CONNECTION_PERMISSIONS } from "../src/lib/connectedCar.ts";

const USER_A = "user-a";
const USER_B = "user-b";
const VEHICLE_ID = "garage-veh-1";
const SECRET = "test-state-secret";
const NOW = new Date("2026-12-19T15:00:00.000Z");

const GARAGE_BMW: GarageVehicleInfo = {
  id: VEHICLE_ID,
  user_id: USER_A,
  year: 2022,
  make: "BMW",
  model: "M850i",
};

interface World {
  handler: ReturnType<typeof createSmartcarHandler>;
  connections: Map<string, ConnectionRow>;
  readings: MileageReadingInsert[];
  fetchCalls: Array<{ method: string; url: string; body: string }>;
  setSmartcarVehicle: (v: { make: string; model: string; year: number }) => void;
  setOdometer: (distance: number, dataAge: string) => void;
  setDisconnectFails: (fails: boolean) => void;
  setNow: (d: Date) => void;
}

function makeWorld(): World {
  const connections = new Map<string, ConnectionRow>();
  const readings: MileageReadingInsert[] = [];
  const fetchCalls: World["fetchCalls"] = [];
  let tokenSerial = 0;
  let smartcarVehicle = { make: "BMW", model: "M850i", year: 2022 };
  let odometer = { distance: 28123.456, dataAge: "2026-12-19T14:03:00.000Z" };
  let disconnectFails = false;
  let now = new Date(NOW);

  const db: SmartcarDb = {
    getVehicle: (id) =>
      Promise.resolve(id === VEHICLE_ID ? { ...GARAGE_BMW } : null),
    getConnectionByVehicle: (vehicleId) =>
      Promise.resolve(connections.get(vehicleId) ?? null),
    upsertConnection: (row) => {
      const existing = connections.get(row.vehicle_id);
      const full: ConnectionRow = {
        ...row,
        id: existing?.id ?? "conn-1",
        created_at: existing?.created_at ?? now.toISOString(),
        updated_at: now.toISOString(),
      };
      connections.set(row.vehicle_id, full);
      return Promise.resolve(full);
    },
    updateConnection: (id, patch) => {
      for (const [key, row] of connections) {
        if (row.id === id) {
          const updated = { ...row, ...patch, updated_at: now.toISOString() };
          connections.set(key, updated);
          return Promise.resolve(updated);
        }
      }
      return Promise.reject(new Error("no such connection"));
    },
    getLatestConnectedReading: (vehicleId) => {
      const mine = readings.filter((r) => r.vehicle_id === vehicleId);
      if (mine.length === 0) return Promise.resolve(null);
      const latest = [...mine].sort((a, b) =>
        b.reading_date.localeCompare(a.reading_date),
      )[0];
      return Promise.resolve({
        odometer_miles: latest.odometer_miles,
        reading_date: latest.reading_date,
      });
    },
    insertMileageReading: (reading) => {
      readings.push(reading);
      return Promise.resolve();
    },
  };

  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    });

  const fetchFn = async (input: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    fetchCalls.push({ method, url: input, body });

    if (input === "https://auth.smartcar.com/oauth/token") {
      const params = new URLSearchParams(body);
      const grant = params.get("grant_type");
      if (grant === "authorization_code" && params.get("code") === "good-code") {
        tokenSerial += 1;
        return json(200, {
          access_token: `at-${tokenSerial}`,
          refresh_token: `rt-${tokenSerial}`,
          token_type: "Bearer",
          expires_in: 7200,
        });
      }
      if (
        grant === "refresh_token" &&
        params.get("refresh_token") === `rt-${tokenSerial}`
      ) {
        tokenSerial += 1;
        return json(200, {
          access_token: `at-${tokenSerial}`,
          refresh_token: `rt-${tokenSerial}`,
          token_type: "Bearer",
          expires_in: 7200,
        });
      }
      return json(400, { error: "invalid_grant" });
    }

    const api = "https://api.smartcar.com/v2.0";
    if (input === `${api}/vehicles`) {
      return json(200, { vehicles: ["sc-veh-1"], paging: { count: 1, offset: 0 } });
    }
    if (input === `${api}/vehicles/sc-veh-1`) {
      return json(200, { id: "sc-veh-1", ...smartcarVehicle });
    }
    if (input === `${api}/vehicles/sc-veh-1/permissions`) {
      return json(200, { permissions: [...SMARTCAR_SCOPES] });
    }
    if (input === `${api}/vehicles/sc-veh-1/odometer`) {
      return json(200, { distance: odometer.distance }, { "sc-data-age": odometer.dataAge });
    }
    if (input === `${api}/vehicles/sc-veh-1/fuel`) {
      return json(200, { percentRemaining: 0.62, range: 231.4, amountRemaining: 13.1 });
    }
    if (input === `${api}/vehicles/sc-veh-1/battery`) {
      return json(404, { type: "VEHICLE_NOT_CAPABLE", message: "not an EV" });
    }
    if (input === `${api}/vehicles/sc-veh-1/tires/pressure`) {
      return json(200, { frontLeft: 36.2, frontRight: 36.0, backLeft: 38.9, backRight: 39.1 });
    }
    if (input === `${api}/vehicles/sc-veh-1/application` && method === "DELETE") {
      if (disconnectFails) return json(503, { error: "unavailable" });
      return json(200, { status: "success" });
    }
    return json(404, { error: "not_found" });
  };

  const handler = createSmartcarHandler({
    fetchFn,
    db,
    clientId: "client-id-1",
    clientSecret: "client-secret-1",
    redirectUri: "https://wrenchli.net/garage/connect/callback",
    stateSecret: SECRET,
    mode: "live",
    now: () => now,
  });

  return {
    handler,
    connections,
    readings,
    fetchCalls,
    setSmartcarVehicle: (v) => {
      smartcarVehicle = v;
    },
    setOdometer: (distance, dataAge) => {
      odometer = { distance, dataAge };
    },
    setDisconnectFails: (f) => {
      disconnectFails = f;
    },
    setNow: (d) => {
      now = d;
    },
  };
}

async function connectHappyPath(world: World) {
  const urlRes = await world.handler(USER_A, {
    action: "connect_url",
    vehicleId: VEHICLE_ID,
  });
  expect(urlRes.status).toBe(200);
  const url = new URL((urlRes.body as { url: string }).url);
  const state = url.searchParams.get("state")!;
  const res = await world.handler(USER_A, {
    action: "exchange",
    code: "good-code",
    state,
  });
  return { url, state, res };
}

describe("connect URL and state", () => {
  it("builds a Connect URL with exactly the five read-only scopes", async () => {
    const world = makeWorld();
    const { url } = await connectHappyPath(world);
    expect(url.origin + url.pathname).toBe(
      "https://connect.smartcar.com/oauth/redirect",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("client-id-1");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://wrenchli.net/garage/connect/callback",
    );
    const scopes = (url.searchParams.get("scope") ?? "").split(" ").sort();
    expect(scopes).toEqual([...SMARTCAR_SCOPES].sort());
    expect(scopes).not.toContain("read_location");
    expect(scopes.join(" ")).not.toMatch(/control_/);
    // The client's permission list (what the driver reads) agrees.
    expect(CONNECTION_PERMISSIONS.map((p) => p.scope).sort()).toEqual(
      [...SMARTCAR_SCOPES].sort(),
    );
  });

  it("state round-trips and rejects tampering and expiry", async () => {
    const payload = { uid: USER_A, vid: VEHICLE_ID, exp: NOW.getTime() + 600_000 };
    const token = await createStateToken(payload, SECRET);
    expect(await verifyStateToken(token, SECRET, NOW.getTime())).toEqual(payload);
    const tampered = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
    expect(await verifyStateToken(tampered, SECRET, NOW.getTime())).toBeNull();
    expect(await verifyStateToken(token, "wrong-secret", NOW.getTime())).toBeNull();
    expect(
      await verifyStateToken(token, SECRET, NOW.getTime() + 601_000),
    ).toBeNull();
  });

  it("connect_url enforces ownership", async () => {
    const world = makeWorld();
    const notMine = await world.handler(USER_B, {
      action: "connect_url",
      vehicleId: VEHICLE_ID,
    });
    expect(notMine.status).toBe(403);
    const missing = await world.handler(USER_A, {
      action: "connect_url",
      vehicleId: "no-such-vehicle",
    });
    expect(missing.status).toBe(404);
  });
});

describe("exchange", () => {
  it("stores tokens server-side, writes a sourced ledger reading, and never returns tokens", async () => {
    const world = makeWorld();
    const { res } = await connectHappyPath(world);
    expect(res.status).toBe(200);
    expect((res.body as { vehicleId: string }).vehicleId).toBe(VEHICLE_ID);
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("at-1");
    expect(serialized).not.toContain("rt-1");

    const row = world.connections.get(VEHICLE_ID)!;
    expect(row.access_token).toBe("at-1");
    expect(row.refresh_token).toBe("rt-1");
    expect(row.provider_vehicle_id).toBe("sc-veh-1");
    expect(row.scopes.sort()).toEqual([...SMARTCAR_SCOPES].sort());
    expect(row.status).toBe("connected");

    expect(world.readings).toHaveLength(1);
    const reading = world.readings[0];
    expect(reading.source).toBe("connected_car");
    expect(reading.layer).toBe("observed");
    expect(reading.odometer_miles).toBe(28123.46);
    expect(reading.unit).toBe("mi");
    expect(reading.reading_date).toBe("2026-12-19"); // from sc-data-age
    expect(reading.source_detail).toBe("Smartcar — 2022 BMW M850i");
    expect(reading.owner_user_id).toBe(USER_A);

    // Snapshot: fuel + tires mapped, battery absent (gas car 404).
    expect(row.last_readings?.fuel?.percentRemaining).toBe(0.62);
    expect(row.last_readings?.tires?.frontLeftPsi).toBe(36.2);
    expect(row.last_readings?.battery).toBeNull();
  });

  it("rejects a tampered state and stores nothing", async () => {
    const world = makeWorld();
    const res = await world.handler(USER_A, {
      action: "exchange",
      code: "good-code",
      state: "aaaa.bbbb",
    });
    expect(res.status).toBe(400);
    expect(world.connections.size).toBe(0);
    expect(world.readings).toHaveLength(0);
  });

  it("rejects another user's state token", async () => {
    const world = makeWorld();
    const state = await createStateToken(
      { uid: USER_A, vid: VEHICLE_ID, exp: NOW.getTime() + 600_000 },
      SECRET,
    );
    const res = await world.handler(USER_B, {
      action: "exchange",
      code: "good-code",
      state,
    });
    expect(res.status).toBe(403);
    expect(world.connections.size).toBe(0);
  });

  it("fails closed when the connected car is not the Garage vehicle", async () => {
    const world = makeWorld();
    world.setSmartcarVehicle({ make: "Ford", model: "F-150", year: 2021 });
    const { res } = await connectHappyPath(world);
    expect(res.status).toBe(422);
    expect(world.connections.size).toBe(0);
    expect(world.readings).toHaveLength(0);
  });
});

describe("refresh", () => {
  it("refreshes an expired access token, dedupes an unchanged reading, and inserts a moved one", async () => {
    const world = makeWorld();
    await connectHappyPath(world);
    expect(world.readings).toHaveLength(1);

    // Three hours later: the 2-hour access token is expired.
    world.setNow(new Date("2026-12-19T18:00:00.000Z"));
    const again = await world.handler(USER_A, {
      action: "refresh",
      vehicleId: VEHICLE_ID,
    });
    expect(again.status).toBe(200);
    expect((again.body as { manual: boolean }).manual).toBe(false);
    const row = world.connections.get(VEHICLE_ID)!;
    expect(row.access_token).toBe("at-2");
    expect(row.refresh_token).toBe("rt-2");
    // Same odometer value + same dataAge date: no duplicate reading.
    expect(world.readings).toHaveLength(1);

    // The car moved; a new reading lands.
    world.setOdometer(28200.1, "2026-12-20T09:15:00.000Z");
    world.setNow(new Date("2026-12-20T10:00:00.000Z"));
    await world.handler(USER_A, { action: "refresh", vehicleId: VEHICLE_ID });
    expect(world.readings).toHaveLength(2);
    expect(world.readings[1].odometer_miles).toBe(28200.1);
    expect(world.readings[1].reading_date).toBe("2026-12-20");
  });

  it("marks the connection errored when the refresh token is dead, and stays manual", async () => {
    const world = makeWorld();
    await connectHappyPath(world);
    const row = world.connections.get(VEHICLE_ID)!;
    row.refresh_token = "rt-dead";
    row.access_token = "at-stale";
    row.token_expires_at = "2026-12-19T15:30:00.000Z";
    world.setNow(new Date("2026-12-19T16:00:00.000Z"));
    const res = await world.handler(USER_A, {
      action: "refresh",
      vehicleId: VEHICLE_ID,
    });
    expect(res.status).toBe(200);
    expect((res.body as { manual: boolean }).manual).toBe(true);
    const after = world.connections.get(VEHICLE_ID)!;
    expect(after.status).toBe("error");
    expect(after.last_error).toMatch(/reconnected/);
  });

  it("never calls Smartcar when there is no live connection (fallback)", async () => {
    const world = makeWorld();
    const res = await world.handler(USER_A, {
      action: "refresh",
      vehicleId: VEHICLE_ID,
    });
    expect(res.status).toBe(200);
    expect((res.body as { manual: boolean }).manual).toBe(true);
    expect((res.body as { connection: unknown }).connection).toBeNull();
    expect(world.fetchCalls).toHaveLength(0);
  });

  it("enforces ownership on refresh", async () => {
    const world = makeWorld();
    await connectHappyPath(world);
    const res = await world.handler(USER_B, {
      action: "refresh",
      vehicleId: VEHICLE_ID,
    });
    expect(res.status).toBe(403);
  });
});

describe("disconnect", () => {
  it("revokes at Smartcar and deletes the stored tokens", async () => {
    const world = makeWorld();
    await connectHappyPath(world);
    const res = await world.handler(USER_A, {
      action: "disconnect",
      vehicleId: VEHICLE_ID,
    });
    expect(res.status).toBe(200);
    expect(
      world.fetchCalls.some(
        (c) => c.method === "DELETE" && c.url.endsWith("/application"),
      ),
    ).toBe(true);
    const row = world.connections.get(VEHICLE_ID)!;
    expect(row.access_token).toBeNull();
    expect(row.refresh_token).toBeNull();
    expect(row.status).toBe("disconnected");
    // After disconnect, refresh is manual and makes no Smartcar calls.
    const callsBefore = world.fetchCalls.length;
    const after = await world.handler(USER_A, {
      action: "refresh",
      vehicleId: VEHICLE_ID,
    });
    expect((after.body as { manual: boolean }).manual).toBe(true);
    expect(world.fetchCalls.length).toBe(callsBefore);
  });

  it("still revokes locally when Smartcar is unreachable", async () => {
    const world = makeWorld();
    await connectHappyPath(world);
    world.setDisconnectFails(true);
    const res = await world.handler(USER_A, {
      action: "disconnect",
      vehicleId: VEHICLE_ID,
    });
    expect(res.status).toBe(200);
    const row = world.connections.get(VEHICLE_ID)!;
    expect(row.access_token).toBeNull();
    expect(row.refresh_token).toBeNull();
    expect(row.status).toBe("disconnected");
  });
});

describe("migration guarantees (static proof — no live database here)", () => {
  const sql = readFileSync(
    fileURLToPath(
      new URL(
        "../supabase/migrations/20261219120000_vehicle_connections.sql",
        import.meta.url,
      ),
    ),
    "utf8",
  );

  it("gives the owner a select policy on their own rows only", () => {
    expect(sql).toMatch(
      /CREATE POLICY "Owners can view own vehicle connections"[\s\S]*?FOR SELECT[\s\S]*?USING \(user_id = auth\.uid\(\)\)/,
    );
    // No client write policies exist for this table.
    expect(sql).not.toMatch(
      /CREATE POLICY[^;]*ON public\.vehicle_connections FOR (INSERT|UPDATE|DELETE)/,
    );
  });

  it("never grants the token columns to client roles", () => {
    expect(sql).toMatch(
      /REVOKE ALL ON public\.vehicle_connections FROM anon, authenticated/,
    );
    const grant = sql.match(/GRANT SELECT \(([\s\S]*?)\) ON public\.vehicle_connections TO authenticated/);
    expect(grant).not.toBeNull();
    expect(grant![1]).not.toContain("access_token");
    expect(grant![1]).not.toContain("refresh_token");
    expect(grant![1]).toContain("last_readings");
  });

  it("extends the mileage ledger source check with connected_car", () => {
    expect(sql).toContain("'connected_car'");
    expect(sql).toMatch(/vehicle_mileage_readings_source_check/);
  });
});
