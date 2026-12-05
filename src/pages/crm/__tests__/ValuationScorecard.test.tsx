import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ValuationScorecard from "../ValuationScorecard";

const { apiMocks, goals, points, partners } = vi.hoisted(() => {
  const goals = [
    {
      id: "goal-current",
      slug: "current-defensible-value",
      kind: "current",
      basis: "goal_planning",
      label: "Current defensible value",
      target_value: 250000,
      target_date: null,
      as_of: "2026-12-03",
      note: "About $0.02 per share.",
      sort_order: 1,
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    },
    {
      id: "goal-target",
      slug: "10m-pre-money",
      kind: "target",
      basis: "goal_planning",
      label: "$10M pre-money",
      target_value: 10000000,
      target_date: "2027-12-31",
      as_of: "2026-12-03",
      note: "",
      sort_order: 2,
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    },
    {
      id: "goal-exit",
      slug: "80m-strategic-exit-reference",
      kind: "exit_reference",
      basis: "goal_planning",
      label: "$80M strategic-exit reference",
      target_value: 80000000,
      target_date: null,
      as_of: "2026-12-03",
      note: "Not a forecast.",
      sort_order: 3,
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    },
  ];

  const points = [
    {
      id: "point-five-pilot-shops",
      slug: "five-pilot-shops",
      goal_id: "goal-target",
      label: "Five pilot shops signed",
      detail: "",
      measure_label: "Pilot shops signed",
      target_count: 5,
      actual_count: 2,
      due_date: "2027-01-31",
      status: "pending",
      evidence: "",
      achieved_on: null,
      status_updated_at: "2026-12-03T00:00:00.000Z",
      sort_order: 1,
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    },
    {
      id: "point-ten-shops",
      slug: "ten-shops",
      goal_id: "goal-target",
      label: "Ten shops signed",
      detail: "",
      measure_label: "Shops signed",
      target_count: 10,
      actual_count: null,
      due_date: "2027-03-31",
      status: "pending",
      evidence: "",
      achieved_on: null,
      status_updated_at: "2026-12-03T00:00:00.000Z",
      sort_order: 2,
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    },
  ];

  const partners = [
    {
      id: "partner-marketcheck",
      name: "MarketCheck",
      category: "data",
      criticality: "mission_critical",
      goal_id: "goal-target",
      proof_point_id: null,
      owner_label: "",
      next_step: "",
      target_date: null,
      status: "signed",
      placeholder: false,
      notes: "",
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    },
    {
      id: "partner-second-data",
      name: "Second live-data partner (to identify)",
      category: "data",
      criticality: "mission_critical",
      goal_id: "goal-target",
      proof_point_id: null,
      owner_label: "",
      next_step: "",
      target_date: null,
      status: "prospect",
      placeholder: true,
      notes: "",
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    },
    {
      id: "partner-steves",
      name: "Steve's European Automotive",
      category: "shop_anchor",
      criticality: "mission_critical",
      goal_id: "goal-target",
      proof_point_id: null,
      owner_label: "Gerrod",
      next_step: "",
      target_date: null,
      status: "in_talks",
      placeholder: false,
      notes: "",
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    },
  ];

  const apiMocks = {
    fetchValuationGoals: vi.fn(async () => goals),
    fetchProofPoints: vi.fn(async () => points),
    fetchStrategicPartners: vi.fn(async () => partners),
    updateProofPoint: vi.fn(async (_id: string, patch: Record<string, unknown>) => ({
      ...points[0],
      ...patch,
    })),
    updateValuationGoal: vi.fn(async () => goals[0]),
    createStrategicPartner: vi.fn(async () => partners[0]),
    updateStrategicPartner: vi.fn(async () => partners[0]),
  };

  return { apiMocks, goals, points, partners };
});

vi.mock("@/lib/crm/api", () => ({
  fetchValuationGoals: apiMocks.fetchValuationGoals,
  fetchProofPoints: apiMocks.fetchProofPoints,
  fetchStrategicPartners: apiMocks.fetchStrategicPartners,
  updateProofPoint: apiMocks.updateProofPoint,
  updateValuationGoal: apiMocks.updateValuationGoal,
  createStrategicPartner: apiMocks.createStrategicPartner,
  updateStrategicPartner: apiMocks.updateStrategicPartner,
}));

vi.mock("../CrmGuard", () => ({
  useCrmAccess: () => ({ user_id: "u1", role: "owner" }),
}));

vi.mock("../CrmLayout", () => ({
  usePulseDataLoading: () => undefined,
}));

function renderScorecard() {
  return render(
    <MemoryRouter>
      <ValuationScorecard />
    </MemoryRouter>,
  );
}

describe("ValuationScorecard owner view", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the current value and the 409A separation paragraph", async () => {
    renderScorecard();

    expect((await screen.findAllByText("$250K")).length).toBeGreaterThan(0);
    expect(screen.getByText(/not a 409A valuation/)).toBeInTheDocument();
  });

  it("renders the resource rule", async () => {
    renderScorecard();

    expect(
      await screen.findByText(/every paid resource answers monthly/),
    ).toBeInTheDocument();
  });

  it("renders all valuation goals and marks the exit reference as not a forecast", async () => {
    renderScorecard();

    expect(await screen.findByText("Current defensible value")).toBeInTheDocument();
    expect(screen.getByText("$10M pre-money")).toBeInTheDocument();
    expect(screen.getByText("$80M strategic-exit reference")).toBeInTheDocument();
    expect(screen.getAllByText("Not a forecast.").length).toBeGreaterThan(0);
  });

  it("renders proof points grouped by due date with gate progress", async () => {
    renderScorecard();

    expect(await screen.findByText("Due 2027-01-31")).toBeInTheDocument();
    expect(screen.getByText("Due 2027-03-31")).toBeInTheDocument();
    expect(screen.getAllByText(/0 of 1 met/)).toHaveLength(2);
    expect(screen.getByText("Five pilot shops signed")).toBeInTheDocument();
    expect(screen.getByText("Ten shops signed")).toBeInTheDocument();
    expect(screen.getByText(/Pilot shops signed/)).toBeInTheDocument();
  });

  it("renders partners grouped by category with criticality and placeholder badges", async () => {
    renderScorecard();

    expect((await screen.findAllByText("Data")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Shop anchors").length).toBeGreaterThan(0);
    expect(screen.getByText("MarketCheck")).toBeInTheDocument();
    expect(screen.getByText("Second live-data partner (to identify)")).toBeInTheDocument();
    expect(screen.getByText("Steve's European Automotive")).toBeInTheDocument();
    expect(screen.getAllByText("Mission Critical").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Placeholder")).toHaveLength(1);
  });

  it("updates a proof point when its status select changes to met", async () => {
    renderScorecard();

    expect(await screen.findByText("Five pilot shops signed")).toBeInTheDocument();

    const proofPointsHeading = screen.getByText("Proof points");
    const partnersHeading = screen.getByText("Strategic partners");
    const pendingSelects = Array.from(
      document.querySelectorAll<HTMLSelectElement>("select"),
    ).filter((select) => select.value === points[0].status);

    const firstPointSelect =
      pendingSelects.find((select) => {
        const followsProofHeading = Boolean(
          proofPointsHeading.compareDocumentPosition(select) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        const precedesPartnersHeading = Boolean(
          partnersHeading.compareDocumentPosition(select) &
            Node.DOCUMENT_POSITION_PRECEDING,
        );
        return followsProofHeading && precedesPartnersHeading;
      }) ?? pendingSelects[0];

    expect(firstPointSelect).toBeDefined();
    fireEvent.change(firstPointSelect, { target: { value: "met" } });

    await waitFor(() => {
      expect(apiMocks.updateProofPoint).toHaveBeenCalledWith(points[0].id, {
        status: "met",
      });
    });
  });
});
