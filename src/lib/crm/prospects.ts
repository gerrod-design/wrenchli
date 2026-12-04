// Pulse Engagement Brief engine (Phase 2, Dec 3, 2026).
//
// What this is, in plain terms: each shop carries a belief state, a
// probability that the recommended next step succeeds, estimated from
// the evidence Pulse actually holds. Confidence in that probability
// decays as the evidence ages, and the displayed probability is pulled
// toward the base rate when confidence is thin, so a stale or thin file
// can never look as solid as a fresh, well-evidenced one. Signals are
// grouped into families (fit, reputation, engagement, position) and
// combined within a family with diminishing returns, so correlated
// signals (a high rating AND a large review count are largely the same
// fact) are not double counted; families then combine independently.
// The weekly queue is ranked by expected value per hour of founder
// time: probability x value of the step / hours the step costs. Raw
// likelihood alone never ranks. One slot per cycle is deliberately
// spent on exploration: the shop where reducing uncertainty is worth
// more than exploiting a known ranking. All of this is ordinary
// classical statistics and arithmetic; no quantum hardware or quantum
// advantage is involved or claimed.
//
// The engine is pure: no writes, no fetches. The page records the
// recommendations it shows into crm.recommendation_log.

import {
  LIFECYCLE_STEPS,
  type Decline,
  type LifecycleStep,
  type Pursuit,
  type Shop,
  type ShopReviewSnapshot,
  type CrmTask,
  type Touch,
} from "./types";

export interface ShopEvidence {
  shop: Shop;
  pursuit: Pursuit | null;
  latestSnapshot: ShopReviewSnapshot | null;
  snapshotCount: number;
  touchCount: number;
  lastTouchAt: string | null;
  openTasks: CrmTask[];
  overdueTasks: CrmTask[];
  decline: Decline | null;
}

export interface BriefItem {
  shopId: string;
  shopName: string;
  kind: string;
  pursuitId: string | null;
  currentStep: LifecycleStep | null;
  recommendedStep: LifecycleStep;
  /** Displayed probability of the recommended step succeeding (0..1). */
  probability: number;
  /** Confidence in that probability (0..1), after decay and thin-evidence caps. */
  confidence: number;
  valueUnits: number;
  timeHours: number;
  evPerHour: number;
  timingWindow: string;
  rationale: string;
  evidenceCount: number;
  lastConfirmedAt: string | null;
  cheapestNextObservation: string | null;
  whatWouldChange: string;
  proofPoint: string;
  proofPointDate: string;
}

export interface EngagementBrief {
  strategyRead: string;
  queue: BriefItem[];
  exploration: BriefItem | null;
  doNotPursue: { shopName: string; reason: string }[];
  generatedForWeek: string; // Monday (YYYY-MM-DD) of the cycle
}

/** Display band for an item's likelihood. The engine's probability is a
 *  point estimate shrunk toward the base rate; on screen it is shown as
 *  a range whose width is set by confidence alone, so thin evidence
 *  reads as a wide band and solid evidence as a narrow one. Display
 *  only: ranking, expected value, and the probability written to the
 *  recommendation log all keep using the point estimate. */
export function likelihoodRange(
  item: Pick<BriefItem, "probability" | "confidence">,
): { low: number; high: number } {
  const halfWidth = (1 - item.confidence) * 0.25;
  return {
    low: Math.max(0.02, item.probability - halfWidth),
    high: Math.min(0.98, item.probability + halfWidth),
  };
}

const DAY = 86400000;

function daysBetween(a: Date, b: Date): number {
  return Math.max(0, Math.floor((a.getTime() - b.getTime()) / DAY));
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function logit(p: number): number {
  return Math.log(p / (1 - p));
}

/** Combine correlated signals inside one family: strongest counts fully,
 *  the rest at a quarter weight, so near-duplicate signals cannot stack. */
function familyCombine(signals: number[]): number {
  if (signals.length === 0) return 0;
  const sorted = [...signals].sort((x, y) => Math.abs(y) - Math.abs(x));
  let total = sorted[0];
  for (const s of sorted.slice(1)) total += 0.25 * s;
  return Math.max(-1, Math.min(1, total));
}

/** Relative value of landing each step, and the founder hours it costs.
 *  A signed pilot outweighs a low-value touch; these units and hours are
 *  the queue's stated terms, shown on the brief. */
export const STEP_VALUE: Partial<Record<LifecycleStep, number>> = {
  engage: 25,
  qualify: 40,
  design: 60,
  sign: 100,
  activate: 70,
  prove: 50,
  expand: 60,
  renew: 60,
};
export const STEP_HOURS: Partial<Record<LifecycleStep, number>> = {
  engage: 0.75,
  qualify: 1.5,
  design: 2,
  sign: 2,
  activate: 2,
  prove: 1.5,
  expand: 2,
  renew: 2,
};

/** The 2027 scorecard proof point each step visibly serves ($10M gate,
 *  Dec 31, 2027), with the date Gerrod adopted for it. */
export function proofPointFor(step: LifecycleStep): { label: string; date: string } {
  switch (step) {
    case "sign":
      return { label: "First 5 pilot shops signed", date: "2027-01-31" };
    case "activate":
      return { label: "10 active shops", date: "2027-03-31" };
    case "prove":
      return { label: "50 completed repairs, outcome graph v1 live", date: "2027-03-31" };
    default:
      return { label: "First 5 pilot shops signed (feeds the signing pipeline)", date: "2027-01-31" };
  }
}

export function nextStep(step: LifecycleStep | null): LifecycleStep {
  if (!step) return "engage";
  const i = LIFECYCLE_STEPS.indexOf(step);
  if (i < 0 || i >= LIFECYCLE_STEPS.length - 1) return "renew";
  return LIFECYCLE_STEPS[i + 1];
}

export function mondayOf(d: Date): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = (x.getUTCDay() + 6) % 7; // Monday = 0
  x.setUTCDate(x.getUTCDate() - dow);
  return x.toISOString().slice(0, 10);
}

function scoreShop(ev: ShopEvidence, now: Date): BriefItem | null {
  const { shop, pursuit } = ev;
  const currentStep = pursuit?.current_step ?? null;
  const recommendedStep = nextStep(currentStep);
  const baseRate = shop.kind === "dealer" ? 0.13 : 0.23;

  // --- Signal families -------------------------------------------------
  const fitSignals: number[] = [];
  if (shop.kind === "shop") fitSignals.push(0.5);
  if (shop.kind === "dealer") fitSignals.push(-0.4);
  if (shop.segment) fitSignals.push(0.15);

  const reputationSignals: number[] = [];
  const snap = ev.latestSnapshot;
  if (snap?.rating != null) {
    if (snap.rating >= 4.5) reputationSignals.push(0.45);
    else if (snap.rating >= 4.0) reputationSignals.push(0.2);
    else if (snap.rating < 3.5) reputationSignals.push(-0.5);
  }
  if (snap?.review_count != null && snap.review_count >= 100) reputationSignals.push(0.2);

  const engagementSignals: number[] = [];
  const lastTouchDays = ev.lastTouchAt ? daysBetween(now, new Date(ev.lastTouchAt)) : null;
  if (lastTouchDays !== null) {
    if (lastTouchDays <= 30) engagementSignals.push(0.5);
    else if (lastTouchDays <= 90) engagementSignals.push(0.25);
  }
  if (ev.openTasks.length > 0) engagementSignals.push(0.15);
  if (ev.overdueTasks.length > 0) engagementSignals.push(-0.1);

  const positionSignals: number[] = [];
  if (currentStep && currentStep !== "target") positionSignals.push(0.4);
  if (ev.touchCount >= 2) positionSignals.push(0.2);

  const fit = familyCombine(fitSignals);
  const reputation = familyCombine(reputationSignals);
  const engagement = familyCombine(engagementSignals);
  const position = familyCombine(positionSignals);

  const rawLogit =
    logit(baseRate) + 0.8 * fit + 0.7 * reputation + 0.9 * engagement + 1.0 * position;
  const pRaw = sigmoid(rawLogit);

  // --- Evidence, freshness, confidence --------------------------------
  const evidenceDates: string[] = [];
  if (snap) evidenceDates.push(snap.captured_at);
  if (ev.lastTouchAt) evidenceDates.push(ev.lastTouchAt);
  if (pursuit) evidenceDates.push(pursuit.updated_at);
  const lastConfirmedAt = evidenceDates.length
    ? evidenceDates.sort().slice(-1)[0]
    : null;
  const ageDays = lastConfirmedAt ? daysBetween(now, new Date(lastConfirmedAt)) : 999;
  const decay = Math.exp(-ageDays / 60);

  const familiesPresent = [fitSignals, reputationSignals, engagementSignals, positionSignals]
    .filter((f) => f.length > 0).length;
  const evidenceCount =
    (snap ? 1 : 0) + ev.snapshotCount + ev.touchCount + ev.openTasks.length +
    (shop.segment ? 1 : 0) + (pursuit ? 1 : 0);

  let confidence = 0.15 + 0.12 * familiesPresent + 0.05 * Math.min(evidenceCount, 6);
  confidence *= 0.45 + 0.55 * decay;
  // Thin-evidence caps: the display may not look surer than the file is.
  if (evidenceCount < 3) confidence = Math.min(confidence, 0.45);
  else if (evidenceCount < 6) confidence = Math.min(confidence, 0.65);
  confidence = Math.max(0.05, Math.min(0.9, confidence));

  // Shrink the displayed probability toward the base rate as confidence falls.
  const probability = baseRate + (pRaw - baseRate) * (0.4 + 0.6 * confidence);

  // --- Cheapest next observation when the file is thin ----------------
  let cheapestNextObservation: string | null = null;
  if (!snap) cheapestNextObservation = "Pull a fresh review snapshot for this shop.";
  else if (ev.touchCount === 0) cheapestNextObservation = "Log one real contact attempt.";
  else if (ev.openTasks.length === 0) cheapestNextObservation = "Set the next step with a date.";
  if (evidenceCount >= 6) cheapestNextObservation = null;

  // --- Timing window ----------------------------------------------------
  let timingWindow = "This cycle.";
  if (ev.overdueTasks.length > 0) timingWindow = "Now: the open next step is overdue.";
  else if (lastTouchDays !== null && lastTouchDays <= 14)
    timingWindow = "This week, while the conversation is still warm.";
  else if (snap && daysBetween(now, new Date(snap.captured_at)) <= 30)
    timingWindow = "Within two weeks, while the public review picture is current.";

  // --- Plain-language rationale + what would change the call -----------
  const drivers: string[] = [];
  if (fit > 0.15) drivers.push("the fit is strong for the pilot");
  if (reputation > 0.15) drivers.push("its public review picture is strong");
  if (engagement > 0.15) drivers.push("there is recent, live contact");
  if (position > 0.15) drivers.push("the pursuit is already moving");
  if (drivers.length === 0) drivers.push("the base rate for its segment is what carries it");
  const freshText = lastConfirmedAt
    ? `Evidence last confirmed ${lastConfirmedAt.slice(0, 10)} (${evidenceCount} items on file).`
    : "No dated evidence on file yet.";
  const rationale = `Ranked on expected value per hour: ${drivers.join("; ")}. ${freshText}`;

  let whatWouldChange = "A warm introduction path would change this call.";
  if (reputation < -0.1) whatWouldChange = "A stronger review picture would change this call.";
  else if (cheapestNextObservation)
    whatWouldChange = `More evidence would change this call: ${cheapestNextObservation}`;
  else if (shop.kind === "dealer")
    whatWouldChange = "A named champion inside the store would change this call.";

  const valueUnits = STEP_VALUE[recommendedStep] ?? 25;
  const timeHours = STEP_HOURS[recommendedStep] ?? 1;
  const evPerHour = (probability * valueUnits) / timeHours;
  const pp = proofPointFor(recommendedStep);

  return {
    shopId: shop.id,
    shopName: shop.name,
    kind: shop.kind,
    pursuitId: pursuit?.id ?? null,
    currentStep,
    recommendedStep,
    probability,
    confidence,
    valueUnits,
    timeHours,
    evPerHour,
    timingWindow,
    rationale,
    evidenceCount,
    lastConfirmedAt,
    cheapestNextObservation,
    whatWouldChange,
    proofPoint: pp.label,
    proofPointDate: pp.date,
  };
}

export function buildEvidence(
  shops: Shop[],
  pursuits: Pursuit[],
  tasks: CrmTask[],
  declines: Decline[],
  snapshots: ShopReviewSnapshot[],
  touches: Touch[],
): ShopEvidence[] {
  const initialByShop = new Map<string, Pursuit>();
  for (const p of pursuits) {
    if (p.kind === "initial" && p.status === "open" && !initialByShop.has(p.shop_id)) {
      initialByShop.set(p.shop_id, p);
    }
  }
  const snapsByShop = new Map<string, ShopReviewSnapshot[]>();
  for (const s of snapshots) {
    const arr = snapsByShop.get(s.shop_id) ?? [];
    arr.push(s);
    snapsByShop.set(s.shop_id, arr);
  }
  const touchesByShop = new Map<string, Touch[]>();
  for (const t of touches) {
    const arr = touchesByShop.get(t.shop_id) ?? [];
    arr.push(t);
    touchesByShop.set(t.shop_id, arr);
  }
  const declineByShop = new Map<string, Decline>();
  for (const d of declines) {
    if (d.shop_id && !declineByShop.has(d.shop_id)) declineByShop.set(d.shop_id, d);
  }

  return shops.map((shop) => {
    const snaps = (snapsByShop.get(shop.id) ?? []).sort((a, b) =>
      b.captured_at.localeCompare(a.captured_at),
    );
    const shopTouches = (touchesByShop.get(shop.id) ?? []).sort((a, b) =>
      b.occurred_at.localeCompare(a.occurred_at),
    );
    const openTasks = tasks.filter((t) => t.shop_id === shop.id && t.status === "open");
    return {
      shop,
      pursuit: initialByShop.get(shop.id) ?? null,
      latestSnapshot: snaps[0] ?? null,
      snapshotCount: snaps.length,
      touchCount: shopTouches.length,
      lastTouchAt: shopTouches[0]?.occurred_at ?? null,
      openTasks,
      overdueTasks: openTasks.filter(
        (t) => t.due_date !== null && t.due_date < new Date().toISOString().slice(0, 10),
      ),
      decline: declineByShop.get(shop.id) ?? null,
    };
  });
}

export function buildBrief(
  evidence: ShopEvidence[],
  now: Date,
  queueSize = 8,
): EngagementBrief {
  const scored: BriefItem[] = [];
  const doNotPursue: { shopName: string; reason: string }[] = [];

  for (const ev of evidence) {
    if (ev.decline) {
      doNotPursue.push({
        shopName: ev.shop.name,
        reason: `Declined on ${ev.decline.declined_on.slice(0, 10)}: ${ev.decline.reason}.`,
      });
      continue;
    }
    if (ev.pursuit?.signed_at) {
      doNotPursue.push({
        shopName: ev.shop.name,
        reason: "Already signed. The motion here is activation, not pursuit.",
      });
      continue;
    }
    const item = scoreShop(ev, now);
    if (item) scored.push(item);
  }

  scored.sort((a, b) => b.evPerHour - a.evPerHour);
  const queue = scored.slice(0, queueSize);
  const inQueue = new Set(queue.map((q) => q.shopId));

  // Exploration slot: not in the queue, middling probability, lowest
  // confidence. Learning about this shop is worth more than one more
  // pass over a ranking we already trust.
  const exploration =
    scored
      .filter((s) => !inQueue.has(s.shopId) && s.probability >= 0.15 && s.probability <= 0.6)
      .sort((a, b) => a.confidence - b.confidence)[0] ?? null;

  for (const s of scored) {
    if (!inQueue.has(s.shopId) && s.probability < 0.08) {
      doNotPursue.push({
        shopName: s.shopName,
        reason: "Expected value per hour is below any realistic queue cut at current evidence.",
      });
    }
  }

  const signedCount = evidence.filter((e) => e.pursuit?.signed_at).length;
  const warmCount = evidence.filter(
    (e) => e.lastTouchAt && daysBetween(now, new Date(e.lastTouchAt)) <= 30,
  ).length;
  const strategyRead =
    signedCount === 0
      ? `No pilot shop has signed yet, so the binding constraint is the first signature, not breadth. This cycle's queue concentrates founder time where a signature is most plausible per hour: warm, well-evidenced independents already in motion, with dealer pursuits held back until an introduction path exists. ${warmCount} shops show contact in the last 30 days; the queue spends the week there first.`
      : `${signedCount} pilot shop(s) are signed. The binding constraint is now activation density: signed shops reaching their first completed repairs in one cluster, so the outcome record starts compounding. The queue favors activation and proof steps over new cold targets this cycle.`;

  return {
    strategyRead,
    queue,
    exploration,
    doNotPursue: doNotPursue.slice(0, 8),
    generatedForWeek: mondayOf(now),
  };
}

/** Calibration from the recommendation log: when the brief said about
 *  X%, how often did the step actually happen? Buckets with no outcomes
 *  yet are reported as empty, never smoothed over. */
export interface CalibrationBucket {
  label: string;
  saidMidpoint: number;
  count: number;
  succeeded: number;
  actualRate: number | null;
}

export function calibrationFromLog(
  entries: { probability: number; outcome: string | null }[],
): CalibrationBucket[] {
  const defs: [string, number, number][] = [
    ["Under 40%", 0, 0.4],
    ["40 to 60%", 0.4, 0.6],
    ["60 to 80%", 0.6, 0.8],
    ["80% and up", 0.8, 1.01],
  ];
  return defs.map(([label, lo, hi]) => {
    const rows = entries.filter(
      (e) => e.outcome !== null && e.probability >= lo && e.probability < hi,
    );
    const succeeded = rows.filter((e) => e.outcome === "succeeded").length;
    return {
      label,
      saidMidpoint: (lo + Math.min(hi, 1)) / 2,
      count: rows.length,
      succeeded,
      actualRate: rows.length ? succeeded / rows.length : null,
    };
  });
}

/** Audit open recommendations against what actually happened: a pursuit
 *  that moved past the recommended step succeeded; a shop that has
 *  since declined failed. Returns the updates to write to the log. */
export function reconcileOutcomes(
  entries: {
    id: string;
    shop_id: string;
    pursuit_id: string | null;
    recommended_step: LifecycleStep;
    outcome: string | null;
  }[],
  pursuits: Pursuit[],
  declines: Decline[],
): { id: string; outcome: "succeeded" | "failed" }[] {
  const pursuitById = new Map(pursuits.map((p) => [p.id, p]));
  const declinedShops = new Set(declines.map((d) => d.shop_id));
  const updates: { id: string; outcome: "succeeded" | "failed" }[] = [];
  for (const e of entries) {
    if (e.outcome !== null) continue;
    const p = e.pursuit_id ? pursuitById.get(e.pursuit_id) : undefined;
    if (p) {
      const nowIdx = LIFECYCLE_STEPS.indexOf(p.current_step);
      const recIdx = LIFECYCLE_STEPS.indexOf(e.recommended_step);
      if (nowIdx > recIdx || p.signed_at) {
        updates.push({ id: e.id, outcome: "succeeded" });
        continue;
      }
    }
    if (declinedShops.has(e.shop_id)) updates.push({ id: e.id, outcome: "failed" });
  }
  return updates;
}
