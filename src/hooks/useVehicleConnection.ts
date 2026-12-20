import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  CONNECTION_SAFE_COLUMNS,
  isLiveConnection,
  type VehicleConnectionView,
} from "@/lib/connectedCar";

// Drives the ConnectedCarSection: reads the driver's own connection row
// (safe columns only — the database does not grant the token columns to
// clients) and runs every action through the smartcar-connect edge
// function. Any state other than a live connection is manual mode; the
// hook never throws at the UI, it reports a plain-language notice.

interface FunctionSafeView {
  id: string;
  vehicleId: string;
  provider: string;
  providerVehicleId: string | null;
  scopes: string[];
  status: VehicleConnectionView["status"];
  lastReadings: VehicleConnectionView["last_readings"];
  lastReadingAt: string | null;
  lastError: string | null;
}

function fromSafeView(
  view: FunctionSafeView,
  prev: VehicleConnectionView | null,
): VehicleConnectionView {
  return {
    id: view.id,
    vehicle_id: view.vehicleId,
    provider: view.provider,
    provider_vehicle_id: view.providerVehicleId,
    scopes: view.scopes,
    status: view.status,
    last_readings: view.lastReadings,
    last_reading_at: view.lastReadingAt,
    last_error: view.lastError,
    created_at: prev?.created_at ?? "",
    updated_at: prev?.updated_at ?? "",
  };
}

/** Pull the function's plain-language error message out of an invoke
 *  result, if one came back. */
export async function readInvokeError(
  error: unknown,
  data: unknown,
): Promise<string | null> {
  const d = data as { error?: unknown } | null;
  if (d && typeof d.error === "string") return d.error;
  const ctx = (error as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = (await ctx.clone().json()) as { error?: unknown };
      if (body && typeof body.error === "string") return body.error;
    } catch {
      // fall through to the generic message
    }
  }
  return null;
}

const NOT_AVAILABLE_MESSAGE =
  "Connected-car linking is not available yet. You can keep adding mileage by hand.";
const GENERIC_MESSAGE =
  "Something went wrong with the car connection. Your Garage is unchanged.";

export function useVehicleConnection(
  vehicleId: string | undefined,
  opts?: { onReadingsUpdated?: () => void },
) {
  const [connection, setConnection] =
    useState<VehicleConnectionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const onReadingsUpdated = useRef(opts?.onReadingsUpdated);
  onReadingsUpdated.current = opts?.onReadingsUpdated;

  const load = useCallback(async () => {
    if (!vehicleId) {
      setLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from("vehicle_connections")
      .select(CONNECTION_SAFE_COLUMNS)
      .eq("vehicle_id", vehicleId)
      .maybeSingle();
    if (!error && data) {
      setConnection(data as unknown as VehicleConnectionView);
    }
    setLoading(false);
  }, [vehicleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const startConnect = useCallback(async () => {
    if (!vehicleId || busy) return;
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase.functions.invoke(
      "smartcar-connect",
      { body: { action: "connect_url", vehicleId } },
    );
    const url = (data as { url?: unknown } | null)?.url;
    if (!error && typeof url === "string") {
      window.location.assign(url);
      return; // navigating away; leave busy set
    }
    const message = await readInvokeError(error, data);
    if (message === NOT_AVAILABLE_MESSAGE || (error && (error as { context?: Response }).context?.status === 503)) {
      setAvailable(false);
    }
    setNotice(message ?? GENERIC_MESSAGE);
    setBusy(false);
  }, [vehicleId, busy]);

  const refresh = useCallback(async () => {
    if (!vehicleId || busy) return;
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase.functions.invoke(
      "smartcar-connect",
      { body: { action: "refresh", vehicleId } },
    );
    const view = (data as { connection?: FunctionSafeView | null } | null)
      ?.connection;
    if (!error && view) {
      setConnection((prev) => fromSafeView(view, prev));
      const manual = (data as { manual?: boolean }).manual;
      if (!manual) onReadingsUpdated.current?.();
    } else if (error) {
      setNotice(
        (await readInvokeError(error, data)) ?? GENERIC_MESSAGE,
      );
    }
    setBusy(false);
  }, [vehicleId, busy]);

  const disconnect = useCallback(async () => {
    if (!vehicleId || busy) return;
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase.functions.invoke(
      "smartcar-connect",
      { body: { action: "disconnect", vehicleId } },
    );
    const view = (data as { connection?: FunctionSafeView | null } | null)
      ?.connection;
    if (!error && view) {
      setConnection((prev) => fromSafeView(view, prev));
    } else if (error) {
      setNotice(
        (await readInvokeError(error, data)) ?? GENERIC_MESSAGE,
      );
    }
    setBusy(false);
  }, [vehicleId, busy]);

  return {
    connection,
    live: isLiveConnection(connection),
    loading,
    busy,
    notice,
    available,
    load,
    startConnect,
    refresh,
    disconnect,
  };
}
