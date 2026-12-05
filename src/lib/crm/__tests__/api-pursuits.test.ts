import { describe, it, expect, vi, beforeEach } from "vitest";

// Regression test for the pursuit truncation defect (Dec 5, 2026):
// fetchPursuits issued one unranged select, and PostgREST caps an
// unranged select at 1,000 rows, so with 1,948 pursuits in production
// the oldest 948 were invisible to the board, the queue, and (via the
// client-side filter) the shop record page. The seeded Royal Auto
// Clinic pursuit is the single oldest row. These tests pin the paging
// behavior against a fake PostgREST that honors eq filters and range
// windows over a 1,948-row fixture, newest first.

const TOTAL = 1948;
const rows = Array.from({ length: TOTAL }, (_, i) => ({
  id: `p-${i}`,
  shop_id: i === TOTAL - 1 ? "shop-old" : `shop-${i % 50}`,
  created_at: new Date(Date.UTC(2026, 0, 1) - i * 1000).toISOString(),
}));

const { state } = vi.hoisted(() => ({
  state: { calls: [] as { filters: Record<string, unknown>; range: [number, number] | null; returned: number }[] },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    schema: () => ({
      from: () => {
        const filters: Record<string, unknown> = {};
        let rangeArgs: [number, number] | null = null;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const builder: any = {
          select: () => builder,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return builder;
          },
          order: () => builder,
          range: (from: number, to: number) => {
            rangeArgs = [from, to];
            return builder;
          },
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          then: (resolve: (v: { data: unknown[]; error: null }) => void) => {
            const matched = rows.filter((r) =>
              Object.entries(filters).every(
                ([c, v]) => (r as unknown as Record<string, unknown>)[c] === v,
              ),
            );
            const [from, to] = rangeArgs ?? [0, matched.length - 1];
            const page = matched.slice(from, to + 1);
            state.calls.push({ filters, range: rangeArgs, returned: page.length });
            resolve({ data: page, error: null });
          },
        };
        return builder;
      },
    }),
  },
}));

import { fetchPursuits, fetchPursuitsForShop } from "../api";

beforeEach(() => {
  state.calls.length = 0;
});

describe("fetchPursuits pagination", () => {
  it("returns the full set past the 1,000-row PostgREST cap, newest first", async () => {
    const all = await fetchPursuits();
    expect(all).toHaveLength(TOTAL);
    expect(all[0].id).toBe("p-0");
    expect(all[TOTAL - 1].id).toBe(`p-${TOTAL - 1}`);
    expect(state.calls.length).toBe(2);
    expect(state.calls[0].range).toEqual([0, 999]);
    expect(state.calls[1].range).toEqual([1000, 1999]);
  });

  it("fetchPursuitsForShop returns the oldest pursuit for its shop", async () => {
    const mine = await fetchPursuitsForShop("shop-old");
    expect(mine).toHaveLength(1);
    expect(mine[0].id).toBe(`p-${TOTAL - 1}`);
    expect(state.calls[0].filters).toEqual({ shop_id: "shop-old" });
  });
});
