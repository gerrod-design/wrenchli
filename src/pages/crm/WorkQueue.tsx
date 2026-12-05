import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Loader2, Play, SkipForward, X } from "lucide-react";
import {
  completeQueueItem,
  fetchAllReviewSnapshots,
  fetchAllTouches,
  fetchCallListEntries,
  fetchDeclines,
  fetchPursuits,
  fetchQueueCompletions,
  fetchAllShops,
  fetchTasks,
} from "@/lib/crm/api";
import { buildBrief, buildEvidence, mondayOf } from "@/lib/crm/prospects";
import {
  buildWorkQueue,
  type WorkQueue as WorkQueueData,
  type WorkQueueItem,
  type WorkQueueSource,
} from "@/lib/crm/queue";
import { useCrmAccess } from "./CrmGuard";
import { usePulseDataLoading } from "./CrmLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// Pulse Work Queue (P2-1, Dec 5, 2026). One triage surface merging the
// owed list, overdue steps, and the Engagement Brief's weekly queue, plus
// this week's call list and due decline revisits: Inbox / This week /
// Future / Done today, with a work-through mode that advances shop to
// shop. Everything is derived fresh on load. Marking an item done records
// a crm.queue_completions row for today and changes nothing else: the
// queue sends nothing, contacts no shop, and moves no pursuit.

const SOURCE_LABELS: Record<WorkQueueSource, string> = {
  owed: "Owed",
  overdue: "Overdue",
  brief: "Brief",
  call_list: "Call list",
  revisit: "Revisit due",
  step: "Next step",
};

function sourceVariant(source: WorkQueueSource): "destructive" | "secondary" | "outline" {
  if (source === "overdue" || source === "revisit") return "destructive";
  if (source === "owed") return "secondary";
  return "outline";
}

function ItemRow({
  item,
  canWrite,
  onDone,
  busy,
}: {
  item: WorkQueueItem;
  canWrite: boolean;
  onDone: (item: WorkQueueItem) => void;
  busy: boolean;
}) {
  return (
    <Card>
      <CardContent className="pt-4 flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1 space-y-1">
          <p className="font-heading font-semibold">
            <Link to={`/crm/shops/${item.shopId}`} className="hover:underline">
              {item.shopName}
            </Link>
          </p>
          <p className="text-sm">{item.title}</p>
          {item.detail && <p className="text-sm text-muted-foreground">{item.detail}</p>}
        </div>
        <Badge variant={sourceVariant(item.source)}>{SOURCE_LABELS[item.source]}</Badge>
        {item.dueDate && (
          <span className="text-sm text-muted-foreground">Due {item.dueDate}</span>
        )}
        {canWrite && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onDone(item)}>
            <Check className="h-4 w-4 mr-1" /> Mark done
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function Section({
  title,
  items,
  emptyText,
  canWrite,
  onDone,
  busyKey,
}: {
  title: string;
  items: WorkQueueItem[];
  emptyText: string;
  canWrite: boolean;
  onDone: (item: WorkQueueItem) => void;
  busyKey: string | null;
}) {
  return (
    <section className="space-y-3">
      <h2 className="font-heading text-lg font-medium">
        {title} ({items.length})
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        items.map((item) => (
          <ItemRow
            key={item.key}
            item={item}
            canWrite={canWrite}
            onDone={onDone}
            busy={busyKey === item.key}
          />
        ))
      )}
    </section>
  );
}

export default function WorkQueue() {
  const access = useCrmAccess();
  const canWrite = access.role === "operator" || access.role === "owner";
  const [queue, setQueue] = useState<WorkQueueData | null>(null);
  const [loading, setLoading] = useState(true);
  usePulseDataLoading(loading);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [workList, setWorkList] = useState<WorkQueueItem[] | null>(null);
  const [workIndex, setWorkIndex] = useState(0);
  const [workDirty, setWorkDirty] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const now = new Date();
      const today = now.toISOString().slice(0, 10);
      const [shops, pursuits, tasks, declines, snapshots, touches, callList, completions] =
        await Promise.all([
          fetchAllShops(),
          fetchPursuits(),
          fetchTasks(),
          fetchDeclines(),
          fetchAllReviewSnapshots(),
          fetchAllTouches(),
          fetchCallListEntries(mondayOf(now)),
          fetchQueueCompletions(today),
        ]);
      const brief = buildBrief(buildEvidence(shops, pursuits, tasks, declines, snapshots, touches), now);
      setQueue(
        buildWorkQueue({
          shops,
          pursuits,
          tasks,
          briefItems: brief.queue,
          callListEntries: callList,
          declines,
          completions,
          now,
        }),
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to build the work queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markDone = async (item: WorkQueueItem) => {
    setBusyKey(item.key);
    try {
      await completeQueueItem(item.key);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to mark the item done.");
    } finally {
      setBusyKey(null);
    }
  };

  const startWork = () => {
    if (!queue) return;
    setWorkList([...queue.inbox, ...queue.week]);
    setWorkIndex(0);
    setWorkDirty(false);
  };

  const exitWork = () => {
    setWorkList(null);
    setWorkIndex(0);
    if (workDirty) void load();
    setWorkDirty(false);
  };

  const workDoneAndNext = async (item: WorkQueueItem) => {
    setBusyKey(item.key);
    try {
      await completeQueueItem(item.key);
      setWorkDirty(true);
      advanceWork();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to mark the item done.");
    } finally {
      setBusyKey(null);
    }
  };

  const advanceWork = () => {
    if (!workList) return;
    if (workIndex + 1 >= workList.length) {
      setWorkList(null);
      setWorkIndex(0);
      setWorkDirty(false);
      void load();
    } else {
      setWorkIndex(workIndex + 1);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Building the work queue…
      </div>
    );
  }

  const workItem = workList ? workList[workIndex] : undefined;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Work queue</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Everything owed, overdue, and recommended, in one place. Marking an item done
            records it for today; it changes nothing on the shop&apos;s record.
          </p>
        </div>
        {queue && !workList && queue.counts.inbox + queue.counts.week > 0 && (
          <Button onClick={startWork}>
            <Play className="h-4 w-4 mr-1" /> Work the queue
          </Button>
        )}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {workList && workItem && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">
              Working the queue · Item {workIndex + 1} of {workList.length}
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={exitWork}>
              <X className="h-4 w-4 mr-1" /> Exit work mode
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <p className="font-heading font-semibold text-lg">{workItem.shopName}</p>
              <p className="text-sm">{workItem.title}</p>
              {workItem.detail && (
                <p className="text-sm text-muted-foreground">{workItem.detail}</p>
              )}
              <div className="flex gap-2 items-center flex-wrap pt-1">
                <Badge variant={sourceVariant(workItem.source)}>
                  {SOURCE_LABELS[workItem.source]}
                </Badge>
                {workItem.dueDate && (
                  <span className="text-sm text-muted-foreground">Due {workItem.dueDate}</span>
                )}
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Button asChild variant="outline" size="sm">
                <Link to={`/crm/shops/${workItem.shopId}`}>Open record</Link>
              </Button>
              {canWrite && (
                <Button
                  size="sm"
                  disabled={busyKey === workItem.key}
                  onClick={() => workDoneAndNext(workItem)}
                >
                  {busyKey === workItem.key ? (
                    <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4 mr-1" />
                  )}{" "}
                  Mark done and next
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={advanceWork}>
                <SkipForward className="h-4 w-4 mr-1" /> Skip
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {queue && !workList && (
        <>
          <Section
            title="Inbox"
            items={queue.inbox}
            emptyText="Inbox zero. Nothing is owed or overdue."
            canWrite={canWrite}
            onDone={markDone}
            busyKey={busyKey}
          />
          <Section
            title="This week"
            items={queue.week}
            emptyText="Nothing queued for this week."
            canWrite={canWrite}
            onDone={markDone}
            busyKey={busyKey}
          />
          <Section
            title="Future"
            items={queue.future}
            emptyText="Nothing dated further out."
            canWrite={canWrite}
            onDone={markDone}
            busyKey={busyKey}
          />
          <Section
            title="Done today"
            items={queue.doneToday}
            emptyText="Nothing marked done yet today."
            canWrite={false}
            onDone={markDone}
            busyKey={busyKey}
          />
        </>
      )}
    </div>
  );
}
