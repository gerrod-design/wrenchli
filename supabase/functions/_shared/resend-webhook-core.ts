// =============================================================
// Brief 6 — Resend webhook core (Unit B).
//
// Pure TypeScript using Web Crypto (globalThis.crypto.subtle),
// available in both Deno and Node 20+ / Vitest. The Deno edge
// function in supabase/functions/resend-webhook/index.ts is a
// thin wrapper: it verifies the Svix signature, parses the
// event, and supplies the real Supabase repo; all mapping and
// state-guard logic lives here.
// =============================================================

const TIMESTAMP_TOLERANCE_SECONDS = 5 * 60;

function base64ToBytes(b64: string): Uint8Array {
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verify a Svix signature (the scheme Resend uses for webhooks).
 *
 * - secret may start with 'whsec_'; the rest is base64 and decodes
 *   to the raw HMAC key bytes.
 * - signed content is `${msgId}.${timestamp}.${body}`.
 * - signatureHeader is a space-separated list of `v1,<base64>`
 *   entries; any matching v1 entry verifies.
 * - timestamps more than 5 minutes from nowSeconds are rejected.
 */
export async function verifySvixSignature(
  secret: string,
  msgId: string,
  timestamp: string,
  body: string,
  signatureHeader: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(nowSeconds - ts) > TIMESTAMP_TOLERANCE_SECONDS) return false;

  const rawSecret = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  let keyBytes: Uint8Array;
  try {
    keyBytes = base64ToBytes(rawSecret);
  } catch {
    return false;
  }

  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    keyBytes as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signedContent = new TextEncoder().encode(`${msgId}.${timestamp}.${body}`);
  const signature = await globalThis.crypto.subtle.sign("HMAC", key, signedContent);
  const expected = bytesToBase64(new Uint8Array(signature));

  for (const entry of signatureHeader.split(" ")) {
    const comma = entry.indexOf(",");
    if (comma < 0) continue;
    const version = entry.slice(0, comma);
    const value = entry.slice(comma + 1);
    if (version !== "v1") continue;
    if (timingSafeEqualString(value, expected)) return true;
  }
  return false;
}

export type WebhookAction = {
  kind: "delivered" | "bounced_hard" | "bounced_soft" | "complained" | "sent" | "ignored";
  reason?: string;
};

export interface ResendEvent {
  type: string;
  data?: {
    email_id?: string;
    bounce?: { type?: string; message?: string };
  };
}

export function mapResendEvent(evt: ResendEvent): WebhookAction {
  switch (evt.type) {
    case "email.delivered":
      return { kind: "delivered" };
    case "email.bounced": {
      const bounceType = evt.data?.bounce?.type;
      const message = evt.data?.bounce?.message;
      // Only an explicit 'Permanent' bounce is hard. 'Transient'
      // and anything else (including a missing type) is soft and
      // retryable.
      if (bounceType === "Permanent") {
        return { kind: "bounced_hard", reason: message };
      }
      return { kind: "bounced_soft", reason: message };
    }
    case "email.complained":
      return { kind: "complained" };
    case "email.sent":
      return { kind: "sent" };
    default:
      return { kind: "ignored" };
  }
}

export interface WebhookRepo {
  findByResendId(id: string): Promise<{ id: string; status: string } | null>;
  markDelivered(id: string): Promise<void>;
  markBounced(id: string, hard: boolean, detail: string): Promise<void>;
  markComplained(id: string): Promise<void>;
  addSuppression(
    email: string,
    reason: "hard_bounce" | "complaint",
    sourceOutboxId: string,
  ): Promise<void>;
  getRecipientEmail(id: string): Promise<string | null>;
}

const TERMINAL_STATUSES = new Set([
  "delivered",
  "complained",
  "dead_letter",
  "suppressed",
  "bounced",
]);

export async function handleResendWebhook(
  evt: ResendEvent,
  repo: WebhookRepo,
): Promise<{ handled: boolean; action: string }> {
  const emailId = evt.data?.email_id;
  if (!emailId) return { handled: false, action: "ignored" };

  const action = mapResendEvent(evt);
  if (action.kind === "ignored") return { handled: false, action: "ignored" };

  const row = await repo.findByResendId(emailId);
  if (!row) return { handled: false, action: "ignored" };

  // Terminal-state guard (see brief): terminal rows are not
  // overwritten, except that a 'delivered' action may still apply
  // to a row that is not already 'delivered'.
  if (TERMINAL_STATUSES.has(row.status)) {
    if (action.kind !== "delivered") {
      return { handled: true, action: "already_terminal" };
    }
    if (row.status === "delivered") {
      return { handled: true, action: "already_terminal" };
    }
  }

  switch (action.kind) {
    case "delivered":
      await repo.markDelivered(row.id);
      return { handled: true, action: "delivered" };
    case "bounced_hard": {
      await repo.markBounced(row.id, true, action.reason ?? "");
      const email = await repo.getRecipientEmail(row.id);
      if (email) await repo.addSuppression(email, "hard_bounce", row.id);
      return { handled: true, action: "bounced_hard" };
    }
    case "bounced_soft":
      await repo.markBounced(row.id, false, action.reason ?? "");
      return { handled: true, action: "bounced_soft" };
    case "complained": {
      await repo.markComplained(row.id);
      const email = await repo.getRecipientEmail(row.id);
      if (email) await repo.addSuppression(email, "complaint", row.id);
      return { handled: true, action: "complained" };
    }
    case "sent":
      return { handled: true, action: "sent_noop" };
    default:
      return { handled: false, action: "ignored" };
  }
}
