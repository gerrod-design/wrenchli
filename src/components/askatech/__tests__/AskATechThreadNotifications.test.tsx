/**
 * Ask a Tech thread, AT-1 notification surfaces (2026-12-07).
 *
 * Pins, against the same mocked RPC layer the Brief 9 thread
 * tests use:
 *  - the shop side sees a visible unanswered marker once the
 *    oldest unanswered question is 24 hours old,
 *  - no marker inside 24 hours, and no marker once the shop
 *    has replied,
 *  - the driver side sees the plain line that the shop has
 *    been notified while a question waits, and loses it once
 *    the shop replies.
 */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  messages: [] as any[],
}));

const rpcMock = vi.hoisted(() =>
  vi.fn(async (name: string) => {
    if (name === "get_ask_a_tech_thread") {
      return {
        data: {
          ok: true,
          party: "owner",
          shop: { id: "shop-1", name: "Marcus Auto Care" },
          referral_status: "accepted",
          settings: {
            enabled: true,
            reply_window_text: "We usually answer within one business day",
            responders: [{ name: "Dana", role: "Service Advisor" }],
          },
          messages: state.messages,
          my_rating: null,
        },
        error: null,
      };
    }
    return { data: null, error: null };
  }),
);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: rpcMock },
}));

import AskATechThread from "../AskATechThread";

function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function ownerQuestion(body: string, hours: number) {
  return {
    id: `q-${body}`,
    sender: "owner",
    responder_name: null,
    responder_role: null,
    body,
    created_at: hoursAgo(hours),
  };
}

function shopReply(body: string, hours: number) {
  return {
    id: `a-${body}`,
    sender: "shop",
    responder_name: "Dana",
    responder_role: "Service Advisor",
    body,
    created_at: hoursAgo(hours),
  };
}

beforeEach(() => {
  state.messages = [];
  rpcMock.mockClear();
});

describe("AskATechThread AT-1 notification surfaces", () => {
  it("shows the unanswered marker on the shop side after 24 hours", async () => {
    state.messages = [ownerQuestion("Why is my check engine light on?", 25)];
    render(<AskATechThread referralId="ref-1" side="shop" />);

    expect(
      await screen.findByText("Why is my check engine light on?"),
    ).toBeInTheDocument();
    const marker = screen.getByTestId("askatech-unanswered-marker");
    expect(marker).toBeInTheDocument();
    expect(marker.textContent).toContain("Still unanswered");
  });

  it("does not show the unanswered marker for a recent question", async () => {
    state.messages = [ownerQuestion("Can you check my brakes?", 1)];
    render(<AskATechThread referralId="ref-1" side="shop" />);

    expect(await screen.findByText("Can you check my brakes?")).toBeInTheDocument();
    expect(screen.queryByTestId("askatech-unanswered-marker")).toBeNull();
  });

  it("does not show the unanswered marker after a shop reply", async () => {
    state.messages = [
      ownerQuestion("Is the part covered by my warranty?", 25),
      shopReply("Yes, that part is covered.", 1),
    ];
    render(<AskATechThread referralId="ref-1" side="shop" />);

    expect(
      await screen.findByText("Is the part covered by my warranty?"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("askatech-unanswered-marker")).toBeNull();
  });

  it("shows the notified note for an owner with an unanswered question", async () => {
    state.messages = [ownerQuestion("Should I stop driving it?", 2)];
    render(<AskATechThread referralId="ref-1" side="owner" />);

    expect(await screen.findByText("Should I stop driving it?")).toBeInTheDocument();
    expect(screen.getByTestId("askatech-notified-note")).toHaveTextContent(
      "The shop has been notified about your question.",
    );
  });

  it("does not show the notified note after a shop reply", async () => {
    state.messages = [
      ownerQuestion("Should I stop driving it?", 3),
      shopReply("Park it until Thursday and we will look first thing.", 1),
    ];
    render(<AskATechThread referralId="ref-1" side="owner" />);

    expect(await screen.findByText("Should I stop driving it?")).toBeInTheDocument();
    expect(screen.queryByTestId("askatech-notified-note")).toBeNull();
  });
});
