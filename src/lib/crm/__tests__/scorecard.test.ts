import { describe, expect, it } from "vitest";
import {
  CRITICALITY_LABELS,
  CRITICALITY_ORDER,
  GOAL_KIND_LABELS,
  PARTNER_CATEGORY_LABELS,
  PARTNER_CATEGORY_ORDER,
  PARTNER_STATUS_LABELS,
  PROOF_STATUS_LABELS,
  criticalityLabel,
  criticalityRank,
  displayStatus,
  formatMoney,
  gateProgress,
  goalBeyondProofHorizon,
  goalKindLabel,
  groupPartnersByCategory,
  groupProofPointsByGate,
  isOverdue,
  lastProofDueDate,
  linkedProofCount,
  partnerCategoryLabel,
  partnerStatusLabel,
  proofStatusLabel,
} from "../scorecard";
import type {
  ProofPoint,
  StrategicPartner,
  ValuationGoal,
} from "../types";

const TODAY = "2027-02-01";

function makeGoal(overrides: Partial<ValuationGoal> = {}): ValuationGoal {
  return {
    id: "goal-1",
    slug: "goal-1",
    kind: "target",
    basis: "goal_planning",
    label: "Goal",
    target_value: 10_000_000,
    target_date: "2027-12-31",
    as_of: null,
    note: null,
    sort_order: 0,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeProofPoint(overrides: Partial<ProofPoint> = {}): ProofPoint {
  return {
    id: "proof-1",
    slug: "proof-1",
    goal_id: "goal-1",
    label: "Proof point",
    detail: null,
    measure_label: null,
    target_count: null,
    actual_count: null,
    due_date: "2027-02-15",
    status: "pending",
    evidence: null,
    achieved_on: null,
    status_updated_at: "2027-01-01T00:00:00Z",
    sort_order: 0,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function makePartner(
  overrides: Partial<StrategicPartner> = {},
): StrategicPartner {
  return {
    id: "partner-1",
    name: "Partner",
    category: "data",
    criticality: "standard",
    goal_id: null,
    proof_point_id: null,
    owner_label: null,
    next_step: null,
    target_date: null,
    status: "prospect",
    placeholder: false,
    notes: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function makePartnerFixture(): StrategicPartner[] {
  return [
    makePartner({
      id: "distribution",
      name: "Distributor",
      category: "distribution",
      criticality: "standard",
    }),
    makePartner({
      id: "data-z",
      name: "Zeta",
      category: "data",
      criticality: "core",
    }),
    makePartner({
      id: "shop",
      name: "Shop",
      category: "shop_anchor",
      criticality: "core",
    }),
    makePartner({
      id: "data-beta",
      name: "Beta",
      category: "data",
      criticality: "mission_critical",
    }),
    makePartner({
      id: "data-alpha",
      name: "Alpha",
      category: "data",
      criticality: "mission_critical",
    }),
  ];
}

describe("scorecard labels", () => {
  it("defines every goal kind label and falls back for unknown kinds", () => {
    expect(GOAL_KIND_LABELS).toEqual({
      current: "Current value",
      target: "Goal",
      accelerated: "Accelerated",
      stretch: "Stretch",
      exit_reference: "Exit reference",
    });
    expect(goalKindLabel("target")).toBe("Goal");
    expect(goalKindLabel("unknown_kind")).toBe("unknown_kind");
  });

  it("defines every proof status label", () => {
    expect(PROOF_STATUS_LABELS).toEqual({
      pending: "Pending",
      at_risk: "At risk",
      met: "Met",
      missed: "Missed",
    });
    expect(proofStatusLabel("at_risk")).toBe("At risk");
    expect(proofStatusLabel("met")).toBe("Met");
  });

  it("defines every criticality label", () => {
    expect(CRITICALITY_LABELS).toEqual({
      mission_critical: "Mission Critical",
      strategic: "Strategic",
      core: "Core",
      standard: "Standard",
    });
    expect(criticalityLabel("mission_critical")).toBe("Mission Critical");
    expect(criticalityLabel("standard")).toBe("Standard");
  });

  it("orders criticalities and ranks unknown values last", () => {
    expect(CRITICALITY_ORDER).toEqual([
      "mission_critical",
      "strategic",
      "core",
      "standard",
    ]);
    expect(criticalityRank("mission_critical")).toBe(0);
    expect(criticalityRank("strategic")).toBe(1);
    expect(criticalityRank("core")).toBe(2);
    expect(criticalityRank("standard")).toBe(3);
    expect(criticalityRank("unknown")).toBeGreaterThan(
      criticalityRank("standard"),
    );
  });

  it("defines every partner category label in canonical order", () => {
    expect(PARTNER_CATEGORY_LABELS).toEqual({
      data: "Data",
      capacity_workflow: "Capacity and workflow",
      distribution: "Distribution",
      financing_warranty: "Financing and warranty",
      dealer_access: "Dealer access",
      shop_anchor: "Shop anchors",
      credibility_capital: "Credibility and capital",
    });
    expect(PARTNER_CATEGORY_ORDER).toEqual([
      "data",
      "capacity_workflow",
      "distribution",
      "financing_warranty",
      "dealer_access",
      "shop_anchor",
      "credibility_capital",
    ]);
    expect(partnerCategoryLabel("capacity_workflow")).toBe(
      "Capacity and workflow",
    );
    expect(partnerCategoryLabel("credibility_capital")).toBe(
      "Credibility and capital",
    );
  });

  it("defines every partner status label", () => {
    expect(PARTNER_STATUS_LABELS).toEqual({
      prospect: "Prospect",
      in_talks: "In talks",
      committed: "Committed",
      signed: "Signed",
      paused: "Paused",
      dropped: "Dropped",
    });
    expect(partnerStatusLabel("in_talks")).toBe("In talks");
    expect(partnerStatusLabel("signed")).toBe("Signed");
  });
});

describe("proof point status", () => {
  it("marks pending and at-risk points before today as overdue", () => {
    expect(
      isOverdue(
        { due_date: "2027-01-31", status: "pending" },
        TODAY,
      ),
    ).toBe(true);
    expect(
      isOverdue(
        { due_date: "2026-12-31", status: "at_risk" },
        TODAY,
      ),
    ).toBe(true);
  });

  it("does not mark points due today or later as overdue", () => {
    expect(
      isOverdue({ due_date: TODAY, status: "pending" }, TODAY),
    ).toBe(false);
    expect(
      isOverdue(
        { due_date: "2027-02-02", status: "at_risk" },
        TODAY,
      ),
    ).toBe(false);
  });

  it("does not derive overdue for recorded met or missed outcomes", () => {
    expect(
      isOverdue({ due_date: "2027-01-01", status: "met" }, TODAY),
    ).toBe(false);
    expect(
      isOverdue({ due_date: "2027-01-01", status: "missed" }, TODAY),
    ).toBe(false);
  });

  it("passes met and missed display statuses through", () => {
    expect(
      displayStatus(
        { due_date: "2027-01-01", status: "met" },
        TODAY,
      ),
    ).toBe("met");
    expect(
      displayStatus(
        { due_date: "2027-03-01", status: "missed" },
        TODAY,
      ),
    ).toBe("missed");
  });

  it("derives overdue for pending and at-risk points past due", () => {
    expect(
      displayStatus(
        { due_date: "2027-01-31", status: "pending" },
        TODAY,
      ),
    ).toBe("overdue");
    expect(
      displayStatus(
        { due_date: "2027-01-31", status: "at_risk" },
        TODAY,
      ),
    ).toBe("overdue");
  });

  it("preserves pending and at-risk statuses when not overdue", () => {
    expect(
      displayStatus(
        { due_date: TODAY, status: "pending" },
        TODAY,
      ),
    ).toBe("pending");
    expect(
      displayStatus(
        { due_date: "2027-02-02", status: "at_risk" },
        TODAY,
      ),
    ).toBe("at_risk");
  });
});

describe("proof point gates", () => {
  it("groups by due date and sorts groups and their points", () => {
    const points = [
      makeProofPoint({
        id: "p1",
        due_date: "2027-03-01",
        label: "Beta",
        sort_order: 2,
      }),
      makeProofPoint({
        id: "p2",
        due_date: "2027-01-15",
        label: "Zed",
        sort_order: 2,
      }),
      makeProofPoint({
        id: "p3",
        due_date: "2027-01-15",
        label: "Alpha",
        sort_order: 1,
      }),
      makeProofPoint({
        id: "p4",
        due_date: "2027-01-15",
        label: "Able",
        sort_order: 2,
      }),
    ];

    const groups = groupProofPointsByGate(points);

    expect(groups.map((group) => group.dueDate)).toEqual([
      "2027-01-15",
      "2027-03-01",
    ]);
    expect(groups[0].points.map((point) => point.id)).toEqual([
      "p3",
      "p4",
      "p2",
    ]);
    expect(groups[1].points.map((point) => point.id)).toEqual(["p1"]);
  });

  it("counts display-status buckets across mixed gates", () => {
    const points = [
      makeProofPoint({
        id: "overdue-pending",
        due_date: "2027-01-15",
        status: "pending",
      }),
      makeProofPoint({
        id: "overdue-at-risk",
        due_date: "2027-01-15",
        status: "at_risk",
      }),
      makeProofPoint({
        id: "met",
        due_date: "2027-01-15",
        status: "met",
      }),
      makeProofPoint({
        id: "missed",
        due_date: "2027-01-15",
        status: "missed",
      }),
      makeProofPoint({
        id: "due-today",
        due_date: TODAY,
        status: "pending",
      }),
      makeProofPoint({
        id: "future-at-risk",
        due_date: "2027-02-15",
        status: "at_risk",
      }),
      makeProofPoint({
        id: "future-met",
        due_date: "2027-02-15",
        status: "met",
      }),
    ];

    expect(gateProgress(points, TODAY)).toEqual([
      {
        dueDate: "2027-01-15",
        total: 4,
        met: 1,
        atRisk: 0,
        overdue: 2,
        missed: 1,
        pending: 0,
      },
      {
        dueDate: TODAY,
        total: 1,
        met: 0,
        atRisk: 0,
        overdue: 0,
        missed: 0,
        pending: 1,
      },
      {
        dueDate: "2027-02-15",
        total: 2,
        met: 1,
        atRisk: 1,
        overdue: 0,
        missed: 0,
        pending: 0,
      },
    ]);
  });
});

describe("strategic partner grouping", () => {
  it("uses canonical category order and omits empty categories", () => {
    const groups = groupPartnersByCategory(makePartnerFixture());

    expect(groups.map((group) => group.category)).toEqual([
      "data",
      "distribution",
      "shop_anchor",
    ]);
  });

  it("sorts partners by criticality rank and then name", () => {
    const groups = groupPartnersByCategory(makePartnerFixture());
    const dataGroup = groups.find((group) => group.category === "data");

    expect(dataGroup?.partners.map((partner) => partner.id)).toEqual([
      "data-alpha",
      "data-beta",
      "data-z",
    ]);
  });
});

describe("scorecard formatting and goal helpers", () => {
  it("formats unset and invalid money values as Not set", () => {
    expect(formatMoney(null)).toBe("Not set");
    expect(formatMoney(undefined)).toBe("Not set");
    expect(formatMoney(Number.NaN)).toBe("Not set");
  });

  it("formats zero and values below one thousand with commas", () => {
    expect(formatMoney(0)).toBe("$0");
    expect(formatMoney(999)).toBe("$999");
  });

  it("formats rounded thousands", () => {
    expect(formatMoney(250000)).toBe("$250K");
  });

  it("formats trimmed one-decimal millions", () => {
    expect(formatMoney(1500000)).toBe("$1.5M");
    expect(formatMoney(10000000)).toBe("$10M");
    expect(formatMoney(80000000)).toBe("$80M");
  });

  it("coerces numeric strings before formatting", () => {
    expect(formatMoney("40000000")).toBe("$40M");
  });

  it("counts proof points linked to a goal", () => {
    const points = [
      makeProofPoint({ id: "p1", goal_id: "goal-1" }),
      makeProofPoint({ id: "p2", goal_id: "goal-2" }),
      makeProofPoint({ id: "p3", goal_id: "goal-1" }),
      makeProofPoint({ id: "p4", goal_id: null }),
    ];

    expect(linkedProofCount("goal-1", points)).toBe(2);
    expect(linkedProofCount("goal-3", points)).toBe(0);
  });

  it("returns null for the last proof due date when there are no points", () => {
    expect(lastProofDueDate([])).toBeNull();
  });

  it("returns the maximum proof due date", () => {
    const points = [
      makeProofPoint({ id: "p1", due_date: "2027-05-01" }),
      makeProofPoint({ id: "p2", due_date: "2027-03-01" }),
      makeProofPoint({ id: "p3", due_date: "2027-04-01" }),
    ];

    expect(lastProofDueDate(points)).toBe("2027-05-01");
  });

  it("flags a goal target beyond the final proof due date", () => {
    const goal = makeGoal({ target_date: "2028-01-01" });
    const points = [makeProofPoint({ due_date: "2027-06-01" })];

    expect(goalBeyondProofHorizon(goal, points)).toBe(true);
  });

  it("does not flag goals on or before the final proof due date", () => {
    const points = [
      makeProofPoint({ id: "p1", due_date: "2027-06-01" }),
      makeProofPoint({ id: "p2", due_date: "2027-09-01" }),
    ];

    expect(
      goalBeyondProofHorizon(
        makeGoal({ target_date: "2027-09-01" }),
        points,
      ),
    ).toBe(false);
    expect(
      goalBeyondProofHorizon(
        makeGoal({ target_date: "2027-08-01" }),
        points,
      ),
    ).toBe(false);
  });

  it("does not flag goals with a null target or no proof points", () => {
    const points = [makeProofPoint({ due_date: "2027-06-01" })];

    expect(
      goalBeyondProofHorizon(makeGoal({ target_date: null }), points),
    ).toBe(false);
    expect(
      goalBeyondProofHorizon(
        makeGoal({ target_date: "2028-01-01" }),
        [],
      ),
    ).toBe(false);
  });
});
