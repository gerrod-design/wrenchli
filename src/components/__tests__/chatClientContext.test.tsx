import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/*
 * S-1 capabilities (design note 4.1 items 2 and 5), client side:
 * - streamChat sends `clientContext` when given, and nothing new when not;
 * - the inline widget's request carries the login (like the chat panel's)
 *   and says it is the inline widget, whether its reply will be spoken here,
 *   and whether this browser has speech-to-text; the chat panel's says the
 *   same for itself;
 * - every control label the chat function names is on that screen
 *   (4.1 item 4), checked by rendering both screens.
 * No live service is called: fetch and Supabase auth are fakes.
 */

const { getSession } = vi.hoisted(() => ({
  getSession: vi.fn(async () => ({ data: { session: { access_token: "user-token" } } })),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession } } }));
vi.mock("@/lib/voiceTelemetry", () => ({ trackVoiceEvent: vi.fn() }));
vi.mock("@/lib/voiceRetry", () => ({ handleStartFailure: vi.fn(async () => undefined) }));
vi.mock("@/components/chatbot/AudioRecordButton", () => ({ default: () => null }));

let voice: Record<string, unknown>;
vi.mock("@/contexts/VoiceChatContext", () => ({ useSharedVoiceChat: () => voice }));

import { streamChat } from "../chatbot/streamChat";
import InlineChatWidget from "../InlineChatWidget";
import ChatBot from "../ChatBot";
import { SCREEN_CONTROLS } from "../../../supabase/functions/chat/client-context";

const WIDGET = "inline-chat-widget";

function makeVoice(overrides: Record<string, unknown> = {}) {
  return {
    voiceEnabled: false,
    toggleVoice: vi.fn(),
    isListening: false,
    isSpeaking: false,
    transcript: "",
    setTranscript: vi.fn(),
    startListening: vi.fn(() => true),
    stopListening: vi.fn(),
    speak: vi.fn(() => Promise.resolve()),
    stopSpeaking: vi.fn(),
    unlockAudioPlayback: vi.fn(async () => true),
    supportsSTT: true,
    supportsTTS: true,
    silenceCountdown: 0,
    voiceOwner: null,
    waitForSpeechEnd: vi.fn(() => Promise.resolve()),
    // Not read by today's chats; here for the S-1 voice changes that follow.
    speechState: "idle",
    playBlockedReply: vi.fn(),
    voiceNotice: null,
    beginTurn: vi.fn(() => 7),
    reportTurnFailed: vi.fn(),
    stopVoiceFor: vi.fn(),
    claimVoice: vi.fn(),
    openCaptures: [],
    beginCapture: vi.fn(),
    endCapture: vi.fn(),
    ...overrides,
  };
}

/** A fetch fake that answers with an empty, finished stream and records each request body. */
function fakeFetch() {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response("data: [DONE]\n\n", { status: 200, headers: { "Content-Type": "text/event-stream" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, bodies };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("streamChat: clientContext in the request", () => {
  const base = { onDelta: vi.fn(), onDone: vi.fn(), onError: vi.fn() };

  it("sends clientContext when given", async () => {
    const { bodies } = fakeFetch();
    await streamChat({
      ...base,
      messages: [{ role: "user", content: "hi" }],
      clientContext: { surface: "chat_panel", voiceMode: true, micAvailable: true },
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0].clientContext).toEqual({ surface: "chat_panel", voiceMode: true, micAvailable: true });
  });

  it("sends no clientContext field when none is given (as today)", async () => {
    const { bodies } = fakeFetch();
    await streamChat({ ...base, messages: [{ role: "user", content: "hi" }] });
    expect(bodies).toHaveLength(1);
    expect("clientContext" in bodies[0]).toBe(false);
  });
});

describe("InlineChatWidget: the request carries the login and the client context", () => {
  beforeEach(() => {
    getSession.mockClear();
    voice = makeVoice();
  });

  function renderAndSend(text: string) {
    render(
      <MemoryRouter>
        <InlineChatWidget />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByPlaceholderText("Tell me what's going on…"), { target: { value: text } });
    fireEvent.click(screen.getAllByRole("button", { name: "Send" })[0]);
  }

  it("typed message, voice off: sends the login and voiceMode false", async () => {
    const { bodies } = fakeFetch();
    renderAndSend("My car won't start");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].authToken).toBe("user-token");
    expect(bodies[0].clientContext).toEqual({ surface: "inline_widget", voiceMode: false, micAvailable: true });
  });

  it("signed out: sends no login", async () => {
    getSession.mockResolvedValueOnce({ data: { session: null } } as never);
    const { bodies } = fakeFetch();
    renderAndSend("Hello");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect("authToken" in bodies[0]).toBe(false);
  });

  it("the login can't be read: the message is still sent, without a login", async () => {
    getSession.mockRejectedValueOnce(new Error("storage blocked"));
    const { bodies } = fakeFetch();
    renderAndSend("My car won't start");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect("authToken" in bodies[0]).toBe(false);
    expect(bodies[0].clientContext).toEqual({ surface: "inline_widget", voiceMode: false, micAvailable: true });
  });

  it("the login check never answers: after 3 s the message is still sent, without a login", async () => {
    vi.useFakeTimers();
    try {
      getSession.mockReturnValueOnce(new Promise(() => {}) as never);
      const { bodies } = fakeFetch();
      renderAndSend("My car won't start");
      await vi.advanceTimersByTimeAsync(2900);
      expect(bodies).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(200);
      expect(bodies).toHaveLength(1);
      expect("authToken" in bodies[0]).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["owned by the chat panel", "floating-chatbot"],
    ["with no owner", null],
  ])("voice on but %s: voiceMode false (this widget speaks only when it owns the voice)", async (_name, voiceOwner) => {
    const { bodies } = fakeFetch();
    // Voice mode hides the text box, so type first, then voice turns on; the draft stays, with its own Send.
    const view = render(
      <MemoryRouter>
        <InlineChatWidget />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByPlaceholderText("Tell me what's going on…"), { target: { value: "Brakes squeal" } });
    voice = makeVoice({ voiceEnabled: true, voiceOwner });
    view.rerender(
      <MemoryRouter>
        <InlineChatWidget />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].clientContext).toEqual({ surface: "inline_widget", voiceMode: false, micAvailable: true });
  });

  it("voice on and owned by this screen: voiceMode true; no speech-to-text: micAvailable false", async () => {
    // In voice mode the widget sends what the mic heard, so the test hands it a transcript.
    voice = makeVoice({ voiceEnabled: true, voiceOwner: WIDGET, supportsSTT: false, transcript: "Brakes squeal" });
    const { bodies } = fakeFetch();
    render(
      <MemoryRouter>
        <InlineChatWidget />
      </MemoryRouter>,
    );
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].clientContext).toEqual({ surface: "inline_widget", voiceMode: true, micAvailable: false });
  });

  it("voice turned off after this screen last owned it: voiceMode false (the reply won't be spoken)", async () => {
    voice = makeVoice({ voiceEnabled: false, voiceOwner: WIDGET });
    const { bodies } = fakeFetch();
    renderAndSend("Brakes squeal");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].clientContext).toEqual({ surface: "inline_widget", voiceMode: false, micAvailable: true });
  });
});

describe("ChatBot (chat panel): the request carries the client context", () => {
  const PANEL = "floating-chatbot";

  beforeEach(() => {
    getSession.mockClear();
    localStorage.clear();
    voice = makeVoice();
  });

  function openAndSend(text: string) {
    render(
      <MemoryRouter>
        <ChatBot />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("Ask Aiden from Wrenchli"));
    fireEvent.change(screen.getByPlaceholderText(/Type a message…|Tap mic or type…/), { target: { value: text } });
    fireEvent.click(screen.getAllByRole("button", { name: "Send" })[0]);
  }

  it("voice off: chat_panel, voiceMode false, with the login (unchanged)", async () => {
    const { bodies } = fakeFetch();
    openAndSend("My car won't start");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].authToken).toBe("user-token");
    expect(bodies[0].clientContext).toEqual({ surface: "chat_panel", voiceMode: false, micAvailable: true });
  });

  it("voice on and owned by the chat panel: voiceMode true", async () => {
    voice = makeVoice({ voiceEnabled: true, voiceOwner: PANEL });
    const { bodies } = fakeFetch();
    openAndSend("Brakes squeal");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].clientContext).toEqual({ surface: "chat_panel", voiceMode: true, micAvailable: true });
  });

  it("voice on with no owner: voiceMode true (the panel speaks unless the other chat owns the voice)", async () => {
    voice = makeVoice({ voiceEnabled: true, voiceOwner: null });
    const { bodies } = fakeFetch();
    openAndSend("Brakes squeal");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].clientContext).toEqual({ surface: "chat_panel", voiceMode: true, micAvailable: true });
  });

  it("an opening line after an assessment is never spoken: voiceMode false, even with voice on", async () => {
    voice = makeVoice({ voiceEnabled: true, voiceOwner: PANEL });
    localStorage.setItem(
      "wrenchli_handoffs_v1",
      JSON.stringify([
        { ref: { kind: "owned", id: "h1" }, label: "Test car", createdAt: new Date().toISOString(), expiresAt: null },
      ]),
    );
    const { bodies } = fakeFetch();
    render(
      <MemoryRouter>
        <ChatBot />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("Ask Aiden from Wrenchli"));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].sessionStart).toBe(true);
    expect(bodies[0].clientContext).toEqual({ surface: "chat_panel", voiceMode: false, micAvailable: true });
  });

  it("voice on but owned by the inline widget: voiceMode false (the reply won't be spoken here)", async () => {
    voice = makeVoice({ voiceEnabled: true, voiceOwner: WIDGET, supportsSTT: false });
    const { bodies } = fakeFetch();
    openAndSend("Brakes squeal");
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].clientContext).toEqual({ surface: "chat_panel", voiceMode: false, micAvailable: false });
  });
});

describe("every control label the chat function names is on its screen (4.1 item 4)", () => {
  const visible = (label: string) => screen.queryAllByText(label, { exact: true }).length > 0;

  beforeEach(() => {
    localStorage.clear();
  });

  it("chat panel", () => {
    voice = makeVoice();
    render(
      <MemoryRouter>
        <ChatBot />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("Ask Aiden from Wrenchli"));
    for (const label of SCREEN_CONTROLS.chat_panel.labels) {
      expect(visible(label), label).toBe(true);
    }
  });

  it("inline widget, in text mode and in voice mode; no Describe issue", () => {
    const seen = new Set<string>();
    for (const voiceEnabled of [false, true]) {
      voice = makeVoice({ voiceEnabled, voiceOwner: voiceEnabled ? WIDGET : null });
      const view = render(
        <MemoryRouter>
          <InlineChatWidget />
        </MemoryRouter>,
      );
      for (const label of SCREEN_CONTROLS.inline_widget.labels) if (visible(label)) seen.add(label);
      expect(visible("Describe issue")).toBe(false);
      view.unmount();
    }
    for (const label of SCREEN_CONTROLS.inline_widget.labels) {
      expect(seen.has(label), label).toBe(true);
    }
  });
});
