// Ask a Tech V1 (shop-hosted) -- Brief 9, 2026-11-27.
//
// A shop that has opted in lets the driver ask questions inside
// the referral thread, answered by the shop's own named people.
// This module is the single client-side source for the feature:
// the RPC wrappers, the message attribution format, and the
// price-integrity notice shown at the composer.
//
// Price integrity (Brief 9 product rule): prices discussed in
// chat are conversation, not commitments. The notice below is
// the brief's rule in its own words. NOTE for the ship gate: the
// brief's second clause refers to a "confirmed-price card" and
// an "existing confirmed-price action"; no such card or action
// exists in the product at this head (the referral carries an
// estimated range before work and a reported cost after). The
// card clause is therefore NOT rendered in UI copy; see the
// Brief 9 build report for the flagged conflict.

import { supabase } from "@/integrations/supabase/client";

export const PRICE_INTEGRITY_NOTICE =
  "Prices discussed in this chat are conversation, not commitments.";

export const ASK_A_TECH_CONTEXT_NOTE =
  "Your question goes to the shop together with the summary of your assessment, so the tech sees the same facts you saw.";

export const ASKABLE_STATUSES = [
  "accepted",
  "outcome_reported",
  "completed",
  "not_completed",
] as const;

export interface AskATechResponder {
  name: string;
  role: string;
}

export interface AskATechSettings {
  enabled: boolean;
  reply_window_text: string | null;
  responders: AskATechResponder[];
}

export interface AskATechMessage {
  id: string;
  sender: "owner" | "shop";
  responder_name: string | null;
  responder_role: string | null;
  body: string;
  created_at: string;
}

export interface AskATechThread {
  ok: boolean;
  reason?: string;
  party?: "owner" | "shop";
  shop?: { id: string; name: string } | null;
  referral_status?: string;
  settings?: AskATechSettings;
  messages?: AskATechMessage[];
  my_rating?: { helpful: boolean; note: string | null } | null;
}

export interface AskATechAdminRow {
  shop_id: string;
  shop_name: string;
  enabled: boolean;
  reply_window_text: string | null;
  questions: number;
  threads: number;
  first_replies: number;
  avg_first_reply_minutes: number | null;
  helpful_yes: number;
  helpful_no: number;
  unanswered_count: number;
  oldest_unanswered_age_minutes: number | null;
  notification_dead_letters: number;
}

/** Attribution line for a message: who is speaking, where, and
 *  in what role. The driver's own messages read "You" to the
 *  driver and "The driver" to the shop. */
export function messageAttribution(
  message: Pick<AskATechMessage, "sender" | "responder_name" | "responder_role">,
  shopName: string | null | undefined,
  viewer: "owner" | "shop" = "owner",
): string {
  if (message.sender === "owner") return viewer === "owner" ? "You" : "The driver";
  const parts = [message.responder_name, shopName, message.responder_role].filter(
    (p): p is string => Boolean(p && p.trim()),
  );
  return parts.join(" · ") || "The shop";
}

/** Whole minutes between the driver's first question and the
 *  shop's first reply; null when either side is missing. */
export function firstReplyMinutes(
  firstQuestionAt: string | null | undefined,
  firstReplyAt: string | null | undefined,
): number | null {
  if (!firstQuestionAt || !firstReplyAt) return null;
  const ms = new Date(firstReplyAt).getTime() - new Date(firstQuestionAt).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  return Math.round(ms / 60000);
}

/** Plain-words rendering of a first-reply time for the founder
 *  view: "25 minutes", "about 3 hours", "about 2 days". */
export function formatReplyTime(minutes: number | null | undefined): string {
  if (minutes == null || Number.isNaN(minutes)) return "No replies yet";
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${Math.round(minutes)} minutes`;
  if (minutes < 60 * 24) {
    const h = Math.round(minutes / 60);
    return h === 1 ? "about 1 hour" : `about ${h} hours`;
  }
  const d = Math.round(minutes / (60 * 24));
  return d === 1 ? "about 1 day" : `about ${d} days`;
}

/** True when at least one driver question in the thread has no
 *  shop message after it (messages are chronological). */
export function hasUnansweredQuestion(messages: AskATechMessage[]): boolean {
  let lastShopIndex = -1;
  messages.forEach((message, index) => {
    if (message.sender === "shop") {
      lastShopIndex = index;
    }
  });
  return messages.some(
    (message, index) => message.sender === "owner" && index > lastShopIndex,
  );
}

/** Whole minutes between the oldest still-unanswered driver
 *  question and now; null when every question has a reply after
 *  it, or when the oldest question's time cannot be read. */
export function oldestUnansweredQuestionAgeMinutes(
  messages: AskATechMessage[],
  nowMs: number,
): number | null {
  let lastShopIndex = -1;
  messages.forEach((message, index) => {
    if (message.sender === "shop") {
      lastShopIndex = index;
    }
  });
  const unansweredTimes = messages
    .filter((message, index) => message.sender === "owner" && index > lastShopIndex)
    .map((message) => Date.parse(message.created_at));
  if (unansweredTimes.length === 0) {
    return null;
  }
  const oldestTime = Math.min(...unansweredTimes);
  if (!Number.isFinite(oldestTime) || oldestTime < 0) {
    return null;
  }
  const elapsedMs = nowMs - oldestTime;
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return null;
  }
  return Math.round(elapsedMs / 60000);
}

/** Clean a responder list the way the settings RPC does: both
 *  fields required, trimmed, no exact duplicates, max 10. */
export function validateResponders(
  list: AskATechResponder[],
): { responders: AskATechResponder[]; error: string | null } {
  const seen = new Set<string>();
  const responders: AskATechResponder[] = [];
  for (const item of list) {
    const name = (item.name ?? "").trim();
    const role = (item.role ?? "").trim();
    if (!name && !role) continue;
    if (!name || !role) {
      return { responders: [], error: "Each person needs both a name and a role." };
    }
    const key = `${name.toLowerCase()}|${role.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    responders.push({ name, role });
  }
  if (responders.length > 10) {
    return { responders: [], error: "Up to 10 people can answer for a shop." };
  }
  return { responders, error: null };
}

async function rpc(name: string, args?: Record<string, unknown>): Promise<any> {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw error;
  return data as any;
}

export async function fetchAskATechSettings(): Promise<
  { ok: true; settings: AskATechSettings } | { ok: false; reason: string }
> {
  const res = await rpc("get_ask_a_tech_settings");
  if (!res?.ok) return { ok: false, reason: res?.reason ?? "unknown" };
  return { ok: true, settings: res.settings as AskATechSettings };
}

export async function saveAskATechSettings(
  settings: AskATechSettings,
): Promise<{ ok: boolean; reason?: string }> {
  const res = await rpc("update_ask_a_tech_settings", {
    p_enabled: settings.enabled,
    p_reply_window_text: settings.reply_window_text,
    p_responders: settings.responders,
  });
  return { ok: Boolean(res?.ok), reason: res?.reason };
}

export async function fetchAskATechThread(
  referralId: string,
): Promise<AskATechThread> {
  const res = await rpc("get_ask_a_tech_thread", { p_referral_id: referralId });
  return res as AskATechThread;
}

export async function postAskATechMessage(
  referralId: string,
  body: string,
  responder?: AskATechResponder | null,
): Promise<{ ok: boolean; reason?: string }> {
  const res = await rpc("post_ask_a_tech_message", {
    p_referral_id: referralId,
    p_body: body,
    p_responder_name: responder?.name ?? null,
    p_responder_role: responder?.role ?? null,
  });
  return { ok: Boolean(res?.ok), reason: res?.reason };
}

export async function rateAskATechHelpfulness(
  referralId: string,
  helpful: boolean,
  note: string,
): Promise<{ ok: boolean; reason?: string }> {
  const res = await rpc("rate_ask_a_tech_helpfulness", {
    p_referral_id: referralId,
    p_helpful: helpful,
    p_note: note || null,
  });
  return { ok: Boolean(res?.ok), reason: res?.reason };
}

export async function fetchAskATechAdminSummary(): Promise<
  { ok: true; shops: AskATechAdminRow[] } | { ok: false; reason: string }
> {
  const res = await rpc("get_ask_a_tech_admin_summary");
  if (!res?.ok) return { ok: false, reason: res?.reason ?? "unknown" };
  return { ok: true, shops: (res.shops ?? []) as AskATechAdminRow[] };
}
