/**
 * Link sweep config (Brief 7, Part B; challenge-pass addendum).
 *
 * THE rubric for the weekly link proof lives here, once. Every
 * outbound URL the product hands to users is a target with:
 *  - the URL, drawn from the product's own link builders and plan
 *    data (transportationLinks.ts and journeyPlan.ts), never a
 *    hand-copied second list;
 *  - expectedFinalUrlPattern: a regular expression the FINAL URL
 *    (after all redirects) must match. This is the redirect-sanity
 *    rule in writing: a planner link must still land on a planner,
 *    which is exactly how the SMART link failed in November 2026
 *    (the old planner URL redirected to a marketing landing page);
 *  - contentMarker: text that must appear in the returned page,
 *    where one can be defined (planner pages); null where the
 *    destination is an app flow or a page whose text is not stable;
 *  - severityOnFail: the tier a failure of this target carries.
 *
 * The sweep never auto-fixes. Failures become findings and
 * corrections ship through the normal gate.
 *
 * Adding a partner or a link later means adding its target here;
 * that is the whole governance rule for V1.
 */
import {
  AVIS_URL,
  LYFT_RIDE_URL,
  SMART_TRIP_PLANNER_URL,
  TURO_URL,
  transitDirectionsUrl,
  uberRideUrl,
} from "../transportationLinks.ts";
import { buildJourneyPlan, getTransitOptionForMetro } from "../journeyPlan.ts";
import type { FindingSeverity } from "./findings.ts";

export interface LinkSweepTarget {
  id: string;
  /** Which product surface hands this URL to users. */
  surface: "transportation_panel" | "journey_plan";
  label: string;
  url: string;
  /** Regex source the final URL after redirects must match. */
  expectedFinalUrlPattern: string;
  /** Text that must appear in the page body, or null. */
  contentMarker: string | null;
  severityOnFail: FindingSeverity;
}

const SMART_PLANNER_PATTERN = "^https://www\\.smartbus\\.org/Schedules/Trip-Planner/?$";
const COTA_PLANNER_PATTERN = "^https://www\\.cota\\.com/tripplanner/?$";

function panelTargets(): LinkSweepTarget[] {
  return [
    {
      id: "panel-smart-trip-planner",
      surface: "transportation_panel",
      label: "SMART Trip Planner (Transportation Panel)",
      url: SMART_TRIP_PLANNER_URL,
      expectedFinalUrlPattern: SMART_PLANNER_PATTERN,
      contentMarker: "Trip Planner",
      severityOnFail: "high",
    },
    {
      id: "panel-uber",
      surface: "transportation_panel",
      label: "Uber ride link (Transportation Panel)",
      url: uberRideUrl(),
      // The universal link resolves to m.uber.com/ul in the app
      // flow; on a desktop fetch Uber redirects it to the ride
      // landing on uber.com (observed live 2026-11-28). Both are
      // the ride flow, so the rubric accepts either host shape.
      expectedFinalUrlPattern: "^https://(m\\.uber\\.com/ul/|www\\.uber\\.com/)",
      contentMarker: null,
      severityOnFail: "medium",
    },
    {
      id: "panel-lyft",
      surface: "transportation_panel",
      label: "Lyft rider page (Transportation Panel)",
      url: LYFT_RIDE_URL,
      expectedFinalUrlPattern: "^https://www\\.lyft\\.com/rider/?$",
      contentMarker: null,
      severityOnFail: "medium",
    },
    {
      id: "panel-google-maps-transit",
      surface: "transportation_panel",
      label: "Google Maps transit directions (Transportation Panel)",
      url: transitDirectionsUrl(),
      expectedFinalUrlPattern: "^https://www\\.google\\.com/maps/dir/",
      contentMarker: null,
      severityOnFail: "medium",
    },
    {
      id: "panel-avis",
      surface: "transportation_panel",
      label: "Avis (Transportation Panel)",
      url: AVIS_URL,
      expectedFinalUrlPattern: "^https://www\\.avis\\.com/",
      contentMarker: null,
      severityOnFail: "medium",
    },
    {
      id: "panel-turo",
      surface: "transportation_panel",
      label: "Turo (Transportation Panel)",
      url: TURO_URL,
      expectedFinalUrlPattern: "^https://turo\\.com/",
      contentMarker: null,
      severityOnFail: "medium",
    },
  ];
}

function journeyTargets(): LinkSweepTarget[] {
  const targets: LinkSweepTarget[] = [];
  const detroit = getTransitOptionForMetro("detroit");
  if (detroit) {
    targets.push({
      id: "journey-smart-trip-planner",
      surface: "journey_plan",
      label: "SMART Trip Planner (guided journey plan)",
      url: detroit.plannerUrl,
      expectedFinalUrlPattern: SMART_PLANNER_PATTERN,
      contentMarker: "Trip Planner",
      severityOnFail: "high",
    });
  }
  const columbus = getTransitOptionForMetro("columbus");
  if (columbus) {
    targets.push({
      id: "journey-cota-trip-planner",
      surface: "journey_plan",
      label: "COTA Trip Planner (guided journey plan)",
      url: columbus.plannerUrl,
      expectedFinalUrlPattern: COTA_PLANNER_PATTERN,
      contentMarker: "Trip Planner",
      severityOnFail: "high",
    });
  }
  // Every other link the guided plan hands out, collected from a
  // built plan so the sweep follows the plan data, not a copy.
  const plan = buildJourneyPlan({
    downtimeDaysMin: 2,
    downtimeDaysMax: 4,
    dailyDistanceMiles: 18,
    budgetTier: "medium",
    vehicleDrivable: true,
    metroArea: "other",
  });
  const seen = new Set<string>();
  for (const step of plan.steps) {
    for (const item of step.items) {
      for (const link of item.links ?? []) {
        if (seen.has(link.url)) continue;
        seen.add(link.url);
        const host = new URL(link.url).hostname.replace(/\./g, "\\.");
        targets.push({
          id: `journey-link-${new URL(link.url).hostname.replace(/^www\./, "").replace(/\./g, "-")}`,
          surface: "journey_plan",
          label: `${link.label} (guided journey plan)`,
          url: link.url,
          expectedFinalUrlPattern: `^https://${host}/`,
          contentMarker: null,
          severityOnFail: "medium",
        });
      }
    }
  }
  return targets;
}

/** Every target the weekly sweep re-verifies. */
export const LINK_SWEEP_TARGETS: LinkSweepTarget[] = [
  ...panelTargets(),
  ...journeyTargets(),
];
