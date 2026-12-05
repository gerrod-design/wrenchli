import type {
  CrmTask,
  LifecycleStep,
  Pursuit,
  PursuitStep,
} from "./types";

/**
 * Cadence templates for lifecycle pursuits.
 *
 * A cadence is a pre-fill, not a schedule: it only suggests a follow-up date.
 * The operator confirms or edits every date before saving; nothing fires
 * automatically, and this module creates nothing.
 */

const LIFECYCLE_ORDER: LifecycleStep[] = [
  "target",
  "engage",
  "qualify",
  "design",
  "sign",
  "activate",
  "prove",
  "expand",
  "renew",
];

export const CADENCE_DAYS: Record<LifecycleStep, number[]> = {
  target: [0, 7, 21],
  engage: [0, 3, 10],
  qualify: [0, 4, 11],
  design: [0, 7, 14],
  sign: [0, 2, 5],
  activate: [0, 3, 7],
  prove: [0, 14, 28],
  expand: [0, 7, 21],
  renew: [0, 14, 30],
};

function toUtcDate(timestamp: string): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function addDays(yyyyMmDd: string, days: number): string {
  const [year, month, day] = yyyyMmDd.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

export function cadenceLabel(step: LifecycleStep): string {
  return CADENCE_DAYS[step]
    .map((offset, index) =>
      index === 0 ? `day ${offset}` : `+${offset}d`,
    )
    .join(", ");
}

export function stepAnchorDate(
  pursuit: Pursuit,
  steps: PursuitStep[],
): string {
  const currentIndex = LIFECYCLE_ORDER.indexOf(pursuit.current_step);
  let anchor: { lifecycleIndex: number; completedAt: string } | null = null;

  for (const record of steps) {
    if (!record.completed_at) continue;

    const lifecycleIndex = LIFECYCLE_ORDER.indexOf(record.step);
    if (lifecycleIndex < 0 || lifecycleIndex >= currentIndex) continue;

    if (
      anchor === null ||
      lifecycleIndex > anchor.lifecycleIndex ||
      (lifecycleIndex === anchor.lifecycleIndex &&
        Date.parse(record.completed_at) > Date.parse(anchor.completedAt))
    ) {
      anchor = {
        lifecycleIndex,
        completedAt: record.completed_at,
      };
    }
  }

  return toUtcDate(anchor?.completedAt ?? pursuit.created_at);
}

export function suggestedNextStepDate(
  pursuit: Pursuit,
  steps: PursuitStep[],
  tasks: CrmTask[],
  now: Date = new Date(),
): string {
  const anchor = stepAnchorDate(pursuit, steps);
  const offsets = CADENCE_DAYS[pursuit.current_step];
  const candidates = offsets.map((offset) => addDays(anchor, offset));
  const today = now.toISOString().slice(0, 10);

  const used = new Set<string>();
  for (const task of tasks) {
    if (
      task.pursuit_id === pursuit.id &&
      task.status === "open" &&
      task.due_date !== null
    ) {
      used.add(task.due_date);
    }
  }

  for (const candidate of candidates) {
    if (candidate >= today && !used.has(candidate)) {
      return candidate;
    }
  }

  const finalInterval =
    offsets.length > 1
      ? offsets[offsets.length - 1] - offsets[offsets.length - 2]
      : 7;

  let date = candidates[candidates.length - 1];
  while (date < today || used.has(date)) {
    date = addDays(date, finalInterval);
  }
  return date;
}
