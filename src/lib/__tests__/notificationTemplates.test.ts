/**
 * Brief 6 Unit B — notification template rendering tests.
 *
 * Contract (Brief 6 copy rules): every event renders without
 * throwing; subject + text are pure ASCII; the text carries the
 * payload link and the vehicle year + make; no prices and no
 * diagnosis wording ever leak into an email; the confirmation-
 * window-closing email states the Decision 2 sentence with the
 * date formatted in the payload timezone.
 */
import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_FROM,
  formatCountDate,
  renderNotification,
  type NotificationEventType,
  type NotificationPayload,
} from "../../../supabase/functions/_shared/notification-templates";

const ALL_EVENTS: NotificationEventType[] = [
  "shop_referral_received",
  "shop_response_window_half_spent",
  "shop_response_window_expiring",
  "shop_transport_requested",
  "owner_referral_viewed",
  "owner_referral_accepted",
  "owner_chain_exhausted",
  "owner_transport_status_changed",
  "owner_outcome_reported",
  "owner_confirmation_window_closing",
  "owner_dispute_window_opened",
  "owner_dispute_window_closed",
];

const LINK = "https://www.wrenchli.net/referral/test-token";

function basePayload(overrides: Partial<NotificationPayload> = {}): NotificationPayload {
  return {
    first_name: "Sam",
    vehicle_year: 2019,
    vehicle_make: "Ford",
    shop_name: "Maple Auto",
    link: LINK,
    timezone: "America/Detroit",
    transport_status: "arranged",
    count_at: "2026-12-20T05:30:00.000Z",
    dispute_deadline: "2027-01-15T05:30:00.000Z",
    window_expires_at: "2026-12-01T15:00:00.000Z",
    ...overrides,
  };
}

const ASCII_ONLY = /^[\x00-\x7F]*$/;

describe("renderNotification — all 12 events", () => {
  it("covers exactly 12 event types", () => {
    expect(ALL_EVENTS).toHaveLength(12);
  });

  for (const eventType of ALL_EVENTS) {
    describe(eventType, () => {
      const rendered = renderNotification(eventType, basePayload());

      it("renders without throwing and has subject, text, html", () => {
        expect(rendered.subject.length).toBeGreaterThan(0);
        expect(rendered.text.length).toBeGreaterThan(0);
        expect(rendered.html.length).toBeGreaterThan(0);
      });

      it("subject and text are pure ASCII", () => {
        expect(rendered.subject).toMatch(ASCII_ONLY);
        expect(rendered.text).toMatch(ASCII_ONLY);
      });

      it("text contains the payload link", () => {
        expect(rendered.text).toContain(LINK);
      });

      it("text contains the vehicle year and make", () => {
        expect(rendered.text).toContain("2019");
        expect(rendered.text).toContain("Ford");
      });

      it("contains no price figures", () => {
        expect(rendered.text).not.toMatch(/\$\s?\d/);
        expect(rendered.subject).not.toMatch(/\$\s?\d/);
      });

      it("contains no diagnosis wording", () => {
        expect(rendered.text).not.toMatch(/diagnos/i);
        expect(rendered.subject).not.toMatch(/diagnos/i);
      });

      it("greets by first name", () => {
        expect(rendered.text).toContain("Hi Sam,");
      });
    });
  }
});

describe("NOTIFICATION_FROM", () => {
  it("is the notifications@ identity", () => {
    expect(NOTIFICATION_FROM).toBe("Wrenchli <notifications@wrenchli.net>");
  });
});

describe("greeting fallback", () => {
  it("uses 'Hello,' when first_name is null", () => {
    const rendered = renderNotification(
      "owner_referral_viewed",
      basePayload({ first_name: null }),
    );
    expect(rendered.text.startsWith("Hello,")).toBe(true);
  });
});

describe("owner_confirmation_window_closing — Decision 2 sentence + timezone", () => {
  it("states December 20, 2026 for a 00:30 EST count_at", () => {
    const rendered = renderNotification(
      "owner_confirmation_window_closing",
      basePayload({ count_at: "2026-12-20T05:30:00.000Z" }),
    );
    expect(rendered.text).toContain(
      "If you do nothing, the repair counts as completed and undisputed on",
    );
    expect(rendered.text).toContain("December 20, 2026");
    expect(rendered.text).not.toContain("December 19");
  });

  it("states December 19, 2026 for a 23:30 EST count_at (UTC boundary)", () => {
    const rendered = renderNotification(
      "owner_confirmation_window_closing",
      basePayload({ count_at: "2026-12-20T04:30:00.000Z" }),
    );
    expect(rendered.text).toContain(
      "If you do nothing, the repair counts as completed and undisputed on",
    );
    expect(rendered.text).toContain("December 19, 2026");
  });
});

describe("formatCountDate", () => {
  it("formats in the given timezone", () => {
    expect(formatCountDate("2026-12-20T05:30:00.000Z", "America/Detroit")).toContain(
      "December 20, 2026",
    );
    expect(formatCountDate("2026-12-20T04:30:00.000Z", "America/Detroit")).toContain(
      "December 19, 2026",
    );
    expect(formatCountDate("2026-12-20T04:30:00.000Z", "UTC")).toContain(
      "December 20, 2026",
    );
  });
});

describe("owner_outcome_reported", () => {
  it("says a confirmation is needed and includes the link", () => {
    const rendered = renderNotification("owner_outcome_reported", basePayload());
    expect(rendered.text).toMatch(/confirmation is needed/i);
    expect(rendered.text).toContain(LINK);
  });
});

describe("owner_transport_status_changed — status sentences", () => {
  const cases: Array<[string, string]> = [
    ["arranged", "The shop has arranged transport for your car."],
    ["picked_up", "Your car has been picked up."],
    ["delivered", "Your car has been delivered to the shop."],
    ["unable", "The shop could not arrange transport for your car."],
  ];
  for (const [status, sentence] of cases) {
    it(`${status} produces its exact sentence`, () => {
      const rendered = renderNotification(
        "owner_transport_status_changed",
        basePayload({ transport_status: status }),
      );
      expect(rendered.text).toContain(sentence);
    });
  }
});

describe("HTML escaping", () => {
  it("escapes a script-tag first name in html but keeps it raw in text", () => {
    const rendered = renderNotification(
      "owner_referral_viewed",
      basePayload({ first_name: "<script>" }),
    );
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.text).toContain("Hi <script>,");
  });
});
