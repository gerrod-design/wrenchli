// Pure payload-shaping logic for shop dossier links (Sprint Item P2-1).
// The dossier-share-view edge function fetches rows with the service role and
// passes them through these functions; availability, provenance labels, and
// media classification are applied here, on the server, before anything
// reaches the shop's browser.
//
// The dossier is the full picture for ONE repair visit: the vehicle's Garage
// record summary, the owner's captured video frames + audio, and the
// preliminary assessment from the referral package. Unlike the Garage share,
// the dossier carries no include switches: the owner creates it for a
// specific package. The purchase price is still withheld (it is not part of
// the dossier's purpose), including the price detail that rides inside a
// purchase timeline event.

import {
  isPurchaseEvent,
  provenanceLabel,
  serviceProvenance,
  type ServiceRecordRow,
  type TimelineEventRow,
} from "./share-view.ts";

export interface DossierShareRow {
  id: string;
  status: string;
  expires_at: string | null;
}

export type DossierAvailability = "ok" | "unavailable" | "revoked" | "expired";

export function dossierAvailability(
  share: DossierShareRow | null,
  now: Date,
): DossierAvailability {
  if (!share) return "unavailable";
  if (share.status === "revoked") return "revoked";
  if (share.status !== "active") return "unavailable";
  if (share.expires_at && new Date(share.expires_at) <= now) return "expired";
  return "ok";
}

// Media values on referral_packages are either durable storage paths in the
// private damage-photos bucket (new writes) or full URLs (legacy rows whose
// signed URLs may already be dead). Paths get fresh signed URLs at view time;
// URLs pass through unchanged.
export type MediaValueKind = "url" | "path" | "empty";

export function classifyMediaValue(value: string | null | undefined): MediaValueKind {
  if (!value || value.trim() === "") return "empty";
  if (/^https?:\/\//i.test(value.trim())) return "url";
  return "path";
}

export interface DossierVehicleRow {
  year: number;
  make: string;
  model: string;
  trim: string | null;
  engine: string | null;
  color: string | null;
  vin: string | null;
}

export interface DossierVehicleView {
  year: number;
  make: string;
  model: string;
  trim: string | null;
  engine: string | null;
  color: string | null;
  vin: string | null;
  current_odometer: number | null;
}

export interface DossierServiceView {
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

export interface DossierTimelineView {
  id: string;
  occurred_at: string;
  category: string;
  title: string;
  detail: string | null;
  odometer: number | null;
  source_name: string | null;
  provenance: string;
}

export interface DossierPackageRow {
  diagnosis_title: string | null;
  diagnosis_code: string | null;
  diagnosis_urgency: string | null;
  diagnosis_details: unknown;
  estimated_cost_low: number | null;
  estimated_cost_high: number | null;
  customer_notes: string | null;
  chat_summary: string | null;
  created_at: string;
}

export interface DossierCauseView {
  name: string;
  probability: number | null;
}

export interface DossierAssessmentView {
  concern: string | null;
  diagnosis_code: string | null;
  urgency: string | null;
  possible_causes: DossierCauseView[];
  estimated_cost_low: number | null;
  estimated_cost_high: number | null;
  customer_notes: string | null;
  chat_summary: string | null;
  created_at: string;
}

export interface DossierMediaView {
  frames: string[];
  audio_url: string | null;
}

function extractCauses(details: unknown): DossierCauseView[] {
  if (!details || typeof details !== "object") return [];
  const raw = (details as Record<string, unknown>).possible_causes;
  if (!Array.isArray(raw)) return [];
  const causes: DossierCauseView[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name : null;
    if (!name) continue;
    const prob =
      typeof rec.probability === "number" && Number.isFinite(rec.probability)
        ? rec.probability
        : typeof rec.likelihood === "number" && Number.isFinite(rec.likelihood)
          ? rec.likelihood
          : null;
    causes.push({ name, probability: prob });
  }
  return causes;
}

export function buildDossierPayload(input: {
  share: DossierShareRow;
  vehicle: DossierVehicleRow | null;
  currentOdometer: number | null;
  services: ServiceRecordRow[];
  timeline: TimelineEventRow[];
  pkg: DossierPackageRow;
  media: DossierMediaView;
}): Record<string, unknown> {
  const { share, vehicle, currentOdometer, services, timeline, pkg, media } =
    input;

  const vehicleView: DossierVehicleView | null = vehicle
    ? {
        year: vehicle.year,
        make: vehicle.make,
        model: vehicle.model,
        trim: vehicle.trim,
        engine: vehicle.engine,
        color: vehicle.color,
        vin: vehicle.vin,
        current_odometer: currentOdometer,
      }
    : null;

  const serviceViews: DossierServiceView[] = services.map((r) => ({
    id: r.id,
    service_date: r.service_date,
    service_type: r.service_type,
    description: r.description,
    shop_name: r.shop_name,
    cost: r.cost,
    mileage_at_service: r.mileage_at_service,
    notes: r.notes,
    provenance: serviceProvenance(r),
  }));

  const timelineViews: DossierTimelineView[] = timeline.map((e) => ({
    id: e.id,
    occurred_at: e.occurred_at,
    category: e.category,
    title: e.title,
    // Purchase price is not part of the dossier; the price detail that rides
    // inside a purchase event is withheld, matching the Garage share rule.
    detail: isPurchaseEvent(e) ? null : e.detail,
    odometer: e.odometer,
    source_name: e.source_name,
    provenance: provenanceLabel(e.source_type),
  }));

  const assessment: DossierAssessmentView = {
    concern: pkg.diagnosis_title,
    diagnosis_code: pkg.diagnosis_code,
    urgency: pkg.diagnosis_urgency,
    possible_causes: extractCauses(pkg.diagnosis_details),
    estimated_cost_low: pkg.estimated_cost_low,
    estimated_cost_high: pkg.estimated_cost_high,
    customer_notes: pkg.customer_notes,
    chat_summary: pkg.chat_summary,
    created_at: pkg.created_at,
  };

  return {
    status: "ok",
    banner: DOSSIER_BANNER,
    expires_at: share.expires_at,
    vehicle: vehicleView,
    services: serviceViews,
    timeline: timelineViews,
    assessment,
    media,
  };
}

export const DOSSIER_BANNER =
  "Shared by the owner of this vehicle through Wrenchli so your shop can " +
  "see the car's Garage record, the owner's recording of the concern, and " +
  "the preliminary assessment in one place. Records marked \"From owner's " +
  "records\" were supplied by the owner and have not been verified by a " +
  "shop. The assessment is preliminary and is not a diagnosis. Please do " +
  "not copy, forward, or keep this information beyond the service visit it " +
  "was shared for.";
