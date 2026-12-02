// =============================================================
// Brief 6 — Notification send-worker core (Unit B).
//
// Pure TypeScript with injected dependencies (repo + sender) so
// Vitest can drive it with mocks. The Deno edge function in
// supabase/functions/notifications-worker/index.ts is a thin
// wrapper that supplies the real Supabase repo and the Resend
// sender; all behavior lives here.
// =============================================================

import {
  NOTIFICATION_FROM,
  renderNotification,
  type NotificationEventType,
  type NotificationPayload,
} from "./notification-templates.ts";

export interface OutboxRow {
  id: string;
  referral_id: string | null;
  chain_id: string | null;
  recipient_role: "shop" | "owner";
  recipient_email: string | null;
  recipient_owner_user_id: string | null;
  event_type: NotificationEventType | string;
  event_class: "critical" | "reminder";
  dedupe_key: string;
  payload: NotificationPayload;
  status:
    | "pending"
    | "sending"
    | "sent"
    | "delivered"
    | "bounced"
    | "complained"
    | "dead_letter"
    | "suppressed";
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  resend_id: string | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  dead_lettered_at: string | null;
  terminal_at: string | null;
}

export interface OutboxRepo {
  claimPending(limit: number): Promise<OutboxRow[]>;
  markSent(id: string, resendId: string): Promise<void>;
  markFailed(
    id: string,
    error: string,
    nextAttemptAtIso: string | null,
    deadLetter: boolean,
  ): Promise<void>;
}

export interface MailSender {
  send(msg: {
    from: string;
    to: string;
    replyTo: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<{ id: string }>;
}

export interface WorkerConfig {
  from: string;
  replyTo: string;
  maxAttempts: number;
  batchLimit: number;
  baseBackoffMinutes: number;
}

export const DEFAULT_WORKER_CONFIG: WorkerConfig = {
  from: NOTIFICATION_FROM,
  replyTo: "gerrod@wrenchli.net",
  maxAttempts: 5,
  batchLimit: 25,
  baseBackoffMinutes: 5,
};

const MAX_BACKOFF_MINUTES = 24 * 60;

/**
 * Exponential backoff: base * 2^attempts minutes, capped at 24h.
 * `attempts` is the row's attempt count BEFORE the current try.
 */
export function computeBackoffMinutes(attempts: number, base: number): number {
  const delay = base * Math.pow(2, Math.max(0, attempts));
  return Math.min(delay, MAX_BACKOFF_MINUTES);
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export async function processOutboxBatch(
  repo: OutboxRepo,
  sender: MailSender,
  config: WorkerConfig,
  now: Date,
): Promise<{ claimed: number; sent: number; retried: number; deadLettered: number }> {
  const rows = await repo.claimPending(config.batchLimit);
  let sent = 0;
  let retried = 0;
  let deadLettered = 0;

  for (const row of rows) {
    let failure: string | null = null;

    let rendered: ReturnType<typeof renderNotification> | null = null;
    try {
      rendered = renderNotification(
        row.event_type as NotificationEventType,
        row.payload,
      );
    } catch (err) {
      // A render failure counts as a failure for this row (with a
      // distinct 'render: ' prefix in last_error), never a crash
      // of the whole batch.
      failure = `render: ${errorMessage(err)}`;
    }

    if (rendered !== null) {
      try {
        const result = await sender.send({
          from: config.from,
          to: row.recipient_email ?? "",
          replyTo: config.replyTo,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        });
        await repo.markSent(row.id, result.id);
        sent += 1;
      } catch (err) {
        failure = errorMessage(err);
      }
    }

    if (failure !== null) {
      const newAttempts = row.attempts + 1;
      if (newAttempts >= config.maxAttempts) {
        await repo.markFailed(row.id, failure, null, true);
        deadLettered += 1;
      } else {
        const delayMinutes = computeBackoffMinutes(
          row.attempts,
          config.baseBackoffMinutes,
        );
        const nextAttemptAt = new Date(now.getTime() + delayMinutes * 60_000);
        await repo.markFailed(row.id, failure, nextAttemptAt.toISOString(), false);
        retried += 1;
      }
    }
  }

  return { claimed: rows.length, sent, retried, deadLettered };
}
