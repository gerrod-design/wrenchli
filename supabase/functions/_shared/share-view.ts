// Pure payload-shaping logic for Garage share links (phase 1, view-only).
// The garage-share-view edge function fetches rows with the service role and
// passes them through these functions; every include switch, redact switch,
// and per-record selection is applied here, on the server, before anything
// reaches the shop's browser.

export interface SharePermission {
  id: string;
  vehicle_id: string;
  grantee_email: string | null;
  expires_at: string | null;
  include_reported_history: boolean;
  include_observed_condition: boolean;
  include_baselines: boolean;
  include_purchase_price: boolean;
  redact_vin: boolean;
  redact_odometer: boolean;
  redact_documents: boolean;
  redact_source_names: boolean;
  status: string;
}

export type ShareAvailability = "ok" | "unavailable" | "revoked" | "expired";

export function shareAvailability(
  share: SharePermission | null,
  now: Date,
): ShareAvailability {
  if (!share) return "unavailable";
  if (share.status === "revoked") return "revoked";
  if (share.status === "expired") return "expired";
  if (share.status !== "active") return "unavailable";
  if (share.expires_at && new Date(share.expires_at) <= now) return "expired";
  return "ok";
}

export const PROVENANCE_SHOP = "Shop-confirmed";
export const PROVENANCE_OWNER = "From owner's records - not shop-verified";

export function provenanceLabel(sourceType: string | null | undefined): string {
  if (sourceType === "shop" || sourceType === "technician") {
    return PROVENANCE_SHOP;
  }
  return PROVENANCE_OWNER;
}

export function displayVin(
  vin: string | null,
  redact: boolean,
): { vin: string | null; redacted: boolean } {
  if (!vin) return { vin: null, redacted: redact };
  if (!redact) return { vin, redacted: false };
  return { vin: `••••••${vin.slice(-6)}`, redacted: true };
}

export interface TimelineEventRow {
  id: string;
  category: string;
  layer: string;
  source_type: string;
  source_name: string;
  title: string;
  detail: string | null;
  occurred_at: string;
  odometer: number | null;
}

export interface TimelineEventView {
  id: string;
  occurred_at: string;
  category: string;
  title: string;
  detail: string | null;
  odometer: number | null;
  source_name: string | null;
  provenance: string;
}

export function isPurchaseEvent(event: TimelineEventRow): boolean {
  return event.category === "document" && /^purchased\b/i.test(event.title);
}

function timelineLayerAllowed(
  event: TimelineEventRow,
  share: SharePermission,
): boolean {
  if (event.category === "baseline") return share.include_baselines;
  if (event.layer === "reported") return share.include_reported_history;
  if (event.layer === "observed") return share.include_observed_condition;
  return false;
}

export function filterTimelineEvents(
  events: TimelineEventRow[],
  share: SharePermission,
  included: Set<string> | null,
): TimelineEventView[] {
  return events
    .filter((e) => timelineLayerAllowed(e, share))
    .filter(
      (e) => !included || included.has(`vehicle_timeline_events:${e.id}`),
    )
    .map((e) => ({
      id: e.id,
      occurred_at: e.occurred_at,
      category: e.category,
      title: e.title,
      // The purchase price rides in the purchase event's detail. When the
      // share does not include the purchase price, the detail is withheld.
      detail:
        isPurchaseEvent(e) && !share.include_purchase_price ? null : e.detail,
      odometer: share.redact_odometer ? null : e.odometer,
      source_name: share.redact_source_names ? null : e.source_name,
      provenance: provenanceLabel(e.source_type),
    }));
}

export interface ServiceRecordRow {
  id: string;
  service_date: string;
  service_type: string;
  description: string | null;
  shop_name: string | null;
  shop_location: string | null;
  cost: number | null;
  mileage_at_service: number | null;
  notes: string | null;
}

export interface ServiceRecordView {
  id: string;
  service_date: string;
  service_type: string;
  description: string | null;
  shop_name: string | null;
  cost: number | null;
  mileage_at_service: number | null;
  notes: string | null;
  provenance: string;
}

export function serviceProvenance(record: ServiceRecordRow): string {
  // Owner-supplied records carry the "not shop-verified" stamp in their notes
  // (written when the record was created from the owner's own documents).
  if (record.notes && /not shop-verified/i.test(record.notes)) {
    return PROVENANCE_OWNER;
  }
  if (record.shop_name) return PROVENANCE_SHOP;
  return PROVENANCE_OWNER;
}

export function filterServiceRecords(
  records: ServiceRecordRow[],
  share: SharePermission,
  included: Set<string> | null,
): ServiceRecordView[] {
  return records
    .filter((r) => !included || included.has(`maintenance_records:${r.id}`))
    .map((r) => ({
      id: r.id,
      service_date: r.service_date,
      service_type: r.service_type,
      description: r.description,
      shop_name: share.redact_source_names ? null : r.shop_name,
      // Service prices are shown in shares unless a record's cost is private;
      // maintenance_records has no per-record privacy flag, so cost passes.
      cost: r.cost,
      mileage_at_service: share.redact_odometer ? null : r.mileage_at_service,
      notes: r.notes,
      provenance: serviceProvenance(r),
    }));
}

export interface VehicleRow {
  year: number;
  make: string;
  model: string;
  trim: string | null;
  engine: string | null;
  color: string | null;
  vin: string | null;
  purchase_date: string | null;
  purchase_price: number | null;
  purchase_mileage: number | null;
}

export interface PurchaseBlock {
  price: number | null;
  date: string | null;
  mileage: number | null;
  detail: string | null;
}

export function buildPurchaseBlock(
  vehicle: VehicleRow,
  events: TimelineEventRow[],
  share: SharePermission,
): PurchaseBlock | null {
  if (!share.include_purchase_price) return null;
  if (vehicle.purchase_price != null) {
    return {
      price: vehicle.purchase_price,
      date: vehicle.purchase_date,
      mileage: share.redact_odometer ? null : vehicle.purchase_mileage,
      detail: null,
    };
  }
  const purchase = events.find(isPurchaseEvent);
  if (purchase) {
    return {
      price: null,
      date: purchase.occurred_at,
      mileage: share.redact_odometer ? null : purchase.odometer,
      detail: purchase.detail,
    };
  }
  return null;
}

export function includedSet(
  rows: { record_source: string; record_id: string }[],
): Set<string> | null {
  if (!rows || rows.length === 0) return null;
  return new Set(rows.map((r) => `${r.record_source}:${r.record_id}`));
}

export const SHARE_BANNER =
  "Shared by the owner of this vehicle for service purposes. " +
  "This page shows the records the owner chose to share. Records marked " +
  "\"From owner's records\" were supplied by the owner and have not been " +
  "verified by a shop. Please do not copy, forward, or keep this " +
  "information beyond the service visit it was shared for.";
