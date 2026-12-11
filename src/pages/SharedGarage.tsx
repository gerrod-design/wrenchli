import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertTriangle, Car, FileText, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import SEO from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface SharedVehicle {
  year: number;
  make: string;
  model: string;
  trim: string | null;
  engine: string | null;
  color: string | null;
  vin: string | null;
  vin_redacted: boolean;
  current_odometer: number | null;
}

interface SharedPurchase {
  price: number | null;
  date: string | null;
  mileage: number | null;
  detail: string | null;
}

interface SharedService {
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

interface SharedTimelineEvent {
  id: string;
  occurred_at: string;
  category: string;
  title: string;
  detail: string | null;
  odometer: number | null;
  source_name: string | null;
  provenance: string;
}

interface SharedDocument {
  id: string;
  filename: string;
  kind: string;
  url: string;
  provenance: string;
}

interface ShareData {
  status: string;
  banner?: string;
  expires_at?: string | null;
  vehicle?: SharedVehicle;
  purchase?: SharedPurchase | null;
  services?: SharedService[];
  timeline?: SharedTimelineEvent[];
  documents?: SharedDocument[];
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
  });
}

function ClosedPage({ title, message }: { title: string; message: string }) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-background">
      <SEO
        title="Shared Garage Record — Wrenchli"
        description="A vehicle Garage record shared by its owner."
        path="/share/garage"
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

export default function SharedGarage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<ShareData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: result, error } = await supabase.functions.invoke(
          "garage-share-view",
          { body: { token } },
        );
        if (cancelled) return;
        if (error || !result) {
          setData({ status: "unavailable" });
        } else {
          setData(result as ShareData);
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
          <p className="text-muted-foreground">Loading shared record...</p>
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

  const vehicle = data.vehicle!;
  const services = data.services ?? [];
  const timeline = data.timeline ?? [];
  const documents = data.documents ?? [];

  return (
    <main className="min-h-screen bg-background">
      <SEO
        title="Shared Garage Record — Wrenchli"
        description="A vehicle Garage record shared by its owner for service purposes."
        path="/share/garage"
      />
      <div className="mx-auto max-w-3xl px-4 py-8 space-y-8">
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          {data.banner}
        </div>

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

        {data.purchase && (
          <section className="space-y-2">
            <h2 className="font-heading text-xl font-semibold">Purchase</h2>
            <div className="rounded-lg border p-4 text-sm space-y-1">
              {data.purchase.price != null && (
                <p>
                  <span className="font-medium">Purchase price: </span>
                  {formatMoney(data.purchase.price)}
                </p>
              )}
              {data.purchase.date && (
                <p>
                  <span className="font-medium">Date: </span>
                  {formatDate(data.purchase.date)}
                </p>
              )}
              {data.purchase.mileage != null && (
                <p>
                  <span className="font-medium">Odometer at purchase: </span>
                  {formatMiles(data.purchase.mileage)}
                </p>
              )}
              {data.purchase.detail && <p>{data.purchase.detail}</p>}
            </div>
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

        {documents.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-heading text-xl font-semibold">Documents</h2>
            <ul className="space-y-2">
              {documents.map((d) => (
                <li
                  key={d.id}
                  className="rounded-lg border p-4 flex items-center gap-3"
                >
                  <FileText className="h-5 w-5 text-accent" />
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-medium underline"
                  >
                    {d.filename}
                  </a>
                  <Badge variant="outline">{d.provenance}</Badge>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="text-xs text-muted-foreground border-t pt-4">
          Shared through Wrenchli Garage by the vehicle's owner.
        </footer>
      </div>
    </main>
  );
}
