import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ValuationScorecard from "../ValuationScorecard";

const apiMocks = vi.hoisted(() => ({
  fetchValuationGoals: vi.fn(async () => []),
  fetchProofPoints: vi.fn(async () => []),
  fetchStrategicPartners: vi.fn(async () => []),
  updateProofPoint: vi.fn(async () => undefined),
  updateValuationGoal: vi.fn(async () => undefined),
  createStrategicPartner: vi.fn(async () => undefined),
  updateStrategicPartner: vi.fn(async () => undefined),
}));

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
  useCrmAccess: () => ({ user_id: "u2", role: "operator" }),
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

describe("ValuationScorecard owner gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the owner-only message for a non-owner", async () => {
    renderScorecard();

    expect(await screen.findByText("Owner only")).toBeInTheDocument();
    expect(
      screen.getByText(
        /visible only to the Pulse owner/,
      ),
    ).toBeInTheDocument();
  });

  it("does not render valuation content or fixture labels", async () => {
    renderScorecard();

    expect(await screen.findByText("Owner only")).toBeInTheDocument();
    expect(screen.queryByText("Valuation goals")).not.toBeInTheDocument();
    expect(screen.queryByText("Current defensible value")).not.toBeInTheDocument();
    expect(screen.queryByText("Five pilot shops signed")).not.toBeInTheDocument();
    expect(screen.queryByText("$250K")).not.toBeInTheDocument();
  });

  it("does not call any of the valuation fetch functions", async () => {
    renderScorecard();

    expect(await screen.findByText("Owner only")).toBeInTheDocument();
    await waitFor(() => {
      expect(apiMocks.fetchValuationGoals).not.toHaveBeenCalled();
      expect(apiMocks.fetchProofPoints).not.toHaveBeenCalled();
      expect(apiMocks.fetchStrategicPartners).not.toHaveBeenCalled();
    });
  });
});
