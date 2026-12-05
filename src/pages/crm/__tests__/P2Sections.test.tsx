import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const shop = {
  id: "s1",
  name: "308 Inc Quick Lube Center",
  kind: "independent_repair",
  segment: "independent_repair",
  address: null,
  city: "Detroit",
  state: "MI",
  zip: null,
  phone: "313-555-0100",
  email: null,
  website: null,
  capacity_bays: null,
  capacity_techs: null,
  capacity_weekly_ceiling: null,
  capacity_notes: null,
  capacity_confirmed_at: null,
  county: null,
  brand: null,
  google_place_id: null,
  google_photo_reference: null,
  google_maps_url: null,
  street_view_url: null,
  photo_source: null,
  photo_captured_at: null,
  notes: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

const pursuit = {
  id: "p1",
  shop_id: "s1",
  parent_pursuit_id: null,
  kind: "initial",
  title: "Pilot pursuit",
  status: "open",
  current_step: "target",
  problem_statement: null,
  decision_path: null,
  signed_at: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

const task = {
  id: "t1",
  pursuit_id: "p1",
  shop_id: "s1",
  description: "Call the owner",
  owner_label: null,
  due_date: null,
  status: "open",
  completed_at: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

vi.mock("@/lib/crm/api", () => ({
  completeQueueItem: vi.fn(async () => undefined),
  createTouch: vi.fn(async () => undefined),
  fetchAllReviewSnapshots: vi.fn(async () => []),
  fetchAllTouches: vi.fn(async () => []),
  fetchCallListEntries: vi.fn(async () => []),
  fetchDeclines: vi.fn(async () => []),
  fetchAllShops: vi.fn(async () => [shop]),
  fetchPursuits: vi.fn(async () => [pursuit]),
  fetchQueueCompletions: vi.fn(async () => []),
  fetchTasks: vi.fn(async () => [task]),
}));

vi.mock("../CrmGuard", () => ({
  useCrmAccess: () => ({ role: "owner" }),
}));

vi.mock("../CrmLayout", () => ({
  usePulseDataLoading: () => undefined,
}));

import * as api from "@/lib/crm/api";
import WorkQueue from "../WorkQueue";
import { CallLog } from "../CallLog";

const createTouchMock = api.createTouch as unknown as ReturnType<typeof vi.fn>;
const completeQueueItemMock = api.completeQueueItem as unknown as ReturnType<typeof vi.fn>;

describe("WorkQueue (P2-1)", () => {
  it("renders the owed item in the inbox and works it through", async () => {
    render(
      <MemoryRouter>
        <WorkQueue />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Inbox (1)")).toBeTruthy();
    expect(screen.getAllByText("308 Inc Quick Lube Center").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Call the owner").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Work the queue/ }));
    expect(screen.getByText(/Working the queue/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Mark done and next/ }));
    await waitFor(() => {
      expect(completeQueueItemMock).toHaveBeenCalledWith("owed:p1");
    });
  });
});

describe("CallLog (P2-4)", () => {
  it("offers a tel link and writes the structured outcome as a call touch", async () => {
    const onSaved = vi.fn(async () => undefined);
    const setError = vi.fn();
    render(
      <CallLog
        shopId="s1"
        phone="313-555-0100"
        label="the owner"
        canWrite
        onSaved={onSaved}
        setError={setError}
      />,
    );

    const link = screen.getByRole("link", { name: /Call the owner/ });
    expect(link.getAttribute("href")).toBe("tel:313-555-0100");

    fireEvent.click(screen.getByRole("button", { name: "Log call" }));
    fireEvent.change(screen.getByLabelText("Call outcome"), {
      target: { value: "voicemail" },
    });
    fireEvent.change(screen.getByPlaceholderText("What was said / what happens next"), {
      target: { value: "Left a message" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(createTouchMock).toHaveBeenCalledWith({
        shop_id: "s1",
        person_id: null,
        kind: "call",
        notes: "Call outcome: Voicemail. Left a message",
      });
    });
    expect(onSaved).toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });
});
