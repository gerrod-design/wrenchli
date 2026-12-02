/**
 * Ask a Tech settings (Brief 9) -- the shop opt-in.
 *
 * Pins: the toggle, the responder list editor, the reply-window
 * field, and that saving sends the cleaned values to
 * update_ask_a_tech_settings. Turning the feature on with nobody
 * named is refused in the UI before any RPC.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const saves = vi.hoisted(() => [] as any[]);

const rpcMock = vi.hoisted(() =>
  vi.fn(async (name: string, args: any) => {
    if (name === "get_ask_a_tech_settings") {
      return {
        data: {
          ok: true,
          settings: { enabled: false, reply_window_text: null, responders: [] },
        },
        error: null,
      };
    }
    if (name === "update_ask_a_tech_settings") {
      saves.push(args);
      return { data: { ok: true }, error: null };
    }
    return { data: null, error: null };
  }),
);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: rpcMock },
}));

import AskATechSettings from "../AskATechSettings";

beforeEach(() => {
  saves.length = 0;
  rpcMock.mockClear();
});

describe("AskATechSettings", () => {
  it("saves the opt-in with a named responder and the window text", async () => {
    render(<AskATechSettings />);

    const toggle = await screen.findByLabelText("Turn Ask a Tech on or off");
    fireEvent.click(toggle);

    fireEvent.click(screen.getByRole("button", { name: "Add a person" }));
    fireEvent.change(screen.getByLabelText("Responder 1 name"), {
      target: { value: "Dana" },
    });
    fireEvent.change(screen.getByLabelText("Responder 1 role"), {
      target: { value: "Service Advisor" },
    });
    fireEvent.change(
      screen.getByPlaceholderText("We usually answer within one business day"),
      { target: { value: "We usually answer within one business day" } },
    );

    fireEvent.click(screen.getByRole("button", { name: "Save Ask a Tech settings" }));

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]).toEqual({
      p_enabled: true,
      p_reply_window_text: "We usually answer within one business day",
      p_responders: [{ name: "Dana", role: "Service Advisor" }],
    });
  });

  it("refuses to save an opt-in with nobody named", async () => {
    render(<AskATechSettings />);
    const toggle = await screen.findByLabelText("Turn Ask a Tech on or off");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Save Ask a Tech settings" }));
    // The refusal happens in the UI; no save RPC is issued.
    await new Promise((r) => setTimeout(r, 50));
    expect(saves).toHaveLength(0);
  });
});
