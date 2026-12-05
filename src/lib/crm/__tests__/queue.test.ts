import { describe, expect, it } from "vitest";
import { buildWorkQueue } from "../queue";
import type { BriefItem } from "../prospects";
import type {
  CallListEntry,
  CrmTask,
  Decline,
  Pursuit,
  QueueCompletion,
  Shop,
} from "../types";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const TODAY = "2026-12-09";
const MONDAY = "2026-12-07";

function makeShop(overrides: Partial<Shop> = {}): Shop {
  return {
    id: "shop-1",
    name: "Test Shop",
    ...overrides,
  } as Shop;
}

function makePursuit(overrides: Partial<Pursuit> = {}): Pursuit {
  return {
    id: "pursuit-1",
    shop_id: "shop-1",
    title: "Test pursuit",
    status: "open",
    ...overrides,
  } as Pursuit;
}

function makeTask(overrides: Partial<CrmTask> = {}): CrmTask {
  return {
    id: "task-1",
    pursuit_id: "pursuit-1",
    description: "Follow up",
    status: "open",
    due_date: null,
    ...overrides,
  } as CrmTask;
}

function makeDecline(overrides: Partial<Decline> = {}): Decline {
  return {
    id: "decline-1",
    shop_id: "shop-1",
    pursuit_id: "pursuit-1",
    reason: "Price was too high",
    revisit_after: TODAY,
    revisit_resolved_at: null,
    ...overrides,
  } as Decline;
}

function makeCallListEntry(
  overrides: Partial<CallListEntry> = {},
): CallListEntry {
  return {
    id: "call-1",
    shop_id: "shop-1",
    pursuit_id: "pursuit-1",
    cycle_week: MONDAY,
    ...overrides,
  } as CallListEntry;
}

function makeBriefItem(overrides: Partial<BriefItem> = {}): BriefItem {
  return {
    shopId: "shop-1",
    pursuitId: "pursuit-1",
    recommendedStep: "Schedule a call",
    rationale: "High engagement this week",
    ...overrides,
  } as BriefItem;
}

function makeCompletion(itemKey: string): QueueCompletion {
  return { item_key: itemKey } as QueueCompletion;
}

type QueueInput = Parameters<typeof buildWorkQueue>[0];

function buildQueue(overrides: Partial<QueueInput> = {}) {
  return buildWorkQueue({
    shops: [makeShop()],
    pursuits: [],
    tasks: [],
    briefItems: [],
    callListEntries: [],
    declines: [],
    completions: [],
    now: NOW,
    ...overrides,
  });
}

function expectCountsToMatchArrays(
  queue: ReturnType<typeof buildWorkQueue>,
): void {
  expect(queue.counts).toEqual({
    inbox: queue.inbox.length,
    week: queue.week.length,
    future: queue.future.length,
    doneToday: queue.doneToday.length,
  });
}

describe("buildWorkQueue", () => {
  it("puts an owed pursuit with an undated open task in the inbox", () => {
    const shop = makeShop();
    const pursuit = makePursuit({
      id: "pursuit-owed",
      shop_id: shop.id,
      title: "Replace front brakes",
    });
    const task = makeTask({
      id: "task-undated",
      pursuit_id: pursuit.id,
      description: "Call the service manager",
      due_date: null,
    });

    const queue = buildQueue({
      shops: [shop],
      pursuits: [pursuit],
      tasks: [task],
    });

    expect(queue.inbox).toHaveLength(1);
    expect(queue.inbox[0]).toMatchObject({
      key: "owed:pursuit-owed",
      source: "owed",
      section: "inbox",
      shopId: shop.id,
      pursuitId: pursuit.id,
      title: "Call the service manager",
      detail: "Replace front brakes",
      dueDate: null,
    });
    expectCountsToMatchArrays(queue);
  });

  it("never emits items for a won, non-open pursuit", () => {
    const shop = makeShop();
    const pursuit = makePursuit({
      id: "pursuit-won",
      shop_id: shop.id,
      status: "won" as Pursuit["status"],
    });

    const queue = buildQueue({
      shops: [shop],
      pursuits: [pursuit],
      tasks: [
        makeTask({
          id: "task-won-undated",
          pursuit_id: pursuit.id,
          due_date: null,
        }),
        makeTask({
          id: "task-won-overdue",
          pursuit_id: pursuit.id,
          due_date: "2026-12-08",
        }),
        makeTask({
          id: "task-won-future",
          pursuit_id: pursuit.id,
          due_date: "2026-12-20",
        }),
      ],
    });

    expect(queue.inbox).toEqual([]);
    expect(queue.week).toEqual([]);
    expect(queue.future).toEqual([]);
    expect(queue.doneToday).toEqual([]);
  });

  it("puts an overdue dated task in the inbox", () => {
    const shop = makeShop();
    const pursuit = makePursuit({ id: "pursuit-overdue", shop_id: shop.id });
    const task = makeTask({
      id: "task-overdue",
      pursuit_id: pursuit.id,
      description: "Send the estimate",
      due_date: "2026-12-08",
    });

    const queue = buildQueue({
      shops: [shop],
      pursuits: [pursuit],
      tasks: [task],
    });

    expect(queue.inbox).toHaveLength(1);
    expect(queue.inbox[0]).toMatchObject({
      key: "overdue:task-overdue",
      source: "overdue",
      section: "inbox",
      title: "Send the estimate",
      detail: "Due 2026-12-08",
      dueDate: "2026-12-08",
    });
  });

  it("uses only each pursuit's earliest dated open task as a step", () => {
    const shop = makeShop();
    const weekPursuit = makePursuit({
      id: "pursuit-week",
      shop_id: shop.id,
    });
    const futurePursuit = makePursuit({
      id: "pursuit-future",
      shop_id: shop.id,
    });

    const queue = buildQueue({
      shops: [shop],
      pursuits: [weekPursuit, futurePursuit],
      tasks: [
        makeTask({
          id: "task-week-later",
          pursuit_id: weekPursuit.id,
          due_date: "2026-12-20",
        }),
        makeTask({
          id: "task-week-earliest",
          pursuit_id: weekPursuit.id,
          description: "Three-day step",
          due_date: "22026-12-12".slice(1),
        }),
        makeTask({
          id: "task-future-later",
          pursuit_id: futurePursuit.id,
          due_date: "2027-01-10",
        }),
        makeTask({
          id: "task-future-earliest",
          pursuit_id: futurePursuit.id,
          description: "Twenty-day step",
          due_date: "2026-12-29",
        }),
      ],
    });

    expect(queue.week.map((item) => item.key)).toEqual([
      "step:task-week-earliest",
    ]);
    expect(queue.week[0]).toMatchObject({
      source: "step",
      dueDate: "2026-12-12",
      title: "Three-day step",
    });
    expect(queue.future.map((item) => item.key)).toEqual([
      "step:task-future-earliest",
    ]);
    expect(queue.future[0]).toMatchObject({
      source: "step",
      dueDate: "2026-12-29",
      title: "Twenty-day step",
    });
  });

  it("puts a brief item in the week with the current Monday in its key", () => {
    const shop = makeShop();
    const queue = buildQueue({
      shops: [shop],
      briefItems: [
        makeBriefItem({
          shopId: shop.id,
          recommendedStep: "engage",
          rationale: "Repeated pricing visits",
        }),
      ],
    });

    expect(queue.week).toHaveLength(1);
    expect(queue.week[0]).toMatchObject({
      key: `brief:${shop.id}:${MONDAY}`,
      source: "brief",
      section: "week",
      title: "Move to engage",
      detail: "Repeated pricing visits",
      dueDate: null,
    });
  });

  it("suppresses a brief item for a shop that already has an overdue item", () => {
    const shop = makeShop();
    const pursuit = makePursuit({ id: "pursuit-overdue", shop_id: shop.id });
    const queue = buildQueue({
      shops: [shop],
      pursuits: [pursuit],
      tasks: [
        makeTask({
          id: "task-overdue",
          pursuit_id: pursuit.id,
          due_date: "2026-12-08",
        }),
      ],
      briefItems: [makeBriefItem({ shopId: shop.id })],
    });

    expect(queue.inbox.map((item) => item.key)).toEqual([
      "overdue:task-overdue",
    ]);
    expect(queue.week).toEqual([]);
  });

  it("puts a current-week call list entry in the week", () => {
    const shop = makeShop();
    const queue = buildQueue({
      shops: [shop],
      callListEntries: [makeCallListEntry({ shop_id: shop.id })],
    });

    expect(queue.week).toHaveLength(1);
    expect(queue.week[0]).toMatchObject({
      key: "call:call-1",
      source: "call_list",
      section: "week",
      shopId: shop.id,
      title: "On this week's call list",
    });
  });

  it("suppresses a call list entry when the shop has a brief item", () => {
    const shop = makeShop();
    const queue = buildQueue({
      shops: [shop],
      briefItems: [makeBriefItem({ shopId: shop.id })],
      callListEntries: [makeCallListEntry({ shop_id: shop.id })],
    });

    expect(queue.week.map((item) => item.key)).toEqual([
      `brief:${shop.id}:${MONDAY}`,
    ]);
  });

  it("ignores a call list entry from last week", () => {
    const shop = makeShop();
    const queue = buildQueue({
      shops: [shop],
      callListEntries: [
        makeCallListEntry({
          shop_id: shop.id,
          cycle_week: "2026-11-30",
        }),
      ],
    });

    expect(queue.week).toEqual([]);
  });

  it("includes due revisits but excludes resolved and future revisits", () => {
    const queue = buildQueue({
      declines: [
        makeDecline({
          id: "decline-due",
          reason: "Call back after payroll",
          revisit_after: TODAY,
        }),
        makeDecline({
          id: "decline-resolved",
          revisit_after: "2026-12-01",
          revisit_resolved_at: "2026-12-08T09:00:00.000Z",
        }),
        makeDecline({
          id: "decline-future",
          revisit_after: "2026-12-10",
        }),
      ],
    });

    expect(queue.inbox.map((item) => item.key)).toEqual([
      "revisit:decline-due",
    ]);
    expect(queue.inbox[0]).toMatchObject({
      source: "revisit",
      title: "Revisit a decline",
      detail: "Call back after payroll",
      dueDate: TODAY,
    });
  });

  it("moves a completed item to doneToday and keeps counts in sync", () => {
    const pursuit = makePursuit({ id: "pursuit-complete" });
    const queue = buildQueue({
      pursuits: [pursuit],
      tasks: [
        makeTask({
          id: "task-complete",
          pursuit_id: pursuit.id,
          due_date: null,
        }),
      ],
      completions: [makeCompletion("owed:pursuit-complete")],
    });

    expect(queue.inbox).toHaveLength(0);
    expect(queue.doneToday).toHaveLength(1);
    expect(queue.doneToday[0]).toMatchObject({
      key: "owed:pursuit-complete",
      source: "owed",
    });
    expectCountsToMatchArrays(queue);
  });

  it("drops items whose shop is missing from the shops array", () => {
    const pursuit = makePursuit({ id: "pursuit-orphan", shop_id: "shop-missing" });
    const queue = buildQueue({
      shops: [],
      pursuits: [pursuit],
      tasks: [
        makeTask({ id: "task-orphan", pursuit_id: pursuit.id, due_date: null }),
      ],
    });

    expect(queue.inbox).toHaveLength(0);
    expect(queue.week).toHaveLength(0);
    expect(queue.future).toHaveLength(0);
    expect(queue.doneToday).toHaveLength(0);
    expectCountsToMatchArrays(queue);
  });
});
