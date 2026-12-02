// Client for the free Wrenchli API key issuance endpoint, used by the
// website's one-sitting key page (src/pages/McpKeys.tsx).
//
// The page this replaces lived inside the mcp-keys edge function, which
// posted the same payload to the same endpoint; the function's JSON
// flow is unchanged by the website page existing. The payload shape is
// the function's contract: { agent_name, developer_contact }.

export const MCP_KEYS_ENDPOINT = "https://www.wrenchli.net/mcp-keys";

export const KEY_REQUEST_FALLBACK_ERROR =
  "Something went wrong. Please try again.";

export interface KeyRequestInput {
  agent_name: string;
  developer_contact: string;
}

export interface IssuedKey {
  api_key: string;
  key_prefix: string;
  agent_name: string;
  tier: string;
}

type FetchFn = typeof fetch;

/**
 * POST a key request to the issuance endpoint. Resolves with the issued
 * key on a 201; rejects with an Error carrying the endpoint's own error
 * message, or the same fallback sentence the function's page showed,
 * when the endpoint gives no message or the request never lands.
 */
export async function requestApiKey(
  input: KeyRequestInput,
  fetchFn: FetchFn = fetch,
): Promise<IssuedKey> {
  let res: Response;
  try {
    res = await fetchFn(MCP_KEYS_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        agent_name: input.agent_name,
        developer_contact: input.developer_contact,
      }),
    });
  } catch {
    throw new Error(KEY_REQUEST_FALLBACK_ERROR);
  }
  let data: {
    api_key?: unknown;
    key_prefix?: unknown;
    agent_name?: unknown;
    tier?: unknown;
    error?: unknown;
  } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    data = {};
  }
  if (!res.ok || typeof data.api_key !== "string") {
    throw new Error(
      typeof data.error === "string" && data.error
        ? data.error
        : KEY_REQUEST_FALLBACK_ERROR,
    );
  }
  return {
    api_key: data.api_key,
    key_prefix: typeof data.key_prefix === "string" ? data.key_prefix : "",
    agent_name: typeof data.agent_name === "string" ? data.agent_name : "",
    tier: typeof data.tier === "string" ? data.tier : "",
  };
}
