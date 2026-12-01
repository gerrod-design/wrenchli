// Vercel Routing Middleware: per-door routing for the segmented site
// (segmentation Phase 1, 2026-11-19).
//
// WHY THIS FILE IS SELF-CONTAINED: the first two ships of this
// middleware failed invocation on Vercel (MIDDLEWARE_INVOCATION_FAILED)
// with a top-level import of ./src/lib/doorRouting in place. This file
// therefore carries the routing table inline and imports nothing.
// src/lib/doorRouting.ts re-exports doorAction from here so the unit
// tests (src/lib/doorRouting.test.ts) exercise the shipped code.
//
// Why middleware and not vercel.json rewrites: vercel.json rewrites
// are applied after the filesystem (per the vercel.json reference:
// "precedence is given to the filesystem prior to rewrites being
// applied"), so they cannot substitute a different robots.txt /
// llms.txt / sitemap.xml per host. Routing Middleware runs before
// the filesystem, which the per-door machine identity requires.
//
// Contract notes (Vercel Routing Middleware docs, read 2026-11-19):
// - With the middleware.ts file convention, the runtime config must
//   be set to "nodejs".
// - The handler must always return a Response. Pass-through is a
//   Response carrying the x-middleware-next header (what next() from
//   @vercel/functions returns); returning undefined is not valid.
// - Canary history: step 1 shipped with the matcher limited to a
//   probe path (/__door-canary) which proved all four return
//   primitives live while www stayed untouched; step 2 (this file)
//   widened the matcher to all paths and removed the probe branch.

export const config = { runtime: "nodejs", matcher: ["/(.*)"] };

export type DoorAction =
  | { type: "next" }
  | { type: "rewrite"; to: string }
  | { type: "redirect"; to: string; status: 301 | 302 }
  | { type: "notFound" };

export const DEVELOPERS_HOST = "developers.wrenchli.net";
export const OPS_HOST = "ops.wrenchli.net";

const NEXT: DoorAction = { type: "next" };
const NOT_FOUND: DoorAction = { type: "notFound" };

// Static files the ops door's single-page app needs in order to boot
// (bundles, icons, manifest). Everything else on the ops door is
// either an admin path or a 404: the console exists only there, and
// nothing else exists there at all. Note txt/xml are deliberately
// absent: the ops door must never serve the shared llms.txt or
// sitemap.xml (they are also refused explicitly in opsAction).
const OPS_STATIC_ASSET =
  /\.(?:png|jpe?g|svg|ico|webp|gif|css|js|map|woff2?|ttf|mp3|mp4|webm|json)$/;

function developersAction(pathname: string): DoorAction {
  // Per-door machine identity: this door's own agent/search files.
  if (pathname === "/robots.txt")
    return { type: "rewrite", to: "/door-files/developers/robots.txt" };
  if (pathname === "/llms.txt")
    return { type: "rewrite", to: "/door-files/developers/llms.txt" };
  if (pathname === "/sitemap.xml")
    return { type: "rewrite", to: "/door-files/developers/sitemap.xml" };
  // The admin console exists only on the ops door.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return NOT_FOUND;
  // Door-local canonicalization: the legacy /developers paths on this
  // host redirect to the door-relative URLs the door advertises.
  if (pathname === "/developers") return { type: "redirect", to: "/", status: 301 };
  if (pathname.startsWith("/developers/"))
    return {
      type: "redirect",
      to: pathname.slice("/developers".length),
      status: 301,
    };
  // Door home and guide serve their prerendered door variants, whose
  // canonicals point at this host (see scripts/prerender.mjs).
  if (pathname === "/")
    return { type: "rewrite", to: "/door-developers/index.html" };
  if (pathname === "/gpt-actions")
    return { type: "rewrite", to: "/door-developers/gpt-actions/index.html" };
  if (pathname === "/price-check")
    return { type: "rewrite", to: "/door-developers/price-check/index.html" };
  if (pathname === "/code-lookup")
    return { type: "rewrite", to: "/door-developers/code-lookup/index.html" };
  return NEXT;
}

function opsAction(pathname: string): DoorAction {
  if (pathname === "/robots.txt")
    return { type: "rewrite", to: "/door-files/ops/robots.txt" };
  if (pathname === "/") return { type: "redirect", to: "/admin", status: 302 };
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return NEXT;
  // AdminLogin's reset flow returns to /reset-password on this host.
  if (pathname === "/reset-password") return NEXT;
  if (pathname.startsWith("/assets/")) return NEXT;
  // The ops door has no sitemap and no llms.txt, ever.
  if (pathname === "/llms.txt" || pathname === "/sitemap.xml") return NOT_FOUND;
  if (OPS_STATIC_ASSET.test(pathname)) return NEXT;
  return NOT_FOUND;
}

export function doorAction(hostname: string, pathname: string): DoorAction {
  const host = hostname.toLowerCase();
  if (host === DEVELOPERS_HOST) return developersAction(pathname);
  if (host === OPS_HOST) return opsAction(pathname);
  return NEXT;
}

// ---------------------------------------------------------------------------
// AI-traffic recorder (2026-12-01, weekly AI-traffic pass; spec:
// goals/wrenchli-agent-operating-cadence/files/ai-traffic-pass-spec-2026-12-01.md).
//
// For every request, the user-agent is matched against the named-AI pattern
// table below. On a match ONLY, one row is written to the ai_traffic_hits
// Supabase table with exactly four fields: agent, class, path, day. No IP,
// no query string, no headers, no personal data. The write FAILS OPEN: any
// error (network, table unreachable, timeout) is logged to the server log
// and swallowed, and the visitor's response content is never changed by
// this code.
//
// FIX 2026-12-01 (the first ship's recorder never wrote a row in
// production; see the fix ship note): two defects, both fixed here.
// (1) The original code looked up SUPABASE_ANON_KEY /
// VITE_SUPABASE_ANON_KEY, names that exist nowhere in this project: the
// project's only key variable is VITE_SUPABASE_PUBLISHABLE_KEY (committed
// .env, src/integrations/supabase/client.ts, every component). The lookup
// below uses the project's real names first and falls back to the
// project's own public values, so the recorder no longer depends on
// Vercel project-settings state that cannot be verified from outside.
// Both fallback values are public by design (they ship in every visitor's
// browser bundle); the table's INSERT-only RLS policy is the boundary.
// (2) The original write was a detached fire-and-forget fetch, which the
// middleware runtime may drop once the handler returns its response. The
// handler now awaits the write with a short timeout for matched AI-agent
// requests only; human requests never touch the write and gain no delay.
//
// WHY INLINE: this file must stay self-contained (see the header note:
// imports previously caused MIDDLEWARE_INVOCATION_FAILED). The table
// therefore lives here; src/lib/aiAgentTraffic.ts re-exports the matcher so
// unit tests exercise the shipped code, exactly like doorRouting above.
//
// Matching is identification, not verification: a user-agent can be
// spoofed, and a spoofed UA containing a named token matches on purpose
// (the pass spec says counts are reported as "identified as" the agent).
// User-directed tokens are listed first because they are the more specific
// signal (a person asked; the assistant came), and no crawler token is a
// substring of a user-directed token, so the order is belt-and-braces.

export type AiAgentClass = "crawler" | "user_directed";

export interface AiAgentPattern {
  agent: string;
  token: string;
  agentClass: AiAgentClass;
}

export interface AiTrafficHit {
  agent: string;
  class: AiAgentClass;
  path: string;
  day: string;
}

export const AI_AGENT_PATTERNS: readonly AiAgentPattern[] = [
  { agent: "ChatGPT-User", token: "chatgpt-user", agentClass: "user_directed" },
  { agent: "Claude-User", token: "claude-user", agentClass: "user_directed" },
  { agent: "Claude-SearchBot", token: "claude-searchbot", agentClass: "user_directed" },
  { agent: "Perplexity-User", token: "perplexity-user", agentClass: "user_directed" },
  { agent: "Meta-ExternalFetcher", token: "meta-externalfetcher", agentClass: "user_directed" },
  { agent: "GPTBot", token: "gptbot", agentClass: "crawler" },
  { agent: "OAI-SearchBot", token: "oai-searchbot", agentClass: "crawler" },
  { agent: "ClaudeBot", token: "claudebot", agentClass: "crawler" },
  { agent: "PerplexityBot", token: "perplexitybot", agentClass: "crawler" },
  { agent: "Meta-ExternalAgent", token: "meta-externalagent", agentClass: "crawler" },
  { agent: "Google-Extended", token: "google-extended", agentClass: "crawler" },
  { agent: "Applebot", token: "applebot", agentClass: "crawler" },
  { agent: "CCBot", token: "ccbot", agentClass: "crawler" },
  { agent: "Bytespider", token: "bytespider", agentClass: "crawler" },
];

export function matchAiAgent(
  userAgent: string | null | undefined,
): AiAgentPattern | null {
  if (!userAgent) return null;
  const ua = userAgent.toLowerCase();
  for (const pattern of AI_AGENT_PATTERNS) {
    if (ua.includes(pattern.token)) return pattern;
  }
  return null;
}

const AI_TRAFFIC_WRITE_TIMEOUT_MS = 800;

// The project's own public Supabase values, used only when no env var
// resolves (see aiTrafficConfig). Identical to the values committed in
// the repo .env and embedded in the public site bundle.
const PUBLIC_SUPABASE_URL = "https://aunrktvltmyrxtdygykt.supabase.co";
const PUBLIC_SUPABASE_PUBLISHABLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF1bnJrdHZsdG15cnh0ZHlneWt0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAzNjE4NzMsImV4cCI6MjEwNTkzNzg3M30.cXy9wYhFxnT88q_IUHsUQeCED1CRmt79nAbpkr2bkGE";

export function aiTrafficConfig(): { supabaseUrl: string; anonKey: string } {
  return {
    supabaseUrl:
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      PUBLIC_SUPABASE_URL,
    anonKey:
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

export async function recordAiTrafficHit(request: Request): Promise<void> {
  try {
    const match = matchAiAgent(request.headers.get("user-agent"));
    if (!match) return;
    const { supabaseUrl, anonKey } = aiTrafficConfig();
    const hit: AiTrafficHit = {
      agent: match.agent,
      class: match.agentClass,
      path: new URL(request.url).pathname,
      day: new Date().toISOString().slice(0, 10),
    };
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      AI_TRAFFIC_WRITE_TIMEOUT_MS,
    );
    try {
      const res = await fetch(`${supabaseUrl}/rest/v1/ai_traffic_hits`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(hit),
        signal: controller.signal,
      });
      if (!res.ok) {
        console.error(`ai-traffic recorder: write returned ${res.status}`);
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    // Fail open: a failed, rejected, or timed-out write is logged and
    // swallowed; the visitor's response is never affected.
    console.error("ai-traffic recorder: write failed", err);
  }
}

function next(): Response {
  return new Response(null, { headers: { "x-middleware-next": "1" } });
}

function rewrite(request: Request, to: string): Response {
  return new Response(null, {
    headers: { "x-middleware-rewrite": new URL(to, request.url).toString() },
  });
}

function notFound(): Response {
  return new Response("Not Found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function doorResponse(request: Request): Response {
  const url = new URL(request.url);
  const action = doorAction(url.hostname, url.pathname);
  switch (action.type) {
    case "rewrite":
      return rewrite(request, action.to);
    case "redirect":
      return Response.redirect(new URL(action.to, request.url), action.status);
    case "notFound":
      return notFound();
    default:
      return next();
  }
}

export default async function middleware(
  request: Request,
): Promise<Response> {
  const response = doorResponse(request);
  // Awaited (bounded at ~800ms, matched AI-agent requests only) so the
  // recorder's write completes before this invocation ends; internally
  // fail-open, and the already-computed response is returned unchanged.
  await recordAiTrafficHit(request);
  return response;
}
