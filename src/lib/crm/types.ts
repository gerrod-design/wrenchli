// Wrenchli CRM v1 — hand-written types for the `crm` schema.
// The generated Supabase types (src/integrations/supabase/types.ts) cover the
// public schema only; the CRM module keeps its own types so it stays
// carvable as a unit.

export const LIFECYCLE_STEPS = [
  "target",
  "engage",
  "qualify",
  "design",
  "sign",
  "activate",
  "prove",
  "expand",
  "renew",
] as const;

export type LifecycleStep = (typeof LIFECYCLE_STEPS)[number];

export const STEP_ARTIFACTS: Record<LifecycleStep, string> = {
  target: "Target record: why this account fits, its segment, and the pursue / defer / walk-away decision with the reason.",
  engage: "First touches and the introduction path used, with dates and who made contact.",
  qualify: "Fit, readiness, and timing notes, and the decision to open a pursuit or defer.",
  design: "Pilot design and the success criteria both sides agree to.",
  sign: "The signed pilot agreement.",
  activate: "Onboarding record: champion confirmed, capacity confirmed, shop ready for its first referral.",
  prove: "Scorecard against the agreed success criteria: referrals, owner-confirmed completions, fee state.",
  expand: "A new pursuit record for the expansion, attached to the same account.",
  renew: "The renewal or amendment, with terms carried forward or changed, and the reason.",
};

export type ShopKind = "shop" | "dealer" | "fleet" | "insurer" | "other";
export type PersonRole = "owner" | "champion" | "day_to_day" | "blocker" | "other";
export type PursuitKind = "initial" | "expansion" | "renewal";
export type PursuitStatus = "open" | "won" | "lost" | "deferred" | "closed";
export type TaskStatus = "open" | "done" | "dropped";
export type OutcomeStatus = "sent" | "accepted" | "completed" | "not_completed";
export type TouchKind = "call" | "email" | "visit" | "intro" | "message" | "other";
export type ProfilePlatform = "linkedin" | "facebook" | "instagram" | "x" | "website" | "other";
export type CrmAccessRole = "operator" | "viewer" | "owner";

export interface Shop {
  id: string;
  name: string;
  kind: ShopKind;
  segment: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  capacity_bays: number | null;
  capacity_techs: number | null;
  capacity_weekly_ceiling: number | null;
  capacity_notes: string | null;
  capacity_confirmed_at: string | null;
  service_provider_id: string | null;
  county: string | null;
  brand: string | null;
  google_place_id: string | null;
  google_photo_reference: string | null;
  google_maps_url: string | null;
  street_view_url: string | null;
  photo_source: string | null;
  photo_captured_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Person {
  id: string;
  shop_id: string;
  full_name: string;
  role: PersonRole;
  title: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PersonProfile {
  id: string;
  person_id: string;
  platform: ProfilePlatform;
  handle: string | null;
  url: string | null;
  snapshot: Record<string, unknown> | null;
  snapshot_captured_at: string | null;
}

export interface ShopProfile {
  id: string;
  shop_id: string;
  platform: ProfilePlatform;
  handle: string | null;
  url: string | null;
  snapshot: Record<string, unknown> | null;
  snapshot_captured_at: string | null;
}

export interface Pursuit {
  id: string;
  shop_id: string;
  parent_pursuit_id: string | null;
  kind: PursuitKind;
  title: string;
  status: PursuitStatus;
  current_step: LifecycleStep;
  problem_statement: string | null;
  decision_path: string | null;
  signed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PursuitStep {
  id: string;
  pursuit_id: string;
  step: LifecycleStep;
  artifact_note: string | null;
  artifact_url: string | null;
  completed_at: string;
  recorded_by: string | null;
}

export interface CrmTask {
  id: string;
  pursuit_id: string | null;
  shop_id: string | null;
  description: string;
  owner_label: string | null;
  due_date: string | null;
  status: TaskStatus;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SuccessCriterion {
  id: string;
  pursuit_id: string;
  measure: string;
  target: string | null;
  review_point: string | null;
  result: string | null;
  scored_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Touch {
  id: string;
  shop_id: string;
  pursuit_id: string | null;
  person_id: string | null;
  kind: TouchKind;
  occurred_at: string;
  notes: string | null;
  recorded_by: string | null;
  created_at: string;
}

export interface Outcome {
  id: string;
  shop_id: string;
  pursuit_id: string | null;
  referral_ref: string | null;
  status: OutcomeStatus;
  reason: string | null;
  sent_at: string | null;
  completed_at: string | null;
  owner_confirmed: boolean;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Decline {
  id: string;
  shop_id: string | null;
  pursuit_id: string | null;
  category: string | null;
  reason: string;
  declined_on: string;
  revisit_after: string | null;
  revisit_resolved_at: string | null;
  created_at: string;
}

export type StepChangeStatus = "pending" | "approved" | "rejected";

export interface StepChangeRequest {
  id: string;
  pursuit_id: string;
  from_step: LifecycleStep;
  to_step: LifecycleStep;
  artifact_note: string;
  artifact_url: string | null;
  status: StepChangeStatus;
  requested_by: string | null;
  requested_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
}

export interface ShopReviewSnapshot {
  id: string;
  shop_id: string;
  rating: number | null;
  review_count: number | null;
  source: string;
  themes: string[] | null;
  captured_at: string;
  created_at: string;
}

export interface FeeStateMonthly {
  shop_id: string;
  fee_month: string;
  confirmed_completions: number;
  free_completions: number;
  paid_completions: number;
  fee_owed: number;
  distance_to_cap: number;
}

export interface ShopFeeSummary {
  shop_id: string;
  total_confirmed_completions: number;
  free_completions_remaining: number;
  lifetime_paid_completions: number;
}

export interface RecommendationLog {
  id: string;
  cycle_week: string;
  shop_id: string;
  pursuit_id: string | null;
  recommended_step: LifecycleStep;
  probability: number;
  confidence: number;
  ev_per_hour: number;
  rationale: string;
  evidence: Record<string, unknown> | null;
  proof_point: string;
  proof_point_date: string | null;
  slot: "queue" | "exploration";
  outcome: "succeeded" | "failed" | "superseded" | null;
  outcome_at: string | null;
  created_at: string;
}

/** The board's filter state as stored in a saved view's jsonb. */
export interface SavedViewFilters {
  category: string;
  city: string;
  county: string;
  brand: string;
  search: string;
}

/** A per-user saved view of the pursuit board. */
export interface SavedView {
  id: string;
  user_id: string;
  name: string;
  filters: SavedViewFilters;
  sort: string;
  created_at: string;
  updated_at: string;
}

/** A generated Prepare brief saved back onto the shop profile. */
export interface PrepNote {
  id: string;
  shop_id: string;
  pursuit_id: string | null;
  /** The brief JSON, shaped by lib/crm/prepareBrief.ts PrepareBrief. */
  brief: Record<string, unknown>;
  /** What was and was not pulled for this brief (PrepareCoverage). */
  coverage: Record<string, unknown> | null;
  model: string | null;
  created_by: string | null;
  created_at: string;
}

/** The recommended next move and supporting reasoning for a pursuit call. */
export interface PreCallPlan {
  id: string;
  pursuit_id: string;
  shop_id: string;
  recommended_step: LifecycleStep | null;
  rationale: string | null;
  cheapest_next_observation: string | null;
  what_would_change: string | null;
  created_at: string;
  updated_at: string;
}

/** The kind of outreach captured in a draft. */
export type OutreachKind = "email" | "call_script";

/** A drafted email or call script for a shop. */
export interface OutreachDraft {
  id: string;
  shop_id: string;
  pursuit_id: string | null;
  kind: OutreachKind;
  subject: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

/** The facts an operator may show on a board card, in canonical display order. */
export type BoardCardField = "step" | "capacity" | "staleness" | "rating" | "last_touch" | "next_step" | "reviewed";

/** The per-user board card field choice. */
export interface BoardPreferences {
  user_id: string;
  fields: BoardCardField[];
  created_at: string;
  updated_at: string;
}

/** A shop placed on one week's call list (cycle_week is the Monday, YYYY-MM-DD). */
export interface CallListEntry {
  id: string;
  shop_id: string;
  pursuit_id: string | null;
  cycle_week: string;
  created_at: string;
}

/** One work-queue item marked done by one user on one day. */
export interface QueueCompletion {
  id: string;
  user_id: string;
  item_key: string;
  completed_on: string;
  created_at: string;
}

/** The operator's reviewed mark for a shop. */
export interface ShopReview {
  id: string;
  shop_id: string;
  user_id: string;
  reviewed_at: string;
  created_at: string;
}

/** A valuation planning milestone, from the current baseline through target and exit-reference scenarios. */
export interface ValuationGoal {
  id: string;
  slug: string;
  kind: ValuationGoalKind;
  /** Constrained in the database to goal-planning figures only; never a 409A or fair-market-value record. */
  basis: "goal_planning";
  label: string;
  target_value: number | null;
  target_date: string | null;
  as_of: string | null;
  note: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type ValuationGoalKind =
  | "current"
  | "target"
  | "accelerated"
  | "stretch"
  | "exit_reference";

/** A measurable milestone that provides evidence of progress toward a valuation goal. */
export interface ProofPoint {
  id: string;
  slug: string;
  goal_id: string | null;
  label: string;
  detail: string | null;
  measure_label: string | null;
  target_count: number | null;
  actual_count: number | null;
  due_date: string;
  status: ProofPointStatus;
  evidence: string | null;
  achieved_on: string | null;
  status_updated_at: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type ProofPointStatus = "pending" | "at_risk" | "met" | "missed";

/** An external relationship that can unlock data, distribution, capacity, capital, or credibility. */
export interface StrategicPartner {
  id: string;
  name: string;
  category: PartnerCategory;
  criticality: PartnerCriticality;
  goal_id: string | null;
  proof_point_id: string | null;
  owner_label: string | null;
  next_step: string | null;
  target_date: string | null;
  status: PartnerStatus;
  placeholder: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type PartnerCategory =
  | "data"
  | "capacity_workflow"
  | "distribution"
  | "financing_warranty"
  | "dealer_access"
  | "shop_anchor"
  | "credibility_capital";

export type PartnerCriticality =
  | "mission_critical"
  | "strategic"
  | "core"
  | "standard";

export type PartnerStatus =
  | "prospect"
  | "in_talks"
  | "committed"
  | "signed"
  | "paused"
  | "dropped";

