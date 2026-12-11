import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertTriangle,
  Car,
  ClipboardList,
  Loader2,
  Video,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import SEO from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface DossierVehicle {
  year: number;
  make: string;
  model: string;
  trim: string | null;
  engine: string | null;
  color: string | null;
  vin: string | null;
  current_odometer: number | null;
}

interface DossierService {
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

interface DossierTimelineEvent {
  id: string;
  occurred_at: string;
  category: string;
  title: string;
  detail: string | null;
  odometer: number | null;
  source_name: string | null;
  provenance: string;
}

interface DossierCause {
  name: string;
  probability: number | null;
}

interface DossierAssessment {
  concern: string | null;
  diagnosis_code: string | null;
  urgency: string | null;
  possible_causes: DossierCause[];
  estimated_cost_low: number | null;
  estimated_cost_high: number | null;
  customer_notes: string | null;
  chat_summary: string | null;
  created_at: string;
}

interface DossierData {
  status: string;
  banner?: string;
  expires_at?: string | null;
  vehicle?: DossierVehicle | null;
  services?: DossierService[];
  timeline?: DossierTimelineEvent[];
  assessment?: DossierAssessment;
  media?: { frames: string[]; audio_url: string | null };
}

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatMiles(value: number): string {
  return `${Math.round(value).toLocaleString("en-US")} mi`;
}

function formatMoney(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

function ClosedPage({ title, message }: { title: string; message: string }) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-background">
      <SEO
        title="Shop Dossier — Wrenchli"
        description="A vehicle dossier shared by its owner with a repair shop."
        path="/share/dossier"
      />
      <div className="text-center space-y-4 max-w-md px-4">
        <AlertTriangle className="h-12 w-12 text-amber-500 mx-auto" />
        <h1 className="font-heading text-2xl font-bold">{title}</h1>
        <p className="text-muted-foreground">{message}</p>
        <Button asChild variant="outline">
          <Link to="/">Go to Wrenchli</Link>
        </Button>
      </div>
    </main>
  );
}

export default function SharedDossier() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<DossierData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: result, error } = await supabase.functions.invoke(
          "dossier-share-view",
          { body: { token } },
        );
        if (cancelled) return;
        if (error || !result) {
          setData({ status: "unavailable" });
        } else {
          setData(result as DossierData);
        }
      } catch {
        if (!cancelled) setData({ status: "unavailable" });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-4">
          <Loader2 className="h-10 w-10 animate-spin text-accent mx-auto" />
          <p className="text-muted-foreground">Loading dossier...</p>
        </div>
      </main>
    );
  }

  if (!data || data.status === "unavailable") {
    return (
      <ClosedPage
        title="Link Not Available"
        message="This link is no longer available."
      />
    );
  }
  if (data.status === "revoked") {
    return (
      <ClosedPage
        title="Sharing Turned Off"
        message="The owner has turned off this shared page."
      />
    );
  }
  if (data.status === "expired") {
    return (
      <ClosedPage
        title="Link Expired"
        message="This shared page has expired. Ask the owner for a new link if you still need it."
      />
    );
  }

  const vehicle = data.vehicle ?? null;
  const assessment = data.assessment!;
  const services = data.services ?? [];
  const timeline = data.timeline ?? [];
  const frames = data.media?.frames ?? [];
  const audioUrl = data.media?.audio_url ?? null;

  return (
    <main className="min-h-screen bg-background">
      <SEO
        title="Shop Dossier — Wrenchli"
        description="A vehicle dossier shared by its owner: Garage record, the owner's recording of the concern, and the preliminary assessment."
        path="/share/dossier"
      />
      <div className="mx-auto max-w-3xl px-4 py-8 space-y-8">
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          {data.banner}
        </div>

        {vehicle && (
          <header className="space-y-2">
            <div className="flex items-center gap-3">
              <Car className="h-8 w-8 text-accent" />
              <h1 className="font-heading text-3xl font-bold">
                {vehicle.year} {vehicle.make} {vehicle.model}
                {vehicle.trim ? ` ${vehicle.trim}` : ""}
              </h1>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm text-muted-foreground">
              {vehicle.engine && (
                <div>
                  <dt className="inline font-medium text-foreground">Engine: </dt>
                  <dd className="inline">{vehicle.engine}</dd>
                </div>
              )}
              {vehicle.color && (
                <div>
                  <dt className="inline font-medium text-foreground">Color: </dt>
                  <dd className="inline">{vehicle.color}</dd>
                </div>
              )}
              {vehicle.current_odometer != null && (
                <div>
                  <dt className="inline font-medium text-foreground">
                    Odometer:{" "}
                  </dt>
                  <dd className="inline">
                    {formatMiles(vehicle.current_odometer)}
                  </dd>
                </div>
              )}
              {vehicle.vin && (
                <div>
                  <dt className="inline font-medium text-foreground">VIN: </dt>
                  <dd className="inline">{vehicle.vin}</dd>
                </div>
              )}
            </dl>
            {data.expires_at && (
              <p className="text-xs text-muted-foreground">
                This shared page expires on {formatDate(data.expires_at)}.
              </p>
            )}
          </header>
        )}

        <section className="space-y-3">
          <h2 className="font-heading text-xl font-semibold flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-accent" />
            Preliminary Assessment
          </h2>
          <div className="rounded-lg border p-4 space-y-2 text-sm">
            {assessment.concern && (
              <p>
                <span className="font-medium">Concern: </span>
                {assessment.concern}
              </p>
            )}
            {assessment.urgency && (
              <p>
                <span className="font-medium">Urgency: </span>
                {assessment.urgency}
              </p>
            )}
            {(assessment.estimated_cost_low != null ||
              assessment.estimated_cost_high != null) && (
              <p>
                <span className="font-medium">Estimated cost range: </span>
                {assessment.estimated_cost_low != null &&
                assessment.estimated_cost_high != null
                  ? `${formatMoney(assessment.estimated_cost_low)} to ${formatMoney(assessment.estimated_cost_high)}`
                  : formatMoney(
                      (assessment.estimated_cost_low ??
                        assessment.estimated_cost_high) as number,
                    )}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Assessed on {formatDate(assessment.created_at)}. This is a
              preliminary assessment to help your shop prepare, not a
              diagnosis.
            </p>
          </div>
          {assessment.possible_causes.length > 0 && (
            <div className="rounded-lg border p-4 space-y-2">
              <p className="font-medium text-sm">Likely causes</p>
              <ul className="space-y-1 text-sm">
                {assessment.possible_causes.map((cause, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span>{cause.name}</span>
                    {cause.probability != null && (
                      <Badge variant="outline">
                        {Math.round(cause.probability * 100)}%
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {assessment.customer_notes && (
            <div className="rounded-lg border p-4 text-sm space-y-1">
              <p className="font-medium">Owner notes</p>
              <p>{assessment.customer_notes}</p>
            </div>
          )}
          {assessment.chat_summary && (
            <div className="rounded-lg border p-4 text-sm space-y-1">
              <p className="font-medium">Owner summary</p>
              <p>{assessment.chat_summary}</p>
            </div>
          )}
        </section>

        {(frames.length > 0 || audioUrl) && (
          <section className="space-y-3">
            <h2 className="font-heading text-xl font-semibold flex items-center gap-2">
              <Video className="h-5 w-5 text-accent" />
              The Owner&rsquo;s Recording
            </h2>
            <p className="text-sm text-muted-foreground">
              Frames and sound captured from the owner&rsquo;s video of the
              concern.
            </p>
            {frames.length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                {frames.map((url, i) => (
                  <img
                    key={i}
                    src={url}
                    alt={`Frame ${i + 1} from the owner's video of the concern`}
                    className="rounded-lg border w-full object-cover"
                    loading="lazy"
                  />
                ))}
              </div>
            )}
            {audioUrl && (
              <div className="rounded-lg border p-4 space-y-2">
                <p className="font-medium text-sm">
                  Sound of the concern (audio from the owner&rsquo;s video)
                </p>
                <audio controls preload="metadata" className="w-full">
                  <source src={audioUrl} />
                  Your browser does not support audio playback.
                </audio>
              </div>
            )}
          </section>
        )}

        {services.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-heading text-xl font-semibold">
              Service History
            </h2>
            <ul className="space-y-3">
              {services.map((s) => (
                <li key={s.id} className="rounded-lg border p-4 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {s.service_type.replace(/_/g, " ")}
                      {s.shop_name ? ` — ${s.shop_name}` : ""}
                    </p>
                    <Badge variant="outline">{s.provenance}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(s.service_date)}
                    {s.mileage_at_service != null
                      ? ` • ${formatMiles(s.mileage_at_service)}`
                      : ""}
                    {s.cost != null ? ` • ${formatMoney(s.cost)}` : ""}
                  </p>
                  {s.description && <p className="text-sm">{s.description}</p>}
                  {s.notes && (
                    <p className="text-sm text-muted-foreground">{s.notes}</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {timeline.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-heading text-xl font-semibold">Timeline</h2>
            <ul className="space-y-3">
              {timeline.map((e) => (
                <li key={e.id} className="rounded-lg border p-4 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{e.title}</p>
                    <Badge variant="outline">{e.provenance}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(e.occurred_at)}
                    {e.odometer != null ? ` • ${formatMiles(e.odometer)}` : ""}
                    {e.source_name ? ` • ${e.source_name}` : ""}
                  </p>
                  {e.detail && <p className="text-sm">{e.detail}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="text-xs text-muted-foreground border-t pt-4">
          Shared through Wrenchli by the vehicle&rsquo;s owner for this
          service visit.
        </footer>
      </div>
    </main>
  );
}
