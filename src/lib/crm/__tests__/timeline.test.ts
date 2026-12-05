import { describe, expect, it } from "vitest";
import {
  buildTimeline,
  filterTimeline,
  type TimelineEntry,
  type TimelineFilter,
} from "../timeline";
import type {
  Outcome,
  PursuitStep,
  StepChangeRequest,
  Touch,
} from "../types";

function makeTouch(overrides: Partial<Touch> = {}): Touch {
  return {
    id: "touch-1",
    shop_id: "shop-1",
    pursuit_id: null,
    person_id: null,
    recorded_by: null,
    created_at: "2025-01-01T12:00:00.000Z",
    kind: "other",
    occurred_at: "2025-01-01T12:00:00.000Z",
    notes: null,
    ...overrides,
  };
}

function makeOutcome(overrides: Partial<Outcome> = {}): Outcome {
  return {
    id: "outcome-1",
    shop_id: "shop-1",
    pursuit_id: null,
    referral_ref: null,
    owner_confirmed: false,
    confirmed_at: null,
    updated_at: "2025-01-01T12:00:00.000Z",
    status: "sent",
    reason: null,
    sent_at: null,
    completed_at: null,
    created_at: "2025-01-01T12:00:00.000Z",
    ...overrides,
  };
}

function makeStepChange(
  overrides: Partial<StepChangeRequest> = {},
): StepChangeRequest {
  return {
    id: "change-1",
    pursuit_id: "pursuit-1",
    artifact_url: null,
    requested_by: null,
    decided_by: null,
    from_step: "target",
    to_step: "qualify",
    artifact_note: "Qualification artifact",
    status: "pending",
    requested_at: "2025-01-01T12:00:00.000Z",
    decided_at: null,
    decision_note: null,
    ...overrides,
  };
}

function makeStep(overrides: Partial<PursuitStep> = {}): PursuitStep {
  return {
    id: "step-1",
    pursuit_id: "pursuit-1",
    artifact_url: null,
    recorded_by: null,
    step: "qualify",
    artifact_note: null,
    completed_at: "2025-01-01T12:00:00.000Z",
    ...overrides,
  };
}

function build(overrides: {
  touches?: Touch[];
  outcomes?: Outcome[];
  stepChanges?: StepChangeRequest[];
  steps?: PursuitStep[];
} = {}): TimelineEntry[] {
  return buildTimeline({
    touches: overrides.touches ?? [],
    outcomes: overrides.outcomes ?? [],
    stepChanges: overrides.stepChanges ?? [],
    steps: overrides.steps ?? [],
  });
}

const touchCases: Array<
  [Touch["kind"], TimelineEntry["type"], string]
> = [
  ["call", "call", "Call"],
  ["visit", "visit", "Visit"],
  ["email", "note", "Email"],
  ["intro", "note", "Introduction"],
  ["message", "note", "Message"],
  ["other", "note", "Note"],
];

describe("buildTimeline", () => {
  it.each(touchCases)("maps %s touches", (kind, type, title) => {
    const [entry] = build({
      touches: [
        makeTouch({
          id: "touch-1",
          kind,
          occurred_at: "2025-01-02T10:30:00.000Z",
          notes: "Touch notes",
        }),
      ],
    });

    expect(entry).toEqual({
      id: "touch-touch-1",
      at: "2025-01-02T10:30:00.000Z",
      type,
      title,
      detail: "Touch notes",
    });
  });

  it("prefers completed_at, then sent_at, then created_at for outcomes", () => {
    const entries = build({
      outcomes: [
        makeOutcome({
          id: "completed",
          status: "completed",
          reason: "Work completed",
          created_at: "2025-02-01T09:00:00.000Z",
          sent_at: "2025-02-02T09:00:00.000Z",
          completed_at: "2025-02-03T09:00:00.000Z",
        }),
        makeOutcome({
          id: "sent",
          status: "accepted",
          created_at: "2025-02-01T10:00:00.000Z",
          sent_at: "2025-02-02T10:00:00.000Z",
        }),
        makeOutcome({
          id: "created",
          status: "not_completed",
          reason: "No response",
          created_at: "2025-02-01T11:00:00.000Z",
        }),
      ],
    });
    const byId = new Map(entries.map((entry) => [entry.id, entry]));

    expect(byId.get("outcome-completed")).toMatchObject({
      at: "2025-02-03T09:00:00.000Z",
      type: "outcome",
      title: "Referral completed",
      detail: "Work completed",
    });
    expect(byId.get("outcome-sent")).toMatchObject({
      at: "2025-02-02T10:00:00.000Z",
      title: "Referral accepted",
    });
    expect(byId.get("outcome-created")).toMatchObject({
      at: "2025-02-01T11:00:00.000Z",
      title: "Referral not completed",
      detail: "No response",
    });
  });

  it("includes approved step changes but excludes pending and rejected ones", () => {
    const entries = build({
      stepChanges: [
        makeStepChange({ id: "pending", status: "pending" }),
        makeStepChange({
          id: "rejected",
          status: "rejected",
          decided_at: "2025-03-02T12:00:00.000Z",
          decision_note: "Not approved",
        }),
        makeStepChange({
          id: "approved",
          status: "approved",
          from_step: "design",
          to_step: "sign",
          requested_at: "2025-03-01T12:00:00.000Z",
          decided_at: "2025-03-03T12:00:00.000Z",
          artifact_note: "Sign artifact",
          decision_note: "Approved by manager",
        }),
      ],
    });

    expect(entries).toEqual([
      {
        id: "stepchange-approved",
        at: "2025-03-03T12:00:00.000Z",
        type: "stage_change",
        title: "Step change: design → sign",
        detail: "Approved by manager",
      },
    ]);
  });

  it("maps completed pursuit steps to stage changes", () => {
    const entries = build({
      steps: [
        makeStep({
          id: "qualified",
          step: "qualify",
          artifact_note: "Qualification recorded",
          completed_at: "2025-04-01T12:00:00.000Z",
        }),
      ],
    });

    expect(entries).toEqual([
      {
        id: "step-qualified",
        at: "2025-04-01T12:00:00.000Z",
        type: "stage_change",
        title: "Step completed: qualify",
        detail: "Qualification recorded",
      },
    ]);
  });

  it("sorts newest first and breaks timestamp ties by id ascending", () => {
    const tiedAt = "2025-05-02T12:00:00.000Z";
    const entries = build({
      touches: [
        makeTouch({ id: "b", kind: "call", occurred_at: tiedAt }),
        makeTouch({ id: "a", kind: "email", occurred_at: tiedAt }),
      ],
      outcomes: [
        makeOutcome({
          id: "newest",
          completed_at: "2025-05-03T12:00:00.000Z",
        }),
      ],
      steps: [
        makeStep({
          id: "oldest",
          completed_at: "2025-05-01T12:00:00.000Z",
        }),
      ],
    });

    expect(entries.map((entry) => entry.id)).toEqual([
      "outcome-newest",
      "touch-a",
      "touch-b",
      "step-oldest",
    ]);
  });
});

const filterableEntries: TimelineEntry[] = [
  {
    id: "note-1",
    at: "2025-06-06T12:00:00.000Z",
    type: "note",
    title: "Email",
    detail: null,
  },
  {
    id: "call-1",
    at: "2025-06-05T12:00:00.000Z",
    type: "call",
    title: "Call",
    detail: null,
  },
  {
    id: "visit-1",
    at: "2025-06-04T12:00:00.000Z",
    type: "visit",
    title: "Visit",
    detail: null,
  },
  {
    id: "outcome-1",
    at: "2025-06-03T12:00:00.000Z",
    type: "outcome",
    title: "Referral sent",
    detail: null,
  },
  {
    id: "stage-1",
    at: "2025-06-02T12:00:00.000Z",
    type: "stage_change",
    title: "Step completed: qualify",
    detail: null,
  },
  {
    id: "note-2",
    at: "2025-06-01T12:00:00.000Z",
    type: "note",
    title: "Note",
    detail: null,
  },
];

const filterCases: Array<{ filter: TimelineFilter; ids: string[] }> = [
  {
    filter: "all",
    ids: ["note-1", "call-1", "visit-1", "outcome-1", "stage-1", "note-2"],
  },
  { filter: "notes", ids: ["note-1", "note-2"] },
  { filter: "calls", ids: ["call-1"] },
  { filter: "visits", ids: ["visit-1"] },
  { filter: "outcomes", ids: ["outcome-1"] },
  { filter: "stage_changes", ids: ["stage-1"] },
];

describe("filterTimeline", () => {
  it.each(filterCases)("applies the $filter filter", ({ filter, ids }) => {
    expect(
      filterTimeline(filterableEntries, filter).map((entry) => entry.id),
    ).toEqual(ids);
  });

  it("does not mutate its input or return the input array", () => {
    const input = filterableEntries.map((entry) => ({ ...entry }));
    const snapshot = input.map((entry) => ({ ...entry }));

    const calls = filterTimeline(input, "calls");
    expect(input).toEqual(snapshot);
    expect(calls).toEqual([input[1]]);

    calls.pop();
    expect(input).toEqual(snapshot);

    const all = filterTimeline(input, "all");
    expect(all).toEqual(snapshot);
    expect(all).not.toBe(input);
  });
});
