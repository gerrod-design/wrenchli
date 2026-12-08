import { describe, expect, it } from "vitest";
import {
  hasUnansweredQuestion,
  oldestUnansweredQuestionAgeMinutes,
  type AskATechMessage,
} from "@/lib/askATech";

let nextId = 1;

function msg(
  sender: AskATechMessage["sender"],
  iso: string,
): AskATechMessage {
  const id = nextId++;

  return {
    id: `message-${id}`,
    sender,
    responder_name: sender === "shop" ? "Dana" : null,
    responder_role: sender === "shop" ? "Service Advisor" : null,
    body: `${sender} message ${id}`,
    created_at: iso,
  };
}

describe("hasUnansweredQuestion", () => {
  it("returns false for an empty array", () => {
    expect(hasUnansweredQuestion([])).toBe(false);
  });

  it("returns true for one owner message", () => {
    expect(
      hasUnansweredQuestion([msg("owner", "2026-12-07T10:00:00.000Z")]),
    ).toBe(true);
  });

  it("returns false when an owner message is followed by a shop message", () => {
    expect(
      hasUnansweredQuestion([
        msg("owner", "2026-12-07T10:00:00.000Z"),
        msg("shop", "2026-12-07T11:00:00.000Z"),
      ]),
    ).toBe(false);
  });

  it("returns true when a shop message is followed by an owner message", () => {
    expect(
      hasUnansweredQuestion([
        msg("shop", "2026-12-07T10:00:00.000Z"),
        msg("owner", "2026-12-07T11:00:00.000Z"),
      ]),
    ).toBe(true);
  });

  it("returns true for owner, shop, owner messages", () => {
    expect(
      hasUnansweredQuestion([
        msg("owner", "2026-12-07T09:00:00.000Z"),
        msg("shop", "2026-12-07T10:00:00.000Z"),
        msg("owner", "2026-12-07T11:00:00.000Z"),
      ]),
    ).toBe(true);
  });

  it("returns false for owner, owner, shop messages", () => {
    expect(
      hasUnansweredQuestion([
        msg("owner", "2026-12-07T09:00:00.000Z"),
        msg("owner", "2026-12-07T10:00:00.000Z"),
        msg("shop", "2026-12-07T11:00:00.000Z"),
      ]),
    ).toBe(false);
  });
});

describe("oldestUnansweredQuestionAgeMinutes", () => {
  const nowMs = Date.parse("2026-12-07T12:00:00.000Z");

  it("returns null for an empty array", () => {
    expect(oldestUnansweredQuestionAgeMinutes([], nowMs)).toBeNull();
  });

  it("returns null when every question is answered", () => {
    expect(
      oldestUnansweredQuestionAgeMinutes(
        [
          msg("owner", "2026-12-07T10:00:00.000Z"),
          msg("shop", "2026-12-07T11:00:00.000Z"),
        ],
        nowMs,
      ),
    ).toBeNull();
  });

  it("returns the age of a single unanswered owner message", () => {
    expect(
      oldestUnansweredQuestionAgeMinutes(
        [msg("owner", "2026-12-06T11:00:00.000Z")],
        nowMs,
      ),
    ).toBe(1500);
  });

  it("counts only the owner question after the latest shop reply", () => {
    expect(
      oldestUnansweredQuestionAgeMinutes(
        [
          msg("owner", "2026-12-07T10:00:00.000Z"),
          msg("shop", "2026-12-07T10:30:00.000Z"),
          msg("owner", "2026-12-06T11:00:00.000Z"),
        ],
        nowMs,
      ),
    ).toBe(1500);
  });

  it("uses the oldest of multiple unanswered owner messages", () => {
    expect(
      oldestUnansweredQuestionAgeMinutes(
        [
          msg("owner", "2026-12-06T11:00:00.000Z"),
          msg("owner", "2026-12-07T11:00:00.000Z"),
        ],
        nowMs,
      ),
    ).toBe(1500);
  });

  it("returns null when the unanswered message has an invalid date", () => {
    expect(
      oldestUnansweredQuestionAgeMinutes(
        [msg("owner", "not-a-date")],
        nowMs,
      ),
    ).toBeNull();
  });
});
