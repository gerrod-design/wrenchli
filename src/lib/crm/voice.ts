// Pulse Voice v1 — the thinking half of "Talk to Pulse".
//
// Everything here is pure and runs on a snapshot of the same data the
// Pulse screens load through src/lib/crm/api.ts (same session, same RLS,
// owner-only surface). Voice is an enhancement: every answer this module
// produces is also shown on screen, and every phrasing it understands can
// be typed instead of spoken.
//
// Hard rules baked in:
//  - Queries are read-only. This module never writes anything.
//  - A stage-change command is only ever STAGED here. The component
//    shows a confirmation card, and the change is written through the
//    existing approval path (proposeStepChange, then the owner's
//    approveStepChange) only when the owner confirms on screen.
//    Cancelling a staged command writes nothing at all.
//  - No sends of any kind exist in this surface.

import { isOwed } from "./fees";
import {
  LIFECYCLE_STEPS,
  type CrmTask,
  type Decline,
  type LifecycleStep,
  type Pursuit,
  type Shop,
} from "./types";

export interface PulseVoiceData {
  shops: Shop[];
  pursuits: Pursuit[];
  tasks: CrmTask[];
  declines: Decline[];
  /** Local date, YYYY-MM-DD, injected so tests are deterministic. */
  today: string;
}

export interface VoiceAnswer {
  spoken: string;
  lines: string[];
}

const MAX_SPOKEN_NAMES = 5;
const MAX_LINES = 8;

function shopName(data: PulseVoiceData, shopId: string): string {
  return data.shops.find((s) => s.id === shopId)?.name ?? "Unknown shop";
}

function joinNames(names: string[]): string {
  if (names.length <= MAX_SPOKEN_NAMES) return names.join(", ");
  return `${names.slice(0, MAX_SPOKEN_NAMES).join(", ")}, and ${names.length - MAX_SPOKEN_NAMES} more`;
}

function overdueTasks(data: PulseVoiceData): CrmTask[] {
  return data.tasks
    .filter((t) => t.status === "open" && !!t.due_date && t.due_date < data.today)
    .sort((a, b) => (a.due_date as string).localeCompare(b.due_date as string));
}

function owedList(data: PulseVoiceData): Pursuit[] {
  return data.pursuits.filter((p) => isOwed(p, data.tasks));
}

const PILOT_STEPS: LifecycleStep[] = ["sign", "activate", "prove"];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[?.!,;:'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findShop(data: PulseVoiceData, raw: string): Shop | null {
  const needle = normalize(raw);
  if (!needle) return null;
  let best: Shop | null = null;
  let bestScore = 0;
  for (const shop of data.shops) {
    const name = normalize(shop.name);
    if (needle.includes(name) || name.includes(needle)) {
      const score = Math.min(name.length, needle.length);
      if (score > bestScore) {
        best = shop;
        bestScore = score;
      }
      continue;
    }
    // Token overlap fallback for partial spoken names ("Royal Auto").
    const nameTokens = new Set(name.split(" ").filter((t) => t.length > 2));
    const hits = needle.split(" ").filter((t) => nameTokens.has(t)).length;
    if (hits >= 2 && hits > bestScore) {
      best = shop;
      bestScore = hits;
    }
  }
  return best;
}

export function answerQuery(rawTranscript: string, data: PulseVoiceData): VoiceAnswer {
  const text = normalize(rawTranscript);

  // Overdue next steps (the "overdue strategic partners" phrasing lands
  // here too: Pulse carries no separate strategic flag in v1, and the
  // answer says what it is actually listing rather than inventing one).
  if (text.includes("overdue")) {
    const overdue = overdueTasks(data);
    if (overdue.length === 0) {
      return { spoken: "Nothing is overdue. Every dated next step is still ahead of its date.", lines: ["No overdue next steps."] };
    }
    const lines = overdue.slice(0, MAX_LINES).map(
      (t) => `${shopName(data, t.shop_id ?? "")} — "${t.description}" was due ${t.due_date}.`,
    );
    if (overdue.length > MAX_LINES) lines.push(`…and ${overdue.length - MAX_LINES} more overdue steps.`);
    const names = [...new Set(overdue.map((t) => shopName(data, t.shop_id ?? "")))];
    return {
      spoken: `${overdue.length} next ${overdue.length === 1 ? "step is" : "steps are"} overdue, across ${names.length} ${names.length === 1 ? "shop" : "shops"}: ${joinNames(names)}.`,
      lines,
    };
  }

  // Pilot shops with no next step.
  if (text.includes("pilot") && (text.includes("no next step") || text.includes("owed") || text.includes("drifting"))) {
    const pilots = owedList(data).filter((p) => PILOT_STEPS.includes(p.current_step));
    if (pilots.length === 0) {
      return { spoken: "No pilot shops are drifting. Every signed or active pilot has a dated next step.", lines: ["No pilot pursuits on the owed list."] };
    }
    const lines = pilots.slice(0, MAX_LINES).map(
      (p) => `${shopName(data, p.shop_id)} — at ${p.current_step}, no dated next step.`,
    );
    return {
      spoken: `${pilots.length} pilot ${pilots.length === 1 ? "shop has" : "shops have"} no dated next step: ${joinNames(pilots.map((p) => shopName(data, p.shop_id)))}.`,
      lines,
    };
  }

  // Owed list: open pursuits with no dated next step.
  if (text.includes("no next step") || text.includes("owed") || text.includes("drifting")) {
    const owed = owedList(data);
    if (owed.length === 0) {
      return { spoken: "The owed list is empty. Every open pursuit has a dated next step.", lines: ["Owed list is empty."] };
    }
    const lines = owed.slice(0, MAX_LINES).map(
      (p) => `${shopName(data, p.shop_id)} — ${p.title}, at ${p.current_step}.`,
    );
    if (owed.length > MAX_LINES) lines.push(`…and ${owed.length - MAX_LINES} more.`);
    return {
      spoken: `${owed.length} ${owed.length === 1 ? "pursuit is" : "pursuits are"} drifting with no dated next step: ${joinNames(owed.map((p) => shopName(data, p.shop_id)))}.`,
      lines,
    };
  }

  // What is blocking progress.
  if (text.includes("block") || text.includes("stuck") || text.includes("in the way")) {
    const owed = owedList(data);
    const overdue = overdueTasks(data);
    const deferred = data.pursuits.filter((p) => p.status === "deferred");
    const recentDeclines = data.declines.slice(0, 3);
    const lines: string[] = [
      `${owed.length} open pursuits have no dated next step.`,
      `${overdue.length} dated next steps are overdue.`,
      `${deferred.length} pursuits are deferred.`,
      ...recentDeclines.map(
        (d) => `Decline on record${d.shop_id ? ` for ${shopName(data, d.shop_id)}` : ""}: ${d.reason}`,
      ),
    ];
    const spokenParts = [
      owed.length ? `${owed.length} ${owed.length === 1 ? "pursuit has" : "pursuits have"} no dated next step` : "",
      overdue.length ? `${overdue.length} next ${overdue.length === 1 ? "step is" : "steps are"} overdue` : "",
      recentDeclines.length ? `the most recent decline on record says: ${recentDeclines[0].reason}` : "",
    ].filter(Boolean);
    return {
      spoken: spokenParts.length
        ? `Here is what is blocking progress: ${spokenParts.join("; ")}.`
        : "Nothing on the board reads as a blocker right now: no drifting pursuits, nothing overdue, no declines on record.",
      lines,
    };
  }

  // Counts.
  if (text.includes("how many")) {
    const dealers = data.shops.filter((s) => s.kind === "dealer").length;
    const independents = data.shops.length - dealers;
    const open = data.pursuits.filter((p) => p.status === "open").length;
    const byStep = LIFECYCLE_STEPS.map(
      (step) => `${step}: ${data.pursuits.filter((p) => p.status === "open" && p.current_step === step).length}`,
    );
    return {
      spoken: `Pulse holds ${data.shops.length} shops: ${independents} independent${independents === 1 ? "" : "s"} and ${dealers} dealer${dealers === 1 ? "" : "s"}. ${open} pursuits are open.`,
      lines: [`Shops: ${data.shops.length} (${independents} independent, ${dealers} dealer)`, `Open pursuits: ${open}`, ...byStep],
    };
  }

  // One shop's state ("tell me about …", "where is …", "status of …").
  if (text.includes("about") || text.includes("status of") || text.includes("where is")) {
    const shop = findShop(data, text);
    if (shop) {
      const pursuit = data.pursuits.find((p) => p.shop_id === shop.id && p.status === "open")
        ?? data.pursuits.find((p) => p.shop_id === shop.id);
      if (!pursuit) {
        return { spoken: `${shop.name} is in Pulse with no pursuit on record.`, lines: [`${shop.name}: no pursuit.`] };
      }
      const openTasks = data.tasks.filter(
        (t) => t.pursuit_id === pursuit.id && t.status === "open",
      );
      const next = openTasks
        .filter((t) => !!t.due_date)
        .sort((a, b) => (a.due_date as string).localeCompare(b.due_date as string))[0];
      const lines = [
        `${shop.name} — ${pursuit.title}`,
        `Step: ${pursuit.current_step} · Status: ${pursuit.status}`,
        next
          ? `Next step: "${next.description}" due ${next.due_date}.`
          : "No dated next step. This pursuit is on the owed list.",
      ];
      return {
        spoken: `${shop.name} is at the ${pursuit.current_step} step. ${next ? `Its next step is ${next.description}, due ${next.due_date}.` : "It has no dated next step, so it sits on the owed list."}`,
        lines,
      };
    }
  }

  return {
    spoken:
      "I can answer from the board: ask what is overdue, which pursuits have no next step, which pilot shops are drifting, what is blocking progress, how many shops Pulse holds, or tell me about a shop by name. To change a step, say: move a shop to a step, and I will stage it for your confirmation.",
    lines: [
      "Try: “What is overdue?”",
      "Try: “Which pursuits have no next step?”",
      "Try: “What is blocking progress?”",
      "Try: “How many shops do we have?”",
      "Try: “Tell me about Royal Auto Clinic.”",
      "Commands are staged, never applied directly: “Move Royal Auto Clinic to engage.”",
    ],
  };
}

export interface StagedStepChange {
  pursuit: Pursuit;
  shop: Shop;
  fromStep: LifecycleStep;
  toStep: LifecycleStep;
}

const STEP_SYNONYMS: Record<string, LifecycleStep> = {
  target: "target",
  engage: "engage",
  engaged: "engage",
  qualify: "qualify",
  qualified: "qualify",
  design: "design",
  designed: "design",
  sign: "sign",
  signed: "sign",
  activate: "activate",
  activated: "activate",
  active: "activate",
  prove: "prove",
  proven: "prove",
  expand: "expand",
  expanded: "expand",
  renew: "renew",
  renewed: "renew",
};

/**
 * Parse a spoken (or typed) stage-change command. Returns the staged
 * change, or a spoken explanation of why it cannot be staged. Nothing is
 * written by this function; the caller shows the confirmation card.
 */
export function parseStepCommand(
  rawTranscript: string,
  data: PulseVoiceData,
): { staged: StagedStepChange } | { error: string } | null {
  const text = normalize(rawTranscript);
  if (!/^(move|advance|set|mark|put)\b/.test(text)) return null;

  const toMatch = text.match(/\bto\s+([a-z]+)\b/);
  const stepWord = toMatch?.[1] ?? "";
  const toStep = STEP_SYNONYMS[stepWord];
  if (!toStep) {
    return { error: `I heard a move command but not a step I know. Steps are: ${LIFECYCLE_STEPS.join(", ")}.` };
  }

  const shopText = text.replace(/^(move|advance|set|mark|put)\s+/, "").replace(/\s+to\s+[a-z]+\s*$/, "");
  const shop = findShop(data, shopText);
  if (!shop) {
    return { error: "I could not match that to a shop in Pulse. Say the shop name as it appears on the board." };
  }

  const pursuit =
    data.pursuits.find((p) => p.shop_id === shop.id && p.status === "open") ??
    data.pursuits.find((p) => p.shop_id === shop.id);
  if (!pursuit) return { error: `${shop.name} has no pursuit on record to move.` };
  if (pursuit.status !== "open") {
    return { error: `${shop.name}'s pursuit is ${pursuit.status}, so it cannot be moved. Reopen it on the shop record first.` };
  }
  if (pursuit.current_step === toStep) {
    return { error: `${shop.name} is already at the ${toStep} step.` };
  }
  return { staged: { pursuit, shop, fromStep: pursuit.current_step, toStep } };
}
