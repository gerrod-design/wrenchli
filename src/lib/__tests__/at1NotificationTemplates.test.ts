/**
 * AT-1 Ask a Tech notification template contract.
 *
 * Question and reminder notifications are shop-facing and include optional
 * driver context, the shop's stated reply window, and the price integrity
 * notice. Answer notifications are owner-facing and include responder
 * attribution only when supplied. The question template keeps subject and
 * text ASCII, and none of the templates may include clinical verdict wording.
 */
import { describe, expect, it } from "vitest";
import {
  renderNotification,
  type NotificationPayload,
} from "../../../supabase/functions/_shared/notification-templates";

const SHOP_PORTAL_URL = "https://www.wrenchli.net/shop-portal";
const ANSWER_URL =
  "https://www.wrenchli.net/garage/vehicles/88888888-8888-8888-8888-888888888888";
const PRICE_INTEGRITY_NOTICE =
  "Prices discussed in this chat are conversation, not commitments.";
const QUESTION_EXCERPT =
  "There is a rattle at idle. Should I stop driving it until Thursday?";
const REPLY_WINDOW_TEXT = "We usually answer within one business day";

function payload(
  overrides: Partial<NotificationPayload> = {},
): NotificationPayload {
  return {
    first_name: "Alex",
    vehicle_year: "2019",
    vehicle_make: "Honda",
    shop_name: "Steve's European Automotive",
    link: SHOP_PORTAL_URL,
    occurred_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("AT-1 Ask a Tech notification templates", () => {
  it("renders the shop question with driver context and price integrity notice", () => {
    const { subject, text, html } = renderNotification(
      "shop_ask_a_tech_question",
      payload({
        reply_window_text: REPLY_WINDOW_TEXT,
        question_excerpt: QUESTION_EXCERPT,
      }),
    );

    expect(subject).toBe("New question from a driver");
    expect(text).toContain("2019 Honda");
    expect(text).toContain(QUESTION_EXCERPT);
    expect(text).toContain(
      `Your stated reply window: ${REPLY_WINDOW_TEXT}`,
    );
    expect(text).toContain(PRICE_INTEGRITY_NOTICE);
    expect(text).toContain(`View the question: ${SHOP_PORTAL_URL}`);
    expect(html).toContain(SHOP_PORTAL_URL);
    expect(subject).toMatch(/^[ -~\n]*$/);
    expect(text).toMatch(/^[ -~\n]*$/);
    expect(text).not.toContain("$");
  });

  it("omits optional question details when they are not supplied", () => {
    const { text } = renderNotification(
      "shop_ask_a_tech_question",
      payload(),
    );

    expect(text).not.toContain("Your stated reply window");
    expect(text).not.toContain("Question:");
    expect(text).toContain(PRICE_INTEGRITY_NOTICE);
  });

  it("renders the owner answer with responder attribution", () => {
    const { subject, text } = renderNotification(
      "owner_ask_a_tech_answer",
      payload({
        responder_name: "Dana",
        responder_role: "Service Advisor",
        link: ANSWER_URL,
      }),
    );

    expect(subject).toBe("The shop answered your question");
    expect(text).toContain(
      "Dana, Service Advisor at Steve's European Automotive sent the answer.",
    );
    expect(text).toContain(`View the answer: ${ANSWER_URL}`);
    expect(text).not.toContain("Prices discussed in this chat");
  });

  it("renders the owner answer without responder attribution", () => {
    const { subject, text } = renderNotification(
      "owner_ask_a_tech_answer",
      payload(),
    );

    expect(subject).toBe("The shop answered your question");
    expect(text).not.toContain("sent the answer.");
    expect(text.length).toBeGreaterThan(0);
  });

  it("renders the shop reminder with question age and original context", () => {
    const { subject, text } = renderNotification(
      "shop_ask_a_tech_question_reminder",
      payload({
        question_age_text: "asked 25 hours ago",
        question_excerpt: QUESTION_EXCERPT,
        reply_window_text: REPLY_WINDOW_TEXT,
      }),
    );

    expect(subject).toBe("A driver question is still waiting for an answer");
    expect(text).toContain("The driver asked 25 hours ago.");
    expect(text).toContain(QUESTION_EXCERPT);
    expect(text).toContain(
      `Your stated reply window: ${REPLY_WINDOW_TEXT}`,
    );
    expect(text).toContain(PRICE_INTEGRITY_NOTICE);
    expect(text).toContain(`View the question: ${SHOP_PORTAL_URL}`);
  });

  it("renders every event without throwing or using prohibited wording", () => {
    const eventTypes = [
      "shop_ask_a_tech_question",
      "owner_ask_a_tech_answer",
      "shop_ask_a_tech_question_reminder",
    ] as const;

    for (const eventType of eventTypes) {
      const eventPayload = payload();

      expect(() =>
        renderNotification(eventType, eventPayload),
      ).not.toThrow();

      const { subject, text } = renderNotification(
        eventType,
        eventPayload,
      );

      expect(subject.length).toBeGreaterThan(0);
      expect(text.length).toBeGreaterThan(0);
      expect(text.toLowerCase()).not.toContain("diagnos");
    }
  });
});