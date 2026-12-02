// =============================================================
// Brief 6 — Notification send worker (Unit B), Deno wrapper.
//
// Thin wrapper: all behavior lives in
// ../_shared/notification-worker-core.ts (Vitest-covered). This
// file only wires the core to the service-role Supabase client
// (claim / mark over public.notification_outbox) and to Resend.
//
// Invoked on a short cron at ship time; returns a JSON summary
// { claimed, sent, retried, deadLettered }.
// =============================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  DEFAULT_WORKER_CONFIG,
  processOutboxBatch,
  type MailSender,
  type OutboxRepo,
  type OutboxRow,
} from "../_shared/notification-worker-core.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (_req) => {
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const repo: OutboxRepo = {
      // PostgREST-safe claim: select the due ids first, then flip
      // exactly those rows still 'pending' to 'sending'.
      async claimPending(limit: number): Promise<OutboxRow[]> {
        const { data: due, error: dueError } = await supabase
          .from("notification_outbox")
          .select("id")
          .eq("status", "pending")
          .lte("next_attempt_at", new Date().toISOString())
          .order("created_at", { ascending: true })
          .limit(limit);
        if (dueError) throw new Error(`claim select failed: ${dueError.message}`);
        if (!due || due.length === 0) return [];

        const ids = due.map((r: { id: string }) => r.id);
        const { data, error } = await supabase
          .from("notification_outbox")
          .update({ status: "sending" })
          .in("id", ids)
          .eq("status", "pending")
          .select("*");
        if (error) throw new Error(`claim update failed: ${error.message}`);
        return (data ?? []) as OutboxRow[];
      },

      async markSent(id: string, resendId: string): Promise<void> {
        const { error } = await supabase
          .from("notification_outbox")
          .update({
            status: "sent",
            resend_id: resendId,
            sent_at: new Date().toISOString(),
            last_error: null,
          })
          .eq("id", id);
        if (error) throw new Error(`markSent failed: ${error.message}`);
      },

      async markFailed(
        id: string,
        error: string,
        nextAttemptAtIso: string | null,
        deadLetter: boolean,
      ): Promise<void> {
        const { data: current, error: readError } = await supabase
          .from("notification_outbox")
          .select("attempts")
          .eq("id", id)
          .single();
        if (readError) throw new Error(`markFailed read failed: ${readError.message}`);

        const nowIso = new Date().toISOString();
        const patch: Record<string, unknown> = {
          attempts: (current?.attempts ?? 0) + 1,
          last_error: error,
        };
        if (deadLetter) {
          patch.status = "dead_letter";
          patch.dead_lettered_at = nowIso;
          patch.terminal_at = nowIso;
        } else {
          patch.status = "pending";
          patch.next_attempt_at = nextAttemptAtIso;
        }
        const { error: updateError } = await supabase
          .from("notification_outbox")
          .update(patch)
          .eq("id", id);
        if (updateError) throw new Error(`markFailed failed: ${updateError.message}`);
      },
    };

    const sender: MailSender = {
      async send(msg) {
        const resendKey = Deno.env.get("RESEND_API_KEY");
        if (!resendKey) throw new Error("RESEND_API_KEY not set");
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: msg.from,
            to: [msg.to],
            reply_to: msg.replyTo,
            subject: msg.subject,
            text: msg.text,
            html: msg.html,
          }),
        });
        if (!res.ok) {
          const bodyText = await res.text();
          throw new Error(`Resend send failed (${res.status}): ${bodyText}`);
        }
        const data = await res.json();
        return { id: String(data.id) };
      },
    };

    const config = {
      ...DEFAULT_WORKER_CONFIG,
      replyTo: Deno.env.get("NOTIFICATIONS_REPLY_TO") ?? DEFAULT_WORKER_CONFIG.replyTo,
    };

    const summary = await processOutboxBatch(repo, sender, config, new Date());
    return jsonResponse({ ok: true, ...summary });
  } catch (err) {
    console.error("notifications-worker error:", err);
    return jsonResponse({ ok: false, error: "Internal server error" }, 500);
  }
});
