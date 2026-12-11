/**
 * Garage share link (phase 1) payload-shaping tests.
 *
 * The edge function garage-share-view resolves a token and runs every row
 * through these functions before anything reaches a shop's browser. These
 * tests pin the privacy contract: availability states, VIN redaction,
 * provenance labels, include switches, per-record selection, source-name
 * redaction, and the purchase-price switch.
 */
import { describe, expect, it } from "vitest";
import {
  buildPurchaseBlock,
  displayVin,
  filterServiceRecords,
  filterTimelineEvents,
  includedSet,
  provenanceLabel,
  shareAvailability,
  PROVENANCE_OWNER,
  PROVENANCE_SHOP,
  type ServiceRecordRow,
  type SharePermission,
  type TimelineEventRow,
  type VehicleRow,
} from "../../../supabase/functions/_shared/share-view";

const NOW = new Date("2026-12-11T12:00:00Z");

function share(overrides: Partial<SharePermission> = {}): SharePermission {
  return {
    id: "share-1",
    vehicle_id: "veh-1",
    grantee_email: "shop@example.com",
    expires_at: "2027-01-10T12:00:00Z",
    include_reported_history: true,
    include_observed_condition: true,
    include_baselines: true,
    include_purchase_price: false,
    redact_vin: true,
    redact_odometer: false,
    redact_documents: true,
    redact_source_names: false,
    status: "active",
    ...overrides,
  };
}

const purchaseEvent: TimelineEventRow = {
  id: "ev-purchase",
  category: "document",
  layer: "reported",
  source_type: "document",
  source_name: "Auction invoice",
  title: "Purchased at Greater Detroit Auto Auction",
  detail: "Paid $9,686.10 total (bid $8,500).",
  occurred_at: "2026-08-15T16:00:00Z",
  odometer: 132042,
};

const scanEvent: TimelineEventRow = {
  id: "ev-scan",
  category: "service",
  layer: "observed",
  source_type: "shop",
  source_name: "Steve's European Automotive",
  title: "Diagnostic scan",
  detail: "Fuel leak found.",
  occurred_at: "2026-12-10T14:35:00Z",
  odometer: 135654,
};

const ownerService: ServiceRecordRow = {
  id: "svc-1",
  service_date: "2026-08-23",
  service_type: "inspection",
  description: null,
  shop_name: "Firestone Complete Auto Care",
  shop_location: null,
  cost: 9.99,
  mileage_at_service: 132141,
  notes: "Work Order 252789. Source: owner's email records — not shop-verified.",
};

const shopService: ServiceRecordRow = {
  id: "svc-2",
  service_date: "2026-12-10",
  service_type: "diagnostic_scan",
  description: null,
  shop_name: "Steve's European Automotive",
  shop_location: null,
  cost: null,
  mileage_at_service: 135654,
  notes: "Source: Autel MaxiSys scan report.",
};

const vehicle: VehicleRow = {
  year: 2016,
  make: "MERCEDES-BENZ",
  model: "GLC-Class",
  trim: "GLC300",
  engine: null,
  color: null,
  vin: "WDC0G4KB3GF052161",
  purchase_date: null,
  purchase_price: null,
  purchase_mileage: null,
};

describe("shareAvailability", () => {
  it("unknown token is unavailable", () => {
    expect(shareAvailability(null, NOW)).toBe("unavailable");
  });
  it("draft share is unavailable", () => {
    expect(shareAvailability(share({ status: "draft" }), NOW)).toBe(
      "unavailable",
    );
  });
  it("revoked share reports revoked", () => {
    expect(shareAvailability(share({ status: "revoked" }), NOW)).toBe("revoked");
  });
  it("past expiry reports expired even while status is active", () => {
    expect(
      shareAvailability(share({ expires_at: "2026-12-01T00:00:00Z" }), NOW),
    ).toBe("expired");
  });
  it("active share inside its window is ok", () => {
    expect(shareAvailability(share(), NOW)).toBe("ok");
  });
});

describe("provenanceLabel", () => {
  it("shop and technician sources are shop-confirmed", () => {
    expect(provenanceLabel("shop")).toBe(PROVENANCE_SHOP);
    expect(provenanceLabel("technician")).toBe(PROVENANCE_SHOP);
  });
  it("owner and document sources carry the owner label", () => {
    expect(provenanceLabel("owner")).toBe(PROVENANCE_OWNER);
    expect(provenanceLabel("document")).toBe(PROVENANCE_OWNER);
    expect(provenanceLabel("system")).toBe(PROVENANCE_OWNER);
  });
});

describe("displayVin", () => {
  it("redacts to the last 6 characters by default", () => {
    const r = displayVin("WDC0G4KB3GF052161", true);
    expect(r.redacted).toBe(true);
    expect(r.vin).toBe("••••••052161");
    expect(r.vin).not.toContain("WDC0G4KB3GF");
  });
  it("shows the full VIN when redaction is off", () => {
    const r = displayVin("WDC0G4KB3GF052161", false);
    expect(r).toEqual({ vin: "WDC0G4KB3GF052161", redacted: false });
  });
});

describe("filterTimelineEvents", () => {
  it("keeps reported and observed events when both switches are on", () => {
    const out = filterTimelineEvents([purchaseEvent, scanEvent], share(), null);
    expect(out.map((e) => e.id)).toEqual(["ev-purchase", "ev-scan"]);
    expect(out[1].provenance).toBe(PROVENANCE_SHOP);
    expect(out[0].provenance).toBe(PROVENANCE_OWNER);
  });
  it("drops reported history when its switch is off", () => {
    const out = filterTimelineEvents(
      [purchaseEvent, scanEvent],
      share({ include_reported_history: false }),
      null,
    );
    expect(out.map((e) => e.id)).toEqual(["ev-scan"]);
  });
  it("drops observed events when its switch is off", () => {
    const out = filterTimelineEvents(
      [purchaseEvent, scanEvent],
      share({ include_observed_condition: false }),
      null,
    );
    expect(out.map((e) => e.id)).toEqual(["ev-purchase"]);
  });
  it("honors per-record selection when rows exist", () => {
    const included = includedSet([
      { record_source: "vehicle_timeline_events", record_id: "ev-scan" },
    ]);
    const out = filterTimelineEvents([purchaseEvent, scanEvent], share(), included);
    expect(out.map((e) => e.id)).toEqual(["ev-scan"]);
  });
  it("withholds the purchase detail when the purchase price is not included", () => {
    const out = filterTimelineEvents(
      [purchaseEvent],
      share({ include_purchase_price: false }),
      null,
    );
    expect(out[0].detail).toBeNull();
    const withPrice = filterTimelineEvents(
      [purchaseEvent],
      share({ include_purchase_price: true }),
      null,
    );
    expect(withPrice[0].detail).toContain("$9,686.10");
  });
  it("hides odometer and source names under redaction", () => {
    const out = filterTimelineEvents(
      [scanEvent],
      share({ redact_odometer: true, redact_source_names: true }),
      null,
    );
    expect(out[0].odometer).toBeNull();
    expect(out[0].source_name).toBeNull();
  });
});

describe("filterServiceRecords", () => {
  it("shows prices and stamps provenance from the record source", () => {
    const out = filterServiceRecords([ownerService, shopService], share(), null);
    expect(out[0].cost).toBe(9.99);
    expect(out[0].provenance).toBe(PROVENANCE_OWNER);
    expect(out[1].provenance).toBe(PROVENANCE_SHOP);
  });
  it("honors per-record selection and redaction", () => {
    const included = includedSet([
      { record_source: "maintenance_records", record_id: "svc-2" },
    ]);
    const out = filterServiceRecords(
      [ownerService, shopService],
      share({ redact_source_names: true, redact_odometer: true }),
      included,
    );
    expect(out.map((r) => r.id)).toEqual(["svc-2"]);
    expect(out[0].shop_name).toBeNull();
    expect(out[0].mileage_at_service).toBeNull();
  });
});

describe("buildPurchaseBlock", () => {
  it("is null when the share excludes the purchase price", () => {
    expect(buildPurchaseBlock(vehicle, [purchaseEvent], share())).toBeNull();
  });
  it("falls back to the purchase timeline event when vehicle fields are empty", () => {
    const block = buildPurchaseBlock(
      vehicle,
      [purchaseEvent],
      share({ include_purchase_price: true }),
    );
    expect(block).not.toBeNull();
    expect(block!.detail).toContain("$9,686.10");
    expect(block!.mileage).toBe(132042);
  });
  it("prefers structured vehicle purchase fields when present", () => {
    const block = buildPurchaseBlock(
      { ...vehicle, purchase_price: 9686.1, purchase_date: "2026-08-15", purchase_mileage: 132042 },
      [purchaseEvent],
      share({ include_purchase_price: true }),
    );
    expect(block!.price).toBe(9686.1);
    expect(block!.date).toBe("2026-08-15");
  });
});
