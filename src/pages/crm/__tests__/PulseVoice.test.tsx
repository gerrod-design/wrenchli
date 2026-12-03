import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { proposeStepChange, approveStepChange, createTouch, fetchStepChangeRequests } = vi.hoisted(() => ({
  proposeStepChange: vi.fn(async () => undefined),
  approveStepChange: vi.fn(async () => undefined),
  createTouch: vi.fn(async (_values: Record<string, unknown>) => undefined),
  fetchStepChangeRequests: vi.fn(async () => [
    { id: "req-1", pursuit_id: "p1", from_step: "target", to_step: "engage", status: "pending" },
  ]),
}));

vi.mock("@/lib/crm/api", () => ({
  fetchShops: async () => [
    { id: "s1", name: "Royal Auto Clinic", kind: "shop" },
    { id: "s2", name: "Steve's European Automotive", kind: "shop" },
  ],
  fetchPursuits: async () => [
    { id: "p1", shop_id: "s1", kind: "initial", title: "Initial pursuit", status: "open", current_step: "target", parent_pursuit_id: null, problem_statement: null, decision_path: null, signed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
    { id: "p2", shop_id: "s2", kind: "initial", title: "Initial pursuit", status: "open", current_step: "activate", parent_pursuit_id: null, problem_statement: null, decision_path: null, signed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  ],
  fetchTasks: async () => [
    { id: "t1", pursuit_id: "p1", shop_id: "s1", description: "Call the owner", owner_label: null, due_date: "2000-01-01", status: "open", completed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
    { id: "t2", pursuit_id: "p2", shop_id: "s2", description: "Confirm start date", owner_label: null, due_date: null, status: "open", completed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  ],
  fetchDeclines: async () => [],
  fetchStepChangeRequests,
  proposeStepChange,
  approveStepChange,
  createTouch,
}));

vi.mock("../CrmGuard", () => ({
  useCrmAccess: () => ({ user_id: "owner-1", role: "owner" }),
}));

vi.mock("@/hooks/voice/useVoiceChatOrchestrator", () => ({
  useVoiceChat: () => ({
    voiceEnabled: true,
    toggleVoice: () => undefined,
    isListening: false,
    isSpeaking: false,
    transcript: "",
    voiceOwner: null,
    setTranscript: () => undefined,
    startListening: () => true,
    stopListening: () => undefined,
    speak: () => undefined,
    stopSpeaking: () => undefined,
    unlockAudioPlayback: () => undefined,
    supportsSTT: false,
    supportsTTS: true,
    silenceCountdown: 0,
    waitForSpeechEnd: async () => undefined,
  }),
}));

import PulseVoice from "../PulseVoice";

function renderPanel() {
  return render(
    <MemoryRouter>
      <PulseVoice />
    </MemoryRouter>,
  );
}

async function openPanel() {
  renderPanel();
  fireEvent.click(screen.getByRole("button", { name: /Talk to Pulse/i }));
  await screen.findByLabelText(/Type a question or command/i);
}

async function ask(text: string) {
  const input = screen.getByLabelText(/Type a question or command/i);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));
}

describe("PulseVoice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("answers an overdue query from the board data", async () => {
    await openPanel();
    await ask("What is overdue?");
    await waitFor(() => expect(screen.getByText(/was due 2000-01-01/i)).toBeTruthy());
  });

  it("stages a step change and writes NOTHING on cancel", async () => {
    await openPanel();
    await ask("Move Royal Auto Clinic to engage");
    await screen.findByText(/Confirm this change/i);
    expect(proposeStepChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
    await screen.findByText(/Nothing was written/i);
    expect(proposeStepChange).not.toHaveBeenCalled();
    expect(approveStepChange).not.toHaveBeenCalled();
  });

  it("applies a staged change only after on-screen confirmation (propose + owner approve)", async () => {
    await openPanel();
    await ask("Move Royal Auto Clinic to engage");
    await screen.findByText(/Confirm this change/i);
    fireEvent.click(screen.getByRole("button", { name: /Confirm change/i }));
    await waitFor(() => expect(proposeStepChange).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(approveStepChange).toHaveBeenCalledWith("req-1"));
    await screen.findByText(/Applied: Royal Auto Clinic moved/i);
  });

  it("saves a dictated note to the shop timeline only on Save", async () => {
    await openPanel();
    const select = await screen.findByLabelText(/Shop for the note/i);
    fireEvent.change(select, { target: { value: "s1" } });
    const noteBox = screen.getByLabelText(/Note text/i);
    fireEvent.change(noteBox, { target: { value: "Owner prefers morning calls." } });
    expect(createTouch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Save note/i }));
    await waitFor(() => expect(createTouch).toHaveBeenCalledTimes(1));
    expect(createTouch.mock.calls[0][0]).toMatchObject({
      shop_id: "s1",
      kind: "other",
      notes: "Owner prefers morning calls.",
    });
  });
});
