import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { checkRateLimit, getRateLimitIdentifier, getRateLimitHeaders, RATE_LIMITS } from "../_shared/rate-limit.ts";
import { mergeSecurityHeaders } from "../_shared/security-headers.ts";
import { findRepairRate, rateFigures, formatMoneyRange, RATE_SOURCE_ID, PRICE_STATUS_BOOK, PRICE_STATUS_NOT_IN_BOOK } from "../_shared/repair-rates.ts";
import { logRateMatch } from "../_shared/rate-match-log.ts";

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
    const requestStart = Date.now();
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ error: "Invalid JSON" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    const { diagnosis_title, diagnosis_code, vehicle_year, vehicle_make, vehicle_model, vehicle_trim, zip_code, diy_feasibility, urgency } =
      body as Record<string, string>;

    if (!diagnosis_title) {
      return new Response(
        JSON.stringify({ error: "diagnosis_title is required" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    // No ZIP => general/national estimate path (contract: must not error).
    const zipInput = (zip_code || "").trim();
    const isGeneralEstimate = zipInput.length === 0;

    let zipClean = "";
    if (!isGeneralEstimate) {
      zipClean = zipInput.replace(/\D/g, "").slice(0, 5);
      if (zipClean.length !== 5) {
        return new Response(
          JSON.stringify({ error: "Invalid ZIP code" }),
          { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const safeTitle = (diagnosis_title || "").slice(0, 200);
    const safeCode = (diagnosis_code || "").slice(0, 10);
    const safeYear = (vehicle_year || "").slice(0, 4);
    const safeMake = (vehicle_make || "").slice(0, 30);
    const safeModel = (vehicle_model || "").slice(0, 30);
    const safeTrim = (vehicle_trim || "").slice(0, 30);
    const safeDiy = (diy_feasibility || "").slice(0, 20);
    const safeUrgency = (urgency || "").slice(0, 10);

    const vehicleStr = [safeYear, safeMake, safeModel, safeTrim].filter(Boolean).join(" ");

    const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
    if (!ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not configured");

    const userPrompt = isGeneralEstimate
      ? `Estimate professional repair costs for the following:

Vehicle: ${vehicleStr || "Unknown vehicle"}
Diagnosis: ${safeTitle}${safeCode ? ` (Code: ${safeCode})` : ""}
DIY Feasibility: ${safeDiy || "unknown"}
Urgency: ${safeUrgency || "unknown"}
Customer ZIP Code: not provided

Provide a realistic NATIONAL AVERAGE cost estimate for this repair in the United States. Do not reference any specific metro area, region, or local pricing — give a general nationwide range based on typical parts and labor costs. Be honest and transparent — this estimate will be shared with both the customer and the repair shop.`
      : `Estimate professional repair costs for the following:

Vehicle: ${vehicleStr || "Unknown vehicle"}
Diagnosis: ${safeTitle}${safeCode ? ` (Code: ${safeCode})` : ""}
DIY Feasibility: ${safeDiy || "unknown"}
Urgency: ${safeUrgency || "unknown"}
Customer ZIP Code: ${zipClean}

Provide a realistic cost estimate for this repair in the metro area around ZIP code ${zipClean}. Consider labor rates, parts costs, and regional pricing variations. Be honest and transparent — this estimate will be shared with both the customer and the repair shop.`;

    const response = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        // Prompt caching (Ship A, Max20 fit): both system variants are
        // static strings; the chosen one is sent as a cached block, and the
        // tool definition carries a cache breakpoint too.
        system: [{
          type: "text",
          text: isGeneralEstimate
            ? `You are Wrenchli's automotive repair cost estimator. No ZIP code or region was provided, so you must give a NATIONAL AVERAGE estimate only — do not invent or imply a specific metro area, region, or local pricing. Your estimates should reflect typical real-world nationwide pricing including parts and labor. Be honest — both the customer and the repair shop will see this estimate. Always provide a range (low to high). Include a brief breakdown of what's included in the estimate. ARITHMETIC RULE: cost_low must equal the low end of parts_estimate plus the low end of labor_estimate; cost_high must equal the high ends added together. Double-check your addition before responding.`
            : `You are Wrenchli's automotive repair cost estimator. You provide transparent, realistic repair cost estimates based on the assessment, vehicle, and customer's geographic area (ZIP code). Your estimates should reflect real-world pricing including parts and labor for that region. Be honest — both the customer and the repair shop will see this estimate. Always provide a range (low to high). Include a brief breakdown of what's included in the estimate. ARITHMETIC RULE: cost_low must equal the low end of parts_estimate plus the low end of labor_estimate; cost_high must equal the high ends added together. Double-check your addition before responding.`,
          cache_control: { type: "ephemeral" },
        }],
        messages: [{ role: "user", content: userPrompt }],
        tools: [
          {
            name: "provide_cost_estimate",
            description: "Return a structured cost estimate for a vehicle repair",
            input_schema: {
              type: "object",
              properties: {
                metro_area: { type: "string", description: "The metro area name based on the ZIP code" },
                cost_low: { type: "number", description: "Low end of the estimated cost range in dollars" },
                cost_high: { type: "number", description: "High end of the estimated cost range in dollars" },
                parts_estimate: { type: "string", description: "Estimated parts cost range" },
                labor_estimate: { type: "string", description: "Estimated labor cost range" },
                labor_hours: { type: "string", description: "Estimated labor hours" },
                regional_notes: { type: "string", description: "Regional pricing notes" },
                what_to_expect: { type: "string", description: "Brief description of the repair for the customer" },
                warranty_note: { type: "string", description: "Typical warranty information" },
              },
              required: ["metro_area", "cost_low", "cost_high", "parts_estimate", "labor_estimate", "labor_hours", "regional_notes", "what_to_expect", "warranty_note"],
            },
            cache_control: { type: "ephemeral" },
          },
        ],
        tool_choice: { type: "tool", name: "provide_cost_estimate" },
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: "Rate limit exceeded. Please try again shortly." }),
          { status: 429, headers: { ...securityHeaders, "Content-Type": "application/json" } }
        );
      }
      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: "AI service temporarily unavailable." }),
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

    const data = await response.json();
    const toolUse = data.content?.find((block: any) => block.type === "tool_use" && block.name === "provide_cost_estimate");
    if (!toolUse) {
      return new Response(
        JSON.stringify({ error: "Unexpected AI response format" }),
        { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    const estimate = toolUse.input;

    // Reconcile totals deterministically: the cost range MUST equal parts + labor.
    // The model sometimes returns ranges that don't add up; correct server-side (2026-09-17).
    const parseRange = (s: unknown): [number, number] | null => {
      if (typeof s !== "string") return null;
      const nums = s.replace(/,/g, "").match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
      if (nums.length === 0) return null;
      if (nums.length === 1) return [nums[0], nums[0]];
      return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
    };
    const partsRange = parseRange((estimate as any).parts_estimate);
    const laborRange = parseRange((estimate as any).labor_estimate);
    if (partsRange && laborRange) {
      (estimate as any).cost_low = Math.round(partsRange[0] + laborRange[0]);
      (estimate as any).cost_high = Math.round(partsRange[1] + laborRange[1]);
    }

    // R-56: pin cost figures to the shared rate table when the repair
    // title matches an entry. Narrative fields stay model-generated; the
    // numbers come from the one shared source every surface reads.
    // R-68: book-only pricing. On a matcher miss the model's figures are
    // withheld (nulled) and the result is stamped
    // price_status "not_in_book"; narrative fields (what to expect,
    // warranty, regional notes) still return so the assessment completes.
    // Every outcome is logged (fire-and-forget).
    const rateEntry = findRepairRate(safeTitle);
    // Brief 8: figures are gated at the shared layer; a matched entry
    // whose verdict is not SOUND yields null and takes the not_in_book
    // branch below, and the outcome is logged as a suppression.
    const figures = rateEntry ? rateFigures(rateEntry) : null;
    logRateMatch({
      pipeline: "estimate-repair",
      repairText: safeTitle,
      matched: !!rateEntry,
      rateEntryId: rateEntry?.id ?? null,
      suppressed: !!rateEntry && !figures,
    });
    if (rateEntry && figures) {
      (estimate as any).parts_estimate = formatMoneyRange(figures.shopParts);
      (estimate as any).labor_estimate = formatMoneyRange(figures.shopLabor);
      (estimate as any).labor_hours = `${figures.laborHours[0]}–${figures.laborHours[1]} hours`;
      (estimate as any).cost_low = figures.shopTotal[0];
      (estimate as any).cost_high = figures.shopTotal[1];
      (estimate as any).rate_source = RATE_SOURCE_ID;
      (estimate as any).price_status = PRICE_STATUS_BOOK;
    } else {
      (estimate as any).parts_estimate = null;
      (estimate as any).labor_estimate = null;
      (estimate as any).labor_hours = null;
      (estimate as any).cost_low = null;
      (estimate as any).cost_high = null;
      (estimate as any).price_status = PRICE_STATUS_NOT_IN_BOOK;
    }

    (estimate as any).general_estimate = isGeneralEstimate;

    // Log request (fire and forget)
    supabase.from("api_request_logs").insert({
      endpoint: "estimate-repair",
      key_hash: "direct",
      diagnosis_title: safeTitle,
      diagnosis_code: safeCode || null,
      vehicle_year: safeYear || null,
      vehicle_make: safeMake || null,
      vehicle_model: safeModel || null,
      vehicle_trim: safeTrim || null,
      zip_code: zipClean || null,
      response_status: 200,
      response_time_ms: Date.now() - requestStart,
      cost_low: estimate.cost_low,
      cost_high: estimate.cost_high,
      metro_area: estimate.metro_area || null,
    }).then(() => {});

    return new Response(JSON.stringify(estimate), {
      headers: { ...securityHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("estimate-repair error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } }
    );
  }
});
