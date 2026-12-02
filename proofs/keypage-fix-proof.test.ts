// End-to-end proof for the /mcp-keys website-page fix.
//
// The defect (key-flow ship note, 2026-12-02): the mcp-keys edge
// function returns the correct one-sitting HTML page, but the Supabase
// gateway overrides its content type to text/plain, so browsers show
// raw markup. The fix serves the page from the website at the same
// URL: vercel.json sends browser navigations (Accept: text/html) to
// the SPA, which renders src/pages/McpKeys.tsx, and every other
// request falls through to the function exactly as before.
//
// This proof runs the website page's own submission code
// (src/lib/mcpKeys.ts requestApiKey) against the REAL mcp-keys
// handler with the database insert mocked, the same in-process style
// as proofs/mcp-keyflow-proof.test.ts: no network, no production, no
// real database. Census note: every key and row here exists only in
// memory.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createKeysHandler,
  type KeyRecord,
} from "../supabase/functions/mcp-keys/handler.ts";
import {
  hashApiKey,
  keyPrefix,
} from "../supabase/functions/mcp-keys/issuance.ts";
import { requestApiKey } from "../src/lib/mcpKeys.ts";

const PAGE_INPUT = {
  agent_name: "Proof Agent",
  developer_contact: "proof@example.test",
};

interface Bridge {
  fetchFn: typeof fetch;
  records: KeyRecord[];
  requests: Request[];
}

function makeBridge(): Bridge {
  const records: KeyRecord[] = [];
  const requests: Request[] = [];
  const handler = createKeysHandler({
    insertKey: (record) => {
      records.push(record);
      return Promise.resolve({ ok: true });
    },
  });
  const fetchFn = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const req = new Request(input as string, init);
    requests.push(req.clone());
    return handler(req);
  }) as typeof fetch;
  return { fetchFn, records, requests };
}

describe("keypage fix proof", () => {
  it("(a) a key is issued through the new page's flow, resolved by the real issuance hash", async () => {
    const bridge = makeBridge();
    const issued = await requestApiKey(PAGE_INPUT, bridge.fetchFn);

    // The page sent exactly one request, to the function's public
    // endpoint, with the function's payload shape and nothing more.
    expect(bridge.requests).toHaveLength(1);
    const req = bridge.requests[0];
    expect(req.url).toBe("https://www.wrenchli.net/mcp-keys");
    expect(req.method).toBe("POST");
    expect(req.headers.get("content-type")).toContain("application/json");
    const sentBody = (await req.json()) as Record<string, unknown>;
    expect(Object.keys(sentBody).sort()).toEqual([
      "agent_name",
      "developer_contact",
    ]);
    expect(sentBody).toEqual(PAGE_INPUT);

    // The handler stored exactly one record, and the key the page
    // received is that record's key: its real SHA-256 hash and prefix
    // match, on the free taste tier.
    expect(issued.api_key).toMatch(/^wk_/);
    expect(bridge.records).toHaveLength(1);
    const record = bridge.records[0];
    expect(record.key_hash).toBe(await hashApiKey(issued.api_key));
    expect(record.key_prefix).toBe(keyPrefix(issued.api_key));
    expect(record.agent_name).toBe(PAGE_INPUT.agent_name);
    expect(record.developer_contact).toBe(PAGE_INPUT.developer_contact);
    expect(record.tier).toBe("free_taste");
  });

  it("(b) the function's own validation error reaches the page verbatim", async () => {
    const bridge = makeBridge();
    await expect(
      requestApiKey(
        { agent_name: "Proof Agent", developer_contact: "not-an-email" },
        bridge.fetchFn,
      ),
    ).rejects.toThrow(
      "'developer_contact' is required and must be an email address for the developer responsible for the key.",
    );
    expect(bridge.records).toHaveLength(0);
  });

  it("(c) routing contract: browsers get the website, agents keep the function", () => {
    const vercel = JSON.parse(
      readFileSync(new URL("../vercel.json", import.meta.url), "utf-8"),
    ) as {
      rewrites: Array<{
        source: string;
        destination: string;
        has?: Array<{ type: string; key: string; value: string }>;
      }>;
    };
    const keyRewrites = vercel.rewrites.filter(
      (r) => r.source === "/mcp-keys",
    );
    expect(keyRewrites).toHaveLength(2);
    // The accept-conditional website rewrite comes first...
    expect(keyRewrites[0].destination).toBe("/index.html");
    expect(keyRewrites[0].has).toEqual([
      { type: "header", key: "accept", value: ".*text/html.*" },
    ]);
    // ...and the function rewrite it guards is unchanged.
    expect(keyRewrites[1].destination).toBe(
      "https://aunrktvltmyrxtdygykt.supabase.co/functions/v1/mcp-keys",
    );
    expect(keyRewrites[1].has).toBeUndefined();

    // The SPA registers the page at the shared path.
    const app = readFileSync(
      new URL("../src/App.tsx", import.meta.url),
      "utf-8",
    );
    expect(app).toContain('<Route path="/mcp-keys" element={<McpKeys />} />');

    // And the path is deliberately absent from the prerender manifest:
    // a static dist/mcp-keys/index.html would take filesystem
    // precedence over the rewrite for agent GETs too, changing the
    // JSON instructions branch this fix must leave untouched.
    const manifest = readFileSync(
      new URL("../src/lib/prerenderManifest.ts", import.meta.url),
      "utf-8",
    );
    expect(manifest).not.toContain('"/mcp-keys"');
  });

  it("(d) copy hygiene on the new surfaces", () => {
    const page = readFileSync(
      new URL("../src/pages/McpKeys.tsx", import.meta.url),
      "utf-8",
    );
    const lib = readFileSync(
      new URL("../src/lib/mcpKeys.ts", import.meta.url),
      "utf-8",
    );
    for (const text of [page, lib]) {
      const lower = text.toLowerCase();
      expect(lower).not.toContain("diagnos");
      expect(lower).not.toContain("we recommend");
      expect(lower).not.toContain("verdict");
    }
    // The permanent keyless-assessment shape, stated up front, as the
    // function's page and llms.txt state it.
    expect(page).toContain("The assessment tool needs no key at all.");
    expect(page).toContain("Your API key (shown once, store it now)");
  });
});
