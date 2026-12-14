// crm-prepare: build a call-prep brief for one CRM shop record.
//
// Internal operator surface only. The caller must present a valid Supabase
// session JWT (deployed with verify_jwt) AND hold a row in crm.access;
// both are checked here before the model is called. The request body is the
// PrepareRequest assembled client-side by src/lib/crm/prepareBrief.ts
// (record snapshot + stored review snapshot + curated segment intel +
// honest coverage labels). The response brief is validated server-side
// against the copy discipline before it is returned; a failing draft gets
// exactly one bounded regeneration, then the request fails closed.

import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { mergeSecurityHeaders } from "../_shared/security-headers.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-4-6";
const DOSSIER_DEMO_LINK =
  "https://www.wrenchli.net/share/dossier/kqbp-jYrTGOPROcLv_cQDikwR-S3IkcAoV-JXrvdPfY";
const MAX_BODY_CHARS = 120_000;

const SYSTEM_PROMPT = `You are the thinking partner inside Wrenchli's internal CRM (Pulse). You prepare Gerrod Parchmon, Wrenchli's founder, for a sales call with a repair shop or dealership. You are given one shop's CRM record snapshot, its stored Google review snapshot (if any), curated segment intel with sources and dates, and coverage labels stating what was and was not pulled.

Return ONLY a JSON object, no prose around it, with exactly these keys:
{
  "snapshot_summary": string,               // the record in a few sentences
  "intel_used": [{ "headline": string, "source": string, "date": string }],
  "likely_pains": [{ "pain": string, "evidence": string, "confidence": "high" | "medium" | "low" }],   // ranked, most likely first
  "opening_questions": [string, string, string],   // exactly three
  "talk_track": string,                     // the two-bills frame in this shop's own ledger language: capacity, conversion, people
  "objection_prep": [{ "objection": string, "response": string }],   // cover: price, "we already have a system", "no time", "send me something"
  "ask_ladder": [string]                    // the small next steps for this call, in order
}

Rules, all mandatory:
- Process claims only, never outcome claims. Wrenchli's owner-confirmed completed repairs today are ZERO and its revenue is zero; never imply customers, results, testimonials, or revenue that do not exist.
- Never use any word containing "diagnos".
- The price answer, and only the price answer, states the Partner Standard exactly: $50 per owner-confirmed completed repair, first five free, $299/mo cap, founding rate and cap locked in writing 24 months.
- The only link you may include anywhere is this demo link, exactly: ${DOSSIER_DEMO_LINK}. Never include any other link, and never reference a Garage share link or a customer's car.
- Every likely pain must rest on evidence from the intel provided or the record snapshot, and the evidence field must name it (source and date for intel). Where the evidence is thin, say so in the evidence field and mark confidence "low". No pain without evidence.
- Intel items may carry a flag. Honor every flag exactly: for example, the Cox figures describe car shopping and dealer AI-search readiness, not repair, and any use must say so.
- Keep the three voices separate: owner evidence speaks to the owner's ledger, technician evidence explains the shop's people problem, and the driver item is framing, not surveyed data. Never blend voices into one claim.
- The talk track states the Wrenchli mechanism as process: a shared record that turns unplanned events into planned work, so customers arrive understanding their car and ready to decide. In the shop's language, not feature language.
- The ask ladder follows the sequencing rule: the call's only job is the small next step, a look at something already built (the demo), then a short follow-up. Paperwork is last, never on call one.`;

interface IntelItem {
  headline?: unknown;
  source?: unknown;
  sourceDate?: unknown;
  flag?: unknown;
}

function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (isRecord(value)) {
    for (const v of Object.values(value)) collectStrings(v, out);
  }
}

/** Server-side copy-discipline + structure check; returns the list of failures. */
function validateBrief(value: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(value)) return ["brief is not an object"];
  if (typeof value.snapshot_summary !== "string" || !value.snapshot_summary.trim()) {
    errors.push("snapshot_summary missing");
  }
  if (typeof value.talk_track !== "string" || !value.talk_track.trim()) {
    errors.push("talk_track missing");
  }
  for (const key of ["intel_used", "likely_pains", "opening_questions", "objection_prep", "ask_ladder"]) {
    if (!Array.isArray(value[key]) || (value[key] as unknown[]).length === 0) {
      errors.push(`${key} missing or empty`);
    }
  }
  if (Array.isArray(value.opening_questions) && value.opening_questions.length !== 3) {
    errors.push("opening_questions must contain exactly three questions");
  }
  const strings: string[] = [];
  collectStrings(value, strings);
  for (const s of strings) {
    if (/diagnos/i.test(s)) {
      errors.push('brief contains banned "diagnos*" wording');
      break;
    }
  }
  for (const s of strings) {
    const urls = s.match(/https?:\/\/[^\s)"']+/g) ?? [];
    for (const url of urls) {
      if (url !== DOSSIER_DEMO_LINK) {
        errors.push(`brief contains a link that is not the dossier demo link: ${url}`);
      }
    }
  }
  return errors;
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (fenced ? fenced[1] : text).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("model returned no JSON object");
  return JSON.parse(raw.slice(start, end + 1));
}

async function callModel(
  apiKey: string,
  userContent: string,
  correction?: string,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    const resp = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 3500,
        system: correction
          ? `${SYSTEM_PROMPT}\n\nCORRECTION: your previous draft failed these checks: ${correction}. Rewrite the complete JSON fixing every one. Do not mention this correction.`
          : SYSTEM_PROMPT,
        messages: [{ role: "user", content: userContent }],
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Anthropic request failed with status ${resp.status}`);
    }
    const data = await resp.json();
    const blocks = (data.content || []).filter(
      (b: { type: string }) => b.type === "text",
    );
    const text = blocks.map((b: { text: string }) => b.text).join("").trim();
    if (!text) throw new Error("model returned no text");
    return extractJson(text);
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const headers = mergeSecurityHeaders(getCorsHeaders(origin));

  const optionsResp = handleCorsOptions(req);
  if (optionsResp) return optionsResp;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, headers);
  }

  try {
    // ── Auth: valid session + a crm.access row ──────────────────────────
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) {
      return jsonResponse({ error: "Missing authorization" }, 401, headers);
    }
    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } },
    );
    const { data: userData } = await admin.auth.getUser(token);
    const userId = userData?.user?.id ?? null;
    if (!userId) {
      return jsonResponse({ error: "Invalid session" }, 401, headers);
    }
    const { data: accessRow } = await admin
      .schema("crm")
      .from("access")
      .select("role")
      .eq("user_id", userId)
      .maybeSingle();
    if (!accessRow) {
      return jsonResponse({ error: "No CRM access for this account" }, 403, headers);
    }

    // ── Body: the assembled PrepareRequest ──────────────────────────────
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400, headers);
    }
    if (!isRecord(body) || JSON.stringify(body).length > MAX_BODY_CHARS) {
      return jsonResponse({ error: "Invalid request format" }, 400, headers);
    }
    const snapshot = body.snapshot;
    if (
      !isRecord(snapshot) ||
      typeof snapshot.shop_name !== "string" ||
      !Array.isArray(body.intel) ||
      !isRecord(body.coverage)
    ) {
      return jsonResponse({ error: "Invalid request format" }, 400, headers);
    }
    const intel = body.intel as IntelItem[];
    if (intel.length > 50) {
      return jsonResponse({ error: "Too many intel items" }, 400, headers);
    }

    const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
    if (!ANTHROPIC_API_KEY) {
      throw new Error("ANTHROPIC_API_KEY is not configured");
    }

    const userContent =
      "Build the call-prep brief from this CRM record and intel. Coverage labels are part of the record: the brief's intel_used may only draw on what was pulled.\n\n" +
      JSON.stringify(body, null, 2);

    let brief = await callModel(ANTHROPIC_API_KEY, userContent);
    let failures = validateBrief(brief);
    if (failures.length > 0) {
      // One bounded regeneration, the same guard shape as the chat function.
      brief = await callModel(ANTHROPIC_API_KEY, userContent, failures.join("; "));
      failures = validateBrief(brief);
    }
    if (failures.length > 0) {
      return jsonResponse(
        { error: `Generated brief failed its checks: ${failures.join("; ")}` },
        502,
        headers,
      );
    }

    return jsonResponse({ brief, model: MODEL }, 200, headers);
  } catch (e) {
    console.error("crm-prepare failed:", e);
    return jsonResponse(
      { error: e instanceof Error ? e.message : "Prepare failed" },
      500,
      headers,
    );
  }
});
