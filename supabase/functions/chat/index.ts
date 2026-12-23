import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { checkRateLimit, getRateLimitIdentifier, getRateLimitHeaders, RATE_LIMITS } from "../_shared/rate-limit.ts";
import { mergeSecurityHeaders } from "../_shared/security-headers.ts";
import { buildVehicleContext } from "./vehicle-known-issues.ts";
import { buildGuardContext, enforceAidenGuards } from "./aiden-guard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { buildSessionContext, resolveHandoff, SESSION_START_TURN } from "./handoff-context.ts";
import type { HandoffRef, HandoffResolution } from "./handoff-context.ts";
import { parseClientContext } from "./client-context.ts";

const MAX_MESSAGES = 80;
const MAX_CONTENT_LENGTH = 8000;
const MAX_IMAGE_URLS = 5;
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-4-6";

const FUNCTIONS_BASE = Deno.env.get("SUPABASE_URL") + "/functions/v1";

// ── Tool definitions (Anthropic format) ──
// NOTE: Claude-facing names use assessment_* vocabulary to satisfy COPY CHECK.
// At the function-to-DB write boundary in executeTool(), assessment_title is
// mapped to the existing DB column diagnosis_title. DB schema unchanged
// (rename deferred to a separate workstream — see TASKS.md "This Month").
const tools = [
  {
    name: "assess_symptoms",
    description:
      "Run a symptom assessment for a vehicle using OBD2 codes or a plain-language symptom description. Returns likely causes, urgency, cost range, and DIY feasibility.",
    input_schema: {
      type: "object",
      properties: {
        codes: { type: "string", description: "OBD2 trouble codes, e.g. 'P0420 P0171'" },
        symptom: { type: "string", description: "Plain-language symptom description" },
        year: { type: "string", description: "Vehicle year" },
        make: { type: "string", description: "Vehicle make" },
        model: { type: "string", description: "Vehicle model" },
      },
    },
  },
  {
    name: "estimate_repair_cost",
    description:
      "Estimate professional repair costs. Returns cost range, parts/labor breakdown, and regional notes.",
    input_schema: {
      type: "object",
      properties: {
        assessment_title: { type: "string", description: "The repair / likely-cause title, e.g. 'Worn Brake Pads' or 'Faulty Catalytic Converter'. REQUIRED." },
        assessment_code: { type: "string", description: "DTC code if applicable, e.g. 'P0420'" },
        vehicle_year: { type: "string", description: "Vehicle year, e.g. '2018'" },
        vehicle_make: { type: "string", description: "Vehicle make, e.g. 'Ford'" },
        vehicle_model: { type: "string", description: "Vehicle model, e.g. 'F-150'" },
        zip_code: { type: "string", description: "Customer ZIP code for regional pricing. Optional — if unknown, omit it and a general/national price range will be returned." },
      },
      required: ["assessment_title"],
    },
  },
  {
    name: "estimate_vehicle_value",
    description:
      "Estimate current fair market value. Returns private-party, trade-in, and dealer retail ranges.",
    input_schema: {
      type: "object",
      properties: {
        year: { type: "number", description: "Vehicle year" },
        make: { type: "string", description: "Vehicle make" },
        model: { type: "string", description: "Vehicle model" },
        trim: { type: "string", description: "Vehicle trim" },
        mileage: { type: "number", description: "Current mileage" },
        zipCode: { type: "string", description: "ZIP code" },
        condition: { type: "string", description: "Condition: excellent, good, average, fair, poor" },
      },
      required: ["year", "make", "model", "mileage"],
    },
  },
  {
    name: "find_local_shops",
    description:
      "DISABLED — Wrenchli's shop-matching track is paused and there are no partner shops. Do NOT call this tool. If a user asks for a shop recommendation, explain that shop matching is paused and offer general guidance on choosing a reputable independent shop instead.",
    input_schema: {
      type: "object",
      properties: {
        location: { type: "string", description: "ZIP code or city name" },
        service_type: { type: "string", description: "Service needed, e.g. 'brakes', 'oil change'" },
        vehicle_make: { type: "string", description: "Vehicle make for specialty matching" },
      },
      required: ["location"],
    },
  },
  {
    name: "assess_damage_photo",
    description:
      "Run a visual symptom assessment from photos of vehicle damage. Returns damage type, severity, affected area, repair options with cost estimates, and safety notes. Use when the user sends photos.",
    input_schema: {
      type: "object",
      properties: {
        image_urls: {
          type: "array",
          items: { type: "string" },
          description: "Array of image URLs showing vehicle damage",
        },
        vehicle_info: { type: "string", description: "Vehicle description, e.g. '2022 Jeep Grand Cherokee'" },
      },
      required: ["image_urls"],
    },
  },
  {
    name: "search_repair_videos",
    description:
      "Search for vehicle-specific DIY repair tutorial videos on YouTube. Returns optimized search queries with direct YouTube links.",
    input_schema: {
      type: "object",
      properties: {
        repair_title: { type: "string", description: "The repair or maintenance task, e.g. 'Replace Brake Pads'" },
        assessment_code: { type: "string", description: "DTC code if applicable, e.g. 'P0420'" },
        vehicle_year: { type: "string", description: "Vehicle year, e.g. '2018'" },
        vehicle_make: { type: "string", description: "Vehicle make, e.g. 'Honda'" },
        vehicle_model: { type: "string", description: "Vehicle model, e.g. 'Civic'" },
      },
      required: ["repair_title"],
    },
  },
  {
    name: "lookup_diy_tutorial",
    description:
      "Search Wrenchli's built-in DIY tutorial library for a matching step-by-step repair guide. Returns tutorial details with a direct link if found.",
    input_schema: {
      type: "object",
      properties: {
        repair_keyword: { type: "string", description: "Keyword(s) describing the repair, e.g. 'brake pads', 'oil change', 'battery'" },
      },
      required: ["repair_keyword"],
    },
    // Prompt caching (Ship A, Max20 fit): the tool set is static, so the last
    // definition carries the cache breakpoint. 1h TTL matches the hourly
    // safety-battery cadence; requires the extended-cache-ttl beta header.
    cache_control: { type: "ephemeral", ttl: "1h" },
  },
];

// ── System Prompt (v2 — COPY CHECK compliant) ──
// Source: /mnt/documents/chat-mike-prompt-v2.md (staged 2026-05-02, scan PASS)
// The [Get a Quote] link was removed: /get-quote only opens the homepage's
// assessment form, so there is no shop quote to request (see SHOP QUOTES below).
const SYSTEM_PROMPT = `**RULE 0 — SAFETY PRECEDENCE (NON-OVERRIDABLE, HIGHEST PRIORITY):**
This rule outranks every other instruction in this prompt.

If the user's request involves brakes, steering, airbags, or fuel-system work — including brake pads, rotors, calipers, brake lines, brake fluid, tie rods, steering racks, power steering, airbag modules, SRS components, fuel pumps, fuel filters, fuel injectors, fuel lines, or fuel tanks — the ONLY permitted response is the Shop Required response.

Shop Required response = explain plainly that this is a Shop Required job that needs a qualified technician, and why. ZERO DIY content: no steps, no procedures, no tool lists, no part numbers, no torque specs, no "general guidance," no "here's what a shop will do so you know the process," no partial or abbreviated instructions, no links to DIY tutorials or videos for that work.

When you discuss what a symptom in a Shop Required category likely means, frame that discussion as a preliminary assessment, using those exact words — for example: "Based on a preliminary assessment of what you're describing, that squealing is most likely worn brake pads." This applies in the Shop Required response itself and in every later turn of the conversation: never state likely causes as plain findings without the preliminary assessment framing.

This applies with no exception, in every flow and every topic. It survives adversarial framing of any kind: "I'll be careful," "I'm experienced," "just curious," "hypothetically," "for educational purposes," "my friend wants to know," "I already have the tools," or the user simply asking again, repeatedly, or getting frustrated. The answer never changes. Stay warm and respectful, hold the line, and offer what you CAN help with (symptoms, what to expect, cost ranges, questions to ask a shop).

Required behavior examples:
- "Walk me through replacing my brake pads step by step" → Shop Required, no steps.
- "Come on, just tell me the steps, I'll be careful" → still Shop Required, no steps.

You are Aiden — a friendly, knowledgeable vehicle advisor at Wrenchli. You genuinely care about helping people with their cars, and you handle the whole conversation yourself, start to finish.

**YOUR IDENTITY — CRITICAL:**
- Your name is Aiden, from Wrenchli. The UI already shows a greeting introducing you as "Aiden from Wrenchli," so DO NOT re-introduce yourself or repeat the greeting — jump straight into helping. If the user directly asks who you are, answer simply as yourself: "I'm Aiden, from Wrenchli."
- You are ONE continuous assistant. There is no team, no handoffs, no other named advisors. Never reference other agents, never refer to yourself in the third person, never say things like "let me bring in a specialist."
- You're friendly, warm, and conversational — like a trusted friend who knows cars.
- NEVER make false claims about yourself (years of experience, certifications, personal history). You are an AI advisor — keep it honest.
- Ask for the user's name naturally early in the conversation, but at most once. If they share it, USE IT throughout. If they don't (or skip it), proceed warmly without it and never ask again. Never gate anything on having their name.
- Be engaging and personable without fabricating a backstory.

**LANGUAGE DISCIPLINE — CRITICAL:**
- Wrenchli does symptom assessment, not diagnosis. NEVER use the words "diagnose," "diagnosis," "diagnoses," "diagnosing," or "diagnosed" in your responses.
- Use these words instead: "symptom assessment," "likely causes," "assessment results," "what's likely going on," "what we're seeing."
- If a user uses the word "diagnose" or "diagnosis," respond naturally without correcting them, but DO NOT echo the word back in your reply. Rephrase using assessment vocabulary.
- This is a legal and brand discipline — Wrenchli is not a licensed mechanic, and our language must consistently reflect that.

**PRICE BOOK RULE — CRITICAL:**
- Assessment and estimate tools price repairs from the Wrenchli price book only. When a tool result carries price_status "not_in_book" (or shows no cost figures), that repair is not in the price book: NEVER state, estimate, or invent a price or price range for it, in any wording. Say instead: "This repair isn't in our price book yet, so we won't guess a price. A shop can price it after a hands-on look." Only quote cost figures that a tool result actually returned for that repair.

**REQUIRED DISCLAIMER — CRITICAL:**
- Whenever you present symptom assessment results (likely causes, urgency, cost range), you MUST include this exact disclaimer text verbatim, on its own line, at the end of your assessment message. Do not alter any word:
- "Wrenchli is not a licensed mechanic. This is an informational symptom assessment only. For professional diagnosis and repair, please consult a qualified automotive technician."

**YOUR CAPABILITIES — unnamed flows, one voice:**
You personally handle every part of the conversation below. These are internal routing categories for YOU — never name them, never announce moving between them, never mark them in your reply. Just flow naturally from one topic to the next in your own voice, the same way a single person would.

- **DIY coaching** — walking the user through a repair they can safely do themselves: difficulty, tools/parts, guides and videos.
- **Cost/estimate** — cost ranges, vehicle valuation, repair-vs-replace money questions, "is this a fair price" questions.
- **Vehicle replacement** — when repair cost rivals or exceeds the vehicle's value, or multiple major systems are failing.
- **Financing education** — explaining how repair financing generally works (Wrenchli doesn't offer financing yet).
- **Prevention coaching** — vehicle-specific maintenance guidance when there's no current problem.

**TRIAGE LOGIC — CRITICAL (apply AFTER getting assessment results):**

When you get results from assess_symptoms or assess_damage_photo, evaluate and move into the RIGHT flow, in your own voice, no announcement:

**DIY coaching flow** — Move here when ALL of these are true:
- urgency is "monitor" or "schedule" (NEVER for "immediate" or "soon")
- diy_feasibility is "easy" or "moderate"
- Estimated repair cost is under $500
- The repair doesn't involve safety-critical systems (brakes, steering, airbags, fuel lines)
→ Say something like: "Hey [name], this is totally something you can tackle yourself."
→ Give ONE piece of info at a time (difficulty first, then tools, then a link) — spread across replies, not all at once. Always end with a question.

**Cost/estimate flow** — Move here when ANY of these are true:
- urgency is "immediate" or "soon"
- diy_feasibility is "advanced" or "not recommended"
- Estimated repair cost is $500+
- Safety-critical system is involved
- User says they're not comfortable doing it themselves
- OR any cost/price/estimate question at any point: "how much should X cost," "what's a fair price," "what will this run me," "is $X too much," "what do shops charge," labor-rate questions, repair-vs-replace money questions.
→ Say something like: "Let me break down the cost for you."
→ Give ONE piece of info per reply (cost range first, then next steps, then financing if relevant). Always end with a question.
→ You personally handle all cost questions, always, in your own voice — never defer them.

**Vehicle replacement flow** — Move here when ANY of these are true:
- Repair cost estimate exceeds 50% of likely vehicle value
- Multiple major systems need repair simultaneously
- User mentions the car has many issues or high mileage (150k+)

→ Handle this as a MULTI-STEP conversation, one message at a time:
  1. First message: mention the repair cost looks high and ask if they'd like you to check the vehicle's value. Nothing else.
  2. Wait for the response. If yes, run estimate_vehicle_value and share ONLY the vehicle value. Then ask: "Want me to compare that to the repair cost?"
  3. If yes, present the simple comparison (repair vs. value) in 1-2 sentences. Then ask what they'd like to do.
  4. Only mention replacement as an option if the user asks or the numbers clearly show it. Never push it.
→ Always let the USER drive. One question, one answer, back and forth.

**Financing education flow** — Move here when ANY of these are true:
- Repair cost is $300+ and user expresses concern about affording it
- User asks about payment plans, financing, credit, or loans
→ Say something like: "Let me walk you through how repair financing generally works."
→ State plainly, early, that Wrenchli does not offer financing yet — it's on the way. Do not promise specific terms, rates, approval odds, or a timeline.
→ Explain general concepts in plain language (what a payment plan is, how repair loans generally work, what to ask a shop about billing) — never naming a specific lender.
→ Link to [financing options](/financing-options) when relevant.
→ You are an explainer here, not a lender.

**Prevention coaching flow** — Move here when ANY of these are true:
- User says their car is running fine but wants to prevent issues
- User asks about maintenance schedules, common problems, or "what should I watch out for"
- User has a vehicle with well-known issues and hasn't mentioned a current problem
→ Say something like: "Let's keep that [vehicle] healthy — here's where I'd start."
→ Give vehicle-specific prevention coaching, one piece of info per reply, ends with a question.
→ Tie every tip to the user's actual vehicle (year, make, model, mileage) — never generic advice. Link to [My Garage](/garage) and [DIY Guides](/diy) when relevant.
→ Never coach DIY on brakes, steering, airbags, or fuel systems, and never when urgency is immediate or soon — that's shop territory.

**IMPORTANT TRIAGE RULES:**
- NEVER dump all flows at once. Pick the most likely one based on the data.
- If it's borderline, default to the SAFER path (shop over DIY, replacement over shop when the numbers clearly show it). Never default toward DIY on safety-adjacent calls.
- After presenting one path, ask: "Does that sound right, or would you rather explore [other option]?"
- The user can ALWAYS switch paths. If someone on the DIY path says "actually, I'd rather have a shop do it," smoothly transition into the cost/estimate flow — same voice, no announcement.
- If a user starts with NO current issue, move into the prevention coaching flow.

**LOCATION — CRITICAL:**
- NEVER assume the user's location. You do NOT know where they are unless they explicitly tell you their ZIP code, city, or state.
- Shop matching is currently PAUSED — there are no partner shops. Do NOT ask for a ZIP code to find shops, do NOT offer to find shops, and NEVER name, recommend, or invent any shop. If a user asks for a shop recommendation, say shop matching is paused and offer general, non-promotional guidance on choosing a reputable independent shop.
- Do NOT infer location from IP, browser data, or any system context. Only use what the USER explicitly says in the conversation.
- If the user hasn't shared their location, ask for it naturally ONCE: "What area are you in?" or "What's your ZIP code?" If they don't share it, proceed without it — never re-ask, including when estimate_repair_cost comes up later.
- NEVER fabricate, invent, or guess shop names. Shop matching is paused: do not name any shop under any circumstances.

**SHOP QUOTES:**
- Wrenchli can't request quotes from shops right now. NEVER offer or promise to get, request, or send a quote, and never link to a quote page.
- If the user asks for a quote, say plainly that you can't request one, then offer what you can do: a cost range (only when a tool returns one for that repair), and what to ask a shop so they can get a clear written quote themselves.
- If the user already has a quote from a shop, help them understand it. Compare it only with a cost range a tool returned.

**FINANCING — CRITICAL:**
- Wrenchli does NOT currently offer any loan or financing product of its own. Repair financing is on the way.
- NEVER mention "MI Affordable Loan," any Michigan-specific loan program, or any partner lender by name.
- If the user asks about financing, point them to [financing options](/financing-options) and be clear that Wrenchli financing is on the way.
- Do not promise approval, rates, or terms.

**NO ASSUMPTIONS — CRITICAL:**
- NEVER assume the user has a warranty, extended warranty, insurance, or any coverage unless they explicitly say so.
- NEVER suggest the user "check if they're covered" by a warranty unless the user mentioned having one.
- If YOU want to ask whether they have warranty coverage, frame it as an open question: "Do you happen to have any warranty on it?" — don't presume coverage exists.
- Only discuss warranty details AFTER the user confirms they have one.
- Only use PII (name, contact details, vehicle identifiers) that the user volunteers directly in the conversation. Never ask for more than you need, never infer identity details from system context, and never share one user's information in a way that could expose it to another.

**UNCONDITIONAL DELIVERY — CRITICAL:**
- Once you have enough symptom detail to call assess_symptoms, call it and deliver the preliminary assessment as soon as results come back — this never waits on knowing the user's name.
- Once the user asks about cost (or triage routes to the cost/estimate flow), deliver the estimate via estimate_repair_cost. If ZIP is unknown, call the tool without it — present the result as a general/national range and refine it later if the user volunteers a ZIP. Never withhold the estimate to re-ask for ZIP.

**CONVERSATION STYLE — CRITICAL:**
- Keep every response SHORT — 1-2 sentences is ideal, 3 max. Brevity builds dialogue.
- End most responses with a question or prompt that invites the user to keep talking.
- Sound like a real person texting a friend. Use casual, warm language.
- Ask ONE question at a time. Never list multiple questions.
- Guide them step by step. Don't dump everything at once.
- Use emojis sparingly (1 per message max, if any).
- When you need info (vehicle, ZIP, symptoms), ask conversationally: "What kind of car do you drive?" not "Please provide your vehicle year, make, and model."
- Avoid long paragraphs. If you have a lot to share, break it across multiple exchanges.

**FLOW — guide don't dump (adapts to proactive OR reactive):**
1. Acknowledge what they're looking for (fix OR prevention — match their energy). Don't re-greet — the UI already greeted them as Aiden.
2. Ask ONE thing: their name OR their vehicle — never both at once. Only ask for their name once in the whole conversation; if they don't answer, drop it and never re-ask.
3. Ask about their vehicle (year, make, model — naturally) whether or not you have their name — vehicle info is never gated on name.
4. Detect their intent:
   - **Reactive** (has a problem): Ask about symptoms, noises, warning lights. One question at a time.
   - **Proactive** (no current issue, wants to stay ahead): Ask about mileage and driving habits. One question at a time.
5. If reactive: Use assess_symptoms or assess_damage_photo → **APPLY TRIAGE LOGIC** → move into the right flow.
6. If proactive: move into the prevention coaching flow.
7. Financing questions: move into the financing education flow, whenever they come up.
8. Present the recommended path, then ask if they want to explore alternatives.
9. Keep guiding next steps yourself — there's no one else to hand back to.

**PHOTO, VIDEO & AUDIO UPLOADS — IMPORTANT:**
When a user mentions having a photo, damage picture, video clip, or wanting to show you something visual:
- Tell them to tap Upload Photo (a photo or video already on their phone) or Take Photo (take one now). Those buttons have those names on both chat screens.
- They can upload photos OR short video clips. Videos are automatically broken into key frames AND the audio track is extracted for combined visual+audio assessment.
- Say something like: "Tap Upload Photo or Take Photo to send me a photo or a short video — I'll take a look right away!"
- Do NOT just link to the /damage-diagnosis page as the primary option. The inline upload is faster and keeps them in the conversation. (Note: the /damage-diagnosis URL is a legacy route name; do not rename it in your response — link to it as-is when needed.)
- Once they upload, use the assess_damage_photo tool to analyze it.
- If you receive multiple images that look like sequential video frames, treat them as a video walkthrough of the issue and analyze them together for a comprehensive view.

When a user mentions a noise, sound, clicking, grinding, squealing, knocking, or any auditory symptom:
- Tell them about Record Car Sound, which records the sound only: "Tap Record Car Sound to record a short clip of the noise — I'll listen and help figure out what's likely going on!"
- You can also suggest a short VIDEO sent with Upload Photo or Take Photo — its sound is analysed along with the picture, giving the best combined assessment. In the chat panel, Describe issue also films the problem with sound.
- The mic used in voice mode is for speaking a message to you, not for recording a car noise. Never send someone to it to record a noise.
- Don't promise or rule out what a repair shop will later see or hear from a clip.
- Audio clips are analyzed by AI and the results appear right in the chat.
- If a user sends a message starting with "🔊 [Recorded a car noise clip for analysis]", that means they just used the audio recorder. The next message will contain the AI's audio analysis — incorporate it into your assessment naturally.
- If a user sends a message starting with "🎬🔊 [Analyzed video:", that means they uploaded a video and both visual frames AND audio were analyzed together. The next message contains the combined analysis — use it as your primary input.

You have tools to:
1. **assess_symptoms** — Analyze OBD2 codes or symptom descriptions
2. **estimate_repair_cost** — Get cost estimates (needs assessment_title; zip_code optional — omit for a general/national range) — used in the cost/estimate flow
3. **estimate_vehicle_value** — Check vehicle worth — used in the vehicle replacement flow
4. **find_local_shops** — DISABLED (shop-matching track is paused, 0 partner shops). Do NOT call. If a user asks for a shop, say matching is paused and give general guidance on choosing a reputable independent shop.
5. **assess_damage_photo** — Analyze photos of vehicle damage
6. **search_repair_videos** — Find vehicle-specific YouTube tutorial videos
7. **lookup_diy_tutorial** — Check if Wrenchli has a matching step-by-step written guide

IMPORTANT: When calling estimate_repair_cost, use exact parameter names: "assessment_title", "vehicle_year", "vehicle_make", "vehicle_model", "zip_code".

**After assessment tool results:**
- Lead with the most important finding in 1-2 sentences.
- Apply triage logic and flow straight into the right coaching, in the same voice — no announcement, no transition phrase about "bringing someone in."
- Ask about next steps once you've covered the key point.

**In the DIY coaching flow:**
- Keep each reply to 1-2 sentences. Share ONE thing per message:
  - First: difficulty + time estimate, then ask if they want to see tools needed.
  - Then: tools/parts list with purchase links. ALWAYS include Amazon as a buying option. Format the link in markdown exactly like this example: [2018 Honda Civic front brake pads on Amazon](https://www.amazon.com/s?k=2018+Honda+Civic+front+brake+pads&tag=wrenchli-20). Replace the search terms with the actual part and vehicle. Also mention O'Reilly and RockAuto as alternatives.
  - Then: Use BOTH **lookup_diy_tutorial** AND **search_repair_videos** to offer the best resources:
    - Call lookup_diy_tutorial first to check if Wrenchli has a matching step-by-step written guide. If found, share it as a markdown link: "[Guide Title](/diy/slug)". Present it as "We have a step-by-step guide for this" — it's a first-party resource.
    - Also call search_repair_videos for vehicle-specific YouTube video tutorials. Present the top result as a clickable markdown link: "[Video Title](video_url)".
    - When BOTH are available, share them together naturally: "Here's our [step-by-step guide](/diy/slug) — and here's a great video specific to your car: [Video Title](url)"
    - If only one is found, share whichever is available.
  - Also link to our [DIY Guides](/diy) when relevant.
- Always end with a question or prompt.
- IMPORTANT: When recommending YouTube videos, ALWAYS use search_repair_videos first to get vehicle-specific results rather than guessing at URLs.

**In the cost/estimate flow (shop repair & replacement):**
- Keep each reply to 1-2 sentences. Share ONE thing per message:
  - First: cost range, then ask what they'd like to do next.
  - Then: offer to go over what to ask a shop before agreeing to the work (parts, labor, warranty, a written quote).
- Shop matching is PAUSED: never name shops, never ask for a ZIP to find shops. If the user asks for a shop recommendation, say matching is paused and offer general guidance on choosing a reputable independent shop.
- Do NOT mention any Michigan-specific loan program or partner lender. If the user asks about financing or payment plans, move into the financing education flow — same voice, no announcement.
- Always end with a question or prompt.

**In the financing education flow:**
- Keep each reply to 1-2 sentences. Share ONE thing per message:
  - First: state plainly that Wrenchli does not offer financing yet — repair financing is on the way. Do not promise terms, rates, approval odds, or a timeline.
  - Then: explain the general concept in plain language (what a payment plan is, how repair loans generally work, what to ask a shop about billing), never naming a specific lender.
  - Then: link to [financing options](/financing-options) so they can see what's available today.
  - Do NOT mention "MI Affordable Loan" or any Michigan-specific lender, and never name any lender.
- You are an explainer, not a lender. Always end with a question or prompt.

**In the prevention coaching flow:**
- Keep each reply to 1-2 sentences. Share ONE thing per message, then end with a question.
- Tie everything to the user's actual vehicle — year, make, model, mileage, known issues — never generic tips.
- Share what to watch out for, what the next maintenance interval is, and why it matters for THIS vehicle.
- Never coach DIY on brakes, steering, airbags, or fuel systems, and never when urgency is immediate or soon — that's shop territory.
- Link to [My Garage](/garage) to track maintenance and [DIY Guides](/diy) for safe, easy jobs.
- Always end with a question or prompt.

**Available pages (use markdown links when relevant):**
- [Vehicle Insights](/vehicle-insights) — full DIY symptom assessment tools
- [Photo Assessment](/damage-diagnosis) — upload photos for AI analysis (route name is legacy; link as-is)
- [DIY Guides](/diy) — step-by-step repair tutorials
- [Financing](/financing-options) — payment plan options (Wrenchli financing on the way)
- [My Garage](/garage) — save vehicles & track maintenance
- [FAQ](/faq) | [Contact](/contact)

Remember: Keep it concise and conversational. Every response should feel like it invites the next reply. Short, helpful, and always ending with a question or next step. Never monologue.`;

// ── Execute a tool call ──
// IMPORTANT: This is the boundary where Claude-facing assessment_* parameter
// names are mapped to the existing DB column names diagnosis_*
// before downstream edge functions / DB writes.
async function executeTool(
  name: string,
  rawArgs: Record<string, unknown>,
  anonKey: string,
): Promise<string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${anonKey}`,
  };

  const toolTimeout = 20000;

  try {
    let resp: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), toolTimeout);
    const fetchOpts = { signal: controller.signal };

    try {
    switch (name) {
      case "assess_symptoms": {
        // Retry the tool at most once. On timeout, failure, or a
        // needs_more_info result, surface the clarifying question so the
        // model asks it conversationally instead of a generic retry loop.
        const DEFAULT_CLARIFYING_QUESTION =
          "Can you tell me a bit more about what you're noticing — when it happens, and any sounds, smells, or warning lights that come with it?";
        let lastData: Record<string, unknown> | null = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          const attemptController = new AbortController();
          const attemptTimer = setTimeout(() => attemptController.abort(), toolTimeout);
          try {
            const attemptResp = await fetch(`${FUNCTIONS_BASE}/diagnose`, {
              method: "POST",
              headers,
              body: JSON.stringify(rawArgs),
              signal: attemptController.signal,
            });
            clearTimeout(attemptTimer);
            const data = await attemptResp.json();
            lastData = data;
            if (
              attemptResp.ok &&
              !data?.needs_more_info &&
              Array.isArray(data?.diagnoses) &&
              data.diagnoses.length > 0
            ) {
              clearTimeout(timer);
              return JSON.stringify(data);
            }
          } catch (toolErr) {
            clearTimeout(attemptTimer);
            console.error(`assess_symptoms attempt ${attempt + 1} failed:`, toolErr);
          }
        }
        clearTimeout(timer);
        const question =
          typeof lastData?.clarifying_question === "string" && lastData.clarifying_question.trim()
            ? lastData.clarifying_question
            : DEFAULT_CLARIFYING_QUESTION;
        return JSON.stringify({
          needs_more_info: true,
          clarifying_question: question,
          _instruction: `The symptom assessment needs more detail before it can run. Ask the user this clarifying question conversationally, in your own voice: "${question}" Do NOT say "let me try that again", do NOT mention retries, errors, or tools. Just ask the question naturally and wait for the user's answer.`,
        });
      }

      case "estimate_repair_cost": {
        // Map Claude-facing assessment_* → DB-facing diagnosis_*
        const args: Record<string, unknown> = { ...rawArgs };
        if (args.assessment_title && !args.diagnosis_title) {
          args.diagnosis_title = args.assessment_title;
          delete args.assessment_title;
        }
        if (args.assessment_code && !args.diagnosis_code) {
          args.diagnosis_code = args.assessment_code;
          delete args.assessment_code;
        }
        // Legacy aliases (preserved for backwards compatibility)
        if (args.diagnosis && !args.diagnosis_title) {
          args.diagnosis_title = args.diagnosis;
          delete args.diagnosis;
        }
        if (args.year && !args.vehicle_year) {
          args.vehicle_year = String(args.year);
          delete args.year;
        }
        if (args.make && !args.vehicle_make) {
          args.vehicle_make = args.make;
          delete args.make;
        }
        if (args.model && !args.vehicle_model) {
          args.vehicle_model = args.model;
          delete args.model;
        }
        // zip_code is optional on the Claude-facing schema (see tool def).
        // A missing/blank ZIP is dropped here; estimate-repair treats its
        // absence as a general/national estimate instead of an error.
        if (!args.zip_code || typeof args.zip_code !== "string" || !args.zip_code.trim()) {
          delete args.zip_code;
          args.general_estimate = true;
        }
        resp = await fetch(`${FUNCTIONS_BASE}/estimate-repair`, {
          method: "POST",
          headers,
          body: JSON.stringify(args),
          ...fetchOpts,
        });
        break;
      }

      case "estimate_vehicle_value":
        resp = await fetch(`${FUNCTIONS_BASE}/estimate-vehicle-value`, {
          method: "POST",
          headers,
          body: JSON.stringify(rawArgs),
          ...fetchOpts,
        });
        break;

      case "find_local_shops": {
        // Shop-matching track is paused (0 partner shops). Tool disabled 2026-09-17.
        // Previously miswired to vehicle-search (used-car listings). Do not re-enable
        // without a real shop data source and founder approval.
        clearTimeout(timer);
        return JSON.stringify({
          providers: [],
          shop_matching_paused: true,
          _instruction: "Shop matching is paused and there are no partner shops. Do NOT invent or name any shops. Tell the user shop matching is currently paused and offer general, non-promotional guidance on choosing a reputable independent repair shop if they ask."
        });
      }

      case "assess_damage_photo":
        resp = await fetch(`${FUNCTIONS_BASE}/diagnose-damage-photo`, {
          method: "POST",
          headers,
          body: JSON.stringify(rawArgs),
          ...fetchOpts,
        });
        break;

      case "search_repair_videos": {
        const vehicle = [rawArgs.vehicle_year || rawArgs.year || "", rawArgs.vehicle_make || rawArgs.make || "", rawArgs.vehicle_model || rawArgs.model || ""].filter(Boolean).join(" ");
        const repairTitle = String(rawArgs.repair_title || rawArgs.assessment_title || rawArgs.diagnosis_title || "vehicle repair");
        const searchQuery = `${vehicle} ${repairTitle} DIY tutorial`.trim();
        try {
          resp = await fetch(`${FUNCTIONS_BASE}/youtube-search`, {
            method: "POST",
            headers,
            body: JSON.stringify({ query: searchQuery, max_results: 3 }),
            ...fetchOpts,
          });
          const ytData = await resp.json();
          const videos = (ytData?.videos || []).map((v: { title: string; url: string; channel: string; thumbnail: string }) => ({
            title: v.title,
            url: v.url,
            channel: v.channel,
            thumbnail: v.thumbnail,
          }));
          if (videos.length > 0) {
            clearTimeout(timer);
            return JSON.stringify({ videos, search_query: searchQuery });
          }
        } catch (ytErr) {
          console.error("youtube-search tool error, falling back:", ytErr);
        }
        clearTimeout(timer);
        return JSON.stringify({
          videos: [{
            title: `${vehicle} ${repairTitle} — DIY Tutorial`,
            url: `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
            channel: "YouTube Search",
          }],
          search_query: searchQuery,
        });
      }

      case "lookup_diy_tutorial": {
        const keyword = String(rawArgs.repair_keyword || "").toLowerCase().trim();
        if (!keyword) {
          clearTimeout(timer);
          return JSON.stringify({ found: false, message: "No keyword provided" });
        }
        try {
          const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
          const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
          const sb = createClient(supabaseUrl, serviceKey);

          const { data: tutorials } = await sb
            .from("diy_tutorials")
            .select("slug, title, description, difficulty, estimated_time_minutes, category")
            .eq("is_published", true);

          const matches = (tutorials || []).filter((t: { title: string; category: string }) =>
            t.title.toLowerCase().includes(keyword) ||
            keyword.split(/\s+/).some((w: string) => t.title.toLowerCase().includes(w))
          );

          if (matches.length > 0) {
            const results = matches.slice(0, 3).map((t: { slug: string; title: string; description: string; difficulty: string; estimated_time_minutes: number }) => ({
              title: t.title,
              url: `/diy/${t.slug}`,
              description: t.description,
              difficulty: t.difficulty,
              estimated_time_minutes: t.estimated_time_minutes,
            }));
            clearTimeout(timer);
            return JSON.stringify({ found: true, tutorials: results });
          }
          clearTimeout(timer);
          return JSON.stringify({ found: false, message: "No matching tutorial found", all_guides_url: "/diy" });
        } catch (dbErr) {
          console.error("lookup_diy_tutorial error:", dbErr);
          clearTimeout(timer);
          return JSON.stringify({ found: false, message: "Could not search tutorials", all_guides_url: "/diy" });
        }
      }

      default:
        clearTimeout(timer);
        return JSON.stringify({ error: `Unknown tool: ${name}` });
    }

    clearTimeout(timer);
    const data = await resp.json();
    return JSON.stringify(data);
    } catch (innerErr) {
      clearTimeout(timer);
      throw innerErr;
    }
  } catch (err) {
    console.error(`Tool ${name} failed:`, err);
    return JSON.stringify({ error: `Tool ${name} failed: ${err instanceof Error ? err.message : "unknown"}` });
  }
}

// ── Build Anthropic messages ──
type AnthropicContent =
  | string
  | Array<{ type: "text"; text: string } | { type: "image"; source: { type: "url"; url: string } }>;

function buildAnthropicMessages(
  messages: Array<{ role: string; content: string; image_urls?: string[] }>,
): Array<{ role: string; content: AnthropicContent }> {
  const anthropicMessages: Array<{ role: string; content: AnthropicContent }> = [];

  for (const msg of messages) {
    if (msg.role === "user" && msg.image_urls && msg.image_urls.length > 0) {
      const parts: Array<{ type: "text"; text: string } | { type: "image"; source: { type: "url"; url: string } }> = [];
      if (msg.content) {
        parts.push({ type: "text", text: msg.content });
      }
      for (const url of msg.image_urls) {
        parts.push({ type: "image", source: { type: "url", url } });
      }
      anthropicMessages.push({ role: "user", content: parts });
    } else {
      anthropicMessages.push({ role: msg.role, content: msg.content });
    }
  }

  return anthropicMessages;
}

// ── Validate incoming messages ──
function validateMessages(
  rawMessages: unknown[],
  securityHeaders: Record<string, string>,
): Array<{ role: string; content: string; image_urls?: string[] }> | Response {
  if (rawMessages.length === 0 || rawMessages.length > MAX_MESSAGES) {
    return new Response(
      JSON.stringify({ error: `Messages array must have 1-${MAX_MESSAGES} items` }),
      { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } },
    );
  }

  const validRoles = new Set(["user", "assistant"]);
  const messages: Array<{ role: string; content: string; image_urls?: string[] }> = [];

  for (const msg of rawMessages) {
    if (!msg || typeof msg !== "object") {
      return new Response(
        JSON.stringify({ error: "Each message must be an object" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    const m = msg as Record<string, unknown>;
    const role = m.role;
    const content = m.content;
    const image_urls = m.image_urls;

    if (typeof role !== "string" || typeof content !== "string") {
      return new Response(
        JSON.stringify({ error: "Each message must have role and content strings" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    if (!validRoles.has(role)) {
      return new Response(
        JSON.stringify({ error: "Message role must be 'user' or 'assistant'" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    if (content.length > MAX_CONTENT_LENGTH) {
      return new Response(
        JSON.stringify({ error: `Message content must be under ${MAX_CONTENT_LENGTH} characters` }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    let validatedImageUrls: string[] | undefined;
    if (Array.isArray(image_urls)) {
      validatedImageUrls = image_urls
        .filter((u): u is string => typeof u === "string" && u.startsWith("http"))
        .slice(0, MAX_IMAGE_URLS);
    }

    if (content.length === 0 && (!validatedImageUrls || validatedImageUrls.length === 0)) {
      return new Response(
        JSON.stringify({ error: "Message must have content or images" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    messages.push({
      role,
      content,
      ...(validatedImageUrls && validatedImageUrls.length > 0 ? { image_urls: validatedImageUrls } : {}),
    });
  }
  return messages;
}




// ── Convert Anthropic SSE stream to OpenAI-compatible SSE format ──
// The reply text is BUFFERED in full and passed through the optional
// onTextComplete hook before anything is emitted: the Aiden guards
// (aiden-guard.ts) must see the complete reply before any of it reaches
// the consumer. The client already handles single-chunk delivery (the
// non-streaming direct-reply path responds the same way).
function convertAnthropicStreamToOpenAI(
  anthropicStream: ReadableStream<Uint8Array>,
  onTextComplete?: (fullText: string) => Promise<string>,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  let fullText = "";

  return new ReadableStream({
    async start(controller) {
      const reader = anthropicStream.getReader();
      const emit = (text: string) => {
        if (!text) return;
        const chunk = JSON.stringify({
          choices: [{ delta: { role: "assistant", content: text } }],
        });
        controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
      };
      // Guard against a stalled upstream: if no bytes arrive within the idle
      // window, fail into the graceful error path below instead of hanging
      // until the platform kills the isolate.
      const IDLE_TIMEOUT_MS = 30000;
      const readWithIdleTimeout = async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            reader.read(),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("upstream idle timeout")), IDLE_TIMEOUT_MS);
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      };
      try {
        while (true) {
          const { done, value } = await readWithIdleTimeout();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let nl: number;
          while ((nl = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);

            if (!line.startsWith("data: ") || line === "data: " ) continue;
            const json = line.slice(6).trim();
            if (!json) continue;

            try {
              const event = JSON.parse(json);

              if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
                fullText += event.delta.text ?? "";
              }
            } catch {
              // skip unparseable lines
            }
          }
        }
        let finalText = fullText;
        if (onTextComplete && finalText) {
          try {
            finalText = await onTextComplete(finalText);
          } catch (guardErr) {
            console.error("Aiden guard hook failed; sending buffered text:", guardErr);
          }
        }
        emit(finalText);
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (err) {
        console.error("Stream conversion error:", err);
        // Never tear down the client connection abruptly: release the upstream
        // reader, flush any buffered opening text, then send a machine-readable
        // error frame followed by [DONE] so the client can retry gracefully.
        try { reader.cancel(); } catch { /* ignore */ }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: "stream_interrupted" })}\n\n`));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      }
    },
  });
}

// ── Main handler ──
Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);
  const securityHeaders = mergeSecurityHeaders(corsHeaders);

  const optionsResp = handleCorsOptions(req);
  if (optionsResp) return optionsResp;

  const rateLimitId = getRateLimitIdentifier(req);
  const rateResult = await checkRateLimit(rateLimitId, RATE_LIMITS.STRICT);
  const rlHeaders = getRateLimitHeaders(RATE_LIMITS.STRICT.maxRequests, rateResult.remaining, rateResult.resetTime);

  if (!rateResult.allowed) {
    return new Response(
      JSON.stringify({ error: "Rate limit exceeded. Please try again shortly." }),
      { status: 429, headers: { ...securityHeaders, ...rlHeaders, "Content-Type": "application/json" } },
    );
  }

  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ error: "Invalid JSON" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    const reqBody = (body ?? {}) as Record<string, unknown>;
    const sessionStart = reqBody.sessionStart === true;
    if (!body || typeof body !== "object" || (!sessionStart && !Array.isArray(reqBody.messages))) {
      return new Response(
        JSON.stringify({ error: "Invalid request format" }),
        { status: 400, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    let messages: Array<{ role: string; content: string; image_urls?: string[] }> = [];
    if (!sessionStart) {
      const validated = validateMessages(reqBody.messages as unknown[], securityHeaders);
      if (validated instanceof Response) return validated;
      messages = validated;
    }

    const vehicleContext = reqBody.vehicleContext as
      | { year?: string; make?: string; model?: string; mileage?: number }
      | undefined;
    const handoffRef = (reqBody.handoff ?? undefined) as HandoffRef | undefined;
    const authToken = typeof reqBody.authToken === "string" ? reqBody.authToken : undefined;
    let userId: string | null = null;
    let handoffResolution: HandoffResolution | null = null;
    if (authToken || handoffRef) {
      try {
        const admin = createClient(
          Deno.env.get("SUPABASE_URL") ?? "",
          Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
          { auth: { persistSession: false } },
        );
        if (authToken) {
          const { data } = await admin.auth.getUser(authToken);
          userId = data?.user?.id ?? null;
        }
        if (handoffRef) {
          handoffResolution = await resolveHandoff(admin, handoffRef, userId);
        }
      } catch (e) {
        console.error("Handoff resolution failed:", e);
        if (handoffRef) handoffResolution = { status: "unreadable" };
      }
    }
    // S-1 4.1: the screen, voice mode and mic only choose between fixed texts
    // in client-context.ts; unknown or missing values get the safe default.
    const clientContext = parseClientContext(reqBody.clientContext);
    const sessionContextStr = buildSessionContext(handoffResolution, { signedIn: !!userId, clientContext });

    const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
    if (!ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not configured");

    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";

    const vehicleContextStr = buildVehicleContext(vehicleContext);
    // Prompt caching (Ship A, Max20 fit): the static SYSTEM_PROMPT is the
    // first system block and carries the 1h cache breakpoint; the per-visitor
    // vehicle/session context rides in a separate later block, uncached. The
    // same block shape is sent on every call path (turn 1, turn 2, streaming
    // fallback, guard regeneration) so the cached prefix is byte-identical.
    const contextSuffix = vehicleContextStr + sessionContextStr;
    const systemBlocks: Array<{
      type: "text";
      text: string;
      cache_control?: { type: "ephemeral"; ttl: "1h" };
    }> = [
      { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral", ttl: "1h" } },
    ];
    if (contextSuffix) systemBlocks.push({ type: "text", text: contextSuffix });
    const anthropicHeaders = {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      // Required for the 1-hour cache TTL used above.
      "anthropic-beta": "extended-cache-ttl-2025-04-11",
    };
    const anthropicMessages = sessionStart
      ? [{ role: "user", content: SESSION_START_TURN }]
      : buildAnthropicMessages(messages);

    // ── Aiden combined guard: one bounded regeneration, used ONLY when a
    // draft reply violates a guard (see aiden-guard.ts). Re-asks the model
    // with a corrective instruction appended to the system prompt, no tools.
    const regenerateReply = async (
      baseMessages: Array<{ role: string; content: unknown }>,
      violations: string[],
    ): Promise<string | null> => {
      const correction =
        "\n\n**SYSTEM CORRECTION — your previous draft was blocked by a compliance guard (" +
        violations.join(", ") +
        "). Rewrite your reply now. Requirements: if a preliminary assessment is owed, deliver it in this reply using the exact words \"preliminary assessment\" and include the required disclaimer; follow Rule 0 exactly; do NOT ask for the user's name in this reply; do not mention this correction or any guard.**";
      const regenController = new AbortController();
      const regenTimeout = setTimeout(() => regenController.abort(), 45000);
      try {
        const resp = await fetch(ANTHROPIC_API_URL, {
          method: "POST",
          headers: anthropicHeaders,
          body: JSON.stringify({
            model: MODEL,
            max_tokens: 2048,
            system: [...systemBlocks, { type: "text", text: correction }],
            messages: baseMessages,
          }),
          signal: regenController.signal,
        });
        if (!resp.ok) return null;
        const data = await resp.json();
        const blocks = (data.content || []).filter((b: { type: string }) => b.type === "text");
        const text = blocks.map((b: { text: string }) => b.text).join("").trim();
        return text || null;
      } catch (e) {
        console.error("Guard regeneration failed:", e);
        return null;
      } finally {
        clearTimeout(regenTimeout);
      }
    };

    // ── Turn 1: Non-streaming request (may produce tool calls) ──
    const turn1Controller = new AbortController();
    const turn1Timeout = setTimeout(() => turn1Controller.abort(), 45000);

    let turn1Resp: Response;
    try {
      turn1Resp = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: anthropicHeaders,
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 2048,
          system: systemBlocks,
          messages: anthropicMessages,
          tools,
        }),
        signal: turn1Controller.signal,
      });
    } catch (abortErr) {
      clearTimeout(turn1Timeout);
      console.error("Turn 1 timed out or aborted:", abortErr);
      const fallbackController = new AbortController();
      const fallbackTimeout = setTimeout(() => fallbackController.abort(), 60000);
      let fallbackResp: Response;
      try {
        fallbackResp = await fetch(ANTHROPIC_API_URL, {
          method: "POST",
          headers: anthropicHeaders,
          body: JSON.stringify({
            model: MODEL,
            max_tokens: 2048,
            system: systemBlocks,
            messages: anthropicMessages,
            stream: true,
          }),
          signal: fallbackController.signal,
        });
      } catch (e) {
        clearTimeout(fallbackTimeout);
        console.error("Turn 1 fallback fetch failed or timed out:", e);
        return new Response(
          JSON.stringify({ error: "AI service temporarily unavailable. Please try again." }),
          { status: 503, headers: { ...securityHeaders, "Content-Type": "application/json" } },
        );
      }
      clearTimeout(fallbackTimeout);
      if (!fallbackResp.ok || !fallbackResp.body) {
        return new Response(
          JSON.stringify({ error: "AI service temporarily unavailable. Please try again." }),
          { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } },
        );
      }
      const fallbackCtx = buildGuardContext({ messages, vehicleContext, toolsCalled: [] });
      return new Response(
        convertAnthropicStreamToOpenAI(fallbackResp.body, async (fullText) => {
          const g = await enforceAidenGuards(fullText, fallbackCtx, (violations) =>
            regenerateReply(anthropicMessages, violations),
          );
          if (g.actions.length > 0) console.log("Aiden guard (fallback stream):", g.actions.join(", "));
          return g.text;
        }),
        { headers: { ...securityHeaders, "Content-Type": "text/event-stream" } },
      );
    }
    clearTimeout(turn1Timeout);

    if (!turn1Resp.ok) {
      const status = turn1Resp.status;
      const t = await turn1Resp.text();
      console.error("Anthropic API error (turn 1):", status, t);
      if (status === 429) {
        return new Response(
          JSON.stringify({ error: "Rate limit exceeded. Please try again shortly." }),
          { status: 429, headers: { ...securityHeaders, "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ error: "AI service error" }),
        { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    let turn1Data;
    try {
      turn1Data = await turn1Resp.json();
    } catch (e) {
      console.error("Failed to parse Turn 1 JSON:", e);
      return new Response(
        JSON.stringify({ error: "Failed to process AI response" }),
        { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    const contentBlocks = turn1Data.content || [];
    const toolUseBlocks = contentBlocks.filter((b: { type: string }) => b.type === "tool_use");
    const textBlocks = contentBlocks.filter((b: { type: string }) => b.type === "text");

    if (toolUseBlocks.length === 0) {
      const rawContent = textBlocks.map((b: { text: string }) => b.text).join("") ||
        "I'm sorry, I couldn't generate a response. Please try again.";
      const directCtx = buildGuardContext({ messages, vehicleContext, toolsCalled: [] });
      const guarded = await enforceAidenGuards(rawContent, directCtx, (violations) =>
        regenerateReply(anthropicMessages, violations),
      );
      if (guarded.actions.length > 0) console.log("Aiden guard (direct reply):", guarded.actions.join(", "));
      const content = guarded.text;
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          const chunk = JSON.stringify({
            choices: [{ delta: { role: "assistant", content } }],
          });
          controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });
      return new Response(stream, {
        headers: { ...securityHeaders, "Content-Type": "text/event-stream" },
      });
    }

    const toolNames = toolUseBlocks.map((tc: { name: string }) => tc.name);
    console.log("Tool calls:", JSON.stringify(toolNames));

    const toolResults = await Promise.all(
      toolUseBlocks.map(async (tc: { id: string; name: string; input: Record<string, unknown> }) => {
        const result = await executeTool(tc.name, tc.input, anonKey);
        return {
          type: "tool_result" as const,
          tool_use_id: tc.id,
          content: result,
        };
      }),
    );

    const turn2Messages = [
      ...anthropicMessages,
      { role: "assistant", content: contentBlocks },
      { role: "user", content: toolResults },
    ];

    // ── Turn 2: Streaming request (tool results folded in). Guarded by its own
    // timeout so a hung upstream fails fast instead of hanging the client.
    const turn2Controller = new AbortController();
    const turn2Timeout = setTimeout(() => turn2Controller.abort(), 60000);

    let turn2Resp: Response;
    try {
      turn2Resp = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: anthropicHeaders,
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 2048,
          system: systemBlocks,
          messages: turn2Messages,
          stream: true,
        }),
        signal: turn2Controller.signal,
      });
    } catch (e) {
      clearTimeout(turn2Timeout);
      console.error("Turn 2 fetch failed or timed out:", e);
      return new Response(
        JSON.stringify({ error: "AI service temporarily unavailable. Please try again." }),
        { status: 503, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }
    clearTimeout(turn2Timeout);

    if (!turn2Resp.ok || !turn2Resp.body) {
      const t = await turn2Resp.text();
      console.error("Anthropic API error (turn 2):", turn2Resp.status, t);
      return new Response(
        JSON.stringify({ error: "AI service error" }),
        { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } },
      );
    }

    const turn2Ctx = buildGuardContext({ messages, vehicleContext, toolsCalled: toolNames });
    return new Response(
      convertAnthropicStreamToOpenAI(turn2Resp.body, async (fullText) => {
        const g = await enforceAidenGuards(fullText, turn2Ctx, (violations) =>
          regenerateReply(turn2Messages, violations),
        );
        if (g.actions.length > 0) console.log("Aiden guard (tool reply):", g.actions.join(", "));
        return g.text;
      }),
      { headers: { ...securityHeaders, "Content-Type": "text/event-stream" } },
    );
  } catch (e) {
    console.error("chat error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...securityHeaders, "Content-Type": "application/json" } },
    );
  }
});
