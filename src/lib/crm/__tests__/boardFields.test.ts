import { describe, expect, it } from "vitest";
import {
  BOARD_CARD_FIELDS,
  DEFAULT_CARD_FIELDS,
  cardFieldLabel,
  sanitizeCardFields,
} from "../boardFields";

describe("boardFields", () => {
  it("defaults to the three legacy card fields", () => {
    expect(DEFAULT_CARD_FIELDS).toEqual(["step", "capacity", "staleness"]);
  });

  it("returns a shuffled valid selection in canonical order", () => {
    expect(
      sanitizeCardFields([
        "reviewed",
        "next_step",
        "last_touch",
        "rating",
        "staleness",
        "capacity",
        "step",
      ]),
    ).toEqual([
      "step",
      "capacity",
      "staleness",
      "rating",
      "last_touch",
      "next_step",
      "reviewed",
    ]);
  });

  it("drops unknown keys", () => {
    expect(
      sanitizeCardFields(["rating", "not_a_field", "step", null, 42]),
    ).toEqual(["step", "rating"]);
  });

  it("drops duplicate keys", () => {
    expect(
      sanitizeCardFields(["rating", "step", "rating", "capacity", "step"]),
    ).toEqual(["step", "capacity", "rating"]);
  });

  it.each([null, "step", { fields: ["step"] }, 42])(
    "falls back to a copy of the defaults for non-array input %j",
    (input) => {
      const result = sanitizeCardFields(input);
      expect(result).toEqual(DEFAULT_CARD_FIELDS);
      expect(result).not.toBe(DEFAULT_CARD_FIELDS);
    },
  );

  it("keeps an empty array empty", () => {
    expect(sanitizeCardFields([])).toEqual([]);
  });

  it("returns an empty array when every entry is invalid", () => {
    expect(sanitizeCardFields(["unknown", "also_unknown", null])).toEqual([]);
  });

  it("returns the registry label for every field key", () => {
    for (const { key, label } of BOARD_CARD_FIELDS) {
      expect(cardFieldLabel(key)).toBe(label);
    }
  });
});
