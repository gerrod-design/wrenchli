/**
 * Display-layer staleness for board and pipeline cards.
 *
 * The brief engine already computes evidence decay; this module does not
 * re-score evidence. It makes a going-quiet pursuit visibly different from a
 * fresh one by combining touch recency, lifecycle-step rhythm, and dated steps.
 */

import type { CrmTask, LifecycleStep, Pursuit, Touch } from "./types";

// Early-step pursuits go stale fastest because momentum there is the whole
// game; prove/expand/renew run on monthly rhythms.
export const STEP_QUIET_DAYS: Record<LifecycleStep, number> = {
  target: 21,
  engage: 10,
  qualify: 10,
  design: 14,
  sign: 7,
  activate: 7,
  prove: 21,
  expand: 21,
  renew: 21,
};

const MS_PER_DAY = 86_400_000;

export function lastTouchAtByShop(touches: Touch[]): Map<string, string> {
  const latestByShop = new Map<string, string>();

  for (const touch of touches) {
    const previous = latestByShop.get(touch.shop_id);
    if (
      previous === undefined ||
      new Date(touch.occurred_at).getTime() > new Date(previous).getTime()
    ) {
      latestByShop.set(touch.shop_id, touch.occurred_at);
    }
  }

  return latestByShop;
}

export function nextDatedStep(
  pursuit: Pursuit,
  tasks: CrmTask[],
): CrmTask | null {
  let next: CrmTask | null = null;
  let earliestDueDate: string | null = null;

  for (const task of tasks) {
    const dueDate = task.due_date;
    if (
      task.pursuit_id !== pursuit.id ||
      task.status !== "open" ||
      dueDate === null
    ) {
      continue;
    }

    if (earliestDueDate === null || dueDate < earliestDueDate) {
      next = task;
      earliestDueDate = dueDate;
    }
  }

  return next;
}

export type StalenessLevel = "ok" | "overdue" | "quiet";

export interface Staleness {
  level: StalenessLevel;
  daysSinceTouch: number | null;
  nextDueDate: string | null;
  overdueDays: number;
}

function elapsedWholeDays(from: string | Date, to: Date): number {
  const fromMs =
    typeof from === "string" ? new Date(from).getTime() : from.getTime();
  return Math.max(0, Math.floor((to.getTime() - fromMs) / MS_PER_DAY));
}

function utcMidnightMs(dueDate: string): number {
  return Date.parse(`${dueDate}T00:00:00.000Z`);
}

function utcTodayMs(now: Date): number {
  return Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
}

export function stalenessFor(
  pursuit: Pursuit,
  tasks: CrmTask[],
  lastTouchAt: string | null,
  now: Date = new Date(),
): Staleness {
  const nextStep = nextDatedStep(pursuit, tasks);
  const nextDueDate = nextStep?.due_date ?? null;
  const daysSinceTouch =
    lastTouchAt === null ? null : elapsedWholeDays(lastTouchAt, now);

  if (pursuit.status !== "open") {
    return {
      level: "ok",
      daysSinceTouch,
      nextDueDate,
      overdueDays: 0,
    };
  }

  const quietReference = lastTouchAt ?? pursuit.created_at;
  const isQuiet =
    elapsedWholeDays(quietReference, now) >
    STEP_QUIET_DAYS[pursuit.current_step];

  let overdueDays = 0;
  if (nextDueDate !== null) {
    overdueDays = Math.max(
      0,
      Math.floor((utcTodayMs(now) - utcMidnightMs(nextDueDate)) / MS_PER_DAY),
    );
  }

  const level: StalenessLevel = isQuiet
    ? "quiet"
    : overdueDays > 0
      ? "overdue"
      : "ok";

  return {
    level,
    daysSinceTouch,
    nextDueDate,
    overdueDays,
  };
}
