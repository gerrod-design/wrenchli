// FILE: src/lib/__tests__/capacity.test.ts
import { describe, it, expect } from "vitest";
import {
  CAPACITY_FRESHNESS,
  INTERIM_HONESTY_LINE,
  groupFreshness,
  parseCapacityRecord,
  deriveOpening,
  openingLine,
  agePhrase,
} from "../capacity";

// Monday, December 7, 2026 at noon local
const NOW = new Date(2026, 11, 7, 12, 0, 0);

function daysAgo(n: number, base: Date = NOW): string {
  const d = new Date(base);
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

function makeRawRecord(overrides: Record<string, unknown> = {}): unknown {
  return {
    shop_id: "shop-abc",
    bays: 12,
    technicians: 5,
    weekly_job_ceiling: 40,
    referral_ceiling_override: 9,
    structural_source: "shop_override",
    structural_confirmed_at: daysAgo(5),
    backlog_state: "open",
    next_opening: null,
    backlog_source: "shop_override",
    backlog_confirmed_at: daysAgo(2),
    urgency_capacity: "same_day",
    urgency_source: "shop_override",
    urgency_confirmed_at: daysAgo(1),
    bands: {
      small: { state: "open", source: "shop_override", confirmed_at: daysAgo(1) },
      large: { state: "tight", source: "shop_override", confirmed_at: daysAgo(1) },
    },
    ...overrides,
  };
}

describe("CAPACITY_FRESHNESS", () => {
  it("exports structuralDays 30 and stateDays 7", () => {
    expect(CAPACITY_FRESHNESS.structuralDays).toBe(30);
    expect(CAPACITY_FRESHNESS.stateDays).toBe(7);
  });
});

describe("INTERIM_HONESTY_LINE", () => {
  it("is the expected string", () => {
    expect(INTERIM_HONESTY_LINE).toBe(
      "The shop confirms timing when it responds."
    );
  });
});

describe("groupFreshness", () => {
  it("returns never for null", () => {
    expect(groupFreshness(null, 7, NOW)).toBe("never");
  });

  it("returns fresh for 3 days ago with window 7", () => {
    expect(groupFreshness(daysAgo(3), 7, NOW)).toBe("fresh");
  });

  it("returns stale for 8 days ago with window 7", () => {
    expect(groupFreshness(daysAgo(8), 7, NOW)).toBe("stale");
  });

  it("returns fresh for 29 days ago with window 30", () => {
    expect(groupFreshness(daysAgo(29), 30, NOW)).toBe("fresh");
  });

  it("returns stale for 31 days ago with window 30", () => {
    expect(groupFreshness(daysAgo(31), 30, NOW)).toBe("stale");
  });
});

describe("parseCapacityRecord", () => {
  it("returns null for null input", () => {
    expect(parseCapacityRecord(null)).toBeNull();
  });

  it("returns null when shop_id is missing", () => {
    const raw = makeRawRecord();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (raw as any).shop_id;
    expect(parseCapacityRecord(raw)).toBeNull();
  });

  it("maps every field from a full JSON", () => {
    const raw = makeRawRecord();
    const record = parseCapacityRecord(raw);
    expect(record).not.toBeNull();
    expect(record!.shopId).toBe("shop-abc");
    expect(record!.bays).toBe(12);
    expect(record!.technicians).toBe(5);
    expect(record!.weeklyJobCeiling).toBe(40);
    expect(record!.referralCeilingOverride).toBe(9);
    expect(record!.structuralSource).toBe("shop_override");
    expect(record!.structuralConfirmedAt).toBeTruthy();
    expect(record!.backlogState).toBe("open");
    expect(record!.nextOpening).toBeNull();
    expect(record!.backlogSource).toBe("shop_override");
    expect(record!.backlogConfirmedAt).toBeTruthy();
    expect(record!.urgencyCapacity).toBe("same_day");
    expect(record!.urgencySource).toBe("shop_override");
    expect(record!.urgencyConfirmedAt).toBeTruthy();
    expect(record!.bands.small).not.toBeNull();
    expect(record!.bands.small!.state).toBe("open");
    expect(record!.bands.small!.source).toBe("shop_override");
    expect(record!.bands.large).not.toBeNull();
    expect(record!.bands.large!.state).toBe("tight");
  });

  it("yields bands { small: null, large: null } when bands is missing", () => {
    const raw = makeRawRecord({ bands: undefined });
    const record = parseCapacityRecord(raw);
    expect(record).not.toBeNull();
    expect(record!.bands.small).toBeNull();
    expect(record!.bands.large).toBeNull();
  });
});

// Helper to build a parsed record via parseCapacityRecord
function parsedRecord(overrides: Record<string, unknown> = {}) {
  const r = parseCapacityRecord(makeRawRecord(overrides));
  if (!r) throw new Error("parseCapacityRecord returned null unexpectedly");
  return r;
}

describe("deriveOpening", () => {
  it("returns null for null record", () => {
    expect(deriveOpening(null, NOW)).toBeNull();
  });

  it("dated: fresh trusted backlog with next_opening today or later", () => {
    // backlog confirmed 2 days ago (Dec 5), next_opening Dec 10
    const record = parsedRecord({
      backlog_state: "open",
      backlog_source: "shop_override",
      backlog_confirmed_at: daysAgo(2),
      next_opening: "2026-12-10",
      bands: null,
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("dated");
    expect(opening!.openingDate).toBe("2026-12-10");
  });

  it("stale: expired next_opening (yesterday) with no open bands", () => {
    // next_opening Dec 6 (yesterday), should not be shown as dated
    const record = parsedRecord({
      backlog_state: "open",
      backlog_source: "shop_override",
      backlog_confirmed_at: daysAgo(2),
      next_opening: "2026-12-06",
      bands: null,
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("stale");
  });

  it("stale stamp: backlog confirmed 10 days ago is not dated even with future next_opening and no open bands", () => {
    const record = parsedRecord({
      backlog_state: "open",
      backlog_source: "shop_override",
      backlog_confirmed_at: daysAgo(10),
      next_opening: "2026-12-10",
      bands: null,
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("stale");
  });

  it("inferred source never yields open_band", () => {
    const record = parsedRecord({
      backlog_state: null,
      backlog_source: null,
      backlog_confirmed_at: null,
      next_opening: null,
      bands: {
        small: { state: "open", source: "inferred", confirmed_at: daysAgo(1) },
        large: null,
      },
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("stale");
  });

  it("open_band: large band open fresh trusted when small not open", () => {
    const record = parsedRecord({
      backlog_state: null,
      backlog_source: null,
      backlog_confirmed_at: null,
      next_opening: null,
      bands: {
        small: { state: "tight", source: "specialist_recorded", confirmed_at: daysAgo(1) },
        large: { state: "open", source: "specialist_recorded", confirmed_at: daysAgo(1) },
      },
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("open_band");
    expect(opening!.band).toBe("large");
  });

  it("open_band: small preferred over large when both open and fresh trusted", () => {
    const record = parsedRecord({
      backlog_state: null,
      backlog_source: null,
      backlog_confirmed_at: null,
      next_opening: null,
      bands: {
        small: { state: "open", source: "declared_window", confirmed_at: daysAgo(1) },
        large: { state: "open", source: "sync", confirmed_at: daysAgo(1) },
      },
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("open_band");
    expect(opening!.band).toBe("small");
  });

  it("stale: tight band is not an opening", () => {
    const record = parsedRecord({
      backlog_state: null,
      backlog_source: null,
      backlog_confirmed_at: null,
      next_opening: null,
      bands: {
        small: { state: "tight", source: "shop_override", confirmed_at: daysAgo(1) },
        large: null,
      },
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("stale");
  });
});

describe("openingLine", () => {
  it("dated: exact line for Dec 10 opening confirmed Dec 5 (Saturday)", () => {
    // Dec 5 is two days before Dec 7 (Monday) = Saturday
    const record = parsedRecord({
      backlog_state: "open",
      backlog_source: "shop_override",
      backlog_confirmed_at: daysAgo(2), // Dec 5 = Saturday
      next_opening: "2026-12-10",
      bands: null,
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("dated");
    const line = openingLine(opening!, NOW);
    expect(line).toBe("Next opening Thursday, confirmed Saturday.");
  });

  it("stale with stamp: contains 'Timing was last confirmed' and ends with interim line", () => {
    const record = parsedRecord({
      backlog_state: "open",
      backlog_source: "shop_override",
      backlog_confirmed_at: daysAgo(10),
      next_opening: "2026-12-10",
      bands: null,
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("stale");
    const line = openingLine(opening!, NOW);
    expect(line).toContain("Timing was last confirmed");
    expect(line).toMatch(new RegExp(`${INTERIM_HONESTY_LINE.replace(/\./g, "\\.")}$`));
  });

  it("stale without stamp: returns only the interim line", () => {
    // Record with no confirmed timestamps at all
    const record = parsedRecord({
      backlog_state: null,
      backlog_source: null,
      backlog_confirmed_at: null,
      next_opening: null,
      structural_confirmed_at: null,
      urgency_confirmed_at: null,
      bands: null,
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("stale");
    expect(opening!.confirmedAt).toBeFalsy();
    const line = openingLine(opening!, NOW);
    expect(line).toBe(INTERIM_HONESTY_LINE);
  });

  it("open_band: contains 'Taking new work this week, confirmed'", () => {
    const record = parsedRecord({
      backlog_state: null,
      backlog_source: null,
      backlog_confirmed_at: null,
      next_opening: null,
      bands: {
        small: { state: "open", source: "shop_override", confirmed_at: daysAgo(0) },
        large: null,
      },
    });
    const opening = deriveOpening(record, NOW);
    expect(opening).not.toBeNull();
    expect(opening!.kind).toBe("open_band");
    const line = openingLine(opening!, NOW);
    expect(line).toContain("Taking new work this week, confirmed");
  });

  it("raw-number guard: capacity figures never appear in any opening line", () => {
    // dated line
    const datedRecord = parsedRecord({
      bays: 12,
      technicians: 5,
      weekly_job_ceiling: 40,
      referral_ceiling_override: 9,
      backlog_state: "open",
      backlog_source: "shop_override",
      backlog_confirmed_at: daysAgo(2),
      next_opening: "2026-12-10",
      bands: null,
    });
    const datedOpening = deriveOpening(datedRecord, NOW);
    expect(datedOpening!.kind).toBe("dated");
    const datedLine = openingLine(datedOpening!, NOW);
    expect(datedLine).not.toContain("12");
    expect(datedLine).not.toContain("40");
    expect(datedLine).not.toContain("9");

    // open_band line
    const bandRecord = parsedRecord({
      bays: 12,
      technicians: 5,
      weekly_job_ceiling: 40,
      referral_ceiling_override: 9,
      backlog_state: null,
      backlog_source: null,
      backlog_confirmed_at: null,
      next_opening: null,
      bands: {
        small: { state: "open", source: "sync", confirmed_at: daysAgo(1) },
        large: null,
      },
    });
    const bandOpening = deriveOpening(bandRecord, NOW);
    expect(bandOpening!.kind).toBe("open_band");
    const bandLine = openingLine(bandOpening!, NOW);
    expect(bandLine).not.toContain("12");
    expect(bandLine).not.toContain("40");
    expect(bandLine).not.toContain("9");

    // stale line
    const staleRecord = parsedRecord({
      bays: 12,
      technicians: 5,
      weekly_job_ceiling: 40,
      referral_ceiling_override: 9,
      backlog_state: null,
      backlog_source: null,
      backlog_confirmed_at: null,
      next_opening: null,
      bands: null,
    });
    const staleOpening = deriveOpening(staleRecord, NOW);
    expect(staleOpening!.kind).toBe("stale");
    const staleLine = openingLine(staleOpening!, NOW);
    expect(staleLine).not.toContain("12");
    expect(staleLine).not.toContain("40");
    expect(staleLine).not.toContain("9");
  });
});

describe("agePhrase", () => {
  it("returns 'not confirmed yet' for null", () => {
    expect(agePhrase(null, NOW)).toBe("not confirmed yet");
  });

  it("returns 'confirmed today' for a timestamp today", () => {
    const today = new Date(NOW);
    today.setHours(1, 0, 0, 0);
    expect(agePhrase(today.toISOString(), NOW)).toBe("confirmed today");
  });

  it("returns 'confirmed yesterday' for 1 day ago", () => {
    expect(agePhrase(daysAgo(1), NOW)).toBe("confirmed yesterday");
  });

  it("returns 'confirmed N days ago' for 3 days ago", () => {
    expect(agePhrase(daysAgo(3), NOW)).toBe("confirmed 3 days ago");
  });

  it("starts with 'confirmed on' for 40 days ago", () => {
    expect(agePhrase(daysAgo(40), NOW)).toMatch(/^confirmed on /);
  });
});
