/**
 * Tests for the Brief 7 link sweep (Part B): the rubric is defined
 * once in the sweep config, every target is drawn from the
 * product's own link sources, and the evaluator catches the failure
 * shape that motivated the brief (a planner link redirecting to a
 * marketing landing page).
 */
import { describe, expect, it } from "vitest";
import { LINK_SWEEP_TARGETS } from "@/lib/heartbeat/linkSweepConfig";
import { evaluateSweepResult } from "@/lib/heartbeat/linkSweep";
import { SMART_TRIP_PLANNER_URL } from "@/lib/transportationLinks";
import { getTransitOptionForMetro } from "@/lib/journeyPlan";

const NOW = new Date("2026-11-28T12:00:00.000Z");

describe("link sweep config", () => {
  it("covers both surfaces and every rubric field is written down", () => {
    const surfaces = new Set(LINK_SWEEP_TARGETS.map((t) => t.surface));
    expect(surfaces.has("transportation_panel")).toBe(true);
    expect(surfaces.has("journey_plan")).toBe(true);
    for (const t of LINK_SWEEP_TARGETS) {
      expect(t.url).toMatch(/^https:\/\//);
      expect(t.expectedFinalUrlPattern.length).toBeGreaterThan(0);
      expect(() => new RegExp(t.expectedFinalUrlPattern)).not.toThrow();
      expect(["critical", "high", "medium", "low"]).toContain(t.severityOnFail);
    }
  });

  it("draws the panel SMART target from transportationLinks, not a copy", () => {
    const t = LINK_SWEEP_TARGETS.find((x) => x.id === "panel-smart-trip-planner");
    expect(t?.url).toBe(SMART_TRIP_PLANNER_URL);
  });

  it("draws the journey transit targets from journeyPlan, not a copy", () => {
    const smart = LINK_SWEEP_TARGETS.find((x) => x.id === "journey-smart-trip-planner");
    const cota = LINK_SWEEP_TARGETS.find((x) => x.id === "journey-cota-trip-planner");
    expect(smart?.url).toBe(getTransitOptionForMetro("detroit")?.plannerUrl);
    expect(cota?.url).toBe(getTransitOptionForMetro("columbus")?.plannerUrl);
  });

  it("defines a content marker for both planner targets", () => {
    for (const id of ["panel-smart-trip-planner", "journey-smart-trip-planner", "journey-cota-trip-planner"]) {
      const t = LINK_SWEEP_TARGETS.find((x) => x.id === id);
      expect(t?.contentMarker, id).toBe("Trip Planner");
    }
  });
});

describe("link sweep evaluator", () => {
  const planner = LINK_SWEEP_TARGETS.find((x) => x.id === "panel-smart-trip-planner")!;

  it("passes a planner that lands on the planner with its marker", () => {
    const out = evaluateSweepResult(
      planner,
      { status: 200, finalUrl: SMART_TRIP_PLANNER_URL, bodyText: "SMART Trip Planner page" },
      NOW,
    );
    expect(out.outcome).toBe("pass");
    expect(out.finding).toBeNull();
  });

  it("fails a planner link that redirects to a marketing landing page", () => {
    const out = evaluateSweepResult(
      planner,
      { status: 200, finalUrl: "https://www.smartbus.org/", bodyText: "Welcome to SMART" },
      NOW,
    );
    expect(out.outcome).toBe("fail");
    expect(out.finding?.severity).toBe("high");
    expect(out.finding?.detail).toContain("https://www.smartbus.org/");
  });

  it("fails a broken link with the target severity", () => {
    const out = evaluateSweepResult(
      planner,
      { status: 404, finalUrl: SMART_TRIP_PLANNER_URL, bodyText: "" },
      NOW,
    );
    expect(out.outcome).toBe("fail");
    expect(out.finding?.id).toContain(":http_404");
  });

  it("reports a bot-limited destination as inconclusive, never as a pass", () => {
    const out = evaluateSweepResult(
      planner,
      { status: 403, finalUrl: SMART_TRIP_PLANNER_URL, bodyText: "" },
      NOW,
    );
    expect(out.outcome).toBe("inconclusive");
    expect(out.finding?.severity).toBe("low");
  });

  it("reports a marker miss as a low finding when the URL still matches", () => {
    const out = evaluateSweepResult(
      planner,
      { status: 200, finalUrl: SMART_TRIP_PLANNER_URL, bodyText: "A page with no marker" },
      NOW,
    );
    expect(out.outcome).toBe("fail");
    expect(out.finding?.severity).toBe("low");
    expect(out.finding?.id).toContain(":marker_missing");
  });

  it("reports an unreachable target as a failure", () => {
    const out = evaluateSweepResult(
      planner,
      { status: null, finalUrl: null, bodyText: "", error: "fetch failed" },
      NOW,
    );
    expect(out.outcome).toBe("fail");
    expect(out.finding?.id).toContain(":unreachable");
  });
});
