import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { insertRecommendationEntries, updateRecommendationOutcome } = vi.hoisted(() => ({
  insertRecommendationEntries: vi.fn(async (_entries: Record<string, unknown>[]) => undefined),
  updateRecommendationOutcome: vi.fn(async (_id: string, _outcome: string) => undefined),
}));

vi.mock("@/lib/crm/api", () => ({
  fetchShops: async () => [
    { id: "s1", name: "Royal Auto Clinic", kind: "shop", segment: "Independent repair" },
    { id: "s2", name: "Motor City Dealer", kind: "dealer", segment: null },
  ],
  fetchPursuits: async () => [
    { id: "p1", shop_id: "s1", kind: "initial", title: "Initial pursuit", status: "open", current_step: "design", parent_pursuit_id: null, problem_statement: null, decision_path: null, signed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" },
    { id: "p2", shop_id: "s2", kind: "initial", title: "Initial pursuit", status: "open", current_step: "target", parent_pursuit_id: null, problem_statement: null, decision_path: null, signed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  ],
  fetchTasks: async () => [
    { id: "t1", pursuit_id: "p1", shop_id: "s1", description: "Send the pilot terms", owner_label: null, due_date: null, status: "open", completed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  ],
  fetchDeclines: async () => [],
  fetchAllReviewSnapshots: async () => [
    { id: "snap1", shop_id: "s1", rating: 4.8, review_count: 240, source: "google", themes: null, captured_at: "2026-12-02T00:00:00Z", created_at: "2026-12-02T00:00:00Z" },
  ],
  fetchAllTouches: async () => [
    { id: "to1", shop_id: "s1", pursuit_id: "p1", person_id: null, kind: "call", occurred_at: "2026-12-02T00:00:00Z", notes: null, recorded_by: null, created_at: "2026-12-02T00:00:00Z" },
  ],
  fetchRecommendationLog: async () => [],
  insertRecommendationEntries,
  updateRecommendationOutcome,
}));

import EngagementBrief from "../EngagementBrief";

describe("EngagementBrief page", () => {
  it("renders the strategy read and a ranked queue with probability, confidence, timing, and proof point", async () => {
    render(
      <MemoryRouter>
        <EngagementBrief />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByText("Strategy read")).toBeTruthy());
    expect(screen.getByText(/binding constraint/)).toBeTruthy();
    expect(screen.getByText("This week's decision queue")).toBeTruthy();
    expect(screen.getByText(/Royal Auto Clinic/)).toBeTruthy();
    expect(screen.getByText(/move to sign/)).toBeTruthy();
    expect(screen.getAllByText(/likely to succeed/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/confidence/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Timing:/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/First 5 pilot shops signed/).length).toBeGreaterThan(0);
  });

  it("writes this week's recommendations to the log on open", async () => {
    render(
      <MemoryRouter>
        <EngagementBrief />
      </MemoryRouter>,
    );
    await waitFor(() => expect(insertRecommendationEntries).toHaveBeenCalled());
    const entries = insertRecommendationEntries.mock.calls[0][0] as Record<string, unknown>[];
    expect(entries.length).toBeGreaterThan(0);
    const royal = entries.find((e) => e.shop_id === "s1");
    expect(royal).toBeTruthy();
    expect(royal!.recommended_step).toBe("sign");
    expect(typeof royal!.probability).toBe("number");
    expect(typeof royal!.confidence).toBe("number");
    expect(royal!.proof_point).toContain("pilot shops signed");
    expect(String(royal!.rationale)).toContain("Evidence last confirmed");
  });

  it("shows the honest empty calibration state before any outcomes exist", async () => {
    render(
      <MemoryRouter>
        <EngagementBrief />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByText(/No completed recommendations yet/)).toBeTruthy(),
    );
  });
});
