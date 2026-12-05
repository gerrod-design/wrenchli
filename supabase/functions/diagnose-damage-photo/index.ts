import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { checkRateLimit, getRateLimitIdentifier, getRateLimitHeaders, RATE_LIMITS } from "../_shared/rate-limit.ts";
import { mergeSecurityHeaders } from "../_shared/security-headers.ts";
import { findRepairRate, rateFigures, RATE_SOURCE_ID, PRICE_STATUS_BOOK, PRICE_STATUS_NOT_IN_BOOK } from "../_shared/repair-rates.ts";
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
  const rateResult = await checkRateLimit(rateLimitId, RATE_LIMITS.STRICT);
  if (!rateResult.allowed) {
    return new Response(
      JSON.stringify({ error: "Rate limit exceeded. Please try again shortly." }),
      { status: 429, headers: { ...securityHeaders, ...getRateLimitHeaders(RATE_LIMITS.STRICT.maxRequests, rateResult.remaining, rateResult.resetTime), "Content-Type": "application/json" } }
    );
  }

  try {
    const { image_urls, vehicle_info } = await req.json();

    if (!image_urls || !Array.isArray(image_urls) || image_urls.length === 0) {
      return new Response(
        JSON.stringify({ error: "At least one image URL is required." }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
    if (!ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not configured");

    const vehicleContext = vehicle_info ? `The vehicle is a ${vehicle_info}.` : "The vehicle make/model is unknown.";
    const imageContent = image_urls.map((url: string) => ({ type: "image", source: { type: "url", url } }));

    const response = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1500,
        // Prompt caching (Ship A, Max20 fit): fully static system prompt.
        system: [{
          type: "text",
          text: `You are an expert automotive damage assessment specialist. Analyze vehicle damage photos and provide a structured assessment.

Always respond with valid JSON in this exact format:
{
  "damage_type": "Brief name of the damage type",
  "severity": "minor" | "moderate" | "severe",
  "affected_area": "Which part of the vehicle is affected",
  "description": "Detailed description of the visible damage",
  "safety_concern": true | false,
  "safety_notes": "Any safety concerns if applicable",
  "repair_options": [
    {
      "option": "Name of repair option",
      "description": "What this repair involves",
      "estimated_cost_low": number,
      "estimated_cost_high": number,
      "difficulty": "DIY" | "Professional" | "Body Shop",
      "time_estimate": "Estimated time to complete"
    }
  ],
  "recommended_action": "What the vehicle owner should do next",
  "urgency": "can_wait" | "soon" | "immediate"
}

Be specific and helpful. Provide realistic cost estimates in USD. If you cannot identify damage or the image is unclear, say so honestly.`,
          cache_control: { type: "ephemeral" },
        }],
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: `Please analyze the following vehicle damage photo(s). ${vehicleContext} Identify the damage, assess severity, and provide repair options with cost estimates.` },
              ...imageContent,
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: "Rate limit exceeded. Please try again in a moment." }),
          { status: 429, headers: { ...securityHeaders, "Content-Type": "application/json" } }
        );
      }
      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: "Service temporarily unavailable. Please try again later." }),
          { status: 402, headers: { ...securityHeaders, "Content-Type": "application/json" } }
        );
      }
      const errorText = await response.text();
      console.error("Anthropic API error:", response.status, errorText);
      throw new Error(`AI analysis failed: ${response.status}`);
    }

    const aiResult = await response.json();
    const content = aiResult.content?.[0]?.text || "";

    let diagnosis;
    try {
      const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, content];
      diagnosis = JSON.parse(jsonMatch[1].trim());
    } catch {
      console.error("Failed to parse AI response:", content);
      return new Response(
        JSON.stringify({ error: "Could not analyze the image. Please try with a clearer photo.", raw_response: content }),
        { status: 422, headers: { ...securityHeaders, "Content-Type": "application/json" } }
      );
    }

    // R-56 (Batch 9): pin any repair option whose name matches the shared
    // rate table to the table figure and stamp it with rate_source.
    // R-68: book-only pricing. Body-damage options (dents, bumpers, paint,
    // panels) have no table entries; on a miss the model's figures are
    // withheld (nulled) and the option is stamped
    // price_status "not_in_book" so surfaces render the honest no-price
    // state instead of an invented estimate. Every outcome is logged
    // (fire-and-forget).
    if (Array.isArray(diagnosis.repair_options)) {
      for (const option of diagnosis.repair_options) {
        const rateEntry = findRepairRate(option.option ?? "");
        // Brief 8: figures are gated at the shared layer; a matched
        // entry whose verdict is not SOUND yields null and takes the
        // not_in_book branch below, logged as a suppression.
        const figures = rateEntry ? rateFigures(rateEntry) : null;
        logRateMatch({
          pipeline: "diagnose-damage-photo",
          repairText: option.option ?? "",
          matched: !!rateEntry,
          rateEntryId: rateEntry?.id ?? null,
          suppressed: !!rateEntry && !figures,
        });
        if (rateEntry && figures) {
          option.estimated_cost_low = figures.shopTotal[0];
          option.estimated_cost_high = figures.shopTotal[1];
          option.rate_source = RATE_SOURCE_ID;
          option.price_status = PRICE_STATUS_BOOK;
        } else {
          option.estimated_cost_low = null;
          option.estimated_cost_high = null;
          option.price_status = PRICE_STATUS_NOT_IN_BOOK;
        }
      }
    }

    return new Response(JSON.stringify({ diagnosis, image_urls }), {
      status: 200,
      headers: { ...securityHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("diagnose-damage-photo error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } }
    );
  }
});
