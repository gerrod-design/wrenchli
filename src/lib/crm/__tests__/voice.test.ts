import { describe, expect, it } from "vitest";
import { answerQuery, parseStepCommand, type PulseVoiceData } from "../voice";
import type { CrmTask, Decline, Pursuit, Shop } from "../types";

const shop = (id: string, name: string, kind: Shop["kind"] = "shop"): Shop => ({
  id,
  name,
  kind,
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
});

const pursuit = (id: string, shop_id: string, step: Pursuit["current_step"], status: Pursuit["status"] = "open"): Pursuit => ({
  id,
  shop_id,
  parent_pursuit_id: null,
  kind: "initial",
  title: "Initial pursuit",
  status,
  current_step: step,
  problem_statement: null,
  decision_path: null,
  signed_at: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
});

const task = (id: string, pursuit_id: string, shop_id: string, due: string | null, status: CrmTask["status"] = "open"): CrmTask => ({
  id,
  pursuit_id,
  shop_id,
  description: `Step for ${id}`,
  owner_label: null,
  due_date: due,
  status,
  completed_at: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
});

const data: PulseVoiceData = {
  today: "2026-12-03",
  shops: [
    shop("s1", "Royal Auto Clinic"),
    shop("s2", "Steve's European Automotive"),
    shop("s3", "Courtesy Motors", "dealer"),
  ],
  pursuits: [
    pursuit("p1", "s1", "target"),
    pursuit("p2", "s2", "activate"),
    pursuit("p3", "s3", "qualify"),
  ],
  tasks: [
    task("t1", "p1", "s1", "2026-12-01"), // overdue
    task("t2", "p2", "s2", null), // undated: p2 is owed, and it is a pilot
    task("t3", "p3", "s3", "2026-12-20"), // dated, future: p3 not owed
  ],
  declines: [
    {
      id: "d1",
      shop_id: "s3",
      pursuit_id: "p3",
      category: null,
      reason: "Not now: bays are full until January.",
      declined_on: "2026-12-02",
      created_at: "2026-12-02T00:00:00Z",
    } as Decline,
  ],
};

describe("answerQuery", () => {
  it("lists overdue next steps with their shops", () => {
    const a = answerQuery("What is overdue?", data);
    expect(a.spoken).toContain("1 next step is overdue");
    expect(a.spoken).toContain("Royal Auto Clinic");
    expect(a.lines[0]).toContain("2026-12-01");
  });

  it("answers the owed list (no dated next step)", () => {
    const a = answerQuery("Which pursuits have no next step?", data);
    expect(a.spoken).toContain("Steve's European Automotive");
    expect(a.spoken).not.toContain("Courtesy");
  });

  it("narrows to pilot shops when asked", () => {
    const a = answerQuery("Which pilot shops have no next step?", data);
    expect(a.spoken).toContain("1 pilot shop");
    expect(a.lines[0]).toContain("activate");
  });

  it("summarizes blockers with the latest decline", () => {
    const a = answerQuery("What is blocking progress?", data);
    expect(a.spoken).toContain("no dated next step");
    expect(a.spoken).toContain("bays are full until January");
  });

  it("counts shops by kind", () => {
    const a = answerQuery("How many shops do we have?", data);
    expect(a.spoken).toContain("3 shops");
    expect(a.spoken).toContain("1 dealer");
    expect(a.spoken).toContain("2 independents");
  });

  it("answers a single shop by name", () => {
    const a = answerQuery("Tell me about Royal Auto Clinic", data);
    expect(a.spoken).toContain("target step");
    expect(a.spoken).toContain("due 2026-12-01");
  });

  it("falls back to help for unrecognized phrasing", () => {
    const a = answerQuery("What is the weather?", data);
    expect(a.spoken).toContain("I can answer from the board");
  });
});

describe("parseStepCommand", () => {
  it("stages a move for a named shop and step", () => {
    const r = parseStepCommand("Move Royal Auto Clinic to engage", data);
    expect(r).not.toBeNull();
    if (r && "staged" in r) {
      expect(r.staged.shop.id).toBe("s1");
      expect(r.staged.fromStep).toBe("target");
      expect(r.staged.toStep).toBe("engage");
    } else {
      throw new Error("expected a staged change");
    }
  });

  it("accepts step synonyms (engaged)", () => {
    const r = parseStepCommand("Advance Steve's European to engaged", data);
    if (r && "staged" in r) {
      expect(r.staged.toStep).toBe("engage");
      expect(r.staged.fromStep).toBe("activate");
    } else {
      throw new Error("expected a staged change");
    }
  });

  it("refuses a move to the current step", () => {
    const r = parseStepCommand("Move Royal Auto Clinic to target", data);
    expect(r && "error" in r && r.error).toContain("already at the target step");
  });

  it("explains an unknown shop", () => {
    const r = parseStepCommand("Move Nonexistent Auto to engage", data);
    expect(r && "error" in r && r.error).toContain("could not match");
  });

  it("ignores non-commands", () => {
    expect(parseStepCommand("What is overdue?", data)).toBeNull();
  });
});
