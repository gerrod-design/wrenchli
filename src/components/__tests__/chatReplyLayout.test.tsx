import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/*
 * Four layout rules for the chats. jsdom has no layout, so these check the
 * structure and the class names only.
 * - Chat panel: a reply's Copy / PDF / Share buttons sit under its text.
 *   Beside it, they left the text about 100px wide in the 340px panel, with a
 *   sideways scrollbar.
 * - Every text box is 16px on phones: iPhone Safari zooms the page in when a
 *   smaller one is tapped, and the chat no longer fits the screen.
 * - The mic buttons, and the buttons beside them, are 44px on phones: Apple's
 *   smallest size for a tap. The header mic was about 30 by 22.
 * - The tool row's buttons get a column each and their labels may wrap. Kept on
 *   one line, the five labels filled the 340px panel and touched.
 * No live service is called: fetch and Supabase auth are fakes.
 */

const voiceOn = vi.hoisted(() => ({ value: false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } },
}));
vi.mock("@/lib/voiceTelemetry", () => ({ trackVoiceEvent: vi.fn() }));
vi.mock("@/lib/voiceRetry", () => ({ handleStartFailure: vi.fn(async () => undefined) }));
vi.mock("@/components/chatbot/AudioRecordButton", () => ({ default: () => null }));
vi.mock("@/contexts/VoiceChatContext", () => ({
  useSharedVoiceChat: () => ({
    voiceEnabled: voiceOn.value, toggleVoice: vi.fn(), isListening: false, isSpeaking: false, transcript: "", setTranscript: vi.fn(),
    startListening: vi.fn(() => true), stopListening: vi.fn(), speak: vi.fn(async () => undefined), stopSpeaking: vi.fn(),
    unlockAudioPlayback: vi.fn(async () => true), supportsSTT: true, supportsTTS: true, silenceCountdown: 0, voiceOwner: null,
    waitForSpeechEnd: vi.fn(async () => undefined),
    // Not read by today's chats; here for the S-1 voice changes that follow.
    speechState: "idle", playBlockedReply: vi.fn(), voiceNotice: null, beginTurn: vi.fn(() => 1), reportTurnFailed: vi.fn(),
    stopVoiceFor: vi.fn(), claimVoice: vi.fn(), openCaptures: [], beginCapture: vi.fn(), endCapture: vi.fn(),
  }),
}));

import ChatBot from "../ChatBot";
import InlineChatWidget from "../InlineChatWidget";
import { ConversationList } from "../chatbot/ConversationList";

const REPLY = "Worn brake pads are the usual cause of a squeak like that.";

describe("chat layout", () => {
  beforeEach(() => {
    voiceOn.value = false;
    localStorage.clear();
    sessionStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      `data: ${JSON.stringify({ choices: [{ delta: { content: REPLY } }] })}\n\ndata: [DONE]\n\n`,
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    )));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("chat panel: puts Copy and PDF under the reply, in the same column, not beside it", async () => {
    const { container } = render(<MemoryRouter><ChatBot /></MemoryRouter>);
    fireEvent.click(container.querySelector("[data-chat-trigger]")!);
    fireEvent.change(await screen.findByPlaceholderText("Type a message…"), { target: { value: "Why do my brakes squeak?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    const copy = await screen.findByTitle("Copy response");
    const bubble = screen.getByText(REPLY).closest(".prose")!;
    const actions = copy.parentElement!;
    expect(screen.getByTitle("Save as PDF").parentElement).toBe(actions);
    expect(bubble.nextElementSibling).toBe(actions);
    expect(bubble).toHaveClass("max-w-full", "break-words");
    expect(bubble.parentElement).toHaveClass("flex-col", "flex-1", "min-w-0");
  });

  // text-base is 16px; md: is a tablet or wider.
  const phoneSize = (box: Element) => {
    expect(box).toHaveClass("text-base");
    expect(box.className).not.toMatch(/(^| )text-(xs|sm)( |$)/);
  };

  it("chat panel: the text box is 16px on phones", async () => {
    const { container } = render(<MemoryRouter><ChatBot /></MemoryRouter>);
    fireEvent.click(container.querySelector("[data-chat-trigger]")!);
    phoneSize(await screen.findByPlaceholderText("Type a message…"));
  });

  it("page chat: the text box is 16px on phones, and so is the edit box in voice mode", () => {
    const { rerender } = render(<MemoryRouter><InlineChatWidget /></MemoryRouter>);
    const box = screen.getByPlaceholderText("Tell me what's going on…");
    phoneSize(box);
    fireEvent.change(box, { target: { value: "My brakes squeak" } });
    voiceOn.value = true;
    rerender(<MemoryRouter><InlineChatWidget /></MemoryRouter>);
    phoneSize(screen.getByPlaceholderText("Edit before sending…"));
  });

  // h-11 is 44px; the width is either fixed or a minimum.
  const tapSize = (button: Element) => {
    expect(button).toHaveClass("h-11");
    expect(button.className).toMatch(/(^| )(min-)?w-11( |$)/);
  };

  it("chat panel: the mic buttons and the ones beside them are 44px on phones", async () => {
    voiceOn.value = true;
    const { container } = render(<MemoryRouter><ChatBot /></MemoryRouter>);
    fireEvent.click(container.querySelector("[data-chat-trigger]")!);
    await screen.findByPlaceholderText("Tap mic or type…");
    for (const name of ["Disable voice mode", "New chat", "Chat history", "Close chat", "Start listening", "Send"]) {
      tapSize(screen.getByRole("button", { name }));
    }
  });

  it("chat panel: the title may wrap, so the buttons, Close last, stay inside a narrow or enlarged header", async () => {
    const { container } = render(<MemoryRouter><ChatBot /></MemoryRouter>);
    fireEvent.click(container.querySelector("[data-chat-trigger]")!);
    expect(await screen.findByText("Wrenchli Assistant")).not.toHaveClass("whitespace-nowrap");
  });

  it("page chat: the mic button and Send are 44px on phones", () => {
    render(<MemoryRouter><InlineChatWidget /></MemoryRouter>);
    tapSize(screen.getByRole("button", { name: "Switch to voice mode" }));
    tapSize(screen.getByRole("button", { name: "Send" }));
  });

  it("page chat: in voice mode, the edit box's Send is 44px on phones too", () => {
    const { rerender } = render(<MemoryRouter><InlineChatWidget /></MemoryRouter>);
    fireEvent.change(screen.getByPlaceholderText("Tell me what's going on…"), { target: { value: "My brakes squeak" } });
    voiceOn.value = true;
    rerender(<MemoryRouter><InlineChatWidget /></MemoryRouter>);
    tapSize(screen.getByRole("button", { name: "Send" }));
  });

  it("page chat: the Record control's box can grow, so a waiting clip isn't cut off at the card's edge", () => {
    render(<MemoryRouter><InlineChatWidget /></MemoryRouter>);
    const box = screen.getByText("Record Car Sound").previousElementSibling!;
    expect(box).toHaveClass("min-h-9");
    expect(box.className).not.toMatch(/(^| )w-\d/);
  });

  const toolRow = (names: string[]) => {
    for (const name of names) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass("flex-1");
      expect(button.querySelector("span:last-child")).not.toHaveClass("whitespace-nowrap");
      expect(button.parentElement).toHaveClass("flex-wrap", "items-start", "gap-x-1.5");
    }
  };

  it("both chats: the tool row gives each button its own column", async () => {
    const page = render(<MemoryRouter><InlineChatWidget /></MemoryRouter>);
    toolRow(["Upload photo", "Take photo", "Scan VIN"]);
    page.unmount();
    const { container } = render(<MemoryRouter><ChatBot /></MemoryRouter>);
    fireEvent.click(container.querySelector("[data-chat-trigger]")!);
    await screen.findByPlaceholderText("Type a message…");
    toolRow(["Upload photo", "Take photo", "Describe issue", "Scan VIN"]);
  });

  it("chat history: the search and rename boxes are 16px on phones", () => {
    const noop = vi.fn();
    render(
      <ConversationList
        conversations={[{ id: "c1", title: "Brakes", messages: [], updatedAt: Date.now() }]} activeId="c1"
        onSelect={noop} onNew={noop} onDelete={noop} onRename={noop} onPin={noop} onClearAll={noop} onClose={noop}
      />,
    );
    phoneSize(screen.getByPlaceholderText("Search conversations…"));
    fireEvent.click(screen.getByTitle("Rename conversation"));
    phoneSize(screen.getByDisplayValue("Brakes"));
  });
});
