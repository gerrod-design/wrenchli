import type {
  PartnerCategory,
  PartnerCriticality,
  PartnerStatus,
  ProofPoint,
  ProofPointStatus,
  StrategicPartner,
  ValuationGoal,
  ValuationGoalKind,
} from "./types";

export const GOAL_KIND_LABELS: Record<ValuationGoalKind, string> = {
  current: "Current value",
  target: "Goal",
  accelerated: "Accelerated",
  stretch: "Stretch",
  exit_reference: "Exit reference",
};

export function goalKindLabel(kind: string): string {
  return GOAL_KIND_LABELS[kind as ValuationGoalKind] ?? kind;
}

export const PROOF_STATUS_LABELS: Record<ProofPointStatus, string> = {
  pending: "Pending",
  at_risk: "At risk",
  met: "Met",
  missed: "Missed",
};

export function proofStatusLabel(status: ProofPointStatus | string): string {
  return PROOF_STATUS_LABELS[status as ProofPointStatus] ?? status;
}

export const CRITICALITY_LABELS: Record<PartnerCriticality, string> = {
  mission_critical: "Mission Critical",
  strategic: "Strategic",
  core: "Core",
  standard: "Standard",
};

export function criticalityLabel(criticality: PartnerCriticality | string): string {
  return CRITICALITY_LABELS[criticality as PartnerCriticality] ?? criticality;
}

export const CRITICALITY_ORDER: PartnerCriticality[] = [
  "mission_critical",
  "strategic",
  "core",
  "standard",
];

export function criticalityRank(criticality: PartnerCriticality | string): number {
  const index = CRITICALITY_ORDER.indexOf(criticality as PartnerCriticality);
  return index === -1 ? CRITICALITY_ORDER.length : index;
}

export const PARTNER_CATEGORY_LABELS: Record<PartnerCategory, string> = {
  data: "Data",
  capacity_workflow: "Capacity and workflow",
  distribution: "Distribution",
  financing_warranty: "Financing and warranty",
  dealer_access: "Dealer access",
  shop_anchor: "Shop anchors",
  credibility_capital: "Credibility and capital",
};

export function partnerCategoryLabel(category: PartnerCategory | string): string {
  return PARTNER_CATEGORY_LABELS[category as PartnerCategory] ?? category;
}

export const PARTNER_CATEGORY_ORDER: PartnerCategory[] = [
  "data",
  "capacity_workflow",
  "distribution",
  "financing_warranty",
  "dealer_access",
  "shop_anchor",
  "credibility_capital",
];

export const PARTNER_STATUS_LABELS: Record<PartnerStatus, string> = {
  prospect: "Prospect",
  in_talks: "In talks",
  committed: "Committed",
  signed: "Signed",
  paused: "Paused",
  dropped: "Dropped",
};

export function partnerStatusLabel(status: PartnerStatus | string): string {
  return PARTNER_STATUS_LABELS[status as PartnerStatus] ?? status;
}

export function isOverdue(
  point: Pick<ProofPoint, "due_date" | "status">,
  today: string,
): boolean {
  return (
    point.status !== "met" &&
    point.status !== "missed" &&
    point.due_date < today
  );
}

export function displayStatus(
  point: Pick<ProofPoint, "due_date" | "status">,
  today: string,
): "met" | "missed" | "overdue" | "at_risk" | "pending" {
  if (point.status === "met") return "met";
  if (point.status === "missed") return "missed";
  if (isOverdue(point, today)) return "overdue";
  return point.status === "at_risk" ? "at_risk" : "pending";
}

export function groupProofPointsByGate(
  points: ProofPoint[],
): { dueDate: string; points: ProofPoint[] }[] {
  const groups = new Map<string, ProofPoint[]>();

  for (const point of points) {
    const group = groups.get(point.due_date);
    if (group) {
      group.push(point);
    } else {
      groups.set(point.due_date, [point]);
    }
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([dueDate, groupPoints]) => ({
      dueDate,
      points: [...groupPoints].sort(
        (a, b) =>
          a.sort_order - b.sort_order || a.label.localeCompare(b.label),
      ),
    }));
}

export function gateProgress(
  points: ProofPoint[],
  today: string,
): {
  dueDate: string;
  total: number;
  met: number;
  atRisk: number;
  overdue: number;
  missed: number;
  pending: number;
}[] {
  return groupProofPointsByGate(points).map((group) => {
    const row = {
      dueDate: group.dueDate,
      total: group.points.length,
      met: 0,
      atRisk: 0,
      overdue: 0,
      missed: 0,
      pending: 0,
    };

    for (const point of group.points) {
      const status = displayStatus(point, today);
      if (status === "met") row.met += 1;
      else if (status === "at_risk") row.atRisk += 1;
      else if (status === "overdue") row.overdue += 1;
      else if (status === "missed") row.missed += 1;
      else row.pending += 1;
    }

    return row;
  });
}

export function groupPartnersByCategory(
  partners: StrategicPartner[],
): { category: PartnerCategory; partners: StrategicPartner[] }[] {
  return PARTNER_CATEGORY_ORDER.map((category) => ({
    category,
    partners: partners
      .filter((partner) => partner.category === category)
      .sort(
        (a, b) =>
          criticalityRank(a.criticality) - criticalityRank(b.criticality) ||
          a.name.localeCompare(b.name),
      ),
  })).filter((group) => group.partners.length > 0);
}

export function formatMoney(
  value: number | string | null | undefined,
): string {
  if (value === null || value === undefined) return "Not set";

  const amount = Number(value);
  if (!Number.isFinite(amount)) return "Not set";

  if (amount >= 1_000_000) {
    const millions = (amount / 1_000_000)
      .toFixed(1)
      .replace(/\.0$/, "");
    return `$${millions}M`;
  }

  if (amount >= 1_000) {
    return `$${Math.round(amount / 1_000)}K`;
  }

  return `$${amount.toLocaleString("en-US")}`;
}

export function linkedProofCount(
  goalId: string,
  points: Pick<ProofPoint, "goal_id">[],
): number {
  return points.filter((point) => point.goal_id === goalId).length;
}

export function lastProofDueDate(
  points: Pick<ProofPoint, "due_date">[],
): string | null {
  if (points.length === 0) return null;

  let latest = points[0].due_date;
  for (const point of points.slice(1)) {
    if (point.due_date > latest) latest = point.due_date;
  }
  return latest;
}

export function goalBeyondProofHorizon(
  goal: Pick<ValuationGoal, "target_date">,
  points: Pick<ProofPoint, "due_date">[],
): boolean {
  if (!goal.target_date) return false;
  const lastDueDate = lastProofDueDate(points);
  return lastDueDate !== null && goal.target_date > lastDueDate;
}
