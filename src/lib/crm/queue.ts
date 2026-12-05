/**
 * Unified work queue for Pulse (P2-1).
 *
 * The queue merges the owed list, overdue dated steps, and the Engagement
 * Brief's weekly queue into one triage surface (the Close Inbox pattern),
 * along with this week's call list and due decline revisits. Items are
 * derived fresh on each load.
 *
 * Marking an item done records a queue_completions row for the day and
 * changes nothing else: the queue itself sends nothing and moves no pursuit.
 */

import { owedPursuits } from "./fees";
import { mondayOf } from "./prospects";
import type { BriefItem } from "./prospects";
import type {
  CallListEntry,
  CrmTask,
  Decline,
  Pursuit,
  QueueCompletion,
  Shop,
} from "./types";

export type WorkQueueSource =
  | "owed"
  | "overdue"
  | "brief"
  | "call_list"
  | "revisit"
  | "step";

export type WorkQueueSection = "inbox" | "week" | "future";

export interface WorkQueueItem {
  key: string;
  source: WorkQueueSource;
  section: WorkQueueSection;
  shopId: string;
  shopName: string;
  pursuitId: string | null;
  title: string;
  detail: string | null;
  dueDate: string | null;
}

export interface WorkQueue {
  inbox: WorkQueueItem[];
  week: WorkQueueItem[];
  future: WorkQueueItem[];
  doneToday: WorkQueueItem[];
  counts: { inbox: number; week: number; future: number; doneToday: number };
}

function compareByDueDate(a: WorkQueueItem, b: WorkQueueItem): number {
  const aDue = a.dueDate ?? "9999-12-31";
  const bDue = b.dueDate ?? "9999-12-31";
  if (aDue < bDue) return -1;
  if (aDue > bDue) return 1;
  return 0;
}

function compareInbox(a: WorkQueueItem, b: WorkQueueItem): number {
  const dueComparison = compareByDueDate(a, b);
  if (dueComparison !== 0) return dueComparison;
  if (a.shopName < b.shopName) return -1;
  if (a.shopName > b.shopName) return 1;
  return 0;
}

export function buildWorkQueue(input: {
  shops: Shop[];
  pursuits: Pursuit[];
  tasks: CrmTask[];
  briefItems: BriefItem[];
  callListEntries: CallListEntry[];
  declines: Decline[];
  completions: QueueCompletion[];
  now?: Date;
}): WorkQueue {
  const now = input.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const weekMonday = mondayOf(now);

  const weekEndDate = new Date(`${today}T00:00:00.000Z`);
  weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 7);
  const weekEnd = weekEndDate.toISOString().slice(0, 10);

  const shopById = new Map(
    input.shops.map((shop) => [shop.id, shop] as const),
  );
  const pursuitById = new Map(
    input.pursuits.map((pursuit) => [pursuit.id, pursuit] as const),
  );
  const completedKeys = new Set(
    input.completions.map((completion) => completion.item_key),
  );

  const shopNameFor = (shopId: string): string | null => {
    const shop = shopById.get(shopId);
    return shop ? shop.name : null;
  };

  const owedItems: WorkQueueItem[] = [];
  for (const pursuit of owedPursuits(input.pursuits, input.tasks)) {
    const shopName = shopNameFor(pursuit.shop_id);
    if (shopName === null) continue;

    const undatedTask = input.tasks.find(
      (task) =>
        task.pursuit_id === pursuit.id &&
        task.status === "open" &&
        task.due_date === null,
    );

    owedItems.push({
      key: `owed:${pursuit.id}`,
      source: "owed",
      section: "inbox",
      shopId: pursuit.shop_id,
      shopName,
      pursuitId: pursuit.id,
      title: undatedTask?.description ?? "No dated next step",
      detail: pursuit.title,
      dueDate: null,
    });
  }

  const overdueItems: WorkQueueItem[] = [];
  const overdueShopIds = new Set<string>();
  for (const task of input.tasks) {
    const dueDate = task.due_date;
    if (
      task.status !== "open" ||
      dueDate === null ||
      dueDate >= today
    ) {
      continue;
    }

    const pursuit = pursuitById.get(task.pursuit_id);
    if (!pursuit || pursuit.status !== "open") continue;

    const shopName = shopNameFor(pursuit.shop_id);
    if (shopName === null) continue;

    overdueItems.push({
      key: `overdue:${task.id}`,
      source: "overdue",
      section: "inbox",
      shopId: pursuit.shop_id,
      shopName,
      pursuitId: task.pursuit_id,
      title: task.description,
      detail: `Due ${dueDate}`,
      dueDate,
    });
    overdueShopIds.add(pursuit.shop_id);
  }

  const revisitItems: WorkQueueItem[] = [];
  for (const decline of input.declines) {
    if (
      decline.revisit_after === null ||
      decline.revisit_after > today ||
      decline.revisit_resolved_at !== null ||
      decline.shop_id === null
    ) {
      continue;
    }

    const shopName = shopNameFor(decline.shop_id);
    if (shopName === null) continue;

    revisitItems.push({
      key: `revisit:${decline.id}`,
      source: "revisit",
      section: "inbox",
      shopId: decline.shop_id,
      shopName,
      pursuitId: decline.pursuit_id,
      title: "Revisit a decline",
      detail: decline.reason,
      dueDate: decline.revisit_after,
    });
  }

  const briefItems: WorkQueueItem[] = [];
  const briefShopIds = new Set<string>();
  for (const brief of input.briefItems) {
    if (overdueShopIds.has(brief.shopId)) continue;

    const shopName = shopNameFor(brief.shopId);
    if (shopName === null) continue;

    briefItems.push({
      key: `brief:${brief.shopId}:${weekMonday}`,
      source: "brief",
      section: "week",
      shopId: brief.shopId,
      shopName,
      pursuitId: brief.pursuitId,
      title: `Move to ${brief.recommendedStep}`,
      detail: brief.rationale,
      dueDate: null,
    });
    briefShopIds.add(brief.shopId);
  }

  const callListItems: WorkQueueItem[] = [];
  for (const entry of input.callListEntries) {
    if (entry.cycle_week !== weekMonday) continue;
    if (briefShopIds.has(entry.shop_id)) continue;

    const shopName = shopNameFor(entry.shop_id);
    if (shopName === null) continue;

    callListItems.push({
      key: `call:${entry.id}`,
      source: "call_list",
      section: "week",
      shopId: entry.shop_id,
      shopName,
      pursuitId: entry.pursuit_id,
      title: "On this week's call list",
      detail: null,
      dueDate: null,
    });
  }

  // Dated steps: only a pursuit's earliest dated open task becomes an item;
  // it represents the pursuit in the week or future section.
  const earliestDatedByPursuit = new Map<string, CrmTask>();
  for (const task of input.tasks) {
    const dueDate = task.due_date;
    if (
      task.status !== "open" ||
      dueDate === null ||
      dueDate < today ||
      task.pursuit_id === null
    ) {
      continue;
    }
    const pursuit = pursuitById.get(task.pursuit_id);
    if (!pursuit || pursuit.status !== "open") continue;
    const existing = earliestDatedByPursuit.get(task.pursuit_id);
    if (!existing || dueDate < (existing.due_date as string)) {
      earliestDatedByPursuit.set(task.pursuit_id, task);
    }
  }

  const stepItems: WorkQueueItem[] = [];
  for (const task of earliestDatedByPursuit.values()) {
    const pursuit = pursuitById.get(task.pursuit_id as string);
    if (!pursuit) continue;
    const shopName = shopNameFor(pursuit.shop_id);
    if (shopName === null) continue;
    const dueDate = task.due_date as string;
    stepItems.push({
      key: `step:${task.id}`,
      source: "step",
      section: dueDate <= weekEnd ? "week" : "future",
      shopId: pursuit.shop_id,
      shopName,
      pursuitId: pursuit.id,
      title: task.description,
      detail: `Due ${dueDate}`,
      dueDate,
    });
  }

  const built: WorkQueueItem[] = [
    ...owedItems,
    ...overdueItems,
    ...revisitItems,
    ...briefItems,
    ...callListItems,
    ...stepItems,
  ];

  const inbox: WorkQueueItem[] = [];
  const week: WorkQueueItem[] = [];
  const future: WorkQueueItem[] = [];
  const doneToday: WorkQueueItem[] = [];

  for (const item of built) {
    if (completedKeys.has(item.key)) {
      doneToday.push(item);
    } else if (item.section === "inbox") {
      inbox.push(item);
    } else if (item.section === "week") {
      week.push(item);
    } else {
      future.push(item);
    }
  }

  inbox.sort(compareInbox);
  future.sort(compareByDueDate);

  return {
    inbox,
    week,
    future,
    doneToday,
    counts: {
      inbox: inbox.length,
      week: week.length,
      future: future.length,
      doneToday: doneToday.length,
    },
  };
}
