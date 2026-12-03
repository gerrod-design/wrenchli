import { describe, it, expect } from "vitest";
import { computeFeeState, isOwed, owedPursuits, capacityFreshness } from "../fees";
import type { Outcome, Pursuit, CrmTask } from "../types";

let seq = 0;
function completion(confirmedAt: string, over: Partial<Outcome> = {}): Outcome {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    shop_id: "shop-1",
    pursuit_id: null,
    referral_ref: null,
    status: "completed",
    reason: null,
    sent_at: null,
    completed_at: confirmedAt,
    owner_confirmed: true,
    confirmed_at: confirmedAt,
    created_at: confirmedAt,
    updated_at: confirmedAt,
    ...over,
  };
}

describe("founding fee terms", () => {
  it("first five confirmed completions are free", () => {
    const outcomes = [
      completion("2026-12-01T10:00:00Z"),
      completion("2026-12-02T10:00:00Z"),
      completion("2026-12-03T10:00:00Z"),
    ];
    const s = computeFeeState(outcomes, "2026-12");
    expect(s.confirmedInMonth).toBe(3);
    expect(s.freeInMonth).toBe(3);
    expect(s.paidInMonth).toBe(0);
    expect(s.feeOwed).toBe(0);
    expect(s.freeRemaining).toBe(2);
  });

  it("charges $50 after the free five, across months in chronological order", () => {
    const outcomes = [
      completion("2026-11-01T10:00:00Z"),
      completion("2026-11-02T10:00:00Z"),
      completion("2026-11-03T10:00:00Z"),
      completion("2026-11-04T10:00:00Z"),
      completion("2026-11-05T10:00:00Z"),
      completion("2026-12-01T10:00:00Z"),
      completion("2026-12-02T10:00:00Z"),
    ];
    const dec = computeFeeState(outcomes, "2026-12");
    expect(dec.freeInMonth).toBe(0);
    expect(dec.paidInMonth).toBe(2);
    expect(dec.feeOwed).toBe(100);
    expect(dec.distanceToCap).toBe(199);
    const nov = computeFeeState(outcomes, "2026-11");
    expect(nov.feeOwed).toBe(0);
    expect(nov.freeRemaining).toBe(0);
  });

  it("caps the monthly fee at $299", () => {
    const outcomes: Outcome[] = [];
    for (let i = 0; i < 5; i++) outcomes.push(completion(`2026-11-0${i + 1}T10:00:00Z`));
    for (let i = 0; i < 10; i++)
      outcomes.push(completion(`2026-12-${String(i + 1).padStart(2, "0")}T10:00:00Z`));
    const dec = computeFeeState(outcomes, "2026-12");
    expect(dec.paidInMonth).toBe(10);
    expect(dec.feeOwed).toBe(299);
    expect(dec.distanceToCap).toBe(0);
  });

  it("never charges for unconfirmed or non-completed outcomes", () => {
    const outcomes = [
      completion("2026-12-01T10:00:00Z", { owner_confirmed: false, confirmed_at: null }),
      completion("2026-12-01T10:00:00Z", { status: "accepted" }),
      completion("2026-12-01T10:00:00Z", { status: "not_completed" }),
    ];
    const s = computeFeeState(outcomes, "2026-12");
    expect(s.totalConfirmed).toBe(0);
    expect(s.feeOwed).toBe(0);
    expect(s.freeRemaining).toBe(5);
  });
});

function pursuit(over: Partial<Pursuit> = {}): Pursuit {
  return {
    id: "p-1",
    shop_id: "shop-1",
    parent_pursuit_id: null,
    kind: "initial",
    title: "Pilot",
    status: "open",
    current_step: "target",
    problem_statement: null,
    decision_path: null,
    signed_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...over,
  };
}

function task(over: Partial<CrmTask> = {}): CrmTask {
  return {
    id: "t-1",
    pursuit_id: "p-1",
    shop_id: "shop-1",
    description: "Call",
    owner_label: "Gerrod",
    due_date: null,
    status: "open",
    completed_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...over,
  };
}

describe("the owed list", () => {
  it("an open pursuit with only an undated task is owed", () => {
    expect(isOwed(pursuit(), [task()])).toBe(true);
  });
  it("a dated open task clears the pursuit", () => {
    expect(isOwed(pursuit(), [task({ due_date: "2026-12-10" })])).toBe(false);
  });
  it("a done task does not clear the pursuit", () => {
    expect(isOwed(pursuit(), [task({ due_date: "2026-12-10", status: "done" })])).toBe(true);
  });
  it("closed pursuits are never owed", () => {
    expect(isOwed(pursuit({ status: "won" }), [])).toBe(false);
    expect(owedPursuits([pursuit({ status: "lost" })], [])).toHaveLength(0);
  });
});

describe("capacity freshness", () => {
  it("never confirmed is its own state", () => {
    expect(capacityFreshness(null)).toBe("never");
  });
  it("recent confirmation is fresh, old is stale", () => {
    const now = new Date("2026-12-03T00:00:00Z");
    expect(capacityFreshness("2026-12-01T00:00:00Z", now)).toBe("fresh");
    expect(capacityFreshness("2026-09-01T00:00:00Z", now)).toBe("stale");
  });
});
