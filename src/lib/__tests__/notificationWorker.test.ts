/**
 * Brief 6 Unit B — notification send-worker core tests.
 *
 * The core is driven with mock repo / sender: success marks sent
 * with the Resend id; failures retry with exponential backoff
 * (base * 2^attempts, capped at 24h) and dead-letter at
 * maxAttempts; a render failure counts as a failure, not a crash.
 */
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_WORKER_CONFIG,
  computeBackoffMinutes,
  processOutboxBatch,
  type MailSender,
  type OutboxRepo,
  type OutboxRow,
} from "../../../supabase/functions/_shared/notification-worker-core";

const NOW = new Date("2026-11-28T15:00:00.000Z");

function makeRow(overrides: Partial<OutboxRow> = {}): OutboxRow {
  return {
    id: "row-1",
    referral_id: "ref-1",
    chain_id: "chain-1",
    recipient_role: "owner",
    recipient_email: "owner@example.com",
    recipient_owner_user_id: "user-1",
    event_type: "owner_referral_viewed",
    event_class: "critical",
    dedupe_key: "hop:ref-1:viewed",
    payload: {
      first_name: "Sam",
      vehicle_year: 2019,
      vehicle_make: "Ford",
      shop_name: "Maple Auto",
      link: "https://www.wrenchli.net/referral/test-token",
      timezone: "America/Detroit",
    },
    status: "sending",
    attempts: 0,
    next_attempt_at: NOW.toISOString(),
    last_error: null,
    resend_id: null,
    created_at: NOW.toISOString(),
    updated_at: NOW.toISOString(),
    sent_at: null,
    delivered_at: null,
    dead_lettered_at: null,
    terminal_at: null,
    ...overrides,
  };
}

function makeRepo(rows: OutboxRow[]) {
  const repo: OutboxRepo = {
    claimPending: vi.fn(async () => rows),
    markSent: vi.fn(async () => {}),
    markFailed: vi.fn(async () => {}),
  };
  return repo;
}

function okSender(id = "resend-123") {
  const sender: MailSender = { send: vi.fn(async () => ({ id })) };
  return sender;
}

function failingSender() {
  const sender: MailSender = {
    send: vi.fn(async () => {
      throw new Error("provider down");
    }),
  };
  return sender;
}

describe("DEFAULT_WORKER_CONFIG", () => {
  it("matches the frozen defaults", () => {
    expect(DEFAULT_WORKER_CONFIG).toEqual({
      from: "Wrenchli <notifications@wrenchli.net>",
      replyTo: "gerrod@wrenchli.net",
      maxAttempts: 5,
      batchLimit: 25,
      baseBackoffMinutes: 5,
    });
  });
});

describe("processOutboxBatch", () => {
  it("success: marks sent with the Resend id and counts it", async () => {
    const repo = makeRepo([makeRow()]);
    const sender = okSender("resend-abc");
    const summary = await processOutboxBatch(repo, sender, DEFAULT_WORKER_CONFIG, NOW);

    expect(summary).toEqual({ claimed: 1, sent: 1, retried: 0, deadLettered: 0 });
    expect(repo.markSent).toHaveBeenCalledWith("row-1", "resend-abc");
    expect(repo.markFailed).not.toHaveBeenCalled();
    const sendArg = (sender.send as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(sendArg.from).toBe(DEFAULT_WORKER_CONFIG.from);
    expect(sendArg.to).toBe("owner@example.com");
    expect(sendArg.replyTo).toBe("gerrod@wrenchli.net");
    expect(sendArg.text).toContain("https://www.wrenchli.net/referral/test-token");
  });

  it("claims with the configured batch limit", async () => {
    const repo = makeRepo([]);
    await processOutboxBatch(repo, okSender(), DEFAULT_WORKER_CONFIG, NOW);
    expect(repo.claimPending).toHaveBeenCalledWith(25);
  });

  it("failure at attempts 0: retries with a 5 minute backoff", async () => {
    const repo = makeRepo([makeRow({ attempts: 0 })]);
    const summary = await processOutboxBatch(repo, failingSender(), DEFAULT_WORKER_CONFIG, NOW);

    expect(summary).toEqual({ claimed: 1, sent: 0, retried: 1, deadLettered: 0 });
    const expectedNext = new Date(NOW.getTime() + 5 * 60_000).toISOString();
    expect(repo.markFailed).toHaveBeenCalledWith("row-1", "provider down", expectedNext, false);
  });

  it("failure at attempts 2: retries with a 20 minute backoff", async () => {
    const repo = makeRepo([makeRow({ attempts: 2 })]);
    const summary = await processOutboxBatch(repo, failingSender(), DEFAULT_WORKER_CONFIG, NOW);

    expect(summary.retried).toBe(1);
    const expectedNext = new Date(NOW.getTime() + 20 * 60_000).toISOString();
    expect(repo.markFailed).toHaveBeenCalledWith("row-1", "provider down", expectedNext, false);
  });

  it("failure at attempts 4 with maxAttempts 5: dead-letters with no next attempt", async () => {
    const repo = makeRepo([makeRow({ attempts: 4 })]);
    const summary = await processOutboxBatch(repo, failingSender(), DEFAULT_WORKER_CONFIG, NOW);

    expect(summary).toEqual({ claimed: 1, sent: 0, retried: 0, deadLettered: 1 });
    expect(repo.markFailed).toHaveBeenCalledWith("row-1", "provider down", null, true);
  });

  it("render failure (bad event type) counts as a failure, not a crash", async () => {
    const repo = makeRepo([makeRow({ event_type: "not_a_real_event" })]);
    const sender = okSender();
    const summary = await processOutboxBatch(repo, sender, DEFAULT_WORKER_CONFIG, NOW);

    expect(summary).toEqual({ claimed: 1, sent: 0, retried: 1, deadLettered: 0 });
    expect(sender.send).not.toHaveBeenCalled();
    const failedCall = (repo.markFailed as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(failedCall[0]).toBe("row-1");
    expect(String(failedCall[1])).toMatch(/^render: /);
    expect(failedCall[3]).toBe(false);
  });

  it("a failing row does not stop the rest of the batch", async () => {
    const repo = makeRepo([
      makeRow({ id: "row-bad", event_type: "not_a_real_event" }),
      makeRow({ id: "row-good" }),
    ]);
    const summary = await processOutboxBatch(repo, okSender(), DEFAULT_WORKER_CONFIG, NOW);
    expect(summary).toEqual({ claimed: 2, sent: 1, retried: 1, deadLettered: 0 });
    expect(repo.markSent).toHaveBeenCalledWith("row-good", "resend-123");
  });
});

describe("computeBackoffMinutes", () => {
  it("follows base * 2^attempts", () => {
    expect(computeBackoffMinutes(0, 5)).toBe(5);
    expect(computeBackoffMinutes(1, 5)).toBe(10);
    expect(computeBackoffMinutes(2, 5)).toBe(20);
    expect(computeBackoffMinutes(3, 5)).toBe(40);
    expect(computeBackoffMinutes(4, 5)).toBe(80);
  });

  it("caps the delay at 24 hours", () => {
    expect(computeBackoffMinutes(10, 5)).toBe(24 * 60);
    expect(computeBackoffMinutes(100, 5)).toBe(24 * 60);
  });
});
