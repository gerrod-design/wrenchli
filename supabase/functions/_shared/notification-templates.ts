// =============================================================
// Brief 6 — Referral notification email templates (Unit B).
//
// Pure TypeScript: no Deno globals, no imports beyond relative,
// so Vitest can drive it directly and the Deno edge functions
// can import it unchanged.
//
// Copy rules (Brief 6, hard requirements):
//  * plain language; PURE ASCII in subject and text (no smart
//    quotes, no em dashes, no emoji);
//  * content minimalism: greeting with first name when present,
//    vehicle year + make, the event in one plain sentence, one
//    link;
//  * NO prices or cost figures, NO assessment or diagnosis
//    details, NO other party's contact info anywhere.
// =============================================================

export type NotificationEventType =
  | "shop_referral_received"
  | "shop_response_window_half_spent"
  | "shop_response_window_expiring"
  | "shop_transport_requested"
  | "owner_referral_viewed"
  | "owner_referral_accepted"
  | "owner_chain_exhausted"
  | "owner_transport_status_changed"
  | "owner_outcome_reported"
  | "owner_confirmation_window_closing"
  | "owner_dispute_window_opened"
  | "owner_dispute_window_closed"
  | "shop_ask_a_tech_question"
  | "owner_ask_a_tech_answer"
  | "shop_ask_a_tech_question_reminder";

export interface NotificationPayload {
  first_name?: string | null;
  vehicle_year?: number | string | null;
  vehicle_make?: string | null;
  shop_name?: string | null;
  link: string;
  timezone?: string | null;
  transport_status?: string | null;
  count_at?: string | null;
  dispute_deadline?: string | null;
  window_expires_at?: string | null;
  reply_window_text?: string | null;
  question_excerpt?: string | null;
  question_age_text?: string | null;
  responder_name?: string | null;
  responder_role?: string | null;
  [key: string]: unknown;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export const NOTIFICATION_FROM = "Wrenchli <notifications@wrenchli.net>";

export const DEFAULT_TIMEZONE = "America/Detroit";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Format an ISO timestamp as a long plain-language date in the
 * given timezone, e.g. "Sunday, December 20, 2026". The timezone
 * matters: a count that lands at 00:30 Eastern must be stated as
 * the Eastern date, not the UTC date.
 */
export function formatCountDate(iso: string, timezone: string): string {
  const date = new Date(iso);
  const tz = timezone || DEFAULT_TIMEZONE;
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: tz,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: DEFAULT_TIMEZONE,
    }).format(date);
  }
}

function vehiclePhrase(payload: NotificationPayload): string {
  const parts = [payload.vehicle_year, payload.vehicle_make]
    .map((v) => (v === null || v === undefined ? "" : String(v).trim()))
    .filter((v) => v.length > 0);
  return parts.length > 0 ? parts.join(" ") : "your vehicle";
}

function shopPhrase(payload: NotificationPayload): string {
  const name = (payload.shop_name ?? "").trim();
  return name.length > 0 ? name : "The shop";
}

const TRANSPORT_SENTENCES: Record<string, string> = {
  arranged: "The shop has arranged transport for your car.",
  picked_up: "Your car has been picked up.",
  delivered: "Your car has been delivered to the shop.",
  unable: "The shop could not arrange transport for your car.",
};

interface EventCopy {
  subject: string;
  sentences: string[];
  linkLabel?: string;
}

function eventCopy(
  eventType: NotificationEventType,
  payload: NotificationPayload,
): EventCopy {
  const vehicle = vehiclePhrase(payload);
  const shop = shopPhrase(payload);
  const timezone = payload.timezone || DEFAULT_TIMEZONE;

  switch (eventType) {
    case "shop_referral_received":
      return {
        subject: "New referral waiting for your response",
        sentences: [
          `A new referral for a ${vehicle} is waiting for your response.`,
        ],
      };
    case "shop_response_window_half_spent":
      return {
        subject: "Half of the response window has passed",
        sentences: [
          `Half of the response window for the ${vehicle} referral has passed.`,
        ],
      };
    case "shop_response_window_expiring": {
      const sentences = [
        `The response window for the ${vehicle} referral is about to expire.`,
      ];
      if (payload.window_expires_at) {
        sentences.push(
          `The window closes on ${formatCountDate(payload.window_expires_at, timezone)}.`,
        );
      }
      return { subject: "Response window about to expire", sentences };
    }
    case "shop_transport_requested":
      return {
        subject: "Transport requested on an accepted referral",
        sentences: [
          `Transport has been requested for the ${vehicle} on an accepted referral.`,
        ],
      };
    case "owner_referral_viewed":
      return {
        subject: "The shop viewed your referral",
        sentences: [`${shop} has viewed your referral for your ${vehicle}.`],
      };
    case "owner_referral_accepted":
      return {
        subject: "The shop accepted your referral",
        sentences: [`${shop} has accepted your referral for your ${vehicle}.`],
      };
    case "owner_chain_exhausted":
      return {
        subject: "No shop accepted your referral",
        sentences: [
          `No shop in the referral chain accepted the referral for your ${vehicle}.`,
        ],
      };
    case "owner_transport_status_changed": {
      const status = (payload.transport_status ?? "").trim();
      const sentence =
        TRANSPORT_SENTENCES[status] ??
        "The transport status for your car has changed.";
      return {
        subject: "Transport update for your car",
        sentences: [`This is a transport update for your ${vehicle}.`, sentence],
      };
    }
    case "owner_outcome_reported":
      return {
        subject: "Confirmation needed for your referral",
        sentences: [
          `The shop reported an outcome for your ${vehicle}.`,
          "A confirmation is needed from you. Please open the link below to confirm or respond.",
        ],
      };
    case "owner_confirmation_window_closing": {
      const sentences = [
        `The confirmation window for your ${vehicle} referral is closing.`,
      ];
      if (payload.count_at) {
        sentences.push(
          `If you do nothing, the repair counts as completed and undisputed on ${formatCountDate(payload.count_at, timezone)}.`,
        );
      }
      return { subject: "Confirmation window closing", sentences };
    }
    case "owner_dispute_window_opened": {
      const sentences = [
        `The dispute window for your ${vehicle} referral is now open.`,
      ];
      if (payload.dispute_deadline) {
        sentences.push(
          `You can open a dispute until ${formatCountDate(payload.dispute_deadline, timezone)}.`,
        );
      }
      return { subject: "Dispute window now open", sentences };
    }
    case "owner_dispute_window_closed":
      return {
        subject: "Dispute window closed",
        sentences: [
          `The dispute window for your ${vehicle} referral has closed.`,
        ],
      };
    case "shop_ask_a_tech_question": {
      const sentences = [`A driver asked a question about the ${vehicle}.`];
      if (
        typeof payload.question_excerpt === "string" &&
        payload.question_excerpt.length > 0
      ) {
        sentences.push(`Question: ${payload.question_excerpt}`);
      }
      if (
        typeof payload.reply_window_text === "string" &&
        payload.reply_window_text.length > 0
      ) {
        sentences.push(`Your stated reply window: ${payload.reply_window_text}`);
      }
      sentences.push("Prices discussed in this chat are conversation, not commitments.");
      return {
        subject: "New question from a driver",
        linkLabel: "View the question",
        sentences,
      };
    }
    case "owner_ask_a_tech_answer": {
      const sentences = [`${shop} answered your question about the ${vehicle}.`];
      if (
        typeof payload.responder_name === "string" &&
        payload.responder_name.length > 0 &&
        typeof payload.responder_role === "string" &&
        payload.responder_role.length > 0
      ) {
        sentences.push(
          `${payload.responder_name}, ${payload.responder_role} at ${shop} sent the answer.`,
        );
      }
      return {
        subject: "The shop answered your question",
        linkLabel: "View the answer",
        sentences,
      };
    }
    case "shop_ask_a_tech_question_reminder": {
      const sentences = [
        `A driver question about the ${vehicle} is still waiting for an answer.`,
      ];
      if (
        typeof payload.question_age_text === "string" &&
        payload.question_age_text.length > 0
      ) {
        sentences.push(`The driver ${payload.question_age_text}.`);
      }
      if (
        typeof payload.question_excerpt === "string" &&
        payload.question_excerpt.length > 0
      ) {
        sentences.push(`Question: ${payload.question_excerpt}`);
      }
      if (
        typeof payload.reply_window_text === "string" &&
        payload.reply_window_text.length > 0
      ) {
        sentences.push(`Your stated reply window: ${payload.reply_window_text}`);
      }
      sentences.push("Prices discussed in this chat are conversation, not commitments.");
      return {
        subject: "A driver question is still waiting for an answer",
        linkLabel: "View the question",
        sentences,
      };
    }
    default:
      throw new Error(`Unknown notification event type: ${String(eventType)}`);
  }
}

export function renderNotification(
  eventType: NotificationEventType,
  payload: NotificationPayload,
): RenderedEmail {
  const copy = eventCopy(eventType, payload);
  const firstName = (payload.first_name ?? "").trim();
  const greeting = firstName.length > 0 ? `Hi ${firstName},` : "Hello,";
  const link = payload.link;

  const textLines = [
    greeting,
    "",
    ...copy.sentences,
    "",
    `${copy.linkLabel ?? "View your referral"}: ${link}`,
    "",
    "- Wrenchli",
  ];
  const text = textLines.join("\n");

  const htmlSentences = copy.sentences
    .map((s) => `      <p style="margin: 0 0 16px; line-height: 1.6;">${escapeHtml(s)}</p>`)
    .join("\n");
  const html = [
    "<!doctype html>",
    "<html>",
    "  <body style=\"margin: 0; padding: 24px; font-family: Arial, sans-serif; color: #222222;\">",
    "    <div style=\"max-width: 560px; margin: 0 auto;\">",
    `      <p style="margin: 0 0 16px; line-height: 1.6;">${escapeHtml(greeting)}</p>`,
    htmlSentences,
    `      <p style="margin: 0 0 16px; line-height: 1.6;"><a href="${escapeHtml(link)}">${escapeHtml(copy.linkLabel ?? "View your referral")}</a></p>`,
    `      <p style="margin: 0 0 16px; line-height: 1.6; font-size: 13px;">${escapeHtml(link)}</p>`,
    "      <p style=\"margin: 0; line-height: 1.6;\">- Wrenchli</p>",
    "    </div>",
    "  </body>",
    "</html>",
  ].join("\n");

  return { subject: copy.subject, text, html };
}
