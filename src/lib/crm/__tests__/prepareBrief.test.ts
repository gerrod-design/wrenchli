import { describe, it, expect } from "vitest";
import {
  assemblePrepareRequest,
  validateBrief,
  DOSSIER_DEMO_LINK,
  type PrepareBrief,
} from "../prepareBrief";
import type {
  CrmTask,
  Pursuit,
  Shop,
  ShopReviewSnapshot,
  Touch,
} from "../types";

const shop: Shop = {
  id: "shop-1",
  name: "Steve's European Automotive",
  kind: "shop",
  segment: "european",
  address: null,
  city: "Waterford",
  state: "MI",
  zip: null,
  phone: null,
  email: null,
  website: null,
  capacity_bays: 6,
  capacity_techs: 4,
  capacity_weekly_ceiling: 40,
  capacity_notes: null,
  capacity_confirmed_at: "2026-12-01",
  service_provider_id: null,
  county: null,
  brand: null,
  google_place_id: null,
  google_photo_reference: null,
  google_maps_url: null,
  street_view_url: null,
  photo_source: null,
  photo_captured_at: null,
  notes: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

const pursuit = {
  id: "p-1",
  shop_id: "shop-1",
  status: "open",
  current_step: "engage",
  title: "Initial pursuit",
  problem_statement: null,
} as Pursuit;

const tasks = [
  { id: "t-1", shop_id: "shop-1", description: "Call the owner", due_date: "2027-01-12", status: "open" },
  { id: "t-2", shop_id: "shop-1", description: "Old task", due_date: null, status: "done" },
] as CrmTask[];

const touches = [
  { id: "tc-1", shop_id: "shop-1", kind: "call", occurred_at: "2026-12-10T15:00:00Z" },
  { id: "tc-2", shop_id: "shop-1", kind: "email", occurred_at: "2026-12-12T15:00:00Z" },
] as Touch[];

const snapshotRow = {
  id: "s-1",
  shop_id: "shop-1",
  rating: 4.7,
  review_count: 212,
  themes: ["wait times"],
  source: "Google (Places)",
  captured_at: "2026-12-05",
  created_at: "2026-12-05T00:00:00Z",
} as ShopReviewSnapshot;

describe("assemblePrepareRequest", () => {
  it("builds the snapshot from the record, open pursuit first, latest touch", () => {
    const req = assemblePrepareRequest({
      shop,
      pursuits: [pursuit],
      tasks,
      touches,
      reviewSnapshots: [snapshotRow],
      now: new Date("2026-12-14T12:00:00Z"),
    });
    expect(req.snapshot.shop_name).toBe("Steve's European Automotive");
    expect(req.snapshot.capacity.bays).toBe(6);
    expect(req.snapshot.pursuit?.current_step).toBe("engage");
    expect(req.snapshot.last_touch?.kind).toBe("email");
    expect(req.snapshot.open_tasks).toHaveLength(1);
    expect(req.review?.rating).toBe(4.7);
  });

  it("labels coverage honestly: live checks are always not pulled", () => {
    const req = assemblePrepareRequest({
      shop,
      pursuits: [],
      tasks: [],
      touches: [],
      reviewSnapshots: [snapshotRow],
      now: new Date("2026-12-14T12:00:00Z"),
    });
    expect(req.coverage.pulled_at).toBe("2026-12-14");
    expect(req.coverage.pulled.join(" ")).toMatch(/review snapshot/);
    const notPulled = req.coverage.not_pulled.join(" ");
    expect(notPulled).toMatch(/careers-page/);
    expect(notPulled).toMatch(/LinkedIn/);
    expect(notPulled).toMatch(/news/);
  });

  it("says so when no review snapshot is stored", () => {
    const req = assemblePrepareRequest({
      shop,
      pursuits: [],
      tasks: [],
      touches: [],
      reviewSnapshots: [],
      now: new Date("2026-12-14T12:00:00Z"),
    });
    expect(req.review).toBeNull();
    expect(req.coverage.not_pulled.join(" ")).toMatch(/none stored/);
    expect(req.coverage.pulled.join(" ")).not.toMatch(/review snapshot/);
  });

  it("selects intel for the shop kind", () => {
    const req = assemblePrepareRequest({
      shop,
      pursuits: [],
      tasks: [],
      touches: [],
      reviewSnapshots: [],
      now: new Date("2026-12-14T12:00:00Z"),
    });
    expect(req.intel.length).toBeGreaterThan(0);
    expect(req.intel.every((i) => i.source && i.sourceDate)).toBe(true);
    expect(req.intel.map((i) => i.id)).not.toContain("owners-dealer-ai-shopping");
  });
});

const cleanBrief: PrepareBrief = {
  snapshot_summary: "Independent European shop, 6 bays, 4 techs, pursuit at engage.",
  intel_used: [
    { headline: "Pay is the top issue", source: "WrenchWay + ASE 2026", date: "2026" },
  ],
  likely_pains: [
    { pain: "Tech hiring", evidence: "31% of shops cite shortage as biggest challenge", confidence: "medium" },
  ],
  opening_questions: ["Q1?", "Q2?", "Q3?"],
  talk_track: "A shared record turns unplanned events into planned work.",
  objection_prep: [{ objection: "No time", response: "The only ask today is a look at a finished example." }],
  ask_ladder: [`Look at the demo package: ${DOSSIER_DEMO_LINK}`, "Short follow-up call next week"],
};

describe("validateBrief", () => {
  it("accepts a clean brief", () => {
    const result = validateBrief(cleanBrief);
    expect(result.ok).toBe(true);
  });

  it("rejects diagnos* wording anywhere in the output", () => {
    const bad = { ...cleanBrief, talk_track: "We diagnose the problem first." };
    const result = validateBrief(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toMatch(/diagnos/);
  });

  it("rejects any link that is not the dossier demo link", () => {
    const bad = {
      ...cleanBrief,
      ask_ladder: ["See https://www.wrenchli.net/share/garage/some-real-data"],
    };
    const result = validateBrief(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toMatch(/not the dossier demo link/);
  });

  it("rejects missing sections and a wrong question count", () => {
    const bad = { ...cleanBrief, opening_questions: ["Only one?"], likely_pains: [] };
    const result = validateBrief(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toMatch(/exactly three/);
      expect(result.errors.join(" ")).toMatch(/likely_pains/);
    }
  });

  it("rejects a non-object", () => {
    expect(validateBrief("nope").ok).toBe(false);
    expect(validateBrief(null).ok).toBe(false);
  });
});
