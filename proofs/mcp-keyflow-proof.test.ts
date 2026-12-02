// End-to-end proofs for the MCP key-flow build (brief gate, items a-d),
// run against the built code with the wiring layer mocked: no network,
// no production, no real database. The keyed proof (c) uses a key
// freshly issued by the real mcp-keys handler (insert mocked) and
// resolved by a mock caller resolver backed by the real SHA-256
// issuance hash, so the issue-then-use loop is exercised end to end.
//
// Census note: every key and row in this file exists only in memory.

import { describe, expect, it } from "vitest";
import { createMcpHandler } from "../supabase/functions/mcp/handler.ts";
import type { CallerResolution } from "../supabase/functions/mcp/identity.ts";
import type { CallLogEntry } from "../supabase/functions/mcp/protocol.ts";
import { buildDtcLookup, buildPriceCheck } from "../supabase/functions/mcp/tools.ts";
import { createKeysHandler, type KeyRecord } from "../supabase/functions/mcp-keys/handler.ts";
import { hashApiKey } from "../supabase/functions/mcp-keys/issuance.ts";

const SUCCESS_BODY = {
  diagnosis: { probable_issue: "Brake System Issue", urgency: "high" },
  assessment: { probable_issue: "Brake System Issue", urgency: "high" },
  assessment_title: "Brake System Issue",
  recommendations: { immediate_action: "Schedule brake inspection within 48 hours" },
  wrenchli_services: {},
};

const VALID_ARGS = {
  symptoms: ["grinding noise when braking"],
  vehicle: { year: 2020, make: "Toyota", model: "Camry", mileage: 85000 },
};

function rpc(payload: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://wrenchli.net/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });
}

function toolCall(id: number, name: string, args: unknown, headers: Record<string, string> = {}) {
  return rpc({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }, headers);
}

interface Harness {
  handler: ReturnType<typeof createMcpHandler>;
  log: CallLogEntry[];
  keyRecords: KeyRecord[];
  issueKey: () => Promise<string>;
}

function makeHarness(keylessCallsLastDay = 0): Harness {
  const log: CallLogEntry[] = [];
  const keyRecords: KeyRecord[] = [];
  const keysHandler = createKeysHandler({
    insertKey: (record) => {
      keyRecords.push(record);
      return Promise.resolve({ ok: true });
    },
  });

  const resolveCaller = async (credential: string | null): Promise<CallerResolution> => {
    if (!credential) return { kind: "keyless" };
    const hash = await hashApiKey(credential);
    const found = keyRecords.find((r) => r.key_hash === hash);
    if (!found) return { kind: "invalid" };
    return {
      kind: "keyed",
      keyId: `key-${keyRecords.indexOf(found)}`,
      agentName: found.agent_name,
      tier: found.tier,
      rateLimitPerMinute: 60,
    };
  };

  const handler = createMcpHandler({
    callAssess: () => Promise.resolve({ status: 200, body: SUCCESS_BODY }),
    buildPriceCheck,
    buildDtcLookup,
    resolveCaller,
    getUsage: () => Promise.resolve({ callsLastMinute: 0, distinctTargetsLastHour: 0 }),
    getKeylessUsage: () =>
      Promise.resolve({ callsLastDay: keylessCallsLastDay, retryAfterSeconds: 7200 }),
    logCall: (entry) => {
      log.push(entry);
      return Promise.resolve();
    },
  });

  const issueKey = async (): Promise<string> => {
    const res = await keysHandler(new Request("https://wrenchli.net/mcp-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent_name: "proof-agent", developer_contact: "dev@example.com" }),
    }));
    expect(res.status).toBe(201);
    const body = await res.json();
    return body.api_key as string;
  };

  return { handler, log, keyRecords, issueKey };
}

describe("MCP key-flow gate proofs", () => {
  it("(a) a keyless assessment call returns a full assessment", async () => {
    const { handler, log } = makeHarness();
    const res = await handler(toolCall(1, "assess_vehicle_symptoms", VALID_ARGS));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(false);
    expect(body.result.structuredContent.assessment_title).toBe("Brake System Issue");
    expect(log).toHaveLength(1);
    expect(log[0].callerKind).toBe("keyless");
    expect(log[0].keyId).toBeNull();
    expect(typeof log[0].sourceHash).toBe("string");
    expect(log[0].sourceHash).toHaveLength(64);
  });

  it("(b) a keyless price call returns the new structured key message", async () => {
    const { handler, log } = makeHarness();
    const res = await handler(toolCall(2, "check_repair_price", { repair: "alternator" }));
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const s = body.result.structuredContent;
    expect(s.error).toBe("key_required");
    expect(s.key_required).toBe(true);
    expect(s.tool).toBe("check_repair_price");
    expect(s.key_url).toBe("https://www.wrenchli.net/mcp-keys");
    expect(s.auth).toContain("Authorization: Bearer");
    expect(s.unlocks).toContain("price ranges");
    expect(body.result.content[0].text).toContain("free Wrenchli API key");
    expect(body.result.content[0].text).toContain("https://www.wrenchli.net/mcp-keys");
    expect(log).toHaveLength(0);

    const dtcRes = await handler(toolCall(3, "lookup_trouble_code", { code: "P0420" }));
    const dtcBody = await dtcRes.json();
    expect(dtcBody.result.structuredContent.error).toBe("key_required");
    expect(dtcBody.result.structuredContent.tool).toBe("lookup_trouble_code");
  });

  it("(c) a keyed price call using a freshly requested key returns the graded range", async () => {
    const { handler, log, issueKey } = makeHarness();
    const key = await issueKey();
    const res = await handler(
      toolCall(4, "check_repair_price", { repair: "alternator" }, { Authorization: `Bearer ${key}` }),
    );
    const body = await res.json();
    expect(body.result.isError).toBe(false);
    const out = body.result.structuredContent;
    expect(out.published).toBe(true);
    expect(out.repair.id).toBe("alternator");
    expect(out.range_usd.low).toBeGreaterThan(0);
    expect(out.range_usd.high).toBeGreaterThan(out.range_usd.low);
    expect(log).toHaveLength(1);
    expect(log[0].callerKind).toBe("keyed");
    expect(log[0].servedFigure).toBe(true);
  });

  it("(d) a keyless assessment burst past the rate limit returns a clean limit answer, not an error dump", async () => {
    const { handler, log } = makeHarness(100);
    const res = await handler(toolCall(5, "assess_vehicle_symptoms", VALID_ARGS));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    const s = body.result.structuredContent;
    expect(s.error).toBe("rate_limited");
    expect(s.limit_per_day).toBe(100);
    expect(s.retry_after_seconds).toBe(7200);
    expect(s.key_url).toBe("https://www.wrenchli.net/mcp-keys");
    expect(body.result.content[0].text).toContain("100 per day");
    expect(log).toHaveLength(0);
  });

  it("(d2) the cap does not touch keyed callers, and sources are counted separately", async () => {
    const { handler, issueKey } = makeHarness(100);
    const key = await issueKey();
    const res = await handler(
      toolCall(6, "assess_vehicle_symptoms", VALID_ARGS, { Authorization: `Bearer ${key}` }),
    );
    const body = await res.json();
    expect(body.result.isError).toBe(false);
  });

  it("(e) /mcp-keys completes in one sitting for a browser and for an agent", async () => {
    const keysHandler = createKeysHandler({
      insertKey: () => Promise.resolve({ ok: true }),
    });
    // Browser: HTML page with the form and copy button.
    const pageRes = await keysHandler(new Request("https://wrenchli.net/mcp-keys", {
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml" },
    }));
    expect(pageRes.status).toBe(200);
    expect(pageRes.headers.get("content-type")).toContain("text/html");
    const html = await pageRes.text();
    expect(html).toContain('id="key-form"');
    expect(html).toContain('id="agent_name"');
    expect(html).toContain('id="copy"');
    expect(html).toContain("Authorization: Bearer");
    expect(html.toLowerCase()).not.toContain("diagnose");
    // Agent: JSON how-to unchanged.
    const jsonRes = await keysHandler(new Request("https://wrenchli.net/mcp-keys", { method: "GET" }));
    const json = await jsonRes.json();
    expect(json.how).toContain("agent_name");
  });

  it("(f) no verdict or banned wording in any new surface copy", async () => {
    const { handler } = makeHarness(100);
    const surfaces: string[] = [];
    const priceRes = await handler(toolCall(7, "check_repair_price", { repair: "alternator" }));
    surfaces.push(JSON.stringify(await priceRes.json()));
    const limitRes = await handler(toolCall(8, "assess_vehicle_symptoms", VALID_ARGS));
    surfaces.push(JSON.stringify(await limitRes.json()));
    for (const text of surfaces) {
      expect(text.toLowerCase()).not.toContain("diagnos");
      expect(text.toLowerCase()).not.toContain("you should");
      expect(text.toLowerCase()).not.toContain("we recommend");
    }
  });
});
