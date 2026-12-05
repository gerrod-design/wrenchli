import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { findRepairRate, isServableRate, pinDiagnosisCosts } from "../_shared/repair-rates.ts";
import { logRateMatch } from "../_shared/rate-match-log.ts";
import { checkRateLimit, getRateLimitIdentifier, getRateLimitHeaders, RATE_LIMITS } from "../_shared/rate-limit.ts";
import { mergeSecurityHeaders } from "../_shared/security-headers.ts";

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-4-6";

serve(async (req) => {
  const origin = req.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);
  const securityHeaders = mergeSecurityHeaders(corsHeaders);

  const optionsResp = handleCorsOptions(req);
  if (optionsResp) return optionsResp;

  const rateLimitId = getRateLimitIdentifier(req);
  const rateResult = await checkRateLimit(rateLimitId, RATE_LIMITS.STANDARD);
  if (!rateResult.allowed) {
    return new Response(
      JSON.stringify({ error: "Rate limit exceeded. Please try again shortly." }),
      {
        status: 429,
        headers: {
          ...securityHeaders,
          ...getRateLimitHeaders(RATE_LIMITS.STANDARD.maxRequests, rateResult.remaining, rateResult.resetTime),
          "Content-Type": "application/json",
        },
      },
    );
  }

  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ error: "Invalid JSON" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    const { codes, symptom, year, make, model } = body as Record<string, string>;

    if (!codes && !symptom) {
      return new Response(
        JSON.stringify({ error: "Provide either 'codes' or 'symptom'" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    const safeYear = String(year ?? "").slice(0, 4);
    const safeMake = String(make ?? "").slice(0, 30);
    const safeModel = String(model ?? "").slice(0, 30);
    const safeCodes = String(codes ?? "").slice(0, 60);
    const safeSymptom = String(symptom ?? "").slice(0, 500);

    const vehicleStr = [safeYear, safeMake, safeModel].filter(Boolean).join(" ");

    let userPrompt: string;
    if (safeCodes) {
      userPrompt = `Assess these OBD2 trouble codes (DTCs) for a ${vehicleStr || "vehicle"}: ${safeCodes}`;
    } else {
      userPrompt = `Assess this car problem for a ${vehicleStr || "vehicle"}: "${safeSymptom}"`;
    }

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
    if (!ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not configured");

    const DEFAULT_CLARIFYING_QUESTION =
      "Can you tell me a bit more about what you're noticing — when it happens, and any sounds, smells, or warning lights that come with it?";

    // Hard 25s cap on the model call. Two layers: an AbortController that
    // cancels the underlying HTTP request, AND a Promise.race so the function
    // responds at 25s even if the abort signal is ever ignored. Either way the
    // caller gets a graceful needs_more_info, never a hang.
    const gracefulTimeout = () =>
      new Response(
        JSON.stringify({
          needs_more_info: true,
          clarifying_question: DEFAULT_CLARIFYING_QUESTION,
        }),
        { status: 200, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );

    const modelController = new AbortController();
    let modelTimedOut = false;
    const modelTimer = setTimeout(() => {
      modelTimedOut = true;
      modelController.abort();
    }, 25000);

    let response: Response | null = null;
    try {
      const fetchPromise = fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1500,
        // Prompt caching (Ship A, Max20 fit): static system + tool block,
        // cache breakpoint on the system block and the last tool definition.
        system: [{
          type: "text",
          text: `You are Wrenchli's AI assessment engine. You analyze vehicle symptoms and provide transparent, data-driven symptom assessments. This is an informational assessment only, not a diagnosis. Given a DTC code or symptom description, return one or more structured assessments using the provide_assessments tool. Each assessment should be specific to the vehicle when provided. Be honest about when a professional is needed. If the input could indicate multiple issues, return multiple assessments (up to 3).

For every easy or moderate DIY result, provide one internally consistent comparison with four distinct estimates: DIY parts cost, DIY hands-on time, shop parts and labor separately plus shop total, and shop appointment/service time. Never reuse one range for two meanings. Shop total must equal shop parts plus shop labor at both ends and must not equal the DIY parts range. Use the exact same time estimates everywhere in the result and do not add competing times to explanatory text.

For every part in diy_parts, provide matching safe instructions in diy_steps_by_part using the exact same part_name. Omit any part that lacks instructions. Filters, wipers, and bulbs are routine maintenance: say replace, check, or handle this maintenance; never say "schedule a repair."

SAFETY HARD BLOCK: Any assessment involving brakes, steering, airbags, or fuel must use diy_feasibility "advanced", return empty diy_parts and diy_steps_by_part arrays, and contain no DIY guidance.`,
          cache_control: { type: "ephemeral" },
        }],
        messages: [{ role: "user", content: userPrompt }],
        tools: [
          {
            name: "provide_assessments",
            description: "Return structured vehicle assessment results",
            input_schema: {
              type: "object",
              properties: {
                diagnoses: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      title: { type: "string", description: "Short assessment title, e.g. 'Worn Brake Pads'" },
                      code: { type: "string", description: "The DTC code if applicable, e.g. 'P0420'. Empty string if from symptom." },
                      urgency: { type: "string", enum: ["low", "medium", "high"], description: "Urgency level" },
                      whats_happening: { type: "string", description: "2-3 sentence plain-language explanation. No jargon. Written for someone who knows nothing about cars." },
                      common_causes: {
                        type: "array",
                        items: { type: "string" },
                        description: "2-4 most common causes"
                      },
                      diy_feasibility: { type: "string", enum: ["easy", "moderate", "advanced"], description: "DIY difficulty rating" },
                      diy_cost: { type: "string", description: "DIY parts-only cost range, e.g. '$25–$60'" },
                      diy_time: { type: "string", description: "DIY hands-on time range; empty for advanced results" },
                      shop_parts_cost: { type: "string", description: "Shop parts cost range only" },
                      shop_labor_cost: { type: "string", description: "Shop labor cost range only" },
                      shop_cost: { type: "string", description: "Shop total range equal to shop parts plus shop labor" },
                      shop_time: { type: "string", description: "Expected shop appointment or service time range" },
                      diy_parts: { type: "array", items: { type: "string" }, description: "Parts with matching DIY instructions; empty for advanced results" },
                      diy_steps_by_part: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            part_name: { type: "string" },
                            steps: { type: "array", items: { type: "string" } },
                          },
                          required: ["part_name", "steps"],
                        },
                      },
                    },
                    required: ["title", "code", "urgency", "whats_happening", "common_causes", "diy_feasibility", "diy_cost", "diy_time", "shop_parts_cost", "shop_labor_cost", "shop_cost", "shop_time", "diy_parts", "diy_steps_by_part"],
                  },
                },
              },
              required: ["diagnoses"],
            },
            cache_control: { type: "ephemeral" },
          },
        ],
        tool_choice: { type: "tool", name: "provide_assessments" },
      }),
        signal: modelController.signal,
      });

      // Race the fetch against a hard 25s deadline. If the fetch wins, use its
      // response; if the deadline wins (or the abort fires), response stays null
      // and we fall through to the graceful timeout below.
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 25000)
      );
      response = await Promise.race([fetchPromise, timeoutPromise]);
    } catch (fetchErr) {
      console.error("diagnose model call timed out or failed:", fetchErr);
      response = null;
    }
    clearTimeout(modelTimer);

    if (!response || modelTimedOut) {
      return gracefulTimeout();
    }

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: "Rate limit exceeded. Please try again shortly." }),
          { status: 429, headers: { ...securityHeaders, "Content-Type": "application/json" } }
        );
      }
      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: "AI service temporarily unavailable. Please try again later." }),
          { status: 402, headers: { ...securityHeaders, "Content-Type": "application/json" } }
        );
      }
      const t = await response.text();
      console.error("Anthropic API error:", response.status, t);
      return new Response(
        JSON.stringify({ error: "AI service error" }),
        { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    // Model-output parsing is fully guarded: a truncated, empty, or
    // unparseable model response is NEVER a 400/500 — it falls back to the
    // graceful needs_more_info response with HTTP 200.
    let toolUse: any = null;
    try {
      const data = await response.json();
      toolUse = data?.content?.find((block: any) => block.type === "tool_use" && block.name === "provide_assessments") ?? null;
    } catch (parseErr) {
      console.error("diagnose model output parse failed:", parseErr);
      return gracefulTimeout();
    }
    if (!toolUse || !toolUse.input) {
      console.error("diagnose model output missing tool_use block");
      return gracefulTimeout();
    }

    const diagnoses = Array.isArray(toolUse.input?.diagnoses) ? toolUse.input.diagnoses : [];

    // Never return an empty diagnoses array — ask one clarifying question instead.
    if (diagnoses.length === 0) {
      return new Response(
        JSON.stringify({
          needs_more_info: true,
          clarifying_question: DEFAULT_CLARIFYING_QUESTION,
        }),
        { status: 200, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    for (const diagnosis of diagnoses) {
      const text = `${diagnosis.title ?? ""} ${(diagnosis.common_causes ?? []).join(" ")} ${diagnosis.whats_happening ?? ""}`;
      const safetyCritical = /\bbrak/i.test(text) || /\bsteer/i.test(text) || /\bair\s?bags?/i.test(text) || /\bfuel/i.test(text);

      // R-56: pin cost figures to the shared rate table when the repair
      // matches an entry (title first, then common causes). Runs before the
      // safety override below, which still owns the DIY fields for
      // safety-critical items.
      // R-68: book-only pricing. On a matcher miss the model's invented
      // figures are stripped and the result is stamped
      // price_status "not_in_book" so surfaces render the honest
      // no-price state instead of a guessed price. Every outcome is
      // logged (fire-and-forget) so the miss rate is a counted fact.
      const rateEntry = findRepairRate(diagnosis.title ?? "") ?? findRepairRate((diagnosis.common_causes ?? []).join(" "));
      logRateMatch({
        pipeline: "diagnose",
        repairText: diagnosis.title ?? "",
        matched: !!rateEntry,
        rateEntryId: rateEntry?.id ?? null,
        // Brief 8: pinDiagnosisCosts holds a matched non-SOUND entry
        // exactly like a miss; log that outcome as a suppression.
        suppressed: !!rateEntry && !isServableRate(rateEntry),
      });
      pinDiagnosisCosts(diagnosis, rateEntry);

      if (safetyCritical) {
        diagnosis.diy_feasibility = "advanced";
        diagnosis.diy_cost = "Not available — shop required";
        diagnosis.diy_time = "Not available — shop required";
        diagnosis.diy_parts = [];
        diagnosis.diy_steps_by_part = [];
      } else {
        const steps = new Map(
          (Array.isArray(diagnosis.diy_steps_by_part) ? diagnosis.diy_steps_by_part : [])
            .filter((item: any) => typeof item?.part_name === "string" && Array.isArray(item.steps) && item.steps.length > 0)
            .map((item: any) => [item.part_name.trim().toLowerCase(), item])
        );
        diagnosis.diy_parts = (Array.isArray(diagnosis.diy_parts) ? diagnosis.diy_parts : [])
          .filter((part: string) => steps.has(part.trim().toLowerCase()));
        diagnosis.diy_steps_by_part = diagnosis.diy_parts
          .map((part: string) => steps.get(part.trim().toLowerCase()))
          .filter(Boolean);
      }
    }

    return new Response(JSON.stringify({ ...toolUse.input, diagnoses }), {
      headers: { ...securityHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("diagnose error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } }
    );
  }
});
