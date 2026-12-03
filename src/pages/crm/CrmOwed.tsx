import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { fetchPursuits, fetchShops, fetchTasks, updateTask } from "@/lib/crm/api";
import { owedPursuits } from "@/lib/crm/fees";
import type { CrmTask, Pursuit, Shop } from "@/lib/crm/types";
import { useCrmAccess } from "./CrmGuard";
import { usePulseDataLoading } from "./CrmLayout";
import { StepChip } from "./CrmBoard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/**
 * The owed list: every open pursuit with no dated next step. A pursuit
 * with no dated next step is not in progress; it is drifting, and this
 * view says so. Fix per pursuit: set the date, defer with a trigger, or
 * close with a reason.
 */
export default function CrmOwed() {
  const access = useCrmAccess();
  const canWrite = access.role === "operator";
  const [pursuits, setPursuits] = useState<Pursuit[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [tasks, setTasks] = useState<CrmTask[]>([]);
  const [loading, setLoading] = useState(true);
  usePulseDataLoading(loading);
  const [error, setError] = useState("");
  const [dates, setDates] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, s, t] = await Promise.all([fetchPursuits(), fetchShops(), fetchTasks()]);
      setPursuits(p);
      setShops(s);
      setTasks(t);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load the owed list.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shopName = useMemo(() => {
    const map = new Map(shops.map((s) => [s.id, s.name]));
    return (id: string) => map.get(id) ?? "Unknown shop";
  }, [shops]);

  const owed = useMemo(() => owedPursuits(pursuits, tasks), [pursuits, tasks]);

  const undatedTask = (pursuitId: string) =>
    tasks.find((t) => t.pursuit_id === pursuitId && t.status === "open" && !t.due_date);

  const setDate = async (pursuit: Pursuit) => {
    const task = undatedTask(pursuit.id);
    const due = dates[pursuit.id];
    if (!task || !due) return;
    setSavingId(pursuit.id);
    try {
      await updateTask(task.id, { due_date: due });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to set the date.");
    } finally {
      setSavingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading the owed list…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Owed list</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Open pursuits with no dated next step. {owed.length === 0
            ? "Nothing is owed right now."
            : `${owed.length} ${owed.length === 1 ? "pursuit is" : "pursuits are"} drifting.`}
        </p>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="space-y-3">
        {owed.map((p) => {
          const task = undatedTask(p.id);
          return (
            <Card key={p.id}>
              <CardContent className="pt-4 flex flex-wrap items-center gap-3">
                <div className="min-w-[220px] flex-1">
                  <Link to={`/crm/shops/${p.shop_id}`} className="font-heading font-semibold hover:underline">
                    {shopName(p.shop_id)}
                  </Link>
                  <p className="text-sm text-muted-foreground">{p.title}</p>
                  {task ? (
                    <p className="text-sm mt-1">
                      Next step on record, undated: <span className="font-medium">{task.description}</span>
                      {task.owner_label ? ` (${task.owner_label})` : ""}
                    </p>
                  ) : (
                    <p className="text-sm mt-1 text-destructive">No next step on record at all.</p>
                  )}
                </div>
                <StepChip step={p.current_step} />
                {canWrite && task && (
                  <div className="flex items-center gap-2">
                    <Input
                      type="date"
                      className="w-[170px]"
                      value={dates[p.id] ?? ""}
                      onChange={(e) => setDates({ ...dates, [p.id]: e.target.value })}
                      aria-label={`Due date for ${p.title}`}
                    />
                    <Button
                      size="sm"
                      disabled={!dates[p.id] || savingId === p.id}
                      onClick={() => setDate(p)}
                    >
                      {savingId === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Set date"}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
