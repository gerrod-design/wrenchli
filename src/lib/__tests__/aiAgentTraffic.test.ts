/**
 * AI-traffic recorder tests (2026-12-01).
 *
 * Three layers:
 *  1. The matcher (in middleware.ts, re-exported via src/lib/aiAgentTraffic):
 *     every named agent in the pass-spec list matches with the right class,
 *     ordinary browsers do not match, a spoofed UA containing a named token
 *     matches (identification, not verification).
 *  2. The middleware smoke path: a GPTBot request produces exactly one
 *     awaited, bounded write carrying exactly the four fields (agent, class,
 *     path, day; no query string); a normal request produces none; a failed
 *     write never changes the response (fail open); env resolution uses the
 *     project's real variable names (VITE_SUPABASE_PUBLISHABLE_KEY) with a
 *     public-values fallback; door routing is unchanged for AI user-agents.
 *     The production-shaped round trip (real HTTP, real latency, real
 *     Postgres) lives in aiTrafficRoundtrip.test.ts.
 *  3. The migration, replayed on PGlite by
 *     src/test/ai-traffic-migration-worker.mjs (anon insert-only, CHECK,
 *     four-column schema).
 */
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import middleware, { AI_AGENT_PATTERNS, matchAiAgent } from "../../../middleware";

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------- matcher

const CRAWLER_UAS: Array<[string, string]> = [
  ["GPTBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)"],
  ["OAI-SearchBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot"],
  ["ClaudeBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)"],
  ["PerplexityBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot"],
  ["Meta-ExternalAgent", "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)"],
  ["Google-Extended", "Mozilla/5.0 (compatible; Google-Extended/1.0)"],
  ["Applebot", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Applebot/0.1; +http://www.apple.com/go/applebot"],
  ["CCBot", "CCBot/2.0 (https://commoncrawl.org/faq/)"],
  ["Bytespider", "Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 Bytespider; spider-feedback@bytedance.com"],
];

const USER_UAS: Array<[string, string]> = [
  ["ChatGPT-User", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot"],
  ["Claude-User", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Claude-User/1.0; +claude-user@anthropic.com"],
  ["Claude-SearchBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Claude-SearchBot/1.0; +claude-searchbot@anthropic.com"],
  ["Perplexity-User", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user"],
  ["Meta-ExternalFetcher", "meta-externalfetcher/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)"],
];

const BROWSER_UAS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0",
];

describe("matchAiAgent", () => {
  it.each(CRAWLER_UAS)("%s matches as a crawler", (agent, ua) => {
    const m = matchAiAgent(ua);
    expect(m?.agent).toBe(agent);
    expect(m?.agentClass).toBe("crawler");
  });

  it.each(USER_UAS)("%s matches as user_directed", (agent, ua) => {
    const m = matchAiAgent(ua);
    expect(m?.agent).toBe(agent);
    expect(m?.agentClass).toBe("user_directed");
  });

  it.each(BROWSER_UAS)("ordinary browser does not match: %s", (ua) => {
    expect(matchAiAgent(ua)).toBeNull();
  });

  it("returns null for missing or empty user-agent", () => {
    expect(matchAiAgent(null)).toBeNull();
    expect(matchAiAgent(undefined)).toBeNull();
    expect(matchAiAgent("")).toBeNull();
  });

  it("is case-insensitive", () => {
    expect(matchAiAgent("gptbot/1.0")?.agent).toBe("GPTBot");
    expect(matchAiAgent("CHATGPT-USER")?.agent).toBe("ChatGPT-User");
  });

  it("a spoofed UA containing a named token matches (identification, not verification)", () => {
    expect(matchAiAgent("MyCustomScraper/9.9 (GPTBot compatible)")?.agent).toBe("GPTBot");
  });

  it("Applebot-Extended identifies as Applebot", () => {
    expect(matchAiAgent("Applebot-Extended/1.0")?.agent).toBe("Applebot");
  });

  it("the pattern table covers every agent named in the pass spec", () => {
    const named = [
      "GPTBot", "ClaudeBot", "PerplexityBot", "Meta-ExternalAgent",
      "Google-Extended", "Applebot", "CCBot", "Bytespider",
      "ChatGPT-User", "Claude-User", "Claude-SearchBot", "Perplexity-User",
    ];
    const table = AI_AGENT_PATTERNS.map((p) => p.agent);
    for (const agent of named) expect(table).toContain(agent);
  });
});

// ------------------------------------------------------- middleware smoke

const GPTBOT_UA = CRAWLER_UAS[0][1];
const CHROME_UA = BROWSER_UAS[0];

describe("middleware AI-traffic recorder (smoke)", () => {
  const fetchMock = vi.fn();
  const savedEnv = { ...process.env };

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, status: 201 });
    vi.stubGlobal("fetch", fetchMock);
    // The project's real variable names (the first ship's defect was
    // looking up SUPABASE_ANON_KEY, which exists nowhere in this project).
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "publishable-test-key";
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...savedEnv };
  });

  it("a GPTBot request produces exactly one write with exactly the four fields", async () => {
    const res = await middleware(
      new Request("https://wrenchli.net/costs/brake-pads?utm_source=chat", {
        headers: { "user-agent": GPTBOT_UA },
      }),
    );
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://example.supabase.co/rest/v1/ai_traffic_hits");
    expect(init.method).toBe("POST");
    expect(init.headers.apikey).toBe("publishable-test-key");
    const body = JSON.parse(init.body);
    expect(Object.keys(body).sort()).toEqual(["agent", "class", "day", "path"]);
    expect(body.agent).toBe("GPTBot");
    expect(body.class).toBe("crawler");
    expect(body.path).toBe("/costs/brake-pads"); // no query string
    expect(body.day).toBe(new Date().toISOString().slice(0, 10));
  });

  it("a normal browser request produces no write", async () => {
    const res = await middleware(
      new Request("https://wrenchli.net/", { headers: { "user-agent": CHROME_UA } }),
    );
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails open: a rejected write never changes the response", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await middleware(
      new Request("https://wrenchli.net/glasses", { headers: { "user-agent": GPTBOT_UA } }),
    );
    expect(res.headers.get("x-middleware-next")).toBe("1");
    errSpy.mockRestore();
  });

  it("env fallback: with no Supabase env at all, the write uses the project's public values", async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const res = await middleware(
      new Request("https://wrenchli.net/", { headers: { "user-agent": GPTBOT_UA } }),
    );
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://aunrktvltmyrxtdygykt.supabase.co/rest/v1/ai_traffic_hits",
    );
    // The fallback key is the project's public publishable key (the same
    // value committed in the repo .env); assert its shape, not the value.
    expect(init.headers.apikey).toMatch(/^eyJ/);
    expect(init.headers.apikey.length).toBeGreaterThan(100);
  });

  it("door routing is unchanged for AI user-agents (rewrite still happens, hit still recorded)", async () => {
    const res = await middleware(
      new Request("https://developers.wrenchli.net/robots.txt", {
        headers: { "user-agent": GPTBOT_UA },
      }),
    );
    expect(res.headers.get("x-middleware-rewrite")).toContain("/door-files/developers/robots.txt");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// -------------------------------------------------------------- migration

interface ScenarioResult {
  id: string;
  name: string;
  pass: boolean;
  detail: string;
}

const migrationResults = new Map<string, ScenarioResult>();

describe("ai_traffic_hits migration (PGlite)", () => {
  beforeAll(async () => {
    const worker = resolve(__dirname, "../../test/ai-traffic-migration-worker.mjs");
    const { stdout } = await execFileAsync("node", [worker], { timeout: 120_000 });
    for (const line of stdout.trim().split("\n")) {
      const r = JSON.parse(line) as ScenarioResult;
      migrationResults.set(r.id, r);
    }
  }, 180_000);

  it.each(["S1", "S2", "S3", "S4", "S5", "S6"])("scenario %s passes", (id) => {
    const r = migrationResults.get(id);
    expect(r, `missing scenario ${id}`).toBeDefined();
    expect(r!.pass, `${id} ${r!.name}: ${r!.detail}`).toBe(true);
  });
});
