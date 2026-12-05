import { describe, expect, it } from "vitest";

import type { Decline } from "../types";
import { dueRevisits, isRevisitDue, revisitState } from "../revisits";

const today = "2026-12-09";

function makeDecline(overrides: Partial<Decline> = {}): Decline {
  return {
    id: "decline-1",
    shop_id: "shop-1",
    pursuit_id: "pursuit-1",
    category: "timing" as Decline["category"],
    reason: "No capacity this month",
    declined_on: "2026-11-01",
    revisit_after: null,
    revisit_resolved_at: null,
    created_at: "2026-11-01T12:00:00Z",
    ...overrides,
  };
}

describe("isRevisitDue", () => {
  it("is due when revisit_after is today and the revisit is unresolved", () => {
    const decline = makeDecline({ revisit_after: "2026-12-09" });

    expect(isRevisitDue(decline, today)).toBe(true);
    expect(revisitState(decline, today)).toBe("due");
  });

  it("is due when revisit_after is in the past and the revisit is unresolved", () => {
    const decline = makeDecline({ revisit_after: "2026-12-01" });

    expect(isRevisitDue(decline, today)).toBe(true);
    expect(revisitState(decline, today)).toBe("due");
  });

  it("is not due when revisit_after is tomorrow", () => {
    const decline = makeDecline({ revisit_after: "2026-12-10" });

    expect(isRevisitDue(decline, today)).toBe(false);
    expect(revisitState(decline, today)).toBe("scheduled");
  });

  it("is not due when the revisit is resolved, even if its date is past", () => {
    const decline = makeDecline({
      revisit_after: "2026-12-01",
      revisit_resolved_at: "2026-12-02T10:00:00Z",
    });

    expect(isRevisitDue(decline, today)).toBe(false);
    expect(revisitState(decline, today)).toBe("resolved");
  });

  it("has no revisit state when revisit_after is null", () => {
    const decline = makeDecline({ revisit_after: null });

    expect(isRevisitDue(decline, today)).toBe(false);
    expect(revisitState(decline, today)).toBe("none");
  });
});

describe("dueRevisits", () => {
  it("filters out non-due declines and sorts by revisit_after then declined_on", () => {
    const declines = [
      makeDecline({
        id: "later-date",
        revisit_after: "2026-12-08",
        declined_on: "2026-11-02",
      }),
      makeDecline({
        id: "future",
        revisit_after: "2026-12-10",
        declined_on: "2026-10-01",
      }),
      makeDecline({
        id: "earliest-date",
        revisit_after: "2026-12-01",
        declined_on: "2026-11-05",
      }),
      makeDecline({
        id: "same-date-earlier-decline",
        revisit_after: "2026-12-08",
        declined_on: "2026-10-30",
      }),
      makeDecline({
        id: "resolved",
        revisit_after: "2026-11-15",
        revisit_resolved_at: "2026-11-16T09:00:00Z",
      }),
      makeDecline({ id: "no-revisit", revisit_after: null }),
    ];

    expect(dueRevisits(declines, today).map((decline) => decline.id)).toEqual([
      "earliest-date",
      "same-date-earlier-decline",
      "later-date",
    ]);
  });
});
