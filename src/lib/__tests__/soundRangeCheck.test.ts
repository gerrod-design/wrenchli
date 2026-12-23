/**
 * The range check on a SOUND entry. The gate is isServableRate
 * (supabase/functions/_shared/repair-rates.ts): being graded SOUND is not
 * enough, the entry's ranges must be valid too. Otherwise it is held back
 * exactly like a non-SOUND entry, on every path that serves figures
 * (rateFigures, pinDiagnosisCosts, servableRates).
 */
import { describe, it, expect, vi } from "vitest";
import {
  REPAIR_RATES,
  hasValidRanges,
  isServableRate,
  pinDiagnosisCosts,
  rateFigures,
  servableRates,
  PRICE_STATUS_NOT_IN_BOOK,
  type DiagnosisCostFields,
  type RepairRateEntry,
} from "../../../supabase/functions/_shared/repair-rates";

const soundEntries = REPAIR_RATES.filter((e) => e.verdict === "SOUND");
const plain = soundEntries.find((e) => !e.spanning && e.diyParts)!;
const spanning = soundEntries.find((e) => e.spanning);

function emptyDiagnosis(): DiagnosisCostFields {
  return {
    diy_cost: "$1–$2",
    shop_parts_cost: "$1–$2",
    shop_labor_cost: "$1–$2",
    shop_cost: "$1–$2",
  };
}

/** A copy of a SOUND entry with one field replaced. */
function withField(entry: RepairRateEntry, patch: Record<string, unknown>): RepairRateEntry {
  return { ...entry, ...patch } as RepairRateEntry;
}

describe("the book today: every SOUND entry passes the range check", () => {
  it("has SOUND entries to check", () => {
    expect(soundEntries.length).toBeGreaterThan(0);
    expect(plain).toBeDefined();
  });

  it.each(soundEntries.map((e) => [e.id, e] as const))("%s is still served", (_id, entry) => {
    expect(hasValidRanges(entry)).toBe(true);
    expect(isServableRate(entry)).toBe(true);
    expect(rateFigures(entry)).not.toBeNull();
  });

  it("serves the same entries as the verdict alone", () => {
    expect(servableRates().map((e) => e.id)).toEqual(soundEntries.map((e) => e.id));
  });
});

describe("a SOUND entry with a bad range is held back", () => {
  const bad: Array<[string, Record<string, unknown>]> = [
    ["shop parts reversed", { shopParts: [420, 160] }],
    ["shop parts negative", { shopParts: [-10, 160] }],
    ["shop parts not a number", { shopParts: [Number.NaN, 160] }],
    ["shop parts infinite", { shopParts: [10, Number.POSITIVE_INFINITY] }],
    ["shop parts zero", { shopParts: [0, 0] }],
    ["shop parts one number", { shopParts: [160] }],
    ["shop parts three numbers", { shopParts: [160, 420, 999] }],
    ["shop parts missing", { shopParts: undefined }],
    ["shop parts as text", { shopParts: ["160", "420"] }],
    ["shop parts low end as text", { shopParts: ["160", 420] }],
    ["shop parts low end null", { shopParts: [null, 420] }],
    ["labor hours reversed", { laborHours: [2.5, 1.5] }],
    ["labor hours negative", { laborHours: [-1, 2] }],
    ["DIY parts reversed", { diyParts: [130, 50] }],
    ["DIY parts negative", { diyParts: [-5, 50] }],
  ];

  it.each(bad)("%s", (_name, patch) => {
    const entry = withField(plain, patch);
    expect(entry.verdict).toBe("SOUND");
    expect(hasValidRanges(entry)).toBe(false);
    expect(isServableRate(entry)).toBe(false);
    expect(rateFigures(entry)).toBeNull();

    // The diagnosis path blanks every figure and says "not in the book".
    const d = pinDiagnosisCosts(emptyDiagnosis(), entry);
    expect(d.price_status).toBe(PRICE_STATUS_NOT_IN_BOOK);
    expect(d.rate_source).toBeNull();
    expect([d.diy_cost, d.shop_parts_cost, d.shop_labor_cost, d.shop_cost]).toEqual(["", "", "", ""]);
  });

  it("no DIY range (null) is still fine", () => {
    const entry = withField(plain, { diyParts: null });
    expect(isServableRate(entry)).toBe(true);
  });

  it("a low end of zero is fine", () => {
    const entry = withField(plain, { shopParts: [0, 50] });
    expect(isServableRate(entry)).toBe(true);
  });
});

describe("channel-spanning entries", () => {
  // The book may or may not have a SOUND spanning entry; build one from a
  // SOUND entry so the check is covered either way.
  const base: RepairRateEntry =
    spanning ?? withField(plain, { spanning: { independentParts: [100, 200], dealerParts: 300 } });

  it("a valid spanning entry is served", () => {
    expect(isServableRate(base)).toBe(true);
  });

  it("independent parts reversed: held back", () => {
    // Keep the low end (so the served low-to-dealer range is unchanged) and put the high end below it.
    const low = base.spanning!.independentParts[0];
    const entry = withField(base, { spanning: { ...base.spanning!, independentParts: [low, low / 2] } });
    expect(low).toBeGreaterThan(0);
    expect(isServableRate(entry)).toBe(false);
    expect(rateFigures(entry)).toBeNull();
  });

  it("dealer part below the independent low end: held back", () => {
    const low = base.spanning!.independentParts[0];
    const entry = withField(base, { spanning: { ...base.spanning!, dealerParts: low - 1 } });
    expect(isServableRate(entry)).toBe(false);
  });

  it("dealer part not a number: held back", () => {
    const entry = withField(base, { spanning: { ...base.spanning!, dealerParts: Number.NaN } });
    expect(isServableRate(entry)).toBe(false);
  });
});

/** The part of the MCP price tool's result these tests read. */
interface PriceCheckOutcome {
  result: Record<string, unknown>;
  servedFigure: boolean;
  rangeUsd: { low: number; high: number } | null;
}

// Loaded by path, not with a static import: a static import would add the
// edge function file, and its existing type errors, to the app's type check.
const { buildPriceCheck } = await vi.importActual<{
  buildPriceCheck: (args: { repair: string }) => PriceCheckOutcome;
}>("../../../supabase/functions/mcp/tools");

describe("the MCP price tool says why an entry is held", () => {
  /** Runs the tool with one book entry changed in memory, then puts the entry back. */
  function priceCheckWith(entry: RepairRateEntry, patch: Record<string, unknown>) {
    const index = REPAIR_RATES.indexOf(entry);
    REPAIR_RATES[index] = withField(entry, patch);
    try {
      return buildPriceCheck({ repair: entry.id });
    } finally {
      REPAIR_RATES[index] = entry;
    }
  }

  it("a SOUND entry with a broken range: no figures, and no claim that it failed grading", () => {
    const outcome = priceCheckWith(plain, { laborHours: [2, 1] });
    expect(outcome.result.published).toBe(false);
    expect(outcome.servedFigure).toBe(false);
    expect(outcome.rangeUsd).toBeNull();
    expect(outcome.result.message).toContain("a check on its numbers");
    expect(outcome.result.message).not.toContain("grading");
    expect(outcome.result.message).not.toContain("$");
  });

  it("an entry that isn't SOUND keeps the grading message", () => {
    const held = REPAIR_RATES.find((e) => e.verdict !== "SOUND")!;
    const outcome = buildPriceCheck({ repair: held.id });
    expect(outcome.result.published).toBe(false);
    expect(outcome.result.message).toContain("this one has not passed yet");
  });
});

describe("unchanged: the verdict still decides first", () => {
  it("a non-SOUND entry with valid ranges is still held back", () => {
    const held = REPAIR_RATES.find((e) => e.verdict !== "SOUND")!;
    expect(hasValidRanges(held)).toBe(true);
    expect(isServableRate(held)).toBe(false);
  });

  it("an ungraded entry is still held back", () => {
    const ungraded = withField(plain, { verdict: undefined });
    expect(isServableRate(ungraded)).toBe(false);
  });
});
