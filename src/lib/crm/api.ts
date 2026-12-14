// CRM data access. Everything goes through the `crm` schema with the
// signed-in user's session; Row Level Security (crm.access) decides what
// comes back. There is no anon path: without a session, and without an
// access row, every query returns nothing.

import { supabase } from "@/integrations/supabase/client";
import type { PrepareBrief, PrepareRequest } from "./prepareBrief";
import type {
  BoardCardField,
  BoardPreferences,
  CallListEntry,
  CrmAccessRole,
  CrmTask,
  Decline,
  FeeStateMonthly,
  Outcome,
  Person,
  PersonProfile,
  Pursuit,
  PursuitStep,
  QueueCompletion,
  Shop,
  SavedView,
  SavedViewFilters,
  ShopFeeSummary,
  ShopProfile,
  ShopReview,
  ProofPoint,
  StrategicPartner,
  ValuationGoal,
  OutreachDraft,
  PreCallPlan,
  PrepNote,
  RecommendationLog,
  ShopReviewSnapshot,
  StepChangeRequest,
  SuccessCriterion,
  Touch,
} from "./types";

// The generated Database type covers `public` only; the crm schema is
// queried through this narrow, explicitly typed doorway.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const crm = () => (supabase as any).schema("crm");

export interface CrmAccess {
  user_id: string;
  role: CrmAccessRole;
}

/** The signed-in user's own access row, or null when not approved. */
export async function fetchMyAccess(): Promise<CrmAccess | null> {
  const { data, error } = await crm()
    .from("access")
    .select("user_id, role")
    .maybeSingle();
  if (error) throw error;
  return (data as CrmAccess | null) ?? null;
}

export async function fetchShops(): Promise<Shop[]> {
  const { data, error } = await crm().from("shops").select("*").order("name");
  if (error) throw error;
  return (data ?? []) as Shop[];
}

/**
 * Exact total of shop accounts in the target universe. fetchShops is
 * capped by PostgREST's row limit (1,000), so a header total must come
 * from a real count query, never from the loaded page's length.
 */
export async function fetchShopCount(): Promise<number> {
  const { count, error } = await crm()
    .from("shops")
    .select("id", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}

/**
 * Every shop in the target universe, paged past the PostgREST row cap.
 * The prospecting board's filters run against this full set; surfaces
 * that only need a working sample keep using fetchShops.
 */
export async function fetchAllShops(): Promise<Shop[]> {
  const pageSize = 1000;
  const all: Shop[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await crm()
      .from("shops")
      .select("*")
      .order("name")
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const rows = (data ?? []) as Shop[];
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}

export async function fetchShop(id: string): Promise<Shop | null> {
  const { data, error } = await crm().from("shops").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as Shop | null) ?? null;
}

export async function createShop(values: Partial<Shop>): Promise<Shop> {
  const { data, error } = await crm().from("shops").insert(values).select().single();
  if (error) throw error;
  return data as Shop;
}

export async function updateShop(id: string, values: Partial<Shop>): Promise<void> {
  const { error } = await crm().from("shops").update(values).eq("id", id);
  if (error) throw error;
}

export async function fetchPeople(shopId?: string): Promise<Person[]> {
  let q = crm().from("people").select("*").order("full_name");
  if (shopId) q = q.eq("shop_id", shopId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Person[];
}

export async function createPerson(values: Partial<Person>): Promise<Person> {
  const { data, error } = await crm().from("people").insert(values).select().single();
  if (error) throw error;
  return data as Person;
}

export async function fetchPersonProfiles(personId: string): Promise<PersonProfile[]> {
  const { data, error } = await crm()
    .from("person_profiles")
    .select("*")
    .eq("person_id", personId)
    .order("platform");
  if (error) throw error;
  return (data ?? []) as PersonProfile[];
}

export async function fetchShopProfiles(shopId: string): Promise<ShopProfile[]> {
  const { data, error } = await crm()
    .from("shop_profiles")
    .select("*")
    .eq("shop_id", shopId)
    .order("platform");
  if (error) throw error;
  return (data ?? []) as ShopProfile[];
}

export async function createPersonProfile(values: Partial<PersonProfile>): Promise<void> {
  const { error } = await crm().from("person_profiles").insert(values);
  if (error) throw error;
}

export async function createShopProfile(values: Partial<ShopProfile>): Promise<void> {
  const { error } = await crm().from("shop_profiles").insert(values);
  if (error) throw error;
}

/**
 * Fetches all pursuits. PostgREST caps an unranged select at 1,000 rows, so
 * page through the full set to avoid silently truncating older pursuits.
 */
export async function fetchPursuits(): Promise<Pursuit[]> {
  const pageSize = 1000;
  const all: Pursuit[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await crm()
      .from("pursuits")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const rows = (data ?? []) as Pursuit[];
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}

/**
 * Fetches all pursuits for one shop, paging past PostgREST's 1,000-row cap.
 * The shop record page uses this so one shop's pursuits load regardless of
 * where they fall in the global newest-first window.
 */
export async function fetchPursuitsForShop(shopId: string): Promise<Pursuit[]> {
  const pageSize = 1000;
  const all: Pursuit[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await crm()
      .from("pursuits")
      .select("*")
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const rows = (data ?? []) as Pursuit[];
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}

export async function fetchPursuitSteps(pursuitId: string): Promise<PursuitStep[]> {
  const { data, error } = await crm()
    .from("pursuit_steps")
    .select("*")
    .eq("pursuit_id", pursuitId)
    .order("completed_at");
  if (error) throw error;
  return (data ?? []) as PursuitStep[];
}

export async function createPursuit(values: Partial<Pursuit>): Promise<Pursuit> {
  const { data, error } = await crm().from("pursuits").insert(values).select().single();
  if (error) throw error;
  return data as Pursuit;
}

export async function updatePursuit(id: string, values: Partial<Pursuit>): Promise<void> {
  const { error } = await crm().from("pursuits").update(values).eq("id", id);
  if (error) throw error;
}

/**
 * Step changes are approval-gated (Gerrod, Dec 3, 2026): an operator
 * PROPOSES a step change with its artifact; the owner approves or rejects
 * it inside Pulse, and only the approval moves the pursuit. The database
 * enforces this (crm.guard_step_change), so there is no direct path.
 */
export async function proposeStepChange(values: {
  pursuit_id: string;
  from_step: PursuitStep["step"];
  to_step: PursuitStep["step"];
  artifact_note: string;
  artifact_url?: string | null;
}): Promise<void> {
  const { error } = await crm().from("step_change_requests").insert(values);
  if (error) throw error;
}

export async function fetchStepChangeRequests(pursuitId: string): Promise<StepChangeRequest[]> {
  const { data, error } = await crm()
    .from("step_change_requests")
    .select("*")
    .eq("pursuit_id", pursuitId)
    .order("requested_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as StepChangeRequest[];
}

export async function approveStepChange(requestId: string): Promise<void> {
  const { error } = await crm().rpc("approve_step_change", { p_request_id: requestId });
  if (error) throw error;
}

export async function rejectStepChange(requestId: string, note?: string): Promise<void> {
  const { error } = await crm().rpc("reject_step_change", {
    p_request_id: requestId,
    p_note: note ?? null,
  });
  if (error) throw error;
}

export async function fetchReviewSnapshots(shopId: string): Promise<ShopReviewSnapshot[]> {
  const { data, error } = await crm()
    .from("shop_review_snapshots")
    .select("*")
    .eq("shop_id", shopId)
    .order("captured_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ShopReviewSnapshot[];
}

export async function createReviewSnapshot(values: Partial<ShopReviewSnapshot>): Promise<void> {
  const { error } = await crm().from("shop_review_snapshots").insert(values);
  if (error) throw error;
}

export async function fetchTasks(): Promise<CrmTask[]> {
  const { data, error } = await crm()
    .from("tasks")
    .select("*")
    .order("due_date", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as CrmTask[];
}

export async function createTask(values: Partial<CrmTask>): Promise<void> {
  const { error } = await crm().from("tasks").insert(values);
  if (error) throw error;
}

export async function updateTask(id: string, values: Partial<CrmTask>): Promise<void> {
  const { error } = await crm().from("tasks").update(values).eq("id", id);
  if (error) throw error;
}

export async function fetchCriteria(pursuitId: string): Promise<SuccessCriterion[]> {
  const { data, error } = await crm()
    .from("success_criteria")
    .select("*")
    .eq("pursuit_id", pursuitId)
    .order("created_at");
  if (error) throw error;
  return (data ?? []) as SuccessCriterion[];
}

export async function createCriterion(values: Partial<SuccessCriterion>): Promise<void> {
  const { error } = await crm().from("success_criteria").insert(values);
  if (error) throw error;
}

export async function updateCriterion(id: string, values: Partial<SuccessCriterion>): Promise<void> {
  const { error } = await crm().from("success_criteria").update(values).eq("id", id);
  if (error) throw error;
}

export async function fetchTouches(shopId: string): Promise<Touch[]> {
  const { data, error } = await crm()
    .from("touches")
    .select("*")
    .eq("shop_id", shopId)
    .order("occurred_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Touch[];
}

export async function createTouch(values: Partial<Touch>): Promise<void> {
  const { error } = await crm().from("touches").insert(values);
  if (error) throw error;
}

export async function fetchOutcomes(shopId?: string): Promise<Outcome[]> {
  let q = crm().from("outcomes").select("*").order("created_at", { ascending: false });
  if (shopId) q = q.eq("shop_id", shopId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Outcome[];
}

export async function createOutcome(values: Partial<Outcome>): Promise<void> {
  const { error } = await crm().from("outcomes").insert(values);
  if (error) throw error;
}

export async function fetchFeeState(shopId: string): Promise<FeeStateMonthly[]> {
  const { data, error } = await crm()
    .from("fee_state_monthly")
    .select("*")
    .eq("shop_id", shopId)
    .order("fee_month");
  if (error) throw error;
  return (data ?? []) as FeeStateMonthly[];
}

export async function fetchFeeSummary(shopId: string): Promise<ShopFeeSummary | null> {
  const { data, error } = await crm()
    .from("shop_fee_summary")
    .select("*")
    .eq("shop_id", shopId)
    .maybeSingle();
  if (error) throw error;
  return (data as ShopFeeSummary | null) ?? null;
}

export async function fetchDeclines(shopId?: string): Promise<Decline[]> {
  let q = crm().from("declines").select("*").order("declined_on", { ascending: false });
  if (shopId) q = q.eq("shop_id", shopId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Decline[];
}

export async function createDecline(values: Partial<Decline>): Promise<void> {
  const { error } = await crm().from("declines").insert(values);
  if (error) throw error;
}

export async function fetchAllReviewSnapshots(): Promise<ShopReviewSnapshot[]> {
  const { data, error } = await crm()
    .from("shop_review_snapshots")
    .select("*")
    .order("captured_at", { ascending: false })
    .limit(5000);
  if (error) throw error;
  return (data ?? []) as ShopReviewSnapshot[];
}

export async function fetchAllTouches(): Promise<Touch[]> {
  const { data, error } = await crm()
    .from("touches")
    .select("*")
    .order("occurred_at", { ascending: false })
    .limit(5000);
  if (error) throw error;
  return (data ?? []) as Touch[];
}

export async function fetchRecommendationLog(): Promise<RecommendationLog[]> {
  const { data, error } = await crm()
    .from("recommendation_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw error;
  return (data ?? []) as RecommendationLog[];
}

export async function insertRecommendationEntries(
  entries: Partial<RecommendationLog>[],
): Promise<void> {
  if (entries.length === 0) return;
  const { error } = await crm()
    .from("recommendation_log")
    .upsert(entries, { onConflict: "cycle_week,shop_id", ignoreDuplicates: true });
  if (error) throw error;
}

export async function updateRecommendationOutcome(
  id: string,
  outcome: "succeeded" | "failed" | "superseded",
): Promise<void> {
  const { error } = await crm()
    .from("recommendation_log")
    .update({ outcome, outcome_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

export async function fetchSavedViews(): Promise<SavedView[]> {
  const { data, error } = await crm()
    .from("saved_views")
    .select("*")
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SavedView[];
}

export async function createSavedView(values: {
  name: string;
  filters: SavedViewFilters;
  sort: string;
}): Promise<SavedView> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error("Not signed in.");

  const { data, error } = await crm()
    .from("saved_views")
    .insert({ ...values, user_id: userId })
    .select()
    .single();
  if (error) throw error;
  return data as SavedView;
}

export async function deleteSavedView(id: string): Promise<void> {
  const { error } = await crm().from("saved_views").delete().eq("id", id);
  if (error) throw error;
}

export async function fetchPreCallPlans(): Promise<PreCallPlan[]> {
  const { data, error } = await crm()
    .from("pre_call_plans")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as PreCallPlan[];
}

export async function fetchPreCallPlan(
  pursuitId: string
): Promise<PreCallPlan | null> {
  const { data, error } = await crm()
    .from("pre_call_plans")
    .select("*")
    .eq("pursuit_id", pursuitId)
    .maybeSingle();
  if (error) throw error;
  return (data ?? null) as PreCallPlan | null;
}

export async function savePreCallPlan(
  values: Partial<PreCallPlan>
): Promise<PreCallPlan> {
  const { data, error } = await crm()
    .from("pre_call_plans")
    .upsert(values, { onConflict: "pursuit_id" })
    .select()
    .single();
  if (error) throw error;
  return data as PreCallPlan;
}

export async function fetchPrepNotes(shopId: string): Promise<PrepNote[]> {
  const { data, error } = await crm()
    .from("prep_notes")
    .select("*")
    .eq("shop_id", shopId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as PrepNote[];
}

export async function createPrepNote(
  values: Partial<PrepNote>
): Promise<PrepNote> {
  const { data, error } = await crm()
    .from("prep_notes")
    .insert(values)
    .select()
    .single();
  if (error) throw error;
  return data as PrepNote;
}

/**
 * Ask the crm-prepare edge function to turn an assembled PrepareRequest
 * (lib/crm/prepareBrief.ts) into a brief. The function verifies the
 * caller's crm.access row server-side before it calls the model.
 */
export async function generatePrepBrief(
  request: PrepareRequest
): Promise<{ brief: PrepareBrief; model: string }> {
  const { data, error } = await supabase.functions.invoke("crm-prepare", {
    body: request as unknown as Record<string, unknown>,
  });
  if (error) throw error;
  const payload = data as { brief?: PrepareBrief; model?: string } | null;
  if (!payload?.brief) {
    throw new Error("The prepare function returned no brief.");
  }
  return { brief: payload.brief, model: payload.model ?? "unknown" };
}

export async function fetchOutreachDrafts(
  shopId: string
): Promise<OutreachDraft[]> {
  const { data, error } = await crm()
    .from("outreach_drafts")
    .select("*")
    .eq("shop_id", shopId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as OutreachDraft[];
}

export async function createOutreachDraft(
  values: Partial<OutreachDraft>
): Promise<OutreachDraft> {
  const { data, error } = await crm()
    .from("outreach_drafts")
    .insert(values)
    .select()
    .single();
  if (error) throw error;
  return data as OutreachDraft;
}

export async function updateOutreachDraft(
  id: string,
  values: Partial<OutreachDraft>
): Promise<void> {
  const { error } = await crm()
    .from("outreach_drafts")
    .update(values)
    .eq("id", id);
  if (error) throw error;
}

export async function deleteOutreachDraft(id: string): Promise<void> {
  const { error } = await crm()
    .from("outreach_drafts")
    .delete()
    .eq("id", id);
  if (error) throw error;
}

export async function fetchBoardPreferences(): Promise<BoardPreferences | null> {
  const { data, error } = await crm()
    .from("board_preferences")
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return (data as BoardPreferences | null) ?? null;
}

export async function saveBoardPreferences(
  fields: BoardCardField[]
): Promise<BoardPreferences> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error("Not signed in.");

  const { data, error } = await crm()
    .from("board_preferences")
    .upsert({ user_id: userId, fields }, { onConflict: "user_id" })
    .select()
    .single();
  if (error) throw error;
  return data as BoardPreferences;
}

export async function fetchCallListEntries(
  cycleWeek: string
): Promise<CallListEntry[]> {
  const { data, error } = await crm()
    .from("call_list_entries")
    .select("*")
    .eq("cycle_week", cycleWeek)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CallListEntry[];
}

export async function addCallListEntry(values: {
  shop_id: string;
  pursuit_id: string | null;
  cycle_week: string;
}): Promise<void> {
  const { error } = await crm().from("call_list_entries").insert(values);
  if (error) {
    // A shop belongs on a given week's list once; a repeat is not an error.
    if ((error as { code?: string }).code === "23505") return;
    throw error;
  }
}

export async function fetchQueueCompletions(
  completedOn: string
): Promise<QueueCompletion[]> {
  const { data, error } = await crm()
    .from("queue_completions")
    .select("*")
    .eq("completed_on", completedOn);
  if (error) throw error;
  return (data ?? []) as QueueCompletion[];
}

export async function completeQueueItem(itemKey: string): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error("Not signed in.");

  const { error } = await crm()
    .from("queue_completions")
    .insert({ user_id: userId, item_key: itemKey });
  if (error) {
    // A queue item is complete once per user per day; a repeat is a no-op.
    if ((error as { code?: string }).code === "23505") return;
    throw error;
  }
}

export async function fetchShopReviews(): Promise<ShopReview[]> {
  const { data, error } = await crm()
    .from("shop_reviews")
    .select("*")
    .order("reviewed_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ShopReview[];
}

export async function markShopReviewed(shopId: string): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error("Not signed in.");

  const { error } = await crm()
    .from("shop_reviews")
    .upsert(
      { shop_id: shopId, user_id: userId, reviewed_at: new Date().toISOString() },
      { onConflict: "shop_id,user_id" }
    );
  if (error) throw error;
}

export async function updateDecline(
  id: string,
  values: Partial<Decline>
): Promise<void> {
  const { error } = await crm().from("declines").update(values).eq("id", id);
  if (error) throw error;
}

export async function fetchValuationGoals(): Promise<ValuationGoal[]> {
  const { data, error } = await crm()
    .from("valuation_goals")
    .select("*")
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return (data ?? []) as ValuationGoal[];
}

export async function updateValuationGoal(
  id: string,
  values: Partial<ValuationGoal>
): Promise<void> {
  const { data, error } = await crm()
    .from("valuation_goals")
    .update(values)
    .eq("id", id);
  if (error) throw error;
}

export async function fetchProofPoints(): Promise<ProofPoint[]> {
  const { data, error } = await crm()
    .from("proof_points")
    .select("*")
    .order("due_date", { ascending: true })
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return (data ?? []) as ProofPoint[];
}

export async function updateProofPoint(
  id: string,
  values: Partial<ProofPoint>
): Promise<void> {
  const update = { ...values };

  if (values.status !== undefined) {
    update.status_updated_at = new Date().toISOString();

    if (values.status === "met" && values.achieved_on === undefined) {
      update.achieved_on = new Date().toISOString().slice(0, 10);
    }
  }

  const { data, error } = await crm()
    .from("proof_points")
    .update(update)
    .eq("id", id);
  if (error) throw error;
}

export async function fetchStrategicPartners(): Promise<StrategicPartner[]> {
  const { data, error } = await crm()
    .from("strategic_partners")
    .select("*")
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as StrategicPartner[];
}

export async function createStrategicPartner(
  values: Partial<StrategicPartner>
): Promise<StrategicPartner> {
  const { data, error } = await crm()
    .from("strategic_partners")
    .insert(values)
    .select()
    .single();
  if (error) throw error;
  return data as StrategicPartner;
}

export async function updateStrategicPartner(
  id: string,
  values: Partial<StrategicPartner>
): Promise<void> {
  const { data, error } = await crm()
    .from("strategic_partners")
    .update(values)
    .eq("id", id);
  if (error) throw error;
}

