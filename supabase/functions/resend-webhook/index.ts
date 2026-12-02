// =============================================================
// Brief 6 — Resend webhook receiver (Unit B), Deno wrapper.
//
// Thin wrapper: signature verification, event mapping, and the
// terminal-state guard live in ../_shared/resend-webhook-core.ts
// (Vitest-covered). This file only reads the raw body + Svix
// headers, verifies with RESEND_WEBHOOK_SECRET, and supplies the
// service-role repo over public.notification_outbox /
// public.notification_suppressions.
//
// Webhooks need no CORS handling.
// =============================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  handleResendWebhook,
  verifySvixSignature,
  type ResendEvent,
  type WebhookRepo,
} from "../_shared/resend-webhook-core.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  try {
    const secret = Deno.env.get("RESEND_WEBHOOK_SECRET");
    if (!secret) {
      console.error("RESEND_WEBHOOK_SECRET not set");
      return jsonResponse({ error: "Webhook not configured" }, 500);
    }

    const body = await req.text();
    const msgId = req.headers.get("svix-id") ?? "";
    const timestamp = req.headers.get("svix-timestamp") ?? "";
    const signature = req.headers.get("svix-signature") ?? "";

    const verified = await verifySvixSignature(
      secret,
      msgId,
      timestamp,
      body,
      signature,
      Math.floor(Date.now() / 1000),
    );
    if (!verified) {
      return jsonResponse({ error: "Invalid signature" }, 400);
    }

    let evt: ResendEvent;
    try {
      evt = JSON.parse(body) as ResendEvent;
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const repo: WebhookRepo = {
      async findByResendId(id: string) {
        const { data, error } = await supabase
          .from("notification_outbox")
          .select("id, status")
          .eq("resend_id", id)
          .maybeSingle();
        if (error) throw new Error(`findByResendId failed: ${error.message}`);
        return data ? { id: data.id as string, status: data.status as string } : null;
      },

      async markDelivered(id: string): Promise<void> {
        const nowIso = new Date().toISOString();
        const { error } = await supabase
          .from("notification_outbox")
          .update({ status: "delivered", delivered_at: nowIso, terminal_at: nowIso })
          .eq("id", id);
        if (error) throw new Error(`markDelivered failed: ${error.message}`);
      },

      async markBounced(id: string, hard: boolean, detail: string): Promise<void> {
        const nowIso = new Date().toISOString();
        if (hard) {
          const { error } = await supabase
            .from("notification_outbox")
            .update({ status: "bounced", terminal_at: nowIso, last_error: detail })
            .eq("id", id);
          if (error) throw new Error(`markBounced failed: ${error.message}`);
        } else {
          // Soft bounce: back to pending for a worker retry in 1h.
          const nextAttempt = new Date(Date.now() + 60 * 60_000).toISOString();
          const { error } = await supabase
            .from("notification_outbox")
            .update({
              status: "pending",
              next_attempt_at: nextAttempt,
              last_error: `soft_bounce: ${detail}`,
            })
            .eq("id", id);
          if (error) throw new Error(`markBounced failed: ${error.message}`);
        }
      },

      async markComplained(id: string): Promise<void> {
        const nowIso = new Date().toISOString();
        const { error } = await supabase
          .from("notification_outbox")
          .update({ status: "complained", terminal_at: nowIso })
          .eq("id", id);
        if (error) throw new Error(`markComplained failed: ${error.message}`);
      },

      async addSuppression(
        email: string,
        reason: "hard_bounce" | "complaint",
        sourceOutboxId: string,
      ): Promise<void> {
        // Conflicts (an active suppression already exists for this
        // email) are expected and ignored.
        await supabase.from("notification_suppressions").insert({
          email,
          reason,
          source_outbox_id: sourceOutboxId,
        });
      },

      async getRecipientEmail(id: string): Promise<string | null> {
        const { data, error } = await supabase
          .from("notification_outbox")
          .select("recipient_email")
          .eq("id", id)
          .maybeSingle();
        if (error) throw new Error(`getRecipientEmail failed: ${error.message}`);
        return (data?.recipient_email as string | null) ?? null;
      },
    };

    const result = await handleResendWebhook(evt, repo);
    return jsonResponse(result, 200);
  } catch (err) {
    console.error("resend-webhook error:", err);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
