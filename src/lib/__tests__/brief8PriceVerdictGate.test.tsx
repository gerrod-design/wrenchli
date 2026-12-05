/**
 * Brief 8 — price verdict gate enforcement (2026-12-02).
 *
 * The rule: only SOUND-graded price book entries may serve figures, on
 * every surface. Enforcement lives at the shared layer
 * (supabase/functions/_shared/repair-rates.ts): rateFigures returns
 * null for a non-SOUND entry and pinDiagnosisCosts treats a held match
 * exactly like a matcher miss.
 *
 * Covers:
 *  1. The whole-book invariant: every entry serves figures iff SOUND.
 *  2. A verdict flip changes served behavior with no code change (the
 *     grade is read at call time), in both directions, and a missing
 *     verdict fails closed.
 *  3. pinDiagnosisCosts pins a held entry once its grade flips to SOUND.
 *  4. The grade-change log exists and is well-formed.
 *  5. The symptom-match surface (previously ungated) renders the honest
 *     no-price state for a held match.
 *  6. GUARD: the set of files that touch the matcher or the figures is
 *     exactly the census allowlist from the Brief 8 build report. A new
 *     consumer file fails this test until the census is updated and the
 *     file is verified to sit on the gated path.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import * as fs from "node:fs";
import * as path from "node:path";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => ({ insert: vi.fn().mockResolvedValue({ error: null }) })),
    functions: { invoke: vi.fn() },
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock("@/hooks/useSmartRepairIntel", () => ({
  useSmartRepairIntel: () => ({ data: null, loading: false }),
}));

vi.mock("@/lib/analytics", () => ({
  trackEvent: vi.fn(),
  trackPlausibleEvent: vi.fn(),
}));

import {
  findRepairRate,
  rateFigures,
  formatMoneyRange,
  pinDiagnosisCosts,
  isServableRate,
  REPAIR_RATES,
  RATE_GRADE_HISTORY,
  NOT_IN_BOOK_MESSAGE,
  type DiagnosisCostFields,
  type RepairRateEntry,
} from "../../../supabase/functions/_shared/repair-rates";
import SymptomMatchResults from "@/components/diagnosis/SymptomMatchResults";
import { symptomLibrary } from "@/data/symptomLibrary";

/* ------------------------------------------------------------------ */
/* 1. Whole-book invariant                                             */
/* ------------------------------------------------------------------ */

describe("verdict gate: whole book", () => {
  it("every entry serves figures iff its verdict is SOUND", () => {
    expect(REPAIR_RATES.length).toBeGreaterThan(0);
    for (const entry of REPAIR_RATES) {
      const figures = rateFigures(entry);
      if (entry.verdict === "SOUND") {
        expect(figures, entry.id).not.toBeNull();
        expect(isServableRate(entry)).toBe(true);
      } else {
        expect(figures, entry.id).toBeNull();
        expect(isServableRate(entry)).toBe(false);
      }
    }
  });

  it("the book still carries the graded mix the gate was built on", () => {
    const counts = { SOUND: 0, SUSPECT: 0, UNSOUND: 0, UNRESOLVED: 0, MISSING: 0 };
    for (const e of REPAIR_RATES) {
      if (e.verdict) counts[e.verdict] += 1;
      else counts.MISSING += 1;
    }
    // Re-grades change these counts deliberately (with a
    // RATE_GRADE_HISTORY record); an accidental edit trips this test.
    expect(counts).toEqual({ SOUND: 11, SUSPECT: 18, UNSOUND: 0, UNRESOLVED: 1, MISSING: 0 });
  });
});

/* ------------------------------------------------------------------ */
/* 2. Verdict flip changes behavior with no code change                */
/* ------------------------------------------------------------------ */

describe("verdict gate: grade read at call time", () => {
  const brake = findRepairRate("Brake Pads Replacement")!;
  const alternator = findRepairRate("Alternator Replacement")!;

  it("a held entry flipped to SOUND serves its figures", () => {
    expect(brake.verdict).not.toBe("SOUND");
    expect(rateFigures(brake)).toBeNull();
    const flipped: RepairRateEntry = { ...brake, verdict: "SOUND" };
    const figures = rateFigures(flipped);
    expect(figures).not.toBeNull();
    expect(figures!.shopTotal[0]).toBeGreaterThan(0);
  });

  it("a SOUND entry flipped to SUSPECT stops serving", () => {
    expect(alternator.verdict).toBe("SOUND");
    expect(rateFigures(alternator)).not.toBeNull();
    const flipped: RepairRateEntry = { ...alternator, verdict: "SUSPECT" };
    expect(rateFigures(flipped)).toBeNull();
  });

  it("a missing verdict fails closed", () => {
    const ungraded: RepairRateEntry = { ...alternator, verdict: undefined };
    expect(rateFigures(ungraded)).toBeNull();
    expect(isServableRate(ungraded)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* 3. pinDiagnosisCosts follows the same flip                          */
/* ------------------------------------------------------------------ */

describe("verdict gate: pinDiagnosisCosts", () => {
  function blank(): DiagnosisCostFields & { title: string } {
    return {
      title: "Brake Pads Replacement",
      diy_cost: "$1",
      shop_parts_cost: "$1",
      shop_labor_cost: "$1",
      shop_cost: "$1",
    };
  }

  it("pins figures for a held entry once its grade flips to SOUND", () => {
    const brake = findRepairRate("Brake Pads Replacement")!;
    const flipped: RepairRateEntry = { ...brake, verdict: "SOUND" };
    const d = blank();
    pinDiagnosisCosts(d, flipped);
    expect(d.price_status).toBe("book");
    expect(d.shop_cost).toBe(formatMoneyRange(rateFigures(flipped)!.shopTotal));
  });
});

/* ------------------------------------------------------------------ */
/* 4. Grade-change log                                                 */
/* ------------------------------------------------------------------ */

describe("grade-change log", () => {
  it("exists, is seeded with the grading of record, and is well-formed", () => {
    expect(RATE_GRADE_HISTORY.length).toBeGreaterThan(0);
    for (const rec of RATE_GRADE_HISTORY) {
      expect(rec.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(rec.entryId.length).toBeGreaterThan(0);
      expect(rec.grader.length).toBeGreaterThan(0);
      expect(rec.basis.length).toBeGreaterThan(0);
    }
    expect(RATE_GRADE_HISTORY[0].date).toBe("2026-11-16");
    expect(RATE_GRADE_HISTORY[0].entryId).toBe("ALL");
  });
});

/* ------------------------------------------------------------------ */
/* 5. Previously ungated surface: symptom-match cards                  */
/* ------------------------------------------------------------------ */

describe("SymptomMatchResults (previously ungated surface)", () => {
  it("a held match renders the honest no-price state, not book figures", () => {
    const entry = symptomLibrary.find((e) => e.diagnosis === "Worn Brake Pads")!;
    expect(entry).toBeTruthy();
    // The library title matches a SUSPECT book entry.
    const bookEntry = findRepairRate(entry.diagnosis);
    expect(bookEntry).not.toBeNull();
    expect(bookEntry!.verdict).not.toBe("SOUND");

    render(<SymptomMatchResults matches={[{ entry, score: 1 }]} vehicle="2020 Honda Accord" />);
    expect(screen.getByText(NOT_IN_BOOK_MESSAGE)).toBeTruthy();
    expect(screen.queryByText(/Estimated total:/)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* 6. GUARD: no new ungated call sites                                 */
/* ------------------------------------------------------------------ */

const CONSUMER_ALLOWLIST = [
  "src/components/diagnosis/SymptomMatchResults.tsx",
  "src/data/preliminaryCostRanges.ts",
  "src/lib/priceBook.ts",
  "supabase/functions/_shared/api-diagnose-analysis.ts",
  "supabase/functions/agent-diagnose/index.ts",
  "supabase/functions/api-estimate-repair/index.ts",
  "supabase/functions/diagnose-damage-photo/index.ts",
  "supabase/functions/diagnose-vehicle/index.ts",
  "supabase/functions/diagnose/index.ts",
  "supabase/functions/estimate-repair/index.ts",
  "supabase/functions/mcp/tools.ts",
].sort();

const GATE_TOKENS = /\b(rateFigures|findRepairRate|REPAIR_RATES|pinDiagnosisCosts)\b/;

function walk(dir: string, out: string[]) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      if (name === "node_modules" || name === "__tests__") continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
}

describe("guard: call-site census is the invariant", () => {
  // Ship-gate fix (Dec 5, 2026): this test walks and reads the whole src and
  // supabase/functions trees; under full-suite load on a contended runner it
  // exceeded the 5s default test timeout while passing standalone. The
  // assertion is unchanged; only the timeout is raised to 30s.
  it("the set of matcher/figure consumers equals the Brief 8 census allowlist", () => {
    const root = process.cwd();
    const files: string[] = [];
    walk(path.join(root, "src"), files);
    walk(path.join(root, "supabase", "functions"), files);

    const consumers = files
      .filter((f) => !f.endsWith("supabase/functions/_shared/repair-rates.ts"))
      .filter((f) => GATE_TOKENS.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(root, f).split(path.sep).join("/"))
      .sort();

    // A new file here means a new price path exists. It may only be
    // added to this list after the Brief 8 census is updated and the
    // file is verified to obtain figures through the gated shared
    // layer (rateFigures / pinDiagnosisCosts), never around it.
    expect(consumers).toEqual(CONSUMER_ALLOWLIST);
  }, 30000);
});
