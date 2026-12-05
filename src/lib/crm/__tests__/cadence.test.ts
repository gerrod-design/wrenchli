import { describe, it, expect } from "vitest";
import {
  CADENCE_DAYS,
  cadenceLabel,
  stepAnchorDate,
  suggestedNextStepDate,
} from "../cadence";
import type { CrmTask, Pursuit, PursuitStep } from "../types";

const NOW = new Date("2026-12-09T12:00:00Z");

function makePursuit(overrides: Partial<Pursuit> = {}): Pursuit {
  return {
    id: "p1",
    shop_id: "s1",
    parent_pursuit_id: null,
    kind: "initial",
    title: "Pilot",
    status: "open",
    current_step: "engage",
    problem_statement: null,
    decision_path: null,
    signed_at: null,
    created_at: "2026-12-09T00:00:00Z",
    updated_at: "2026-12-09T00:00:00Z",
    ...overrides,
  };
}

function makeStep(overrides: Partial<PursuitStep> = {}): PursuitStep {
  return {
    id: "step-1",
    pursuit_id: "p1",
    step: "target",
    artifact_note: "done",
    artifact_url: null,
    completed_at: "2026-12-09T00:00:00Z",
    recorded_by: null,
    ...overrides,
  };
}

function makeTask(overrides: Partial<CrmTask> = {}): CrmTask {
  return {
    id: "t1",
    pursuit_id: "p1",
    shop_id: "s1",
    description: "Next step",
    owner_label: null,
    due_date: null,
    status: "open",
    completed_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

describe("cadenceLabel", () => {
  it("formats the first offset as day 0 and the rest as +Nd", () => {
    expect(cadenceLabel("engage")).toBe("day 0, +3d, +10d");
    expect(cadenceLabel("target")).toBe("day 0, +7d, +21d");
  });

  it("has a rhythm for every lifecycle step", () => {
    for (const offsets of Object.values(CADENCE_DAYS)) {
      expect(offsets.length).toBeGreaterThanOrEqual(2);
      expect(offsets[0]).toBe(0);
    }
  });
});

describe("stepAnchorDate", () => {
  it("uses the completion date of the step before the current one", () => {
    const pursuit = makePursuit({ current_step: "qualify" });
    const steps = [
      makeStep({ id: "a", step: "target", completed_at: "2026-11-20T00:00:00Z" }),
      makeStep({ id: "b", step: "engage", completed_at: "2026-12-01T00:00:00Z" }),
    ];
    expect(stepAnchorDate(pursuit, steps)).toBe("2026-12-01");
  });

  it("falls back to the pursuit creation date at the first step", () => {
    const pursuit = makePursuit({
      current_step: "target",
      created_at: "2026-11-15T00:00:00Z",
    });
    expect(stepAnchorDate(pursuit, [])).toBe("2026-11-15");
  });
});

describe("suggestedNextStepDate", () => {
  it("suggests the anchor day itself when the pursuit just moved", () => {
    const pursuit = makePursuit({ created_at: "2026-12-09T00:00:00Z" });
    expect(suggestedNextStepDate(pursuit, [], [], NOW)).toBe("2026-12-09");
  });

  it("skips a candidate already used by an open task", () => {
    const pursuit = makePursuit({ created_at: "2026-12-09T00:00:00Z" });
    const tasks = [makeTask({ due_date: "2026-12-09" })];
    expect(suggestedNextStepDate(pursuit, [], tasks, NOW)).toBe("2026-12-12");
  });

  it("does not treat a done task's date as used", () => {
    const pursuit = makePursuit({ created_at: "2026-12-09T00:00:00Z" });
    const tasks = [
      makeTask({ due_date: "2026-12-09", status: "done", completed_at: "2026-12-09T00:00:00Z" }),
    ];
    expect(suggestedNextStepDate(pursuit, [], tasks, NOW)).toBe("2026-12-09");
  });

  it("skips candidates in the past", () => {
    const pursuit = makePursuit({ created_at: "2026-12-01T00:00:00Z" });
    // engage candidates from Dec 1: Dec 1, Dec 4, Dec 11. Today is Dec 9.
    expect(suggestedNextStepDate(pursuit, [], [], NOW)).toBe("2026-12-11");
  });

  it("rolls forward by the final interval when every candidate is past", () => {
    const pursuit = makePursuit({ created_at: "2026-11-01T00:00:00Z" });
    // engage candidates from Nov 1: Nov 1, Nov 4, Nov 11; interval 7 days:
    // Nov 18, Nov 25, Dec 2, Dec 9. Today is Dec 9.
    expect(suggestedNextStepDate(pursuit, [], [], NOW)).toBe("2026-12-09");
  });

  it("anchors on the previous step's completion, not the pursuit creation", () => {
    const pursuit = makePursuit({
      current_step: "qualify",
      created_at: "2026-11-01T00:00:00Z",
    });
    const steps = [
      makeStep({ step: "engage", completed_at: "2026-12-08T00:00:00Z" }),
    ];
    // qualify offsets [0, 4, 11] from Dec 8: Dec 8 (past), Dec 12, Dec 19.
    expect(suggestedNextStepDate(pursuit, steps, [], NOW)).toBe("2026-12-12");
  });
});
