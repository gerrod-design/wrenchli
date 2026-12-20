// Smartcar API v2.0 client core for the smartcar-connect edge function.
// Pure and dependency-injected (every call takes a fetch function) so the
// whole contract is proof-tested under proofs/ with mocked wiring — no
// network, no real Smartcar account. The Deno wrapper (index.ts) passes
// the real fetch. Token values flow through here and into the database
// layer only; nothing in this module logs.
//
// Contract source: Smartcar's public API documentation (v2.0), checked
// Dec 19, 2026. See smartcar-integration-spec.md section 7.

export const SMARTCAR_CONNECT_ORIGIN = "https://connect.smartcar.com";
export const SMARTCAR_AUTH_ORIGIN = "https://auth.smartcar.com";
export const SMARTCAR_API_ORIGIN = "https://api.smartcar.com";
export const SMARTCAR_API_VERSION = "v2.0";

// The entire permission ask. Read-only, no location, no commands —
// enforced here, in one place, and asserted by the proofs.
export const SMARTCAR_SCOPES = [
  "read_vehicle_info",
  "read_odometer",
  "read_fuel",
  "read_battery",
  "read_tires",
] as const;

export type SmartcarMode = "live" | "test";

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires (Smartcar: 7200). */
  expiresIn: number;
}

export interface VehicleAttributes {
  id: string;
  make: string;
  model: string;
  year: number;
}

export interface AttributeReading<T> {
  value: T;
  /** ISO timestamp of when the car generated the data, if Smartcar sent it. */
  dataAge: string | null;
}

export type FetchFn = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export class SmartcarError extends Error {
  status: number;
  type: string | null;
  constructor(status: number, message: string, type: string | null = null) {
    super(message);
    this.name = "SmartcarError";
    this.status = status;
    this.type = type;
  }
}

async function readError(res: Response): Promise<SmartcarError> {
  let type: string | null = null;
  let message = `Smartcar request failed (${res.status})`;
  try {
    const body = await res.json();
    if (body && typeof body === "object") {
      const b = body as Record<string, unknown>;
      if (typeof b.type === "string") type = b.type;
      if (typeof b.message === "string") message = b.message;
      else if (typeof b.error_description === "string") {
        message = b.error_description;
      } else if (typeof b.error === "string") message = b.error;
    }
  } catch {
    // Non-JSON error body: keep the generic message.
  }
  return new SmartcarError(res.status, message, type);
}

function basicAuth(clientId: string, clientSecret: string): string {
  return "Basic " + btoa(`${clientId}:${clientSecret}`);
}

async function tokenRequest(
  fetchFn: FetchFn,
  clientId: string,
  clientSecret: string,
  params: Record<string, string>,
): Promise<TokenSet> {
  const res = await fetchFn(`${SMARTCAR_AUTH_ORIGIN}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: basicAuth(clientId, clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params).toString(),
  });
  if (!res.ok) throw await readError(res);
  const body = (await res.json()) as Record<string, unknown>;
  if (
    typeof body.access_token !== "string" ||
    typeof body.refresh_token !== "string"
  ) {
    throw new SmartcarError(502, "Smartcar token response was malformed");
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresIn:
      typeof body.expires_in === "number" ? body.expires_in : 7200,
  };
}

export function exchangeCode(
  fetchFn: FetchFn,
  args: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    code: string;
  },
): Promise<TokenSet> {
  return tokenRequest(fetchFn, args.clientId, args.clientSecret, {
    grant_type: "authorization_code",
    code: args.code,
    redirect_uri: args.redirectUri,
  });
}

export function refreshTokens(
  fetchFn: FetchFn,
  args: { clientId: string; clientSecret: string; refreshToken: string },
): Promise<TokenSet> {
  return tokenRequest(fetchFn, args.clientId, args.clientSecret, {
    grant_type: "refresh_token",
    refresh_token: args.refreshToken,
  });
}

async function apiGet<T>(
  fetchFn: FetchFn,
  accessToken: string,
  path: string,
): Promise<AttributeReading<T>> {
  const res = await fetchFn(
    `${SMARTCAR_API_ORIGIN}/${SMARTCAR_API_VERSION}${path}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        // US product: miles, psi, gallons.
        "sc-unit-system": "imperial",
      },
    },
  );
  if (!res.ok) throw await readError(res);
  const value = (await res.json()) as T;
  return { value, dataAge: res.headers.get("sc-data-age") };
}

export async function listVehicles(
  fetchFn: FetchFn,
  accessToken: string,
): Promise<string[]> {
  const { value } = await apiGet<{ vehicles?: unknown }>(
    fetchFn,
    accessToken,
    "/vehicles",
  );
  if (!Array.isArray(value.vehicles)) return [];
  return value.vehicles.filter((v): v is string => typeof v === "string");
}

export async function getVehicleAttributes(
  fetchFn: FetchFn,
  accessToken: string,
  vehicleId: string,
): Promise<VehicleAttributes> {
  const { value } = await apiGet<Record<string, unknown>>(
    fetchFn,
    accessToken,
    `/vehicles/${vehicleId}`,
  );
  return {
    id: typeof value.id === "string" ? value.id : vehicleId,
    make: typeof value.make === "string" ? value.make : "",
    model: typeof value.model === "string" ? value.model : "",
    year: typeof value.year === "number" ? value.year : 0,
  };
}

export async function getPermissions(
  fetchFn: FetchFn,
  accessToken: string,
  vehicleId: string,
): Promise<string[]> {
  const { value } = await apiGet<{ permissions?: unknown }>(
    fetchFn,
    accessToken,
    `/vehicles/${vehicleId}/permissions`,
  );
  if (!Array.isArray(value.permissions)) return [];
  return value.permissions.filter(
    (p): p is string => typeof p === "string",
  );
}

export interface OdometerValue {
  distanceMiles: number;
}
export interface FuelValue {
  percentRemaining: number | null;
  rangeMiles: number | null;
  amountRemainingGallons: number | null;
}
export interface BatteryValue {
  percentRemaining: number | null;
  rangeMiles: number | null;
}
export interface TirePressureValue {
  frontLeftPsi: number | null;
  frontRightPsi: number | null;
  backLeftPsi: number | null;
  backRightPsi: number | null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function getOdometer(
  fetchFn: FetchFn,
  accessToken: string,
  vehicleId: string,
): Promise<AttributeReading<OdometerValue>> {
  return apiGet<Record<string, unknown>>(
    fetchFn,
    accessToken,
    `/vehicles/${vehicleId}/odometer`,
  ).then(({ value, dataAge }) => ({
    dataAge,
    value: { distanceMiles: num(value.distance) ?? 0 },
  }));
}

export function getFuel(
  fetchFn: FetchFn,
  accessToken: string,
  vehicleId: string,
): Promise<AttributeReading<FuelValue>> {
  return apiGet<Record<string, unknown>>(
    fetchFn,
    accessToken,
    `/vehicles/${vehicleId}/fuel`,
  ).then(({ value, dataAge }) => ({
    dataAge,
    value: {
      percentRemaining: num(value.percentRemaining),
      rangeMiles: num(value.range),
      amountRemainingGallons: num(value.amountRemaining),
    },
  }));
}

export function getBattery(
  fetchFn: FetchFn,
  accessToken: string,
  vehicleId: string,
): Promise<AttributeReading<BatteryValue>> {
  return apiGet<Record<string, unknown>>(
    fetchFn,
    accessToken,
    `/vehicles/${vehicleId}/battery`,
  ).then(({ value, dataAge }) => ({
    dataAge,
    value: {
      percentRemaining: num(value.percentRemaining),
      rangeMiles: num(value.range),
    },
  }));
}

export function getTirePressure(
  fetchFn: FetchFn,
  accessToken: string,
  vehicleId: string,
): Promise<AttributeReading<TirePressureValue>> {
  return apiGet<Record<string, unknown>>(
    fetchFn,
    accessToken,
    `/vehicles/${vehicleId}/tires/pressure`,
  ).then(({ value, dataAge }) => ({
    dataAge,
    value: {
      frontLeftPsi: num(value.frontLeft),
      frontRightPsi: num(value.frontRight),
      backLeftPsi: num(value.backLeft),
      backRightPsi: num(value.backRight),
    },
  }));
}

/**
 * Revoke this application's access to the vehicle at Smartcar
 * (DELETE /vehicles/{id}/application). Returns true on success.
 * Never throws — disconnect is best-effort at the provider; local
 * revocation in the handler is authoritative.
 */
export async function disconnectVehicle(
  fetchFn: FetchFn,
  accessToken: string,
  vehicleId: string,
): Promise<boolean> {
  try {
    const res = await fetchFn(
      `${SMARTCAR_API_ORIGIN}/${SMARTCAR_API_VERSION}/vehicles/${vehicleId}/application`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------
// Connect URL + signed state
// ---------------------------------------------------------------------

export function buildConnectUrl(args: {
  clientId: string;
  redirectUri: string;
  state: string;
  mode: SmartcarMode;
}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: args.clientId,
    redirect_uri: args.redirectUri,
    scope: SMARTCAR_SCOPES.join(" "),
    state: args.state,
    mode: args.mode,
  });
  return `${SMARTCAR_CONNECT_ORIGIN}/oauth/redirect?${params.toString()}`;
}

export interface StatePayload {
  uid: string;
  vid: string;
  /** Expiry, epoch milliseconds. */
  exp: number;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function createStateToken(
  payload: StatePayload,
  secret: string,
): Promise<string> {
  const body = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(body),
  );
  return `${body}.${base64UrlEncode(new Uint8Array(sig))}`;
}

export async function verifyStateToken(
  token: string,
  secret: string,
  nowMs: number,
): Promise<StatePayload | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  try {
    const key = await hmacKey(secret);
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(sig) as BufferSource,
      new TextEncoder().encode(body),
    );
    if (!ok) return null;
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(body)),
    ) as StatePayload;
    if (
      typeof payload.uid !== "string" ||
      typeof payload.vid !== "string" ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }
    if (payload.exp <= nowMs) return null;
    return payload;
  } catch {
    return null;
  }
}
