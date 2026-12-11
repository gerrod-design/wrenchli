import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { classifyMediaValue } from "../_shared/dossier-view.ts";

// Signs the media on ONE referral package for the shop package view
// (/referral/:token). New packages store storage paths in the private
// damage-photos bucket (durable); this function checks the package token and
// its expiry, then mints fresh 1-hour signed URLs. Legacy rows that hold
// full URLs pass through unchanged. Storage paths never leave the server raw
// without a valid, unexpired package token.

const MEDIA_BUCKET = "damage-photos";
const SIGNED_URL_TTL_SECONDS = 3600;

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
    if (typeof token !== "string" || token.length < 8) {
      return json({ status: "unavailable" });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: pkg, error } = await supabase
      .from("referral_packages")
      .select("expires_at, video_frame_urls, audio_clip_url")
      .eq("token", token)
      .maybeSingle();

    if (error) throw error;
    if (!pkg) return json({ status: "unavailable" });
    if (pkg.expires_at && new Date(pkg.expires_at as string) <= new Date()) {
      return json({ status: "expired" });
    }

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
    const frameUrls = (
      await Promise.all(frameValues.map((v) => signOne(v)))
    ).filter((u): u is string => u !== null);
    const audioUrl =
      typeof pkg.audio_clip_url === "string" &&
      classifyMediaValue(pkg.audio_clip_url) !== "empty"
        ? await signOne(pkg.audio_clip_url)
        : null;

    return json({ status: "ok", frame_urls: frameUrls, audio_url: audioUrl });
  } catch (err) {
    console.error("[referral-media-sign]", err);
    return json({ status: "unavailable" }, 500);
  }
});
