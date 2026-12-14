import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const cleanBrief = {
  snapshot_summary: "Independent shop, 6 bays, pursuit at engage.",
  intel_used: [
    { headline: "Pay is the top issue", source: "WrenchWay + ASE 2026", date: "2026" },
  ],
  likely_pains: [
    { pain: "Tech hiring", evidence: "31% of shops cite the shortage", confidence: "medium" },
  ],
  opening_questions: ["Q1?", "Q2?", "Q3?"],
  talk_track: "A shared record turns unplanned events into planned work.",
  objection_prep: [{ objection: "No time", response: "The only ask is a look at a finished example." }],
  ask_ladder: ["Look at the demo package", "Short follow-up next week"],
};

vi.mock("@/lib/crm/api", () => ({
  fetchPrepNotes: vi.fn(async () => []),
  generatePrepBrief: vi.fn(async () => ({ brief: cleanBrief, model: "claude-sonnet-4-6" })),
  createPrepNote: vi.fn(async (values: Record<string, unknown>) => ({
    id: "note-1",
    created_at: "2026-12-14T17:00:00Z",
    model: "claude-sonnet-4-6",
    ...values,
  })),
}));

import { PrepareSection } from "../PrepareSection";
import { createPrepNote, generatePrepBrief } from "@/lib/crm/api";
import type { Shop } from "@/lib/crm/types";

const shop = {
  id: "s1",
  name: "Royal Auto Clinic",
  kind: "shop",
  segment: null,
  brand: null,
  city: "Detroit",
  state: "MI",
  capacity_bays: 6,
  capacity_techs: 4,
  capacity_weekly_ceiling: 40,
  capacity_notes: null,
  capacity_confirmed_at: null,
  notes: null,
} as Shop;

describe("PrepareSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows honest coverage labels before any brief exists", async () => {
    render(
      <PrepareSection
        shop={shop}
        pursuits={[]}
        tasks={[]}
        touches={[]}
        reviewSnapshots={[]}
        canWrite
        setError={() => {}}
      />,
    );
    expect(screen.getByText(/Prepare: the thinking partner/)).toBeTruthy();
    expect(screen.getByText(/Not pulled: LinkedIn presence check/)).toBeTruthy();
    expect(screen.getByText(/Not pulled: Google review snapshot \(none stored/)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByText(/No brief saved yet/)).toBeTruthy(),
    );
  });

  it("generates, validates, saves, and renders a brief in spec order", async () => {
    render(
      <PrepareSection
        shop={shop}
        pursuits={[]}
        tasks={[]}
        touches={[]}
        reviewSnapshots={[]}
        canWrite
        setError={() => {}}
      />,
    );
    fireEvent.click(screen.getByText(/Prepare: build the call brief/));
    await waitFor(() =>
      expect(screen.getByText(/Likely pains, ranked/)).toBeTruthy(),
    );
    expect(screen.getByText(/Opening questions/)).toBeTruthy();
    expect(screen.getByText(/The ask ladder for this call/)).toBeTruthy();
    expect(vi.mocked(generatePrepBrief)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createPrepNote)).toHaveBeenCalledTimes(1);
    const savedArg = vi.mocked(createPrepNote).mock.calls[0][0] as {
      shop_id: string;
      coverage: { not_pulled: string[] };
    };
    expect(savedArg.shop_id).toBe("s1");
    expect(savedArg.coverage.not_pulled.join(" ")).toMatch(/LinkedIn/);
  });

  it("hides the generate button from viewers", async () => {
    render(
      <PrepareSection
        shop={shop}
        pursuits={[]}
        tasks={[]}
        touches={[]}
        reviewSnapshots={[]}
        canWrite={false}
        setError={() => {}}
      />,
    );
    expect(screen.queryByText(/Prepare: build the call brief/)).toBeNull();
    await waitFor(() =>
      expect(screen.getByText(/No brief saved yet/)).toBeTruthy(),
    );
  });
});
