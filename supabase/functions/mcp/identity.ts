// Caller identity and access decisions for the MCP surface (Decision 1).
//
// Pure module: the protocol layer asks it whether a tool call may run,
// given who the caller resolved to and the usage counts the wiring
// layer measured. Database access lives in index.ts; everything here
// is decided from values, so it is unit-testable without a database.
//
// The layer meters the channel, never the person: it identifies the
// calling agent or developer, never the consumer an agent is helping,
// and nothing here counts, caps, or charges a consumer.

/** How a caller resolved at the wiring layer. */
export type CallerResolution =
  | {
    kind: "keyed";
    keyId: string;
    agentName: string;
    tier: string;
    rateLimitPerMinute: number;
  }
  | { kind: "invalid" }
  | { kind: "keyless" };

export type CallerKind = "keyed" | "keyless" | "keyless_transition";

/** Default per-key rate limit for the free taste tier (calls/minute). */
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 60;

/**
 * Anti-harvesting guard: distinct repairs or codes one key may price
 * or look up per hour. The whole book holds 30 repairs and the code
 * library 37 codes; a genuine agent session does not enumerate them,
 * a harvester does.
 */
export const ENUMERATION_DISTINCT_PER_HOUR = 25;

export const KEY_ISSUANCE_URL = "https://www.wrenchli.net/mcp-keys";
export const KEY_DOCS_URL = "https://www.wrenchli.net/developers";

/**
 * Keyless assessment allowance: the assessment tool is the permanent
 * free taste and answers without a key (standing rule, November 21,
 * 2026). Abuse control is a per-source daily cap on keyless assessment
 * calls: generous for a consumer agent working for one driver at a
 * time, far below bulk-scraping volume. A source is the SHA-256 hash
 * of the client IP, computed at the wiring layer; the raw IP is never
 * stored. Keyed assessment calls never touch this cap.
 */
export const KEYLESS_ASSESS_DAILY_LIMIT = 100;

export const KEY_REQUIRED_MESSAGE =
  "This tool needs a free Wrenchli API key. Get one instantly at " +
  `${KEY_ISSUANCE_URL} and send it as an Authorization: Bearer ` +
  `header (or x-api-key). Docs: ${KEY_DOCS_URL}.`;

export const INVALID_KEY_MESSAGE =
  "That Wrenchli API key was not recognized, or it is no longer " +
  "active. Keys are free: request a new one at " + KEY_ISSUANCE_URL + ".";

export function keylessLimitMessage(retryAfterSeconds: number): string {
  return (
    "Keyless assessment calls are limited to " +
    `${KEYLESS_ASSESS_DAILY_LIMIT} per day from one source, and this ` +
    "source has reached the limit. A free Wrenchli API key removes " +
    `the cap: request one instantly at ${KEY_ISSUANCE_URL}. ` +
    `Otherwise, try again in about ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} minutes.`
  );
}

const KEY_UNLOCKS: Record<string, string> = {
  check_repair_price: "Published price ranges for common repairs.",
  lookup_trouble_code:
    "Trouble-code meanings in plain language, with published price " +
    "ranges where a range has passed grading.",
};

/**
 * The machine-readable half of the key-required answer: an agent can
 * act on these fields without parsing prose. The text rendering of
 * the same facts rides in the result's content, as before.
 */
export function keyRequiredStructured(tool: string): Record<string, unknown> {
  return {
    error: "key_required",
    key_required: true,
    tool,
    unlocks: KEY_UNLOCKS[tool] ??
      "Published price ranges and trouble-code lookups.",
    key_url: KEY_ISSUANCE_URL,
    auth: "Send the key as an Authorization: Bearer header (or x-api-key).",
    docs_url: KEY_DOCS_URL,
    message: KEY_REQUIRED_MESSAGE,
  };
}

/** The machine-readable half of the keyless daily-limit answer. */
export function keylessLimitStructured(
  tool: string,
  retryAfterSeconds: number,
): Record<string, unknown> {
  return {
    error: "rate_limited",
    tool,
    limit_per_day: KEYLESS_ASSESS_DAILY_LIMIT,
    retry_after_seconds: retryAfterSeconds,
    key_url: KEY_ISSUANCE_URL,
    message: keylessLimitMessage(retryAfterSeconds),
  };
}

export interface ToolAccessInput {
  caller: CallerResolution;
  /** The tool being called (names the structured denial payloads). */
  tool: string;
  /** True for the Decision 1 tools, which launched keyed from day one. */
  keyRequiredFromLaunch: boolean;
  /** This key's answered calls in the last minute (keyed callers). */
  callsLastMinute: number;
  /** This key's distinct repairs/codes in the last hour (keyed callers). */
  distinctTargetsLastHour: number;
  /** This source's answered keyless assessment calls in the last 24h. */
  keylessCallsLastDay: number;
  /** Seconds until this source's oldest counted keyless call ages out. */
  keylessRetryAfterSeconds: number;
  /**
   * Whether the enumeration guard applies to this tool. It guards the
   * price book and code library; the assessment tool does not expose
   * either, so it is rate-limited but not enumeration-guarded.
   */
  enumerationApplies: boolean;
}

export type ToolAccessDecision =
  | { allowed: true; callerKind: CallerKind }
  | {
    allowed: false;
    reason: "invalid_key" | "key_required" | "rate_limited" | "enumeration_throttled";
    message: string;
    /** Machine-readable denial payload, where the brief defines one. */
    structured?: Record<string, unknown>;
  };

export function decideToolAccess(input: ToolAccessInput): ToolAccessDecision {
  const { caller } = input;

  if (caller.kind === "invalid") {
    return { allowed: false, reason: "invalid_key", message: INVALID_KEY_MESSAGE };
  }

  if (caller.kind === "keyless") {
    if (input.keyRequiredFromLaunch) {
      return {
        allowed: false,
        reason: "key_required",
        message: KEY_REQUIRED_MESSAGE,
        structured: keyRequiredStructured(input.tool),
      };
    }
    // The assessment tool: permanently keyless, per-source daily cap.
    if (input.keylessCallsLastDay >= KEYLESS_ASSESS_DAILY_LIMIT) {
      return {
        allowed: false,
        reason: "rate_limited",
        message: keylessLimitMessage(input.keylessRetryAfterSeconds),
        structured: keylessLimitStructured(
          input.tool,
          input.keylessRetryAfterSeconds,
        ),
      };
    }
    return { allowed: true, callerKind: "keyless" };
  }

  // Keyed caller: per-key rate limit, then the enumeration guard.
  if (input.callsLastMinute >= caller.rateLimitPerMinute) {
    return {
      allowed: false,
      reason: "rate_limited",
      message:
        "Rate limit reached for this key " +
        `(${caller.rateLimitPerMinute} calls per minute). Wait about ` +
        "60 seconds and try again.",
    };
  }
  if (input.enumerationApplies && input.distinctTargetsLastHour >= ENUMERATION_DISTINCT_PER_HOUR) {
    return {
      allowed: false,
      reason: "enumeration_throttled",
      message:
        "This key has priced or looked up an unusual number of " +
        "different repairs or codes in the last hour, so further " +
        "lookups are paused for a while. Wrenchli serves published " +
        "ranges and meanings one at a time; the underlying data set is " +
        "not available in bulk.",
    };
  }
  return { allowed: true, callerKind: "keyed" };
}

/**
 * Extract the caller's credential from request headers: an
 * Authorization: Bearer token, or an x-api-key header (the partner
 * API's convention). Returns null when no credential was sent.
 */
export function parseCredential(headers: Headers): string | null {
  const auth = headers.get("authorization");
  if (auth) {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (match && match[1].trim().length > 0) return match[1].trim();
  }
  const apiKey = headers.get("x-api-key");
  if (apiKey && apiKey.trim().length > 0) return apiKey.trim();
  return null;
}
