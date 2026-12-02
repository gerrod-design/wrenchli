/**
 * Brief 7, Part D: the guided journey plan and the Transportation
 * Panel must agree on transit targets, and both must read them
 * from the single source of truth in transportationLinks.ts so
 * they cannot drift apart again silently.
 */
import { describe, expect, it } from "vitest";
import {
  COTA_TRIP_PLANNER_URL,
  SMART_TRIP_PLANNER_URL,
} from "@/lib/transportationLinks";
import { buildJourneyPlan, getTransitOptionForMetro } from "@/lib/journeyPlan";

describe("shared transit targets (Brief 7 Part D)", () => {
  it("journey plan Detroit target IS the panel SMART planner constant", () => {
    expect(getTransitOptionForMetro("detroit")?.plannerUrl).toBe(SMART_TRIP_PLANNER_URL);
    expect(SMART_TRIP_PLANNER_URL).toBe("https://www.smartbus.org/Schedules/Trip-Planner");
  });

  it("journey plan Columbus target IS the panel COTA planner constant", () => {
    expect(getTransitOptionForMetro("columbus")?.plannerUrl).toBe(COTA_TRIP_PLANNER_URL);
    expect(COTA_TRIP_PLANNER_URL).toBe("https://www.cota.com/tripplanner/");
  });

  it("a built journey plan carries the shared targets, not homepages", () => {
    for (const metroArea of ["detroit", "columbus"] as const) {
      const plan = buildJourneyPlan({
        downtimeDaysMin: 2,
        downtimeDaysMax: 4,
        dailyDistanceMiles: 18,
        budgetTier: "medium",
        vehicleDrivable: true,
        metroArea,
      });
      const transit = plan.steps
        .flatMap((s) => s.items)
        .find((i) => i.key === "public_transit");
      expect(transit?.transitOption?.plannerUrl).toBe(
        metroArea === "detroit" ? SMART_TRIP_PLANNER_URL : COTA_TRIP_PLANNER_URL,
      );
      expect(transit?.transitOption?.plannerUrl).not.toBe("https://www.smartbus.org");
      expect(transit?.transitOption?.plannerUrl).not.toBe("https://www.cota.com");
    }
  });
});
