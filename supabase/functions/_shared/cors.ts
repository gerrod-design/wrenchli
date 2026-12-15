const ALLOWED_ORIGINS = [
  "https://wrenchli.net",
  "https://www.wrenchli.net",
];

const DEV_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:3000",
  "http://localhost:8080",
];

// Vercel preview deployments for this team live at
// https://<deployment>-gerrod-3055.vercel.app — a unique hostname per build,
// so they can only be matched by pattern, never enumerated. Enabled per
// project with ALLOW_TEAM_PREVIEWS=1 (set on the dev project only).
const TEAM_PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+-gerrod-3055\.vercel\.app$/;

// Additional exact origins, per project, comma-separated. Unset on
// production, so production behavior is unchanged.
function extraOrigins(): string[] {
  const raw = Deno.env.get("EXTRA_ALLOWED_ORIGINS");
  if (!raw) return [];
  return raw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

function isAllowedOrigin(origin: string): boolean {
  const allowed = [...ALLOWED_ORIGINS, ...extraOrigins()];
  const env = Deno.env.get("ENVIRONMENT");
  if (env === "development") allowed.push(...DEV_ORIGINS);

  if (allowed.includes(origin)) return true;

  if (
    Deno.env.get("ALLOW_TEAM_PREVIEWS") === "1" &&
    TEAM_PREVIEW_ORIGIN.test(origin)
  ) {
    return true;
  }

  return false;
}

export function getCorsHeaders(origin?: string | null): Record<string, string> {
  const resolvedOrigin =
    origin && isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": resolvedOrigin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-api-key, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS, PUT, DELETE",
    "Access-Control-Max-Age": "86400",
  };
}

export const corsHeaders = getCorsHeaders(ALLOWED_ORIGINS[0]);

export function handleCorsOptions(req: Request): Response | null {
  if (req.method === "OPTIONS") {
    const origin = req.headers.get("Origin");
    return new Response(null, { status: 204, headers: getCorsHeaders(origin) });
  }
  return null;
}
