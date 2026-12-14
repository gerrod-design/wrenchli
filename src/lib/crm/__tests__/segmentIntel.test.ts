import { describe, it, expect } from "vitest";
import {
  SEGMENT_INTEL,
  selectSegmentIntel,
  isIntelStale,
} from "../segmentIntel";

describe("segment intel library", () => {
  it("carries a source and dates on every item", () => {
    for (const item of SEGMENT_INTEL) {
      expect(item.source.length, item.id).toBeGreaterThan(0);
      expect(item.sourceDate.length, item.id).toBeGreaterThan(0);
      expect(item.pulledDate, item.id).toBe("2026-12-14");
      expect(item.headline.length, item.id).toBeGreaterThan(0);
      expect(item.detail.length, item.id).toBeGreaterThan(0);
    }
  });

  it("keeps the three audiences separate and all represented", () => {
    const audiences = new Set(SEGMENT_INTEL.map((i) => i.audience));
    expect(audiences).toEqual(new Set(["owners", "techs", "drivers"]));
  });

  it("keeps the Cox figures flagged as shopping data, never repair data", () => {
    const cox = SEGMENT_INTEL.find((i) => i.id === "owners-dealer-ai-shopping");
    expect(cox).toBeDefined();
    expect(cox!.flag).toMatch(/SHOPPING/);
    expect(cox!.flag).toMatch(/not repair/);
  });

  it("marks the driver item as framing, not surveyed data", () => {
    const driver = SEGMENT_INTEL.find((i) => i.audience === "drivers");
    expect(driver).toBeDefined();
    expect(driver!.flag).toMatch(/not surveyed driver data/);
  });

  it("selects dealer-only items for dealers and not for independent shops", () => {
    const dealerIds = selectSegmentIntel("dealer").map((i) => i.id);
    const shopIds = selectSegmentIntel("shop").map((i) => i.id);
    expect(dealerIds).toContain("owners-dealer-pay-structure-shift");
    expect(dealerIds).toContain("owners-dealer-ai-shopping");
    expect(shopIds).not.toContain("owners-dealer-pay-structure-shift");
    expect(shopIds).not.toContain("owners-dealer-ai-shopping");
    expect(shopIds).toContain("techs-independents-vs-dealers");
  });

  it("orders owners before techs before drivers", () => {
    const selected = selectSegmentIntel("shop");
    const audiences = selected.map((i) => i.audience);
    const order = { owners: 0, techs: 1, drivers: 2 } as const;
    const ranks = audiences.map((a) => order[a]);
    expect(ranks).toEqual([...ranks].sort((x, y) => x - y));
  });

  it("flags staleness only after the pull ages past the window", () => {
    const item = SEGMENT_INTEL[0];
    expect(isIntelStale(item, new Date("2026-12-20T00:00:00Z"))).toBe(false);
    expect(isIntelStale(item, new Date("2027-06-01T00:00:00Z"))).toBe(true);
  });
});
