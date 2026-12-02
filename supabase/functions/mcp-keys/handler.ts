// HTTP layer for the free key issuance endpoint (POST /mcp-keys).
//
// Runtime-agnostic: index.ts wires it to Deno's serve with the real
// database insert; tests import it with a mocked insert. The plaintext
// key leaves this function exactly once, in the 201 response.

import {
  generateApiKey,
  hashApiKey,
  keyPrefix,
  KEY_TIER,
  validateIssuanceInput,
} from "./issuance.ts";

export const MAX_BODY_BYTES = 8 * 1024;

const JSON_HEADERS = { "Content-Type": "application/json" };

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: JSON_HEADERS,
  });
}

export interface KeyRecord {
  key_hash: string;
  key_prefix: string;
  agent_name: string;
  developer_contact: string;
  tier: string;
}

export interface KeysDeps {
  insertKey: (record: KeyRecord) => Promise<{ ok: boolean }>;
}

/**
 * The human one-sitting page for this endpoint (served when a browser
 * asks for HTML; agents keep the JSON responses). One form, one
 * sitting: name the agent or product, give a contact email, and the
 * key comes back on this page, shown once, with a copy button and one
 * line on what to do with it. No account, no email round trip.
 */
export const KEY_PAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Get a free Wrenchli API key</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 34rem; padding: 0 1rem; line-height: 1.5; color: #1a1a1a; }
  label { display: block; margin: 1rem 0 0.25rem; font-weight: 600; }
  input { width: 100%; padding: 0.5rem; font-size: 1rem; box-sizing: border-box; }
  button { margin-top: 1.25rem; padding: 0.6rem 1.2rem; font-size: 1rem; cursor: pointer; }
  #result { display: none; margin-top: 1.5rem; }
  #key { font-family: ui-monospace, monospace; }
  #error { color: #b00020; margin-top: 1rem; }
</style>
</head>
<body>
<h1>Get a free Wrenchli API key</h1>
<p>The key unlocks Wrenchli's published price ranges and trouble-code lookups for your agent. Keys are free and instant, and the taste tier stays free. The assessment tool needs no key at all.</p>
<form id="key-form">
  <label for="agent_name">Agent or product name</label>
  <input id="agent_name" name="agent_name" required maxlength="100" autocomplete="off">
  <label for="developer_contact">Your email</label>
  <input id="developer_contact" name="developer_contact" type="email" required maxlength="200" autocomplete="email">
  <button type="submit">Get my key</button>
</form>
<p id="error" role="alert"></p>
<div id="result">
  <label for="key">Your API key (shown once, store it now)</label>
  <input id="key" readonly>
  <button type="button" id="copy">Copy key</button>
  <p>Send it as an Authorization: Bearer header when calling https://www.wrenchli.net/mcp.</p>
</div>
<script>
  document.getElementById('key-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('error');
    errorEl.textContent = '';
    const body = {
      agent_name: document.getElementById('agent_name').value,
      developer_contact: document.getElementById('developer_contact').value,
    };
    try {
      const res = await fetch(window.location.href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { errorEl.textContent = data.error || 'Something went wrong. Please try again.'; return; }
      document.getElementById('key').value = data.api_key;
      document.getElementById('result').style.display = 'block';
      document.getElementById('key-form').style.display = 'none';
    } catch {
      errorEl.textContent = 'Something went wrong. Please try again.';
    }
  });
  document.getElementById('copy').addEventListener('click', async () => {
    const keyEl = document.getElementById('key');
    keyEl.select();
    try { await navigator.clipboard.writeText(keyEl.value); } catch { document.execCommand('copy'); }
  });
</script>
</body>
</html>`;

export function createKeysHandler(deps: KeysDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204 });
    }
    if (req.method === "GET") {
      // Browsers get the one-sitting page; agents get JSON, as before.
      if ((req.headers.get("accept") ?? "").includes("text/html")) {
        return new Response(KEY_PAGE_HTML, {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }
      return jsonResponse(200, {
        service: "Wrenchli API key issuance",
        how:
          "POST a JSON body with agent_name and developer_contact to " +
          "receive a free key for the Wrenchli MCP tools. Keys are " +
          "instant and free; the taste tier stays free. Documentation: " +
          "https://www.wrenchli.net/developers",
      });
    }
    if (req.method !== "POST") {
      return jsonResponse(405, { error: "Method not allowed: POST a key request, or GET for information." });
    }

    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return jsonResponse(415, { error: "Content-Type must be application/json." });
    }
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return jsonResponse(413, { error: `Request body exceeds the ${MAX_BODY_BYTES}-byte limit.` });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return jsonResponse(400, { error: "Request body is not valid JSON." });
    }

    const validated = validateIssuanceInput(parsed);
    if (!validated.ok) {
      return jsonResponse(400, { error: validated.message });
    }

    const apiKey = generateApiKey();
    const record: KeyRecord = {
      key_hash: await hashApiKey(apiKey),
      key_prefix: keyPrefix(apiKey),
      agent_name: validated.value.agentName,
      developer_contact: validated.value.developerContact,
      tier: KEY_TIER,
    };
    const inserted = await deps.insertKey(record);
    if (!inserted.ok) {
      return jsonResponse(503, { error: "Key issuance is unavailable right now. Please try again later." });
    }

    return jsonResponse(201, {
      api_key: apiKey,
      key_prefix: record.key_prefix,
      agent_name: record.agent_name,
      tier: record.tier,
      note:
        "Store this key now: it is shown once and cannot be recovered. " +
        "Send it as an Authorization: Bearer header (or x-api-key) when " +
        "calling https://www.wrenchli.net/mcp.",
    });
  };
}
