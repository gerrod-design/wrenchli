import { useEffect, useRef, useState } from "react";
import {
  BatteryCharging,
  Car,
  Check,
  CircleDot,
  ExternalLink,
  Fuel,
  Loader2,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useVehicleConnection } from "@/hooks/useVehicleConnection";
import {
  CONNECTION_PERMISSIONS,
  formatPercent,
  formatPsi,
  formatRangeMiles,
  formatSnapshotTime,
} from "@/lib/connectedCar";
import {
  manufacturerAppForMake,
  manufacturerAppHref,
} from "@/lib/manufacturerApps";

// Connected car (Smartcar), v1. Copy is the draft in
// smartcar-integration-spec.md section 8 — plain, read-only, no
// monitoring claims. The section degrades to manual mileage silently:
// disconnected, error, and not-yet-available all leave the ledger as the
// only mileage surface.

const REFRESH_AFTER_MS = 6 * 60 * 60 * 1000;

interface ConnectedCarSectionProps {
  vehicleId: string;
  /** The vehicle's make, used for the manufacturer-app link. */
  make?: string | null;
  onReadingsUpdated?: () => void;
}

export default function ConnectedCarSection({
  vehicleId,
  make,
  onReadingsUpdated,
}: ConnectedCarSectionProps) {
  const manufacturerApp = manufacturerAppForMake(make);
  const {
    connection,
    live,
    loading,
    busy,
    notice,
    available,
    startConnect,
    refresh,
    disconnect,
  } = useVehicleConnection(vehicleId, { onReadingsUpdated });
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const autoRefreshedFor = useRef<string | null>(null);

  // Opening the vehicle page refreshes a live connection at most once
  // per mount, and only when the last reading is stale.
  useEffect(() => {
    if (!live || !connection) return;
    if (autoRefreshedFor.current === connection.id) return;
    const last = connection.last_reading_at
      ? new Date(connection.last_reading_at).getTime()
      : 0;
    if (Date.now() - last < REFRESH_AFTER_MS) return;
    autoRefreshedFor.current = connection.id;
    void refresh();
  }, [live, connection, refresh]);

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking the car connection…
        </CardContent>
      </Card>
    );
  }

  const snapshot = connection?.last_readings ?? null;
  const lastUpdated = formatSnapshotTime(
    connection?.last_reading_at ?? snapshot?.fetchedAt ?? null,
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Car className="h-4 w-4" />
            {live ? "Connected car" : "Connect your car"}
          </CardTitle>
          {live && <Badge variant="secondary">Connected</Badge>}
          {connection?.status === "error" && (
            <Badge variant="outline">Needs reconnecting</Badge>
          )}
        </div>
        <CardDescription>
          {live
            ? "Connected — mileage comes from your car."
            : "Mileage straight from the car, if your car has its own app."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {notice && (
          <p className="text-sm text-muted-foreground">{notice}</p>
        )}

        {!live && connection?.status !== "error" && (
          <>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                If your car has its own app (like My BMW), you can connect
                it here so your mileage comes straight from the car. You
                sign in on your car maker's own page — Wrenchli never sees
                that password.
              </p>
              <p>Wrenchli can read only these things:</p>
              <ul className="space-y-1">
                {CONNECTION_PERMISSIONS.map((p) => (
                  <li key={p.scope} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>{p.label}</span>
                  </li>
                ))}
              </ul>
              <p>
                Wrenchli cannot lock, unlock, start, or locate your car,
                and never will with this connection. What your car reports
                stays in your Garage, for your records. It is never sold
                and never shared. You can disconnect any time, with one
                tap, and disconnecting deletes the connection from our
                side.
              </p>
            </div>
            {available ? (
              <Button onClick={() => void startConnect()} disabled={busy}>
                {busy ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Car className="mr-2 h-4 w-4" />
                )}
                Connect your car
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                Connected-car linking is not available yet. You can keep
                adding mileage by hand.
              </p>
            )}
          </>
        )}

        {connection?.status === "error" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {connection.last_error ??
                "Your car connection needs to be reconnected."}{" "}
              Adding mileage by hand works as always.
            </p>
            <Button onClick={() => void startConnect()} disabled={busy}>
              {busy && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Reconnect your car
            </Button>
          </div>
        )}

        {live && (
          <div className="space-y-4">
            {snapshot ? (
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                {snapshot.fuel && (
                  <div className="rounded-md border p-3">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <Fuel className="h-4 w-4" /> Fuel
                    </div>
                    <div className="mt-1 font-medium">
                      {formatPercent(snapshot.fuel.percentRemaining) ??
                        "—"}
                      {snapshot.fuel.rangeMiles !== null && (
                        <span className="text-muted-foreground">
                          {" "}
                          · {formatRangeMiles(snapshot.fuel.rangeMiles)}{" "}
                          range
                        </span>
                      )}
                    </div>
                  </div>
                )}
                {snapshot.battery && (
                  <div className="rounded-md border p-3">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <BatteryCharging className="h-4 w-4" /> Battery
                    </div>
                    <div className="mt-1 font-medium">
                      {formatPercent(snapshot.battery.percentRemaining) ??
                        "—"}
                      {snapshot.battery.rangeMiles !== null && (
                        <span className="text-muted-foreground">
                          {" "}
                          · {formatRangeMiles(snapshot.battery.rangeMiles)}{" "}
                          range
                        </span>
                      )}
                    </div>
                  </div>
                )}
                {snapshot.tires && (
                  <div className="rounded-md border p-3">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <CircleDot className="h-4 w-4" /> Tire pressure
                    </div>
                    <div className="mt-1 font-medium">
                      {formatPsi(snapshot.tires.frontLeftPsi) ?? "—"} /{" "}
                      {formatPsi(snapshot.tires.frontRightPsi) ?? "—"}
                    </div>
                    <div className="text-muted-foreground">
                      rear {formatPsi(snapshot.tires.backLeftPsi) ?? "—"} /{" "}
                      {formatPsi(snapshot.tires.backRightPsi) ?? "—"}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No readings yet — your car may need to be driven before it
                reports. You can refresh any time.
              </p>
            )}
            {lastUpdated && (
              <p className="text-xs text-muted-foreground">
                Last reading {lastUpdated}, from your car.
              </p>
            )}
            {connection.last_error && (
              <p className="text-sm text-muted-foreground">
                {connection.last_error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void refresh()}
                disabled={busy}
              >
                {busy ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                Refresh readings
              </Button>
              {!confirmingDisconnect ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmingDisconnect(true)}
                  disabled={busy}
                >
                  <Unplug className="mr-2 h-4 w-4" />
                  Disconnect
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted-foreground">
                    Disconnect this car? Wrenchli will stop reading its
                    mileage, fuel, and tire pressure, and the stored
                    connection will be deleted. Readings already in your
                    Garage stay in your history.
                  </span>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setConfirmingDisconnect(false);
                      void disconnect();
                    }}
                  >
                    Yes, disconnect
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmingDisconnect(false)}
                  >
                    Keep connected
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {manufacturerApp && (
          <div className="border-t pt-3">
            <a
              href={manufacturerAppHref(manufacturerApp)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <ExternalLink className="h-4 w-4" />
              {manufacturerApp.openLabel}
            </a>
            <p className="mt-1 text-xs text-muted-foreground">
              This opens {manufacturerApp.makerName}&rsquo;s own app or
              website and leaves Wrenchli. Wrenchli is not part of it and
              cannot see or change anything in it.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
