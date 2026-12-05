import { describe, expect, it } from "vitest";
import type { CrmTask, Pursuit, Touch } from "../types";
import {
  lastTouchAtByShop,
  nextDatedStep,
  stalenessFor,
} from "../staleness";

const NOW = new Date("2026-03-15T12:00:00.000Z");

function makePursuit(overrides: Partial<Pursuit> = {}): Pursuit {
  return {
    id: "pursuit-1",
    shop_id: "shop-1",
    status: "open",
    current_step: "engage",
    created_at: "2026-03-01T00:00:00.000Z",
    ...overrides,
  } as Pursuit;
}

function makeTask(overrides: Partial<CrmTask> = {}): CrmTask {
  return {
    id: "task-1",
    pursuit_id: "pursuit-1",
    status: "open",
    due_date: null,
    ...overrides,
  } as CrmTask;
}

function makeTouch(overrides: Partial<Touch> = {}): Touch {
  return {
    id: "touch-1",
    shop_id: "shop-1",
    occurred_at: "2026-03-10T12:00:00.000Z",
    ...overrides,
  } as Touch;
}

describe("lastTouchAtByShop", () => {
  it("picks the latest touch per shop without mixing shops", () => {
    const touches = [
      makeTouch({
        id: "touch-1",
        shop_id: "shop-1",
        occurred_at: "2026-03-10T09:00:00.000Z",
      }),
      makeTouch({
        id: "touch-2",
        shop_id: "shop-2",
        occurred_at: "2026-03-12T09:00:00.000Z",
      }),
      makeTouch({
        id: "touch-3",
        shop_id: "shop-1",
        occurred_at: "2026-03-14T09:00:00.000Z",
      }),
      makeTouch({
        id: "touch-4",
        shop_id: "shop-1",
        occurred_at: "2026-03-11T09:00:00.000Z",
      }),
      makeTouch({
        id: "touch-5",
        shop_id: "shop-2",
        occurred_at: "2026-03-13T09:00:00.000Z",
      }),
    ];

    const result = lastTouchAtByShop(touches);

    expect(result.get("shop-1")).toBe("2026-03-14T09:00:00.000Z");
    expect(result.get("shop-2")).toBe("2026-03-13T09:00:00.000Z");
  });
});

describe("nextDatedStep", () => {
  it("ignores done, dropped, undated, and other-pursuit tasks and picks the earliest", () => {
    const pursuit = makePursuit();
    const ignoredTasks = [
      makeTask({
        id: "done",
        status: "done",
        due_date: "2026-03-01",
      }),
      makeTask({
        id: "dropped",
        status: "dropped",
        due_date: "2026-03-02",
      }),
      makeTask({ id: "undated", due_date: null }),
      makeTask({
        id: "other-pursuit",
        pursuit_id: "pursuit-2",
        due_date: "2026-03-03",
      }),
    ];
    const datedTasks = [
      makeTask({ id: "later", due_date: "2026-03-20" }),
      makeTask({ id: "earliest", due_date: "2026-03-18" }),
    ];

    expect(
      nextDatedStep(pursuit, [...ignoredTasks, ...datedTasks])?.id,
    ).toBe("earliest");
    expect(nextDatedStep(pursuit, ignoredTasks)).toBeNull();
  });
});

describe("stalenessFor", () => {
  it("returns ok for a fresh open pursuit", () => {
    const result = stalenessFor(
      makePursuit(),
      [],
      "2026-03-14T12:00:00.000Z",
      NOW,
    );

    expect(result).toEqual({
      level: "ok",
      daysSinceTouch: 1,
      nextDueDate: null,
      overdueDays: 0,
    });
  });

  it("returns overdue (amber) when a dated step is 3 days past due with a recent touch", () => {
    const tasks = [makeTask({ due_date: "2026-03-12" })];

    const result = stalenessFor(
      makePursuit(),
      tasks,
      "2026-03-15T09:00:00.000Z",
      NOW,
    );

    expect(result).toEqual({
      level: "overdue",
      daysSinceTouch: 0,
      nextDueDate: "2026-03-12",
      overdueDays: 3,
    });
  });

  it("returns quiet (red) when the last touch is older than the step threshold with no dated step", () => {
    const result = stalenessFor(
      makePursuit({ current_step: "engage" }),
      [],
      "2026-03-01T00:00:00.000Z",
      NOW,
    );

    expect(result).toEqual({
      level: "quiet",
      daysSinceTouch: 14,
      nextDueDate: null,
      overdueDays: 0,
    });
  });

  it("measures quiet from created_at when the pursuit has never been touched", () => {
    const result = stalenessFor(
      makePursuit({
        current_step: "engage",
        created_at: "2026-03-01T00:00:00.000Z",
      }),
      [],
      null,
      NOW,
    );

    expect(result).toEqual({
      level: "quiet",
      daysSinceTouch: null,
      nextDueDate: null,
      overdueDays: 0,
    });
  });

  it("lets quiet beat overdue while retaining both facts", () => {
    const tasks = [makeTask({ due_date: "2026-03-12" })];

    const result = stalenessFor(
      makePursuit({ current_step: "engage" }),
      tasks,
      "2026-03-01T00:00:00.000Z",
      NOW,
    );

    expect(result).toEqual({
      level: "quiet",
      daysSinceTouch: 14,
      nextDueDate: "2026-03-12",
      overdueDays: 3,
    });
  });

  it("always returns ok for a non-open pursuit", () => {
    const tasks = [makeTask({ due_date: "2026-03-12" })];

    const result = stalenessFor(
      makePursuit({ status: "won", current_step: "sign" }),
      tasks,
      "2026-03-01T00:00:00.000Z",
      NOW,
    );

    expect(result).toEqual({
      level: "ok",
      daysSinceTouch: 14,
      nextDueDate: "2026-03-12",
      overdueDays: 0,
    });
  });

  it("uses the 7-day sign threshold while the same touch age remains ok for target", () => {
    const eightDayOldTouch = "2026-03-07T12:00:00.000Z";

    const signResult = stalenessFor(
      makePursuit({ current_step: "sign" }),
      [],
      eightDayOldTouch,
      NOW,
    );
    const targetResult = stalenessFor(
      makePursuit({ current_step: "target" }),
      [],
      eightDayOldTouch,
      NOW,
    );

    expect(signResult.daysSinceTouch).toBe(8);
    expect(signResult.level).toBe("quiet");
    expect(targetResult.daysSinceTouch).toBe(8);
    expect(targetResult.level).toBe("ok");
  });
});
