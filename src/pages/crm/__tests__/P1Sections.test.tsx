import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@/lib/crm/api", () => ({
  createTouch: vi.fn(async () => undefined),
}));

import { StalenessBadge } from "../StalenessBadge";
import { TimelineSection } from "../TimelineSection";
import type { CrmTask, Outcome, Pursuit, PursuitStep, Shop, StepChangeRequest, Touch } from "@/lib/crm/types";

const pursuit: Pursuit = {
  id: "p1",
  shop_id: "s1",
  parent_pursuit_id: null,
  kind: "initial",
  title: "Pilot",
  status: "open",
  current_step: "sign",
  problem_statement: null,
  decision_path: null,
  signed_at: null,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

const shop = { id: "s1", name: "Royal Auto Clinic" } as Shop;

function task(overrides: Partial<CrmTask>): CrmTask {
  return {
    id: "t1",
    pursuit_id: "p1",
    shop_id: "s1",
    description: "Next step",
    owner_label: null,
    due_date: null,
    status: "open",
    completed_at: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

describe("StalenessBadge (P1-3)", () => {
  it("shows Quiet in red when the last touch is older than the step threshold", () => {
    const old = new Date(Date.now() - 20 * 86400000).toISOString();
    render(<StalenessBadge pursuit={pursuit} tasks={[]} lastTouchAt={old} />);
    expect(screen.getByText(/Quiet 20d/)).toBeTruthy();
  });

  it("shows an overdue next step in amber when a dated step is past due", () => {
    const recent = new Date(Date.now() - 1 * 86400000).toISOString();
    const due = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    render(
      <StalenessBadge pursuit={pursuit} tasks={[task({ due_date: due })]} lastTouchAt={recent} />,
    );
    expect(screen.getByText(/Next step 3d overdue/)).toBeTruthy();
  });

  it("shows a plain touched state when fresh", () => {
    const recent = new Date(Date.now() - 2 * 86400000).toISOString();
    render(<StalenessBadge pursuit={pursuit} tasks={[]} lastTouchAt={recent} />);
    expect(screen.getByText(/Touched 2d ago/)).toBeTruthy();
  });
});

describe("TimelineSection (P1-6)", () => {
  const touches: Touch[] = [
    {
      id: "to1",
      shop_id: "s1",
      pursuit_id: "p1",
      person_id: null,
      kind: "call",
      occurred_at: "2026-12-02T00:00:00Z",
      notes: "Spoke with the owner",
      recorded_by: null,
      created_at: "2026-12-02T00:00:00Z",
    },
  ];
  const outcomes: Outcome[] = [
    {
      id: "o1",
      shop_id: "s1",
      pursuit_id: "p1",
      referral_ref: null,
      status: "completed",
      reason: null,
      sent_at: "2026-12-01T00:00:00Z",
      completed_at: "2026-12-03T00:00:00Z",
      owner_confirmed: true,
      confirmed_at: "2026-12-03T00:00:00Z",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-03T00:00:00Z",
    },
  ];
  const stepChanges: StepChangeRequest[] = [
    {
      id: "sc1",
      pursuit_id: "p1",
      from_step: "design",
      to_step: "sign",
      artifact_note: "Signed pilot agreement",
      artifact_url: null,
      status: "approved",
      requested_by: null,
      requested_at: "2026-12-01T00:00:00Z",
      decided_by: null,
      decided_at: "2026-12-04T00:00:00Z",
      decision_note: null,
    },
  ];
  const steps: PursuitStep[] = [];

  it("merges touches, outcomes, and stage changes, and filters by type", () => {
    render(
      <TimelineSection
        shop={shop}
        touches={touches}
        outcomes={outcomes}
        stepChanges={stepChanges}
        steps={steps}
        people={[]}
        canWrite={false}
        onSaved={async () => undefined}
        setError={() => undefined}
      />,
    );
    expect(screen.getByText(/Step change: design → sign/)).toBeTruthy();
    expect(screen.getByText(/Referral completed/)).toBeTruthy();
    expect(screen.getByText(/Spoke with the owner/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Outcomes" }));
    expect(screen.getByText(/Referral completed/)).toBeTruthy();
    expect(screen.queryByText(/Spoke with the owner/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Stage changes" }));
    expect(screen.getByText(/Step change: design → sign/)).toBeTruthy();
    expect(screen.queryByText(/Referral completed/)).toBeNull();
  });
});
