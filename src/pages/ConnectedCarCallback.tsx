import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Car, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { readInvokeError } from "@/hooks/useVehicleConnection";

// Smartcar Connect redirect landing (the registered SMARTCAR_REDIRECT_URI
// path). Hands the one-time code + signed state to the smartcar-connect
// edge function — the code is never stored in the browser — then routes
// the driver to the vehicle they connected. Any failure lands on a plain
// message with the Garage unchanged.

export default function ConnectedCarCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [message, setMessage] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const errorParam = params.get("error");
    const code = params.get("code");
    const state = params.get("state");

    if (errorParam || !code || !state) {
      setMessage(
        "The connection was not completed, and nothing was saved. You can try again from your car's page in the Garage.",
      );
      return;
    }

    // The code is single-use; do not exchange twice on a remount.
    const guardKey = `smartcar-exchange:${code}`;
    if (sessionStorage.getItem(guardKey)) return;
    sessionStorage.setItem(guardKey, "1");

    void (async () => {
      const { data, error } = await supabase.functions.invoke(
        "smartcar-connect",
        { body: { action: "exchange", code, state } },
      );
      const vehicleId = (data as { vehicleId?: unknown } | null)?.vehicleId;
      if (!error && typeof vehicleId === "string") {
        navigate(`/garage/vehicles/${vehicleId}`, { replace: true });
        return;
      }
      sessionStorage.removeItem(guardKey);
      setMessage(
        (await readInvokeError(error, data)) ??
          "We could not complete the connection. Nothing was saved, and your Garage is unchanged.",
      );
    })();
  }, [params, navigate]);

  return (
    <div className="mx-auto flex min-h-[50vh] max-w-md items-center px-4 py-12">
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Car className="h-4 w-4" />
            Connecting your car
          </CardTitle>
          <CardDescription>
            One moment while we finish the connection.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {message ? (
            <>
              <p className="text-sm text-muted-foreground">{message}</p>
              <Button asChild variant="outline">
                <Link to="/garage">Back to your Garage</Link>
              </Button>
            </>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Finishing the connection…
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
