// smartcar-connect — Deno wrapper. Thin by design: CORS, rate limit,
// caller resolution from the JWT, and the Supabase-backed database
// implementation. All behavior lives in handler.ts (proof-tested).
//
// Secrets (project-level, set at go-live — see spec section 11):
//   SMARTCAR_CLIENT_ID, SMARTCAR_CLIENT_SECRET, SMARTCAR_REDIRECT_URI
//   SMARTCAR_STATE_SECRET (optional; falls back to the service role key)
//   SMARTCAR_MODE = "test" only while testing against simulated vehicles.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import {
  checkRateLimit,
  getRateLimitHeaders,
  getRateLimitIdentifier,
  RATE_LIMITS,
} from "../_shared/rate-limit.ts";
import { mergeSecurityHeaders } from "../_shared/security-headers.ts";
import {
  createSmartcarHandler,
  type ConnectionRow,
  type SmartcarDb,
} from "./handler.ts";

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const headers = mergeSecurityHeaders(getCorsHeaders(origin));

  const optionsResp = handleCorsOptions(req);
  if (optionsResp) return optionsResp;

  if (req.method !== "POST") {
    return jsonResponse(405, { error: "Method not allowed" }, headers);
  }

  const rateLimitId = getRateLimitIdentifier(req);
  const rateResult = await checkRateLimit(rateLimitId, RATE_LIMITS.STANDARD);
  if (!rateResult.allowed) {
    return jsonResponse(429, { error: "Rate limit exceeded" }, {
      ...headers,
      ...getRateLimitHeaders(
        RATE_LIMITS.STANDARD.maxRequests,
        rateResult.remaining,
        rateResult.resetTime,
      ),
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  // Resolve the caller from their JWT (assessment-handoff pattern).
  const presented = (req.headers.get("Authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!presented) {
    return jsonResponse(401, { error: "Sign in required." }, headers);
  }
  const anonClient = createClient(supabaseUrl, anonKey);
  const { data: userData, error: userError } =
    await anonClient.auth.getUser(presented);
  if (userError || !userData?.user) {
    return jsonResponse(401, { error: "Sign in required." }, headers);
  }
  const userId = userData.user.id;

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const db: SmartcarDb = {
    async getVehicle(vehicleId) {
      const { data } = await service
        .from("user_vehicles")
        .select("id, user_id, year, make, model")
        .eq("id", vehicleId)
        .maybeSingle();
      return data ?? null;
    },
    async getConnectionByVehicle(vehicleId) {
      const { data } = await service
        .from("vehicle_connections")
        .select("*")
        .eq("vehicle_id", vehicleId)
        .maybeSingle();
      return (data as ConnectionRow | null) ?? null;
    },
    async upsertConnection(row) {
      const { data, error } = await service
        .from("vehicle_connections")
        .upsert(row, { onConflict: "vehicle_id" })
        .select("*")
        .single();
      if (error) throw new Error(`connection upsert failed: ${error.message}`);
      return data as ConnectionRow;
    },
    async updateConnection(id, patch) {
      const { data, error } = await service
        .from("vehicle_connections")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id)
        .select("*")
        .single();
      if (error) throw new Error(`connection update failed: ${error.message}`);
      return data as ConnectionRow;
    },
    async getLatestConnectedReading(vehicleId) {
      const { data } = await service
        .from("vehicle_mileage_readings")
        .select("odometer_miles, reading_date")
        .eq("vehicle_id", vehicleId)
        .eq("source", "connected_car")
        .eq("status", "current")
        .order("reading_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data ?? null;
    },
    async insertMileageReading(reading) {
      const { error } = await service
        .from("vehicle_mileage_readings")
        .insert(reading);
      if (error) {
        throw new Error(`mileage reading insert failed: ${error.message}`);
      }
    },
  };

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(400, { error: "Invalid JSON body." }, headers);
  }

  const handler = createSmartcarHandler({
    fetchFn: (input, init) => fetch(input, init),
    db,
    clientId: Deno.env.get("SMARTCAR_CLIENT_ID") ?? null,
    clientSecret: Deno.env.get("SMARTCAR_CLIENT_SECRET") ?? null,
    redirectUri: Deno.env.get("SMARTCAR_REDIRECT_URI") ?? null,
    stateSecret:
      Deno.env.get("SMARTCAR_STATE_SECRET") ?? (serviceRoleKey || null),
    mode: Deno.env.get("SMARTCAR_MODE") === "test" ? "test" : "live",
    now: () => new Date(),
  });

  try {
    const result = await handler(userId, body);
    return jsonResponse(result.status, result.body, headers);
  } catch (err) {
    console.error(
      "smartcar-connect unhandled error:",
      err instanceof Error ? err.message : "unknown",
    );
    return jsonResponse(
      500,
      { error: "Something went wrong. Your Garage is unchanged." },
      headers,
    );
  }
});
