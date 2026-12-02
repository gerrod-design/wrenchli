/**
 * Ask a Tech V1 (Brief 9) -- pure helper and copy-rule tests.
 *
 * Pins:
 *  - the shop-speaking attribution format from the brief
 *    ("Dana · Marcus Auto Care · Service Advisor"),
 *  - the price-integrity notice: the brief's rule in plain
 *    words, ASCII-safe apart from the middot separator the
 *    product already uses, no verdict language, and never the
 *    word "diagnose" in Wrenchli's own copy,
 *  - first-reply math and its plain-words rendering,
 *  - responder list cleaning (both fields required, dedupe).
 */
import { describe, expect, it } from "vitest";
import {
  ASK_A_TECH_CONTEXT_NOTE,
  PRICE_INTEGRITY_NOTICE,
  firstReplyMinutes,
  formatReplyTime,
  messageAttribution,
  validateResponders,
} from "@/lib/askATech";

describe("messageAttribution", () => {
  it("labels a shop message with name, shop, and role", () => {
    expect(
      messageAttribution(
        { sender: "shop", responder_name: "Dana", responder_role: "Service Advisor" },
        "Marcus Auto Care",
        "owner",
      ),
    ).toBe("Dana · Marcus Auto Care · Service Advisor");
  });

  it("labels the driver's own messages by viewer", () => {
    const msg = { sender: "owner" as const, responder_name: null, responder_role: null };
    expect(messageAttribution(msg, "Marcus Auto Care", "owner")).toBe("You");
    expect(messageAttribution(msg, "Marcus Auto Care", "shop")).toBe("The driver");
  });

  it("falls back gracefully when a shop message lacks a responder", () => {
    expect(
      messageAttribution(
        { sender: "shop", responder_name: null, responder_role: null },
        "Marcus Auto Care",
        "owner",
      ),
    ).toBe("Marcus Auto Care");
  });
});

describe("price integrity notice and Wrenchli copy rules", () => {
  it("states the brief's rule in plain words", () => {
    expect(PRICE_INTEGRITY_NOTICE).toBe(
      "Prices discussed in this chat are conversation, not commitments.",
    );
  });

  it("contains no em-dash, en-dash, verdict language, or the word diagnose", () => {
    for (const copy of [PRICE_INTEGRITY_NOTICE, ASK_A_TECH_CONTEXT_NOTE]) {
      expect(copy).not.toContain("—");
      expect(copy).not.toContain("–");
      expect(copy.toLowerCase()).not.toContain("diagnose");
      expect(copy.toLowerCase()).not.toContain("you should");
      expect(copy.toLowerCase()).not.toContain("we recommend");
    }
  });
});

describe("firstReplyMinutes and formatReplyTime", () => {
  it("computes whole minutes between question and first reply", () => {
    expect(
      firstReplyMinutes("2026-11-27T10:00:00Z", "2026-11-27T12:30:00Z"),
    ).toBe(150);
  });

  it("returns null when either side is missing or out of order", () => {
    expect(firstReplyMinutes(null, "2026-11-27T12:30:00Z")).toBeNull();
    expect(firstReplyMinutes("2026-11-27T12:30:00Z", null)).toBeNull();
    expect(firstReplyMinutes("2026-11-27T12:30:00Z", "2026-11-27T10:00:00Z")).toBeNull();
  });

  it("renders plain words at each scale", () => {
    expect(formatReplyTime(null)).toBe("No replies yet");
    expect(formatReplyTime(25)).toBe("25 minutes");
    expect(formatReplyTime(60)).toBe("about 1 hour");
    expect(formatReplyTime(180)).toBe("about 3 hours");
    expect(formatReplyTime(60 * 26)).toBe("about 1 day");
    expect(formatReplyTime(60 * 50)).toBe("about 2 days");
  });
});

describe("validateResponders", () => {
  it("keeps complete pairs, trims, and drops exact duplicates", () => {
    const { responders, error } = validateResponders([
      { name: " Dana ", role: " Service Advisor " },
      { name: "Dana", role: "Service Advisor" },
      { name: "Marcus", role: "Mechanic" },
      { name: "", role: "" },
    ]);
    expect(error).toBeNull();
    expect(responders).toEqual([
      { name: "Dana", role: "Service Advisor" },
      { name: "Marcus", role: "Mechanic" },
    ]);
  });

  it("rejects a half-filled row", () => {
    const { error } = validateResponders([{ name: "Dana", role: "" }]);
    expect(error).toBe("Each person needs both a name and a role.");
  });
});
