/**
 * Tests for Brief 7 Part C staleness flags, including the
 * challenge-pass addendum: the day-14 owner-facing state uses
 * Decision 2's corrected claim language, and a unit test asserts
 * the day-7 and day-14 states and the exact claim wording.
 */
import { describe, expect, it } from "vitest";
import {
  acceptedOutcomeStaleness,
  chainTransportStaleness,
  hopTransportStaleness,
  outcomeDay14OwnerMessage,
  stalenessFindingsForHop,
  OUTCOME_DAY7_OWNER_MESSAGE,
  TRANSPORT_STALE_OWNER_MESSAGE,
  type StalenessHopLike,
} from "@/lib/heartbeat/staleness";

const ACCEPTED = "2026-11-01T12:00:00.000Z";

function hop(partial: Partial<StalenessHopLike>): StalenessHopLike {
  return {
    id: "hop-1",
    status: "accepted",
    preference_order: 1,
    transport_status: null,
    responded_at: ACCEPTED,
    outcome_reported_at: null,
    updated_at: ACCEPTED,
    ...partial,
  };
}

const at = (iso: string) => new Date(iso);

describe("transport staleness (24h)", () => {
  it("is not stale before 24 hours without a change", () => {
    const out = hopTransportStaleness(
      hop({ transport_status: "arranged", updated_at: "2026-11-10T12:00:00.000Z" }),
      at("2026-11-11T11:59:00.000Z"),
    );
    expect(out.stale).toBe(false);
    expect(out.ownerMessage).toBeNull();
  });

  it("is stale after 24 hours, with the brief's exact owner wording", () => {
    const out = hopTransportStaleness(
      hop({ transport_status: "picked_up", updated_at: "2026-11-10T12:00:00.000Z" }),
      at("2026-11-11T12:00:01.000Z"),
    );
    expect(out.stale).toBe(true);
    expect(out.ownerMessage).toBe("No update from the shop in over a day");
    expect(out.ownerMessage).toBe(TRANSPORT_STALE_OWNER_MESSAGE);
    expect(out.elapsedHours).toBe(24);
  });

  it("does not flag a finished transport thread", () => {
    const out = hopTransportStaleness(
      hop({ transport_status: "delivered", updated_at: "2026-11-01T12:00:00.000Z" }),
      at("2026-11-20T12:00:00.000Z"),
    );
    expect(out.stale).toBe(false);
  });

  it("chain staleness follows the hop carrying the live thread", () => {
    const hops = [
      hop({ id: "h1", status: "declined", transport_status: null }),
      hop({
        id: "h2",
        status: "accepted",
        preference_order: 2,
        transport_status: "requested",
        updated_at: "2026-11-09T12:00:00.000Z",
      }),
    ];
    const out = chainTransportStaleness(hops, true, at("2026-11-11T12:00:00.000Z"));
    expect(out.stale).toBe(true);
    expect(chainTransportStaleness(hops, false, at("2026-11-11T12:00:00.000Z")).stale).toBe(false);
  });
});

describe("accepted-to-outcome staleness (day 7 and day 14 states)", () => {
  it("has no state before day 7", () => {
    const out = acceptedOutcomeStaleness(hop({}), at("2026-11-07T12:00:00.000Z"));
    expect(out.state).toBe("none");
    expect(out.founderFlag).toBe(false);
    expect(out.ownerMessage).toBeNull();
  });

  it("at day 7: founder flag and the exact day-7 owner wording", () => {
    const out = acceptedOutcomeStaleness(hop({}), at("2026-11-08T12:00:00.000Z"));
    expect(out.state).toBe("day7");
    expect(out.founderFlag).toBe(true);
    expect(out.ownerMessage).toBe("The shop has not reported the outcome yet");
    expect(out.ownerMessage).toBe(OUTCOME_DAY7_OWNER_MESSAGE);
    expect(out.daysSinceAcceptance).toBe(7);
  });

  it("at day 14: the day-14 state with Decision 2's exact claim wording and date", () => {
    const out = acceptedOutcomeStaleness(hop({}), at("2026-11-15T12:00:00.000Z"));
    expect(out.state).toBe("day14");
    expect(out.founderFlag).toBe(true);
    // Accepted Nov 1, so the count date is Nov 15, 2026.
    expect(out.countsAsCompletedOn?.toISOString()).toBe("2026-11-15T12:00:00.000Z");
    expect(out.ownerMessage).toBe(
      "The shop has not reported the outcome yet. " +
        "This repair counts as completed and undisputed on November 15, 2026.",
    );
  });

  it("the day-14 claim sentence stands on its own with the exact wording", () => {
    expect(outcomeDay14OwnerMessage(new Date("2027-01-05T00:00:00.000Z"))).toBe(
      "This repair counts as completed and undisputed on January 5, 2027.",
    );
  });

  it("stays day 14 after day 14 until an outcome arrives", () => {
    const out = acceptedOutcomeStaleness(hop({}), at("2026-12-01T12:00:00.000Z"));
    expect(out.state).toBe("day14");
  });

  it("ends as soon as the shop reports an outcome", () => {
    const out = acceptedOutcomeStaleness(
      hop({ outcome_reported_at: "2026-11-10T12:00:00.000Z" }),
      at("2026-11-20T12:00:00.000Z"),
    );
    expect(out.state).toBe("none");
  });

  it("does not apply to hops that were never accepted", () => {
    const out = acceptedOutcomeStaleness(
      hop({ status: "sent", responded_at: null }),
      at("2026-11-20T12:00:00.000Z"),
    );
    expect(out.state).toBe("none");
  });
});

describe("staleness findings (founder-visible briefing records)", () => {
  it("emits a medium finding at day 7 and a high finding at day 14", () => {
    const day7 = stalenessFindingsForHop(hop({}), false, at("2026-11-08T12:00:00.000Z"));
    expect(day7).toHaveLength(1);
    expect(day7[0].severity).toBe("medium");
    expect(day7[0].source).toBe("staleness");
    const day14 = stalenessFindingsForHop(hop({}), false, at("2026-11-15T12:00:00.000Z"));
    expect(day14).toHaveLength(1);
    expect(day14[0].severity).toBe("high");
    expect(day14[0].detail).toContain("only to owner-confirmed completions");
  });

  it("emits a medium transport finding for a staled live thread", () => {
    const out = stalenessFindingsForHop(
      hop({ transport_status: "arranged", updated_at: "2026-11-05T12:00:00.000Z" }),
      true,
      at("2026-11-08T12:00:00.000Z"),
    );
    const t = out.find((f) => f.id.includes(":transport"));
    expect(t?.severity).toBe("medium");
    expect(t?.detail).toContain("no change for 72 hours");
  });

  it("a deliberately staled test thread raises its flag", () => {
    // Gate evidence shape: a thread frozen for 3 days must raise.
    const stale = hop({
      transport_status: "requested",
      updated_at: "2026-11-25T12:00:00.000Z",
    });
    const out = stalenessFindingsForHop(stale, true, at("2026-11-28T12:00:00.000Z"));
    expect(out.some((f) => f.id === "staleness:hop-1:transport")).toBe(true);
  });
});
