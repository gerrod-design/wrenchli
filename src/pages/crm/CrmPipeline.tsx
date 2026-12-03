import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { fetchPursuits, fetchShops, fetchTasks } from "@/lib/crm/api";
import { isOwed } from "@/lib/crm/fees";
import { LIFECYCLE_STEPS, type CrmTask, type Pursuit, type Shop } from "@/lib/crm/types";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { usePulseDataLoading } from "./CrmLayout";

/**
 * Pipeline view: open pursuits by lifecycle step. A pursuit whose stage
 * label implies momentum but which has no dated next step is flagged as
 * owed right on its card.
 */
export default function CrmPipeline() {
  const [pursuits, setPursuits] = useState<Pursuit[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [tasks, setTasks] = useState<CrmTask[]>([]);
  const [loading, setLoading] = useState(true);
  usePulseDataLoading(loading);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([fetchPursuits(), fetchShops(), fetchTasks()])
      .then(([p, s, t]) => {
        setPursuits(p);
        setShops(s);
        setTasks(t);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load the pipeline."))
      .finally(() => setLoading(false));
  }, []);

  const shopName = useMemo(() => {
    const map = new Map(shops.map((s) => [s.id, s.name]));
    return (id: string) => map.get(id) ?? "Unknown shop";
  }, [shops]);

  const open = useMemo(() => pursuits.filter((p) => p.status === "open"), [pursuits]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading the pipeline…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Pipeline</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {open.length} open {open.length === 1 ? "pursuit" : "pursuits"} across the nine steps.
          A step is claimed only with its artifact in the record.
        </p>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-3 overflow-x-auto pb-4">
        {LIFECYCLE_STEPS.map((step) => {
          const inStep = open.filter((p) => p.current_step === step);
          return (
            <div key={step} className="min-w-[220px] w-[220px] shrink-0 space-y-2">
              <h2 className="font-heading text-sm font-semibold capitalize flex items-center justify-between">
                {step}
                <span className="text-muted-foreground font-normal">{inStep.length}</span>
              </h2>
              {inStep.map((p) => (
                <Card key={p.id}>
                  <CardContent className="pt-3 space-y-1.5">
                    <Link
                      to={`/crm/shops/${p.shop_id}`}
                      className="font-medium text-sm hover:underline block"
                    >
                      {shopName(p.shop_id)}
                    </Link>
                    <p className="text-xs text-muted-foreground">{p.title}</p>
                    {p.kind !== "initial" && (
                      <Badge variant="secondary" className="capitalize">{p.kind}</Badge>
                    )}
                    {isOwed(p, tasks) && <Badge variant="destructive">No dated next step</Badge>}
                  </CardContent>
                </Card>
              ))}
              {inStep.length === 0 && (
                <p className="text-xs text-muted-foreground border border-dashed rounded-md p-3">
                  Nothing here.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
