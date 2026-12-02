/**
 * The website's one-sitting key page (/mcp-keys).
 *
 * The page reproduces the mcp-keys function's own page (fields, copy,
 * one-sitting flow) in the website, because the function's HTML is
 * served as text/plain in production and browsers showed raw markup.
 * These tests render the real page and drive it with a stubbed fetch
 * (the real lib, the real payload), and pin the contract the function
 * expects: a POST of exactly { agent_name, developer_contact } to
 * https://www.wrenchli.net/mcp-keys, the key shown once on success,
 * and the endpoint's error text on failure.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import McpKeys from "@/pages/McpKeys";

function renderPage() {
  return render(
    <HelmetProvider>
      <MemoryRouter>
        <McpKeys />
      </MemoryRouter>
    </HelmetProvider>,
  );
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("McpKeys page", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the form with the function's fields and copy", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { name: /get a free wrenchli api key/i }),
    ).toBeInTheDocument();
    // The permanent keyless-assessment shape, stated up front.
    expect(
      screen.getByText(/the assessment tool needs no key at all/i),
    ).toBeInTheDocument();
    const name = screen.getByLabelText(/agent or product name/i);
    expect(name).toBeRequired();
    expect(name).toHaveAttribute("maxlength", "100");
    const email = screen.getByLabelText(/your email/i);
    expect(email).toBeRequired();
    expect(email).toHaveAttribute("type", "email");
    expect(email).toHaveAttribute("maxlength", "200");
    expect(
      screen.getByRole("button", { name: /get my key/i }),
    ).toBeInTheDocument();
  });

  it("issues a key through the form and shows it once", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(
      jsonResponse(201, {
        api_key: "wk_testkey123",
        key_prefix: "wk_testke",
        agent_name: "Acme Agent",
        tier: "free_taste",
        note: "Store this key now.",
      }),
    );
    renderPage();
    fireEvent.change(screen.getByLabelText(/agent or product name/i), {
      target: { value: "Acme Agent" },
    });
    fireEvent.change(screen.getByLabelText(/your email/i), {
      target: { value: "dev@acme.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /get my key/i }));

    await waitFor(() => {
      expect(screen.getByDisplayValue("wk_testkey123")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/your api key \(shown once, store it now\)/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/authorization: bearer header when calling/i),
    ).toBeInTheDocument();
    // The form is gone once the key is shown (one sitting, like the
    // function's page).
    expect(
      screen.queryByRole("button", { name: /get my key/i }),
    ).not.toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://www.wrenchli.net/mcp-keys");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      agent_name: "Acme Agent",
      developer_contact: "dev@acme.test",
    });
  });

  it("shows the endpoint's error and keeps the form", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(
      jsonResponse(503, {
        error: "Key issuance is unavailable right now. Please try again later.",
      }),
    );
    renderPage();
    fireEvent.change(screen.getByLabelText(/agent or product name/i), {
      target: { value: "Acme Agent" },
    });
    fireEvent.change(screen.getByLabelText(/your email/i), {
      target: { value: "dev@acme.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /get my key/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Key issuance is unavailable right now. Please try again later.",
      );
    });
    expect(
      screen.getByRole("button", { name: /get my key/i }),
    ).toBeInTheDocument();
  });
});
