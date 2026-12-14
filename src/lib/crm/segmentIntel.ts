// Segment intel for the Prepare feature: a curated, in-repo library seeded
// faithfully from the Dec 14, 2026 voice-of-customer pull
// (technician hiring and retention). Every item carries its source and the
// date it was pulled; owners, techs, and drivers are kept in separate
// audiences and are never blended into one claim. Items are evidence for a
// human's call preparation, not Wrenchli claims: nothing here asserts a
// Wrenchli outcome.

import type { ShopKind } from "./types";

export type IntelAudience = "owners" | "techs" | "drivers";

export interface SegmentIntelItem {
  id: string;
  audience: IntelAudience;
  /** Shop kinds this item speaks to; "all" means every kind. */
  appliesTo: ShopKind[] | "all";
  headline: string;
  detail: string;
  source: string;
  /** Date of the underlying source, as stated in the pull. */
  sourceDate: string;
  /** Date this item entered the library (the pull date). */
  pulledDate: string;
  /** Mandatory caution that must travel with the item wherever it is used. */
  flag?: string;
}

export const INTEL_PULLED_DATE = "2026-12-14";

export const SEGMENT_INTEL: SegmentIntelItem[] = [
  // ── Owners ────────────────────────────────────────────────────────────
  {
    id: "owners-shortage-vs-retention-goal",
    audience: "owners",
    appliesTo: "all",
    headline: "Shortage is the top problem; retention is not on the plan",
    detail:
      "31% of shops cite technician shortages as their biggest challenge, yet only 3% name improving employee turnover and retention among their top three goals for the next 12 months.",
    source:
      "PartsTech, 2025 State of General Auto Repair Shops in the United States (752 shops surveyed), via MOTOR Magazine summary, Jul 2025; VoC pull Dec 14, 2026",
    sourceDate: "2025",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "owners-retention-playbook",
    audience: "owners",
    appliesTo: "all",
    headline: "Owners' stated retention playbook",
    detail:
      "Owners report keeping techs through positive work environment (69%), competitive pay and benefits (57%), and work-life balance (49%). The same report notes owners do not treat additional training and certification for existing staff as a top priority.",
    source:
      "PartsTech, 2025 State of General Auto Repair Shops in the United States (514 owners/managers on retention), via MOTOR Magazine summary, Jul 2025; VoC pull Dec 14, 2026",
    sourceDate: "2025",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "owners-dealer-pay-structure-shift",
    audience: "owners",
    appliesTo: ["dealer"],
    headline: "Dealers are already moving off pure flat rate",
    detail:
      "Only 42% of dealership techs are now paid solely on flat rate, down from over 85% two years earlier; 55% of dealers pay loyalty or longevity bonuses and 45% pay CSI bonuses.",
    source:
      "NADA 2025 Dealership Workforce Study, via Ander.ai fixed-ops retention analysis; VoC pull Dec 14, 2026",
    sourceDate: "2025",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "owners-dealer-entry-turnover",
    audience: "owners",
    appliesTo: ["dealer"],
    headline: "Entry-level dealer turnover is the crisis point",
    detail:
      "D-level/lube techs turn over at 67% a year with median tenure of 0.9 years; C-level/apprentices 45% at 1.6 years. The study's read: retention fails mainly on poor support in the first 90 days, when new techs are put on flat rate and left alone.",
    source:
      "NADA 2025 Dealership Workforce Study, via Ander.ai fixed-ops retention analysis; VoC pull Dec 14, 2026",
    sourceDate: "2025",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "owners-pipeline-gap",
    audience: "owners",
    appliesTo: "all",
    headline: "The entrant pipeline is short on federal numbers",
    detail:
      "Automotive service: 70,865 annual openings against 50,085 completions, a 29% gap; the new-entrant shortfall is 20,780 a year. Automotive median pay $49,670.",
    source:
      "TechForce Foundation, Supply, Demand & Opportunity: 2026 Technician Workforce Report (federal IPEDS + BLS data), May 2026; VoC pull Dec 14, 2026",
    sourceDate: "2026-05",
    pulledDate: INTEL_PULLED_DATE,
    flag:
      "TechForce attributes the gap mainly to recruitment and pipeline; the WrenchWay evidence measures dissatisfaction and exit intent among techs already inside shops. Both can be true; never collapse them into one claim.",
  },
  {
    id: "owners-dealer-ai-shopping",
    audience: "owners",
    appliesTo: ["dealer"],
    headline: "Shoppers are bringing AI into the purchase, per Cox",
    detail:
      "Cox Automotive's AI in Auto Retail Tracker, as cited in trade coverage: 63% of shoppers plan to use AI on their next purchase; 29% of dealerships are adapting for AI search, down from 32%.",
    source:
      "Cox Automotive AI in Auto Retail Tracker, via Sean Cassy LinkedIn post, Dec 12, 2026; VoC context Dec 14, 2026",
    sourceDate: "2026-12",
    pulledDate: INTEL_PULLED_DATE,
    flag:
      "These figures describe car SHOPPING and dealer AI-search readiness, not repair. The primary Cox release has not been pulled yet; carry this flag with any use.",
  },

  // ── Technicians ───────────────────────────────────────────────────────
  {
    id: "techs-pay-and-structure",
    audience: "techs",
    appliesTo: "all",
    headline: "Pay is the top issue, and structure matters as much as level",
    detail:
      "84% of techs rank higher pay the most urgent industry issue; 71% rank better pay structure second. The preferred structure is hourly or salary with a production bonus (41 to 43%); traditional flat rate is the least preferred (14 to 16%).",
    source:
      "WrenchWay + ASE, 2026 Voice of the Technician Report (online survey, Nov 10 to Dec 22, 2025, 5,500+ respondents); VoC pull Dec 14, 2026",
    sourceDate: "2026",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "techs-must-haves",
    audience: "techs",
    appliesTo: "all",
    headline: "Must-haves when choosing a shop",
    detail:
      "Proper equipment 87%, paid vacation 87 to 90%, retirement fund 73 to 74%, paid training 66 to 67%. A documented career path is rising fast (46%, up 10 points year over year); only 27 to 28% say their current employer offers one.",
    source:
      "WrenchWay + ASE, 2026 Voice of the Technician Report; VoC pull Dec 14, 2026",
    sourceDate: "2026",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "techs-support-gap",
    audience: "techs",
    appliesTo: "all",
    headline: "The support gap inside shops",
    detail:
      "Only 22% of shops provide performance reviews. Only 11% provide an adequate tool allowance or reimbursement, while 85% of techs call a tool allowance important and 14% receive one (2025 survey).",
    source:
      "WrenchWay + ASE Voice of the Technician findings (2025 and 2026 surveys), via ShopOwner Magazine recap; VoC pull Dec 14, 2026",
    sourceDate: "2025-2026",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "techs-morale-and-exit",
    audience: "techs",
    appliesTo: "all",
    headline: "Morale is falling and exit risk is concentrated early",
    detail:
      "Profession Net Promoter Score: -24 (2024), -52 (2025), -60 (2026). 42% of techs leave the industry within their first two years; 38% of the current workforce may exit within five years (21% probably leave, 17% expect to retire).",
    source:
      "WrenchWay + ASE, 2026 Voice of the Technician Report; VoC pull Dec 14, 2026",
    sourceDate: "2026",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "techs-independents-vs-dealers",
    audience: "techs",
    appliesTo: ["shop", "dealer"],
    headline: "Independents hold up better in techs' own ratings",
    detail:
      "63% of independent-shop techs would recommend their shop, versus 36% at dealerships and 51% at fleets.",
    source:
      "WrenchWay + ASE, 2026 Voice of the Technician Report, via CDG News summary; VoC pull Dec 14, 2026",
    sourceDate: "2026",
    pulledDate: INTEL_PULLED_DATE,
  },
  {
    id: "techs-why-they-left",
    audience: "techs",
    appliesTo: "all",
    headline: "Why techs say they left (collision, adjacent evidence)",
    detail:
      "Bad culture and feeling undervalued 19%, better compensation elsewhere 16%, work-life balance 15%.",
    source:
      "I-CAR / Society of Collision Repair Specialists reasons-for-leaving findings, as cited in the Ander.ai summary; VoC pull Dec 14, 2026",
    sourceDate: "2025",
    pulledDate: INTEL_PULLED_DATE,
    flag: "Collision-sector evidence; treat as adjacent to general repair, not a direct measure of it.",
  },

  // ── Drivers ───────────────────────────────────────────────────────────
  {
    id: "drivers-second-order",
    audience: "drivers",
    appliesTo: "all",
    headline: "No driver survey in this pull; the bearing is second-order",
    detail:
      "None of the sources in the Dec 14, 2026 pull survey drivers. The driver connection is Wrenchli's framing, stated as such: every unfilled bay is driver wait time and driver price, the shop's bill becoming the driver's bill.",
    source:
      "Wrenchli voice-of-customer pull, Dec 14, 2026 (explicitly records that no driver claim is sourced from this pull)",
    sourceDate: "2026-12-14",
    pulledDate: INTEL_PULLED_DATE,
    flag: "Framing, not surveyed driver data. Never present this as something drivers said.",
  },
];

/** Items that speak to this shop's kind, owners first, then techs, then drivers. */
export function selectSegmentIntel(kind: ShopKind): SegmentIntelItem[] {
  const order: Record<IntelAudience, number> = { owners: 0, techs: 1, drivers: 2 };
  return SEGMENT_INTEL.filter(
    (item) => item.appliesTo === "all" || item.appliesTo.includes(kind),
  ).sort((a, b) => order[a.audience] - order[b.audience]);
}

/** An item is stale once its pull is older than this many days. */
export const INTEL_STALE_AFTER_DAYS = 90;

export function isIntelStale(item: SegmentIntelItem, now: Date = new Date()): boolean {
  const pulled = new Date(`${item.pulledDate}T00:00:00Z`).getTime();
  const ageDays = (now.getTime() - pulled) / 86_400_000;
  return ageDays > INTEL_STALE_AFTER_DAYS;
}
