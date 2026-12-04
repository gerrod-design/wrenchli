import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/crm/api", () => ({
  fetchShops: async () => [
    { id: "s1", name: "Royal Auto Clinic", kind: "shop", segment: "Independent repair" },
    { id: "s3", name: "Declined Motors", kind: "dealer", segment: null },
  ],
  fetchPursuits: async () => [
    { id: "p1", shop_id: "s1", kind: "initial", title: "Initial pursuit", status: "open", current_step: "design", parent_pursuit_id: null, problem_statement: null, decision_path: null, signed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" },
    { id: "p3", shop_id: "s3", kind: "initial", title: "Initial pursuit", status: "open", current_step: "engage", parent_pursuit_id: null, problem_statement: null, decision_path: null, signed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  ],
  fetchTasks: async () => [],
  fetchDeclines: async () => [
    { id: "d1", shop_id: "s3", pursuit_id: "p3", reason: "Not interested", declined_on: "2026-11-20", created_at: "2026-11-20T00:00:00Z" },
  ],
  fetchAllReviewSnapshots: async () => [
    { id: "snap1", shop_id: "s1", rating: 4.8, review_count: 240, source: "google", themes: null, captured_at: "2026-12-02T00:00:00Z", created_at: "2026-12-02T00:00:00Z" },
  ],
  fetchAllTouches: async () => [
    { id: "to1", shop_id: "s1", pursuit_id: "p1", person_id: null, kind: "call", occurred_at: "2026-12-02T00:00:00Z", notes: null, recorded_by: null, created_at: "2026-12-02T00:00:00Z" },
  ],
  fetchRecommendationLog: async () => [],
  insertRecommendationEntries: async () => undefined,
  updateRecommendationOutcome: async () => undefined,
}));

import EngagementBrief from "../EngagementBrief";

describe("EngagementBrief held-out section and likelihood display", () => {
  it("headers the held-out list for what it contains, never 'Do not pursue'", async () => {
    render(
      <MemoryRouter>
        <EngagementBrief />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByText("Not in this week's queue")).toBeTruthy(),
    );
    expect(screen.getByText(/Declined Motors/)).toBeTruthy();
    expect(screen.getByText(/Declined on 2026-11-20: Not interested/)).toBeTruthy();
    // The header copy names all three reasons an entry can appear.
    expect(screen.getByText(/already signed/)).toBeTruthy();
    expect(screen.queryByText("Do not pursue")).toBeNull();
  });

  it("shows each queue likelihood as a range with a best estimate and an evidence count", async () => {
    render(
      <MemoryRouter>
        <EngagementBrief />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByText("This week's decision queue")).toBeTruthy());
    expect(
      screen.getAllByText(/likely to succeed \(best estimate \d+%\)/).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/based on \d+ evidence items? on file/).length).toBeGreaterThan(0);
  });
});
