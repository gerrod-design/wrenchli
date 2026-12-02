import { describe, expect, it, vi } from "vitest";
import {
  KEY_REQUEST_FALLBACK_ERROR,
  MCP_KEYS_ENDPOINT,
  requestApiKey,
} from "./mcpKeys";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("requestApiKey", () => {
  it("posts the function's payload shape to the issuance endpoint", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(201, {
        api_key: "wk_abc",
        key_prefix: "wk_abc1234",
        agent_name: "Acme Agent",
        tier: "free_taste",
      }),
    );
    const issued = await requestApiKey(
      { agent_name: "Acme Agent", developer_contact: "dev@acme.test" },
      fetchFn as unknown as typeof fetch,
    );
    expect(issued.api_key).toBe("wk_abc");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(MCP_KEYS_ENDPOINT);
    expect(url).toBe("https://www.wrenchli.net/mcp-keys");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe(
      "application/json",
    );
    // Exactly the function's two fields, nothing more.
    expect(JSON.parse(init.body as string)).toEqual({
      agent_name: "Acme Agent",
      developer_contact: "dev@acme.test",
    });
  });

  it("rejects with the endpoint's own error message", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(400, { error: "developer_contact must be an email address." }),
    );
    await expect(
      requestApiKey(
        { agent_name: "Acme", developer_contact: "nope" },
        fetchFn as unknown as typeof fetch,
      ),
    ).rejects.toThrow("developer_contact must be an email address.");
  });

  it("rejects with the fallback sentence when the endpoint gives no message", async () => {
    const fetchFn = vi.fn(async () => jsonResponse(503, {}));
    await expect(
      requestApiKey(
        { agent_name: "Acme", developer_contact: "dev@acme.test" },
        fetchFn as unknown as typeof fetch,
      ),
    ).rejects.toThrow(KEY_REQUEST_FALLBACK_ERROR);
  });

  it("rejects with the fallback sentence when the request never lands", async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError("network down");
    });
    await expect(
      requestApiKey(
        { agent_name: "Acme", developer_contact: "dev@acme.test" },
        fetchFn as unknown as typeof fetch,
      ),
    ).rejects.toThrow(KEY_REQUEST_FALLBACK_ERROR);
  });
});
