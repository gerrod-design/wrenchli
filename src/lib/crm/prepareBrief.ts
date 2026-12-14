// Pure logic for the Prepare feature: assemble the request the crm-prepare
// edge function turns into a call-prep brief, and validate what comes back.
//
// Honesty rules enforced here, in code rather than by intention:
// - Coverage labels say exactly what was pulled and what was not. This
//   version never pulls a live website, careers page, LinkedIn, or news;
//   those are listed as not pulled on every brief.
// - A returned brief is rejected if any Wrenchli-authored text contains
//   "diagnos*" wording, or any link other than the shop dossier demo link.

import type {
  CrmTask,
  Pursuit,
  Shop,
  ShopReviewSnapshot,
  Touch,
} from "./types";
import {
  isIntelStale,
  selectSegmentIntel,
  type SegmentIntelItem,
} from "./segmentIntel";

/** The only demo link a brief may hand out. Never the Garage share link. */
export const DOSSIER_DEMO_LINK =
  "https://www.wrenchli.net/share/dossier/kqbp-jYrTGOPROcLv_cQDikwR-S3IkcAoV-JXrvdPfY";

export interface PrepareSnapshot {
  shop_name: string;
  kind: Shop["kind"];
  segment: string | null;
  brand: string | null;
  location: string | null;
  capacity: {
    bays: number | null;
    techs: number | null;
    weekly_ceiling: number | null;
    notes: string | null;
    confirmed_at: string | null;
  };
  pursuit: {
    title: string;
    status: string;
    current_step: string;
    problem_statement: string | null;
  } | null;
  last_touch: { kind: string; occurred_at: string } | null;
  open_tasks: { description: string; due_date: string | null }[];
  notes: string | null;
}

export interface PrepareReview {
  rating: number | null;
  review_count: number | null;
  themes: string[] | null;
  source: string;
  captured_at: string;
}

export interface PrepareCoverage {
  pulled_at: string;
  pulled: string[];
  not_pulled: string[];
}

export interface PrepareRequest {
  snapshot: PrepareSnapshot;
  review: PrepareReview | null;
  intel: SegmentIntelItem[];
  coverage: PrepareCoverage;
}

export interface PrepareBrief {
  snapshot_summary: string;
  intel_used: { headline: string; source: string; date: string }[];
  likely_pains: { pain: string; evidence: string; confidence: string }[];
  opening_questions: string[];
  talk_track: string;
  objection_prep: { objection: string; response: string }[];
  ask_ladder: string[];
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function assemblePrepareRequest(args: {
  shop: Shop;
  pursuits: Pursuit[];
  tasks: CrmTask[];
  touches: Touch[];
  reviewSnapshots: ShopReviewSnapshot[];
  now?: Date;
}): PrepareRequest {
  const { shop, pursuits, tasks, touches, reviewSnapshots } = args;
  const now = args.now ?? new Date();

  const pursuit =
    pursuits.find((p) => p.status === "open") ?? pursuits[0] ?? null;
  const lastTouch =
    touches.length > 0
      ? [...touches].sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1))[0]
      : null;
  const latestSnapshot =
    reviewSnapshots.length > 0
      ? [...reviewSnapshots].sort((a, b) =>
          a.captured_at < b.captured_at ? 1 : -1,
        )[0]
      : null;

  const snapshot: PrepareSnapshot = {
    shop_name: shop.name,
    kind: shop.kind,
    segment: shop.segment,
    brand: shop.brand,
    location:
      [shop.city, shop.state].filter(Boolean).join(", ") || null,
    capacity: {
      bays: shop.capacity_bays,
      techs: shop.capacity_techs,
      weekly_ceiling: shop.capacity_weekly_ceiling,
      notes: shop.capacity_notes,
      confirmed_at: shop.capacity_confirmed_at,
    },
    pursuit: pursuit
      ? {
          title: pursuit.title,
          status: pursuit.status,
          current_step: pursuit.current_step,
          problem_statement: pursuit.problem_statement,
        }
      : null,
    last_touch: lastTouch
      ? { kind: lastTouch.kind, occurred_at: lastTouch.occurred_at }
      : null,
    open_tasks: tasks
      .filter((t) => t.status === "open")
      .map((t) => ({ description: t.description, due_date: t.due_date })),
    notes: shop.notes,
  };

  const review: PrepareReview | null = latestSnapshot
    ? {
        rating: latestSnapshot.rating,
        review_count: latestSnapshot.review_count,
        themes: latestSnapshot.themes,
        source: latestSnapshot.source,
        captured_at: latestSnapshot.captured_at,
      }
    : null;

  const intel = selectSegmentIntel(shop.kind);
  const anyStale = intel.some((item) => isIntelStale(item, now));

  const pulled: string[] = ["CRM record for this shop (snapshot above)"];
  if (review) {
    pulled.push(
      `Stored Google review snapshot (${review.source}, captured ${review.captured_at})`,
    );
  }
  pulled.push(
    `Segment intel library (${intel.length} items for this shop kind, pulled 2026-12-14${anyStale ? ", now stale" : ""})`,
  );

  const not_pulled: string[] = [
    "Live website and careers-page check (not pulled in this version)",
    "LinkedIn presence check (not pulled in this version)",
    "Local news check (not pulled in this version)",
  ];
  if (!review) {
    not_pulled.push("Google review snapshot (none stored for this shop)");
  }

  return {
    snapshot,
    review,
    intel,
    coverage: { pulled_at: isoDate(now), pulled, not_pulled },
  };
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const v of value) collectStrings(v, out);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) collectStrings(v, out);
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export interface BriefValidation {
  ok: boolean;
  /** Present only when ok is true. */
  brief?: PrepareBrief;
  /** Empty when ok is true. */
  errors: string[];
}

/** Structural + copy-discipline validation of a brief returned by the model. */
export function validateBrief(value: unknown): BriefValidation {
  const errors: string[] = [];
  if (!isRecord(value)) {
    return { ok: false, errors: ["brief is not an object"] };
  }
  // (brief is attached at the end, only when no errors were collected)
  const b = value as Record<string, unknown>;

  if (typeof b.snapshot_summary !== "string" || !b.snapshot_summary.trim()) {
    errors.push("snapshot_summary missing");
  }
  if (typeof b.talk_track !== "string" || !b.talk_track.trim()) {
    errors.push("talk_track missing");
  }
  for (const key of ["intel_used", "likely_pains", "opening_questions", "objection_prep", "ask_ladder"] as const) {
    if (!Array.isArray(b[key]) || (b[key] as unknown[]).length === 0) {
      errors.push(`${key} missing or empty`);
    }
  }
  if (Array.isArray(b.opening_questions) && b.opening_questions.length !== 3) {
    errors.push("opening_questions must contain exactly three questions");
  }
  if (Array.isArray(b.likely_pains)) {
    for (const p of b.likely_pains as unknown[]) {
      if (
        !isRecord(p) ||
        typeof p.pain !== "string" ||
        typeof p.evidence !== "string" ||
        typeof p.confidence !== "string"
      ) {
        errors.push("likely_pains entries need pain, evidence, and confidence");
        break;
      }
    }
  }
  if (Array.isArray(b.objection_prep)) {
    for (const o of b.objection_prep as unknown[]) {
      if (!isRecord(o) || typeof o.objection !== "string" || typeof o.response !== "string") {
        errors.push("objection_prep entries need objection and response");
        break;
      }
    }
  }

  const strings: string[] = [];
  collectStrings(value, strings);
  for (const s of strings) {
    if (/diagnos/i.test(s)) {
      errors.push('brief contains banned "diagnos*" wording');
      break;
    }
  }
  for (const s of strings) {
    const urls = s.match(/https?:\/\/[^\s)"']+/g) ?? [];
    for (const url of urls) {
      if (url !== DOSSIER_DEMO_LINK) {
        errors.push(`brief contains a link that is not the dossier demo link: ${url}`);
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, brief: value as unknown as PrepareBrief, errors: [] };
}
