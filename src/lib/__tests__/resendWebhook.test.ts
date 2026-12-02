/**
 * Brief 6 Unit B — Resend webhook core tests.
 *
 * Signature verification is tested with a REAL Svix signature
 * built in the test with node:crypto (HMAC-SHA256 over
 * `${id}.${timestamp}.${body}`, whsec_ base64 secret). Event
 * mapping and the handler's repo effects (delivery, hard bounce
 * + suppression, complaint + suppression, terminal guard) are
 * driven with a mock repo.
 */
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  handleResendWebhook,
  mapResendEvent,
  verifySvixSignature,
  type ResendEvent,
  type WebhookRepo,
} from "../../../supabase/functions/_shared/resend-webhook-core";

const SECRET_BYTES = Buffer.from("brief6-test-webhook-secret-bytes", "utf8");
const SECRET = `whsec_${SECRET_BYTES.toString("base64")}`;
const NOW_SECONDS = 1_800_000_000;

function sign(msgId: string, timestamp: string, body: string): string {
  const sig = createHmac("sha256", SECRET_BYTES)
    .update(`${msgId}.${timestamp}.${body}`)
    .digest("base64");
  return `v1,${sig}`;
}

describe("verifySvixSignature", () => {
  const body = JSON.stringify({ type: "email.delivered", data: { email_id: "e1" } });

  it("accepts a correctly signed payload", async () => {
    const ts = String(NOW_SECONDS);
    const ok = await verifySvixSignature(SECRET, "msg_1", ts, body, sign("msg_1", ts, body), NOW_SECONDS);
    expect(ok).toBe(true);
  });

  it("accepts when the matching entry is one of several in the header", async () => {
    const ts = String(NOW_SECONDS);
    const header = `v1,AAAA ${sign("msg_1", ts, body)}`;
    const ok = await verifySvixSignature(SECRET, "msg_1", ts, body, header, NOW_SECONDS);
    expect(ok).toBe(true);
  });

  it("rejects a tampered body", async () => {
    const ts = String(NOW_SECONDS);
    const header = sign("msg_1", ts, body);
    const ok = await verifySvixSignature(SECRET, "msg_1", ts, `${body} `, header, NOW_SECONDS);
    expect(ok).toBe(false);
  });

  it("rejects a stale timestamp even with a valid signature", async () => {
    const stale = String(NOW_SECONDS - 10 * 60);
    const header = sign("msg_1", stale, body);
    const ok = await verifySvixSignature(SECRET, "msg_1", stale, body, header, NOW_SECONDS);
    expect(ok).toBe(false);
  });

  it("rejects a garbage signature header", async () => {
    const ts = String(NOW_SECONDS);
    const ok = await verifySvixSignature(SECRET, "msg_1", ts, body, "v1,not-a-signature", NOW_SECONDS);
    expect(ok).toBe(false);
  });
});

describe("mapResendEvent", () => {
  it("maps delivered", () => {
    expect(mapResendEvent({ type: "email.delivered" }).kind).toBe("delivered");
  });

  it("maps a Permanent bounce to hard", () => {
    const action = mapResendEvent({
      type: "email.bounced",
      data: { bounce: { type: "Permanent", message: "mailbox gone" } },
    });
    expect(action.kind).toBe("bounced_hard");
    expect(action.reason).toBe("mailbox gone");
  });

  it("maps a Transient bounce to soft", () => {
    expect(
      mapResendEvent({ type: "email.bounced", data: { bounce: { type: "Transient" } } }).kind,
    ).toBe("bounced_soft");
  });

  it("maps a bounce with a missing type to soft, not hard", () => {
    expect(mapResendEvent({ type: "email.bounced", data: {} }).kind).toBe("bounced_soft");
  });

  it("maps complained and sent", () => {
    expect(mapResendEvent({ type: "email.complained" }).kind).toBe("complained");
    expect(mapResendEvent({ type: "email.sent" }).kind).toBe("sent");
  });

  it("ignores everything else", () => {
    expect(mapResendEvent({ type: "email.opened" }).kind).toBe("ignored");
    expect(mapResendEvent({ type: "email.clicked" }).kind).toBe("ignored");
  });
});

function makeRepo(row: { id: string; status: string } | null, email = "owner@example.com") {
  const repo: WebhookRepo = {
    findByResendId: vi.fn(async () => row),
    markDelivered: vi.fn(async () => {}),
    markBounced: vi.fn(async () => {}),
    markComplained: vi.fn(async () => {}),
    addSuppression: vi.fn(async () => {}),
    getRecipientEmail: vi.fn(async () => email),
  };
  return repo;
}

function evt(type: string, extra: ResendEvent["data"] = {}): ResendEvent {
  return { type, data: { email_id: "resend-1", ...extra } };
}

describe("handleResendWebhook", () => {
  it("delivered: marks the row delivered", async () => {
    const repo = makeRepo({ id: "row-1", status: "sent" });
    const result = await handleResendWebhook(evt("email.delivered"), repo);
    expect(result).toEqual({ handled: true, action: "delivered" });
    expect(repo.markDelivered).toHaveBeenCalledWith("row-1");
  });

  it("hard bounce: marks bounced hard and suppresses as hard_bounce", async () => {
    const repo = makeRepo({ id: "row-1", status: "sent" });
    const result = await handleResendWebhook(
      evt("email.bounced", { bounce: { type: "Permanent", message: "gone" } }),
      repo,
    );
    expect(result).toEqual({ handled: true, action: "bounced_hard" });
    expect(repo.markBounced).toHaveBeenCalledWith("row-1", true, "gone");
    expect(repo.addSuppression).toHaveBeenCalledWith("owner@example.com", "hard_bounce", "row-1");
  });

  it("soft bounce: marks bounced soft and adds no suppression", async () => {
    const repo = makeRepo({ id: "row-1", status: "sent" });
    const result = await handleResendWebhook(
      evt("email.bounced", { bounce: { type: "Transient", message: "try later" } }),
      repo,
    );
    expect(result).toEqual({ handled: true, action: "bounced_soft" });
    expect(repo.markBounced).toHaveBeenCalledWith("row-1", false, "try later");
    expect(repo.addSuppression).not.toHaveBeenCalled();
  });

  it("complaint: marks complained and suppresses as complaint", async () => {
    const repo = makeRepo({ id: "row-1", status: "sent" });
    const result = await handleResendWebhook(evt("email.complained"), repo);
    expect(result).toEqual({ handled: true, action: "complained" });
    expect(repo.markComplained).toHaveBeenCalledWith("row-1");
    expect(repo.addSuppression).toHaveBeenCalledWith("owner@example.com", "complaint", "row-1");
  });

  it("sent: handled as a no-op with no repo writes", async () => {
    const repo = makeRepo({ id: "row-1", status: "sending" });
    const result = await handleResendWebhook(evt("email.sent"), repo);
    expect(result).toEqual({ handled: true, action: "sent_noop" });
    expect(repo.markDelivered).not.toHaveBeenCalled();
    expect(repo.markBounced).not.toHaveBeenCalled();
    expect(repo.markComplained).not.toHaveBeenCalled();
  });

  it("unknown email_id: not handled, no repo writes", async () => {
    const repo = makeRepo(null);
    const result = await handleResendWebhook(evt("email.delivered"), repo);
    expect(result.handled).toBe(false);
    expect(repo.markDelivered).not.toHaveBeenCalled();
    expect(repo.addSuppression).not.toHaveBeenCalled();
  });

  it("missing email_id: not handled and the repo is never queried", async () => {
    const repo = makeRepo({ id: "row-1", status: "sent" });
    const result = await handleResendWebhook({ type: "email.delivered", data: {} }, repo);
    expect(result.handled).toBe(false);
    expect(repo.findByResendId).not.toHaveBeenCalled();
  });

  it("already-terminal row: no repo writes", async () => {
    const repo = makeRepo({ id: "row-1", status: "delivered" });
    const result = await handleResendWebhook(
      evt("email.bounced", { bounce: { type: "Permanent", message: "gone" } }),
      repo,
    );
    expect(result).toEqual({ handled: true, action: "already_terminal" });
    expect(repo.markBounced).not.toHaveBeenCalled();
    expect(repo.markComplained).not.toHaveBeenCalled();
    expect(repo.addSuppression).not.toHaveBeenCalled();
  });

  it("delivered event for an already-delivered row is already_terminal", async () => {
    const repo = makeRepo({ id: "row-1", status: "delivered" });
    const result = await handleResendWebhook(evt("email.delivered"), repo);
    expect(result).toEqual({ handled: true, action: "already_terminal" });
    expect(repo.markDelivered).not.toHaveBeenCalled();
  });
});
