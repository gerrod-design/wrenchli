/**
 * Shop dossier payload-shaping tests (Sprint Item P2-1).
 *
 * The dossier-share-view edge function resolves a token and runs every row
 * through these functions before anything reaches a shop's browser. These
 * tests pin the contract: availability states, media classification (paths
 * are signed at view time, legacy URLs pass through), purchase-price
 * withholding inside timeline details, provenance labels, and assessment
 * shaping from the referral package.
 */
import { describe, expect, it } from "vitest";
import {
  buildDossierPayload,
  classifyMediaValue,
  dossierAvailability,
  type DossierPackageRow,
  type DossierShareRow,
} from "../../../supabase/functions/_shared/dossier-view";
import type {
  ServiceRecordRow,
  TimelineEventRow,
} from "../../../supabase/functions/_shared/share-view";

const NOW = new Date("2026-12-11T12:00:00Z");

function share(overrides: Partial<DossierShareRow> = {}): DossierShareRow {
  return {
    id: "share-1",
    status: "active",
    expires_at: "2027-01-10T12:00:00Z",
    ...overrides,
  };
}

describe("dossierAvailability", () => {
  it("is unavailable for a missing share", () => {
    expect(dossierAvailability(null, NOW)).toBe("unavailable");
  });

  it("is revoked for a revoked share even before expiry", () => {
    expect(dossierAvailability(share({ status: "revoked" }), NOW)).toBe(
      "revoked",
    );
  });

  it("is expired once the expiry passes", () => {
    expect(
      dossierAvailability(share({ expires_at: "2026-12-01T00:00:00Z" }), NOW),
    ).toBe("expired");
  });

  it("is ok for an active, unexpired share", () => {
    expect(dossierAvailability(share(), NOW)).toBe("ok");
  });
});

describe("classifyMediaValue", () => {
  it("treats full URLs as urls (legacy rows pass through)", () => {
    expect(classifyMediaValue("https://example.supabase.co/storage/v1/object/sign/damage-photos/x.jpg?token=abc")).toBe("url");
    expect(classifyMediaValue("http://cdn.example.com/a.wav")).toBe("url");
  });

  it("treats bucket-relative values as storage paths", () => {
    expect(classifyMediaValue("chat-abc.jpg")).toBe("path");
    expect(classifyMediaValue("video-audio/abc.wav")).toBe("path");
    expect(classifyMediaValue("video-frames/abc.jpg")).toBe("path");
  });

  it("treats null, empty, and blank as empty", () => {
    expect(classifyMediaValue(null)).toBe("empty");
    expect(classifyMediaValue(undefined)).toBe("empty");
    expect(classifyMediaValue("")).toBe("empty");
    expect(classifyMediaValue("   ")).toBe("empty");
  });
});

function pkg(overrides: Partial<DossierPackageRow> = {}): DossierPackageRow {
  return {
    diagnosis_title: "Grinding noise when braking",
    diagnosis_code: null,
    urgency_level: "soon",
    diagnosis_details: {
      possible_causes: [
        { name: "Worn brake pads", probability: 0.72 },
        { name: "Warped rotors", likelihood: 0.21 },
        { name: "Missing name is impossible" },
        { probability: 0.5 },
        "not an object",
      ],
    },
    estimated_cost_low: 250,
    estimated_cost_high: 480,
    customer_notes: "Started last week.",
    chat_summary: null,
    created_at: "2026-12-11T10:00:00Z",
    ...overrides,
  };
}

const vehicle = {
  year: 2020,
  make: "Honda",
  model: "CR-V",
  trim: "EX",
  engine: "1.5L Turbo",
  color: "Blue",
  vin: "1HGCV1F30LA000000",
};

const services: ServiceRecordRow[] = [
  {
    id: "svc-1",
    service_date: "2026-06-01",
    service_type: "oil_change",
    description: "Full synthetic",
    shop_name: "Steve's European Automotive",
    shop_location: null,
    cost: 89,
    mileage_at_service: 61000,
    notes: null,
  },
];

const timeline: TimelineEventRow[] = [
  {
    id: "evt-1",
    category: "document",
    layer: "reported",
    source_type: "owner",
    source_name: "Owner",
    title: "Purchased the vehicle",
    detail: "Bought for $21,500 from a private seller",
    occurred_at: "2025-03-01T00:00:00Z",
    odometer: 45000,
  },
  {
    id: "evt-2",
    category: "service",
    layer: "reported",
    source_type: "shop",
    source_name: "Steve's European Automotive",
    title: "Brake inspection",
    detail: "Pads at 4mm",
    occurred_at: "2026-06-01T00:00:00Z",
    odometer: 61000,
  },
];

describe("buildDossierPayload", () => {
  const payload = buildDossierPayload({
    share: share(),
    vehicle,
    currentOdometer: 62400,
    services,
    timeline,
    pkg: pkg(),
    media: { frames: ["https://signed/1.jpg"], audio_url: "https://signed/a.wav" },
  });

  it("carries the vehicle identity and current odometer", () => {
    const v = payload.vehicle as Record<string, unknown>;
    expect(v.year).toBe(2020);
    expect(v.vin).toBe("1HGCV1F30LA000000");
    expect(v.current_odometer).toBe(62400);
  });

  it("withholds the purchase price detail from timeline events", () => {
    const events = payload.timeline as Array<Record<string, unknown>>;
    const purchase = events.find((e) => e.id === "evt-1");
    expect(purchase?.detail).toBeNull();
    const service = events.find((e) => e.id === "evt-2");
    expect(service?.detail).toBe("Pads at 4mm");
  });

  it("labels provenance for services and timeline events", () => {
    const svcs = payload.services as Array<Record<string, unknown>>;
    expect(svcs[0].provenance).toBe("Shop-confirmed");
    const events = payload.timeline as Array<Record<string, unknown>>;
    expect(events.find((e) => e.id === "evt-1")?.provenance).toBe(
      "From owner's records - not shop-verified",
    );
    expect(events.find((e) => e.id === "evt-2")?.provenance).toBe(
      "Shop-confirmed",
    );
  });

  it("shapes the assessment: concern, causes, and cost range", () => {
    const a = payload.assessment as {
      concern: string;
      possible_causes: Array<{ name: string; probability: number | null }>;
      estimated_cost_low: number;
      estimated_cost_high: number;
    };
    expect(a.concern).toBe("Grinding noise when braking");
    expect(a.possible_causes).toEqual([
      { name: "Worn brake pads", probability: 0.72 },
      { name: "Warped rotors", probability: 0.21 },
      { name: "Missing name is impossible", probability: null },
    ]);
    expect(a.estimated_cost_low).toBe(250);
    expect(a.estimated_cost_high).toBe(480);
  });

  it("passes signed media through untouched", () => {
    expect(payload.media).toEqual({
      frames: ["https://signed/1.jpg"],
      audio_url: "https://signed/a.wav",
    });
  });

  it("works without a linked Garage vehicle", () => {
    const bare = buildDossierPayload({
      share: share(),
      vehicle: null,
      currentOdometer: null,
      services: [],
      timeline: [],
      pkg: pkg({ diagnosis_details: null }),
      media: { frames: [], audio_url: null },
    });
    expect(bare.vehicle).toBeNull();
    const a = bare.assessment as { possible_causes: unknown[] };
    expect(a.possible_causes).toEqual([]);
  });
});
