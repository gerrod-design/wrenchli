/**
 * Registry of every fact a prospecting-board card can display. It is the
 * single source for field metadata and the canonical order of card anatomy.
 *
 * Stored selections in crm.board_preferences are untrusted jsonb and must
 * always pass through sanitizeCardFields before rendering. Canonical ordering
 * keeps every card's anatomy identical regardless of selection order.
 */
import type { BoardCardField } from "./types";

export const BOARD_CARD_FIELDS: {
  key: BoardCardField;
  label: string;
  hint: string;
}[] = [
  {
    key: "step",
    label: "Lifecycle step",
    hint: "The pursuit's current step chip.",
  },
  {
    key: "capacity",
    label: "Capacity freshness",
    hint: "Whether the shop's capacity picture is confirmed, stale, or never confirmed.",
  },
  {
    key: "staleness",
    label: "Staleness",
    hint: "Days since last touch and overdue next-step marker.",
  },
  {
    key: "rating",
    label: "Rating snapshot",
    hint: "The latest public review snapshot: rating and review count, dated.",
  },
  {
    key: "last_touch",
    label: "Last touch",
    hint: "When the shop was last touched, in days.",
  },
  {
    key: "next_step",
    label: "Next step",
    hint: "The pursuit's next dated step and its due date.",
  },
  {
    key: "reviewed",
    label: "Reviewed mark",
    hint: "When you last marked the shop reviewed.",
  },
];

export const DEFAULT_CARD_FIELDS: BoardCardField[] = [
  "step",
  "capacity",
  "staleness",
];

const VALID_CARD_FIELDS = new Set<string>(
  BOARD_CARD_FIELDS.map(({ key }) => key),
);

function isBoardCardField(value: unknown): value is BoardCardField {
  return typeof value === "string" && VALID_CARD_FIELDS.has(value);
}

export function sanitizeCardFields(input: unknown): BoardCardField[] {
  if (!Array.isArray(input)) {
    return [...DEFAULT_CARD_FIELDS];
  }

  const selected = new Set<BoardCardField>();
  for (const entry of input) {
    if (isBoardCardField(entry)) {
      selected.add(entry);
    }
  }

  return BOARD_CARD_FIELDS.filter(({ key }) => selected.has(key)).map(
    ({ key }) => key,
  );
}

export function cardFieldLabel(key: BoardCardField): string {
  const field = BOARD_CARD_FIELDS.find((entry) => entry.key === key);
  if (!field) {
    throw new Error(`Unknown board card field: ${key}`);
  }
  return field.label;
}
