import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import {
  buildDossierPayload,
  classifyMediaValue,
  dossierAvailability,
  type DossierPackageRow,
  type DossierShareRow,
} from "../_shared/dossier-view.ts";
import type {
  ServiceRecordRow,
  TimelineEventRow,
} from "../_shared/share-view.ts";

// Public, view-only resolution of a shop dossier link (Sprint Item P2-1).
// The caller presents a token; only its SHA-256 hash is compared against the
// database. The payload joins the referral package (preliminary assessment +
// captured media) with the vehicle's Garage record summary. Media storage
// paths are signed fresh here (1 hour); storage paths never leave the server
// raw, and no table is ever exposed directly to anonymous callers.

const MEDIA_BUCKET = "damage-photos";
const SIGNED_URL_TTL_SECONDS = 3600;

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
    const { data: shareRow, error: shareError } = await supabase
      .from("shop_dossier_shares")
      .select("id, status, expires_at, user_vehicle_id, package_id")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (shareError) throw shareError;
    if (!shareRow) return json({ status: "unavailable" });

    const share = shareRow as DossierShareRow & {
      user_vehicle_id: string | null;
      package_id: string;
    };
    const availability = dossierAvailability(share, new Date());

    // Every resolution of a real dossier link is logged, including attempts
    // against revoked or expired links.
    await supabase.from("shop_dossier_access_log").insert({
      share_id: share.id,
      user_agent: req.headers.get("user-agent"),
      outcome:
        availability === "ok"
          ? "view"
          : availability === "revoked"
            ? "revoked"
            : "expired",
    });

    if (availability !== "ok") return json({ status: availability });

    const { data: pkg, error: pkgError } = await supabase
      .from("referral_packages")
      .select(
        "diagnosis_title, diagnosis_code, diagnosis_urgency, diagnosis_details, " +
          "estimated_cost_low, estimated_cost_high, customer_notes, chat_summary, " +
          "created_at, video_frame_urls, audio_clip_url",
      )
      .eq("id", share.package_id)
      .single();

    if (pkgError) throw pkgError;

    // Media: sign storage paths fresh; pass legacy full URLs through.
    const signOne = async (value: string): Promise<string | null> => {
      if (classifyMediaValue(value) === "url") return value;
      const { data: signed } = await supabase.storage
        .from(MEDIA_BUCKET)
        .createSignedUrl(value, SIGNED_URL_TTL_SECONDS);
      return signed?.signedUrl ?? null;
    };

    const frameValues: string[] = Array.isArray(pkg.video_frame_urls)
      ? pkg.video_frame_urls.filter(
          (v: unknown): v is string =>
            typeof v === "string" && classifyMediaValue(v) !== "empty",
        )
      : [];
    const frames = (
      await Promise.all(frameValues.map((v) => signOne(v)))
    ).filter((u): u is string => u !== null);
    const audioUrl =
      typeof pkg.audio_clip_url === "string" &&
      classifyMediaValue(pkg.audio_clip_url) !== "empty"
        ? await signOne(pkg.audio_clip_url)
        : null;

    // Garage record summary, when the dossier is linked to a Garage vehicle.
    let vehicle = null;
    let currentOdometer: number | null = null;
    let services: ServiceRecordRow[] = [];
    let timeline: TimelineEventRow[] = [];

    if (share.user_vehicle_id) {
      const vehicleId = share.user_vehicle_id;
      const [vehicleRes, servicesRes, timelineRes, readingsRes] =
        await Promise.all([
          supabase
            .from("user_vehicles")
            .select("year, make, model, trim, engine, color, vin")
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
        ]);

      if (vehicleRes.error) throw vehicleRes.error;
      if (servicesRes.error) throw servicesRes.error;
      if (timelineRes.error) throw timelineRes.error;
      if (readingsRes.error) throw readingsRes.error;

      vehicle = vehicleRes.data;
      services = (servicesRes.data ?? []) as ServiceRecordRow[];
      timeline = (timelineRes.data ?? []) as TimelineEventRow[];
      currentOdometer = (readingsRes.data ?? [])[0]?.odometer_miles ?? null;
    }

    return json(
      buildDossierPayload({
        share,
        vehicle,
        currentOdometer,
        services,
        timeline,
        pkg: pkg as DossierPackageRow,
        media: { frames, audio_url: audioUrl },
      }),
    );
  } catch (err) {
    console.error("[dossier-share-view]", err);
    return json({ status: "unavailable" }, 500);
  }
});
