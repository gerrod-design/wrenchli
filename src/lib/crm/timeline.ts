// The shop record's history used to be touches only; this module merges touches,
// referral outcomes, and stage changes (approved step-change requests and completed
// pursuit steps) into one chronological, filterable timeline.

import type {
  Outcome,
  PursuitStep,
  StepChangeRequest,
  Touch,
} from "./types";

export type TimelineEntryType =
  | "call"
  | "visit"
  | "note"
  | "outcome"
  | "stage_change";

export interface TimelineEntry {
  id: string;
  at: string;
  type: TimelineEntryType;
  title: string;
  detail: string | null;
}

export type TimelineFilter =
  | "all"
  | "notes"
  | "calls"
  | "visits"
  | "outcomes"
  | "stage_changes";

export const TIMELINE_FILTERS: { value: TimelineFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "notes", label: "Notes" },
  { value: "calls", label: "Calls" },
  { value: "visits", label: "Visits" },
  { value: "outcomes", label: "Outcomes" },
  { value: "stage_changes", label: "Stage changes" },
];

const TOUCH_DISPLAY: Record<
  Touch["kind"],
  { type: TimelineEntryType; title: string }
> = {
  call: { type: "call", title: "Call" },
  visit: { type: "visit", title: "Visit" },
  email: { type: "note", title: "Email" },
  intro: { type: "note", title: "Introduction" },
  message: { type: "note", title: "Message" },
  other: { type: "note", title: "Note" },
};

const FILTER_TYPES: Record<
  Exclude<TimelineFilter, "all">,
  TimelineEntryType
> = {
  notes: "note",
  calls: "call",
  visits: "visit",
  outcomes: "outcome",
  stage_changes: "stage_change",
};

function compareEntries(a: TimelineEntry, b: TimelineEntry): number {
  const timeDifference = Date.parse(b.at) - Date.parse(a.at);

  if (!Number.isNaN(timeDifference) && timeDifference !== 0) {
    return timeDifference;
  }

  if (Number.isNaN(timeDifference) && a.at !== b.at) {
    return b.at.localeCompare(a.at);
  }

  return a.id.localeCompare(b.id);
}

export function buildTimeline(input: {
  touches: Touch[];
  outcomes: Outcome[];
  stepChanges: StepChangeRequest[];
  steps: PursuitStep[];
}): TimelineEntry[] {
  const entries: TimelineEntry[] = [];

  for (const touch of input.touches) {
    const display = TOUCH_DISPLAY[touch.kind];
    entries.push({
      id: `touch-${touch.id}`,
      at: touch.occurred_at,
      type: display.type,
      title: display.title,
      detail: touch.notes,
    });
  }

  for (const outcome of input.outcomes) {
    entries.push({
      id: `outcome-${outcome.id}`,
      at: outcome.completed_at ?? outcome.sent_at ?? outcome.created_at,
      type: "outcome",
      title: `Referral ${outcome.status.replace(/_/g, " ")}`,
      detail: outcome.reason,
    });
  }

  for (const change of input.stepChanges) {
    if (change.status !== "approved") continue;

    entries.push({
      id: `stepchange-${change.id}`,
      at: change.decided_at ?? change.requested_at,
      type: "stage_change",
      title: `Step change: ${change.from_step} → ${change.to_step}`,
      detail: change.decision_note ?? change.artifact_note,
    });
  }

  for (const step of input.steps) {
    entries.push({
      id: `step-${step.id}`,
      at: step.completed_at,
      type: "stage_change",
      title: `Step completed: ${step.step}`,
      detail: step.artifact_note,
    });
  }

  return entries.sort(compareEntries);
}

export function filterTimeline(
  entries: TimelineEntry[],
  filter: TimelineFilter,
): TimelineEntry[] {
  if (filter === "all") {
    return [...entries];
  }

  const type = FILTER_TYPES[filter];
  return entries.filter((entry) => entry.type === type);
}
