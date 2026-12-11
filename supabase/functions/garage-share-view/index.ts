import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import {
  buildPurchaseBlock,
  displayVin,
  filterServiceRecords,
  filterTimelineEvents,
  includedSet,
  SHARE_BANNER,
  shareAvailability,
  type SharePermission,
} from "../_shared/share-view.ts";

// Public, view-only resolution of a Garage share link. The caller presents a
// token; only its SHA-256 hash is compared against the database. All include
// and redact switches are applied server-side before any data is returned.
// No Garage table is ever exposed directly to anonymous callers.

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);

  const optionsResp = handleCorsOptions(req);
  if (optionsResp) return optionsResp;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });

  try {
    if (req.method !== "POST") {
      return json({ status: "unavailable" }, 405);
    }

    const body = await req.json().catch(() => null);
    const token = body?.token;
    if (typeof token !== "string" || token.length < 16) {
      return json({ status: "unavailable" });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const tokenHash = await hashToken(token);
    const { data: share, error: shareError } = await supabase
      .from("vehicle_share_permissions")
      .select(
        "id, vehicle_id, grantee_email, expires_at, include_reported_history, " +
          "include_observed_condition, include_baselines, include_purchase_price, " +
          "redact_vin, redact_odometer, redact_documents, redact_source_names, status",
      )
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (shareError) throw shareError;
    if (!share) return json({ status: "unavailable" });

    const permission = share as SharePermission;
    const availability = shareAvailability(permission, new Date());

    // Every resolution of a real share link is logged, including attempts
    // against revoked or expired links.
    await supabase.from("vehicle_share_access_log").insert({
      share_id: permission.id,
      user_agent: req.headers.get("user-agent"),
      outcome:
        availability === "ok"
          ? "view"
          : availability === "revoked"
            ? "revoked"
            : "expired",
    });

    if (availability !== "ok") return json({ status: availability });

    const vehicleId = permission.vehicle_id;

    const [vehicleRes, servicesRes, timelineRes, readingsRes, includedRes] =
      await Promise.all([
        supabase
          .from("user_vehicles")
          .select(
            "year, make, model, trim, engine, color, vin, purchase_date, purchase_price, purchase_mileage",
          )
          .eq("id", vehicleId)
          .single(),
        supabase
          .from("maintenance_records")
          .select(
            "id, service_date, service_type, description, shop_name, shop_location, cost, mileage_at_service, notes",
          )
          .eq("vehicle_id", vehicleId)
          .order("service_date", { ascending: true }),
        supabase
          .from("vehicle_timeline_events")
          .select(
            "id, category, layer, source_type, source_name, title, detail, occurred_at, odometer",
          )
          .eq("vehicle_id", vehicleId)
          .order("occurred_at", { ascending: true }),
        supabase
          .from("vehicle_mileage_readings")
          .select("odometer_miles, reading_date")
          .eq("vehicle_id", vehicleId)
          .eq("status", "current")
          .order("reading_date", { ascending: false })
          .limit(1),
        supabase
          .from("vehicle_share_included_records")
          .select("record_source, record_id")
          .eq("share_id", permission.id),
      ]);

    if (vehicleRes.error) throw vehicleRes.error;
    if (servicesRes.error) throw servicesRes.error;
    if (timelineRes.error) throw timelineRes.error;
    if (readingsRes.error) throw readingsRes.error;
    if (includedRes.error) throw includedRes.error;

    const vehicle = vehicleRes.data;
    const included = includedSet(includedRes.data ?? []);
    const timeline = timelineRes.data ?? [];

    // Documents: only when the owner did not redact them. Served through
    // short-lived signed URLs; storage paths never leave the server raw.
    let documents: {
      id: string;
      filename: string;
      kind: string;
      url: string;
      provenance: string;
    }[] = [];
    if (!permission.redact_documents) {
      const { data: docs, error: docsError } = await supabase
        .from("vehicle_documents")
        .select("id, storage_bucket, storage_path, original_filename, document_kind, source_name")
        .eq("vehicle_id", vehicleId)
        .order("created_at", { ascending: true });
      if (docsError) throw docsError;
      const visible = (docs ?? []).filter(
        (d) => !included || included.has(`vehicle_documents:${d.id}`),
      );
      documents = (
        await Promise.all(
          visible.map(async (d) => {
            const { data: signed } = await supabase.storage
              .from(d.storage_bucket)
              .createSignedUrl(d.storage_path, 3600);
            if (!signed?.signedUrl) return null;
            return {
              id: d.id,
              filename: d.original_filename,
              kind: d.document_kind,
              url: signed.signedUrl,
              provenance: "From owner's records - not shop-verified",
            };
          }),
        )
      ).filter((d): d is NonNullable<typeof d> => d !== null);
    }

    const currentReading = (readingsRes.data ?? [])[0];
    const vinInfo = displayVin(vehicle.vin, permission.redact_vin);

    return json({
      status: "ok",
      banner: SHARE_BANNER,
      expires_at: permission.expires_at,
      vehicle: {
        year: vehicle.year,
        make: vehicle.make,
        model: vehicle.model,
        trim: vehicle.trim,
        engine: vehicle.engine,
        color: vehicle.color,
        vin: vinInfo.vin,
        vin_redacted: vinInfo.redacted,
        current_odometer: permission.redact_odometer
          ? null
          : (currentReading?.odometer_miles ?? null),
      },
      purchase: buildPurchaseBlock(vehicle, timeline, permission),
      services: filterServiceRecords(servicesRes.data ?? [], permission, included),
      timeline: filterTimelineEvents(timeline, permission, included),
      documents,
    });
  } catch (err) {
    console.error("[garage-share-view]", err);
    return json({ status: "unavailable" }, 500);
  }
});
