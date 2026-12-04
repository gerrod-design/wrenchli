import { describe, expect, it } from "vitest";
import {
  buildBrief,
  buildEvidence,
  calibrationFromLog,
  likelihoodRange,
  reconcileOutcomes,
  type ShopEvidence,
} from "../prospects";
import type {
  Decline,
  Pursuit,
  Shop,
  ShopReviewSnapshot,
  CrmTask,
  Touch,
} from "../types";

const NOW = new Date("2026-12-03T12:00:00Z");

function shop(partial: Partial<Shop>): Shop {
  return {
    id: "s1",
    name: "Shop",
    kind: "shop",
    segment: null,
    address: null,
    city: null,
    state: null,
    zip: null,
    phone: null,
    email: null,
    website: null,
    capacity_bays: null,
    capacity_techs: null,
    capacity_weekly_ceiling: null,
    capacity_notes: null,
    capacity_confirmed_at: null,
    google_place_id: null,
    photo_ref: null,
    maps_url: null,
    street_view_url: null,
    photo_source: null,
    photo_captured_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...partial,
  } as Shop;
}

function pursuit(partial: Partial<Pursuit>): Pursuit {
  return {
    id: "p1",
    shop_id: "s1",
    kind: "initial",
    title: "Initial pursuit",
    status: "open",
    current_step: "target",
    parent_pursuit_id: null,
    problem_statement: null,
    decision_path: null,
    signed_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...partial,
  } as Pursuit;
}

function evidence(partial: Partial<ShopEvidence>): ShopEvidence {
  return {
    shop: shop({}),
    pursuit: pursuit({}),
    latestSnapshot: null,
    snapshotCount: 0,
    touchCount: 0,
    lastTouchAt: null,
    openTasks: [],
    overdueTasks: [],
    decline: null,
    ...partial,
  };
}

function snapshot(partial: Partial<ShopReviewSnapshot>): ShopReviewSnapshot {
  return {
    id: "snap1",
    shop_id: "s1",
    rating: 4.8,
    review_count: 240,
    source: "google",
    themes: null,
    captured_at: "2026-12-02T00:00:00Z",
    created_at: "2026-12-02T00:00:00Z",
    ...partial,
  };
}

describe("Engagement Brief engine", () => {
  it("ranks by expected value per hour, not raw probability alone", () => {
    // Shop A: likely, but the step is a first engagement (value 25).
    const a = evidence({
      shop: shop({ id: "a", name: "Likely Low Value" }),
      pursuit: pursuit({ id: "pa", shop_id: "a", current_step: "target" }),
      latestSnapshot: snapshot({ shop_id: "a" }),
      snapshotCount: 3,
      touchCount: 3,
      lastTouchAt: "2026-12-02T00:00:00Z",
    });
    // Shop B: the step is signing a pilot (value 100).
    const b = evidence({
      shop: shop({ id: "b", name: "Signing Candidate" }),
      pursuit: pursuit({ id: "pb", shop_id: "b", current_step: "design" }),
      latestSnapshot: snapshot({ shop_id: "b", rating: 4.6, review_count: 40 }),
      snapshotCount: 1,
      touchCount: 2,
      lastTouchAt: "2026-11-20T00:00:00Z",
      openTasks: [{ id: "tb" } as CrmTask],
    });
    // Shop C: the highest raw probability of the three, but its step
    // (design, value 60 over 2 hours) is worth less per hour than signing.
    const c = evidence({
      shop: shop({ id: "c", name: "Most Likely", segment: "european" }),
      pursuit: pursuit({ id: "pc", shop_id: "c", current_step: "qualify" }),
      latestSnapshot: snapshot({ shop_id: "c", rating: 4.9, review_count: 900 }),
      snapshotCount: 3,
      touchCount: 3,
      lastTouchAt: "2026-12-02T00:00:00Z",
      openTasks: [{ id: "tc" } as CrmTask],
    });
    const brief = buildBrief([a, b, c], NOW);
    const byId = Object.fromEntries(brief.queue.map((q) => [q.shopId, q]));
    expect(byId.c.probability).toBeGreaterThan(byId.b.probability);
    expect(brief.queue[0].shopId).toBe("b");
    expect(brief.queue[0].recommendedStep).toBe("sign");
    expect(brief.queue.map((q) => q.shopId)).toEqual(["b", "c", "a"]);
  });

  it("does not double count correlated reputation signals", () => {
    const ratingOnly = evidence({
      shop: shop({ id: "r1", name: "Rating Only" }),
      latestSnapshot: snapshot({ shop_id: "r1", rating: 4.9, review_count: 3 }),
      snapshotCount: 1,
    });
    const ratingAndCount = evidence({
      shop: shop({ id: "r2", name: "Rating And Count" }),
      latestSnapshot: snapshot({ shop_id: "r2", rating: 4.9, review_count: 900 }),
      snapshotCount: 1,
    });
    const brief = buildBrief([ratingOnly, ratingAndCount], NOW);
    const p1 = brief.queue.find((q) => q.shopId === "r1")!.probability;
    const p2 = brief.queue.find((q) => q.shopId === "r2")!.probability;
    // Same family: the review count may add only a damped amount.
    expect(p2 - p1).toBeGreaterThan(0);
    expect(p2 - p1).toBeLessThan(0.05);
  });

  it("decays confidence as evidence ages and caps thin files", () => {
    const fresh = evidence({
      shop: shop({ id: "f", name: "Fresh" }),
      latestSnapshot: snapshot({ shop_id: "f", captured_at: "2026-12-02T00:00:00Z" }),
      snapshotCount: 1,
      touchCount: 0,
    });
    const stale = evidence({
      shop: shop({ id: "st", name: "Stale" }),
      latestSnapshot: snapshot({ shop_id: "st", captured_at: "2026-06-01T00:00:00Z" }),
      snapshotCount: 1,
      touchCount: 0,
      pursuit: pursuit({ id: "pst", shop_id: "st", updated_at: "2026-06-01T00:00:00Z" }),
    });
    const brief = buildBrief([fresh, stale], NOW);
    const f = brief.queue.find((q) => q.shopId === "f")!;
    const st = brief.queue.find((q) => q.shopId === "st")!;
    expect(st.confidence).toBeLessThan(f.confidence);
    expect(f.confidence).toBeLessThanOrEqual(0.65); // thin file cap (3 evidence items)
    expect(f.cheapestNextObservation).not.toBeNull();
    expect(f.lastConfirmedAt).toBe("2026-12-02T00:00:00Z");
  });

  it("sends declined shops to the do-not-pursue list with the reason", () => {
    const declined = evidence({
      shop: shop({ id: "d", name: "Declined Shop" }),
      decline: {
        id: "dec1",
        shop_id: "d",
        pursuit_id: null,
        category: null,
        reason: "Owner retiring",
        declined_on: "2026-11-15",
        created_at: "2026-11-15T00:00:00Z",
      } as Decline,
    });
    const brief = buildBrief([declined], NOW);
    expect(brief.queue).toHaveLength(0);
    expect(brief.doNotPursue[0].shopName).toBe("Declined Shop");
    expect(brief.doNotPursue[0].reason).toContain("Owner retiring");
  });

  it("reserves an exploration slot for the most uncertain plausible shop", () => {
    const strong = evidence({
      shop: shop({ id: "s", name: "Strong" }),
      latestSnapshot: snapshot({ shop_id: "s" }),
      snapshotCount: 4,
      touchCount: 4,
      lastTouchAt: "2026-12-02T00:00:00Z",
      openTasks: [{ id: "t" } as CrmTask],
    });
    const mystery = evidence({
      shop: shop({ id: "m", name: "Mystery" }),
      pursuit: pursuit({ id: "pm", shop_id: "m", updated_at: "2026-06-01T00:00:00Z" }),
    });
    const brief = buildBrief([strong, mystery], NOW, 1);
    expect(brief.queue.map((q) => q.shopId)).toEqual(["s"]);
    expect(brief.exploration?.shopId).toBe("m");
  });

  it("ties every queue item to a dated scorecard proof point", () => {
    const brief = buildBrief([evidence({})], NOW);
    for (const item of brief.queue) {
      expect(item.proofPoint).toContain("pilot shops signed");
      expect(item.proofPointDate).toBe("2027-01-31");
    }
    expect(brief.strategyRead).toContain("binding constraint");
    expect(brief.generatedForWeek).toBe("2026-11-30"); // Monday of Dec 3, 2026
  });

  it("builds evidence from raw rows", () => {
    const rows = buildEvidence(
      [shop({ id: "x", name: "X" })],
      [pursuit({ id: "px", shop_id: "x" })],
      [],
      [],
      [snapshot({ shop_id: "x" })],
      [{ id: "tx", shop_id: "x", occurred_at: "2026-12-01T00:00:00Z" } as Touch],
    );
    expect(rows[0].latestSnapshot?.rating).toBe(4.8);
    expect(rows[0].touchCount).toBe(1);
    expect(rows[0].lastTouchAt).toBe("2026-12-01T00:00:00Z");
  });
});

describe("calibration and outcome audit", () => {
  it("reports said-vs-happened per bucket and leaves empty buckets empty", () => {
    const buckets = calibrationFromLog([
      { probability: 0.7, outcome: "succeeded" },
      { probability: 0.75, outcome: "failed" },
      { probability: 0.7, outcome: "succeeded" },
      { probability: 0.2, outcome: null },
    ]);
    const b = buckets.find((x) => x.label === "60 to 80%")!;
    expect(b.count).toBe(3);
    expect(b.succeeded).toBe(2);
    expect(b.actualRate).toBeCloseTo(2 / 3);
    expect(buckets.find((x) => x.label === "80% and up")!.actualRate).toBeNull();
  });

  it("marks a recommendation succeeded when the pursuit moved past the step", () => {
    const updates = reconcileOutcomes(
      [
        {
          id: "e1",
          shop_id: "x",
          pursuit_id: "px",
          recommended_step: "engage",
          outcome: null,
        },
      ],
      [pursuit({ id: "px", shop_id: "x", current_step: "qualify" })],
      [],
    );
    expect(updates).toEqual([{ id: "e1", outcome: "succeeded" }]);
  });

  it("marks a recommendation failed when the shop has since declined", () => {
    const updates = reconcileOutcomes(
      [
        {
          id: "e2",
          shop_id: "y",
          pursuit_id: null,
          recommended_step: "engage",
          outcome: null,
        },
      ],
      [],
      [{ id: "d", shop_id: "y", reason: "No", declined_on: "2026-12-01" } as Decline],
    );
    expect(updates).toEqual([{ id: "e2", outcome: "failed" }]);
  });
});

describe("likelihoodRange (display band)", () => {
  it("always contains the point estimate", () => {
    for (const probability of [0.05, 0.35, 0.5, 0.9]) {
      for (const confidence of [0.05, 0.3, 0.65, 0.9]) {
        const { low, high } = likelihoodRange({ probability, confidence });
        expect(low).toBeLessThanOrEqual(probability);
        expect(high).toBeGreaterThanOrEqual(probability);
      }
    }
  });

  it("widens as confidence falls and narrows as it rises", () => {
    const thin = likelihoodRange({ probability: 0.35, confidence: 0.1 });
    const solid = likelihoodRange({ probability: 0.35, confidence: 0.9 });
    expect(thin.high - thin.low).toBeGreaterThan(solid.high - solid.low);
    // The walkthrough case: identical-looking 35% estimates on thin
    // evidence must read as a wide band, not a precise figure.
    expect(thin.low).toBeCloseTo(0.125, 3);
    expect(thin.high).toBeCloseTo(0.575, 3);
    expect(solid.low).toBeCloseTo(0.325, 3);
    expect(solid.high).toBeCloseTo(0.375, 3);
  });

  it("clamps the band inside 2%..98%", () => {
    const lowEnd = likelihoodRange({ probability: 0.05, confidence: 0.05 });
    expect(lowEnd.low).toBe(0.02);
    const highEnd = likelihoodRange({ probability: 0.95, confidence: 0.05 });
    expect(highEnd.high).toBe(0.98);
  });
});
