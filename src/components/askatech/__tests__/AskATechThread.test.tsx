/**
 * Ask a Tech thread component (Brief 9) -- the in-thread ask
 * flow against a mocked RPC layer.
 *
 * Pins:
 *  - the shop-speaking attribution on shop messages
 *    ("Dana · Marcus Auto Care · Service Advisor"),
 *  - the shop's reply-window text shown to the driver verbatim,
 *  - the price-integrity notice at the composer,
 *  - the driver asking a question (post RPC, message appears
 *    labeled "You"),
 *  - the helpfulness prompt after a shop reply, and rating,
 *  - the shop side answering as a configured responder,
 *  - no entry point when the shop has not opted in.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  enabled: true,
  messages: [] as any[],
  rating: null as null | { helpful: boolean; note: string | null },
  posts: [] as any[],
  ratings: [] as any[],
}));

const rpcMock = vi.hoisted(() =>
  vi.fn(async (name: string, args: any) => {
  if (name === "get_ask_a_tech_thread") {
    return {
      data: {
        ok: true,
        party: "owner",
        shop: { id: "shop-1", name: "Marcus Auto Care" },
        referral_status: "accepted",
        settings: {
          enabled: state.enabled,
          reply_window_text: "We usually answer within one business day",
          responders: [{ name: "Dana", role: "Service Advisor" }],
        },
        messages: state.messages,
        my_rating: state.rating,
      },
      error: null,
    };
  }
  if (name === "post_ask_a_tech_message") {
    state.posts.push(args);
    const msg = {
      id: `m-${state.messages.length + 1}`,
      sender: args.p_responder_name ? "shop" : "owner",
      responder_name: args.p_responder_name ?? null,
      responder_role: args.p_responder_role ?? null,
      body: args.p_body,
      created_at: new Date().toISOString(),
    };
    state.messages = [...state.messages, msg];
    return { data: { ok: true, message: msg }, error: null };
  }
  if (name === "rate_ask_a_tech_helpfulness") {
    state.ratings.push(args);
    state.rating = { helpful: args.p_helpful, note: args.p_note };
    return { data: { ok: true }, error: null };
  }
  return { data: null, error: null };
  }),
);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: rpcMock },
}));

import AskATechThread from "../AskATechThread";

const SHOP_MESSAGE = {
  id: "m-0",
  sender: "shop",
  responder_name: "Dana",
  responder_role: "Service Advisor",
  body: "Yes, park it until Thursday and we will look first thing.",
  created_at: "2026-11-27T15:00:00Z",
};

beforeEach(() => {
  state.enabled = true;
  state.messages = [];
  state.rating = null;
  state.posts = [];
  state.ratings = [];
  rpcMock.mockClear();
});

describe("AskATechThread (driver side)", () => {
  it("shows the shop label, the window text verbatim, the notice, and the context note", async () => {
    state.messages = [SHOP_MESSAGE];
    render(<AskATechThread referralId="ref-1" side="owner" />);

    expect(
      await screen.findByText("Dana · Marcus Auto Care · Service Advisor"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/When to expect an answer: We usually answer within one business day/),
    ).toBeInTheDocument();
    expect(screen.getByTestId("price-integrity-notice")).toHaveTextContent(
      "Prices discussed in this chat are conversation, not commitments.",
    );
    expect(
      screen.getByText(/Your question goes to the shop together with the summary of your assessment/),
    ).toBeInTheDocument();
  });

  it("posts a question and shows it labeled You", async () => {
    render(<AskATechThread referralId="ref-1" side="owner" />);
    const box = await screen.findByLabelText("Your question for the shop");
    fireEvent.change(box, { target: { value: "Should I stop driving it?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send question" }));

    await waitFor(() => expect(state.posts).toHaveLength(1));
    expect(state.posts[0]).toMatchObject({
      p_referral_id: "ref-1",
      p_body: "Should I stop driving it?",
      p_responder_name: null,
    });
    expect(await screen.findByText("Should I stop driving it?")).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
  });

  it("offers the helpfulness prompt after a shop reply and records the rating", async () => {
    state.messages = [SHOP_MESSAGE];
    render(<AskATechThread referralId="ref-1" side="owner" />);

    fireEvent.click(await screen.findByRole("button", { name: "Yes" }));
    fireEvent.change(screen.getByLabelText("Anything you want to add"), {
      target: { value: "Clear and fast." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send feedback" }));

    await waitFor(() => expect(state.ratings).toHaveLength(1));
    expect(state.ratings[0]).toMatchObject({
      p_referral_id: "ref-1",
      p_helpful: true,
      p_note: "Clear and fast.",
    });
    expect(await screen.findByText(/You said this was helpful/)).toBeInTheDocument();
  });

  it("renders no entry point when the shop has not opted in", async () => {
    state.enabled = false;
    const { container } = render(<AskATechThread referralId="ref-1" side="owner" />);
    await waitFor(() => expect(rpcMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe("AskATechThread (shop side)", () => {
  it("answers as the configured responder and labels the driver plainly", async () => {
    state.messages = [
      {
        id: "m-q",
        sender: "owner",
        responder_name: null,
        responder_role: null,
        body: "Should I stop driving it?",
        created_at: "2026-11-27T14:00:00Z",
      },
    ];
    render(<AskATechThread referralId="ref-1" side="shop" />);

    expect(await screen.findByText("The driver")).toBeInTheDocument();
    const select = screen.getByLabelText("Answering as");
    expect(select).toHaveTextContent("Dana · Service Advisor");
    const box = screen.getByLabelText("Your answer for the driver");
    fireEvent.change(box, { target: { value: "Park it until Thursday." } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));

    await waitFor(() => expect(state.posts).toHaveLength(1));
    expect(state.posts[0]).toMatchObject({
      p_responder_name: "Dana",
      p_responder_role: "Service Advisor",
      p_body: "Park it until Thursday.",
    });
    expect(
      await screen.findByText("Dana · Marcus Auto Care · Service Advisor"),
    ).toBeInTheDocument();
  });
});
