import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { fetchAllShops, fetchAllTouches, fetchPursuits, fetchTasks, proposeStepChange } from "@/lib/crm/api";
import { isOwed } from "@/lib/crm/fees";
import { lastTouchAtByShop } from "@/lib/crm/staleness";
import {
  LIFECYCLE_STEPS,
  type CrmTask,
  type LifecycleStep,
  type Pursuit,
  type Shop,
  type Touch,
} from "@/lib/crm/types";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { usePulseDataLoading } from "./CrmLayout";
import { useCrmAccess } from "./CrmGuard";
import { StalenessBadge } from "./StalenessBadge";

/**
 * Pipeline view: open pursuits by lifecycle step. A pursuit whose stage
 * label implies momentum but which has no dated next step is flagged as
 * owed right on its card.
 */
export default function CrmPipeline() {
  const access = useCrmAccess();
  const canWrite = access.role === "operator" || access.role === "owner";
  const [pursuits, setPursuits] = useState<Pursuit[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [tasks, setTasks] = useState<CrmTask[]>([]);
  const [touches, setTouches] = useState<Touch[]>([]);
  const [loading, setLoading] = useState(true);
  usePulseDataLoading(loading);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<{ pursuit: Pursuit; toStep: LifecycleStep } | null>(null);
  const [artifactNote, setArtifactNote] = useState("");
  const [proposing, setProposing] = useState(false);
  const [proposalMsg, setProposalMsg] = useState("");

  useEffect(() => {
    Promise.all([fetchPursuits(), fetchAllShops(), fetchTasks(), fetchAllTouches()])
      .then(([p, s, t, tch]) => {
        setPursuits(p);
        setShops(s);
        setTasks(t);
        setTouches(tch);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load the pipeline."))
      .finally(() => setLoading(false));
  }, []);

  const lastTouchByShop = useMemo(() => lastTouchAtByShop(touches), [touches]);

  const onDrop = (step: LifecycleStep) => (e: React.DragEvent) => {
    e.preventDefault();
    const pursuitId = e.dataTransfer.getData("text/plain");
    const pursuit = pursuits.find((p) => p.id === pursuitId);
    if (!pursuit || pursuit.current_step === step) return;
    setArtifactNote("");
    setProposalMsg("");
    setProposal({ pursuit, toStep: step });
  };

  const submitProposal = async () => {
    if (!proposal || !artifactNote.trim()) return;
    setProposing(true);
    try {
      await proposeStepChange({
        pursuit_id: proposal.pursuit.id,
        from_step: proposal.pursuit.current_step,
        to_step: proposal.toStep,
        artifact_note: artifactNote.trim(),
      });
      setProposalMsg(
        `Proposal staged: ${shopName(proposal.pursuit.shop_id)} from ${proposal.pursuit.current_step} to ${proposal.toStep}. The owner approves or rejects it on the shop record; nothing has moved yet.`,
      );
      setProposal(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to stage the proposal.");
    } finally {
      setProposing(false);
    }
  };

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
      {proposalMsg && <p className="text-sm text-muted-foreground">{proposalMsg}</p>}
      {canWrite && (
        <p className="text-xs text-muted-foreground">
          Drag a card to another step to stage a step-change proposal. The move itself still
          needs the owner's approval on the shop record.
        </p>
      )}
      <div className="flex gap-3 overflow-x-auto pb-4">
        {LIFECYCLE_STEPS.map((step) => {
          const inStep = open.filter((p) => p.current_step === step);
          return (
            <div
              key={step}
              className="min-w-[220px] w-[220px] shrink-0 space-y-2"
              onDragOver={(e) => e.preventDefault()}
              onDrop={onDrop(step)}
            >
              <h2 className="font-heading text-sm font-semibold capitalize flex items-center justify-between">
                {step}
                <span className="text-muted-foreground font-normal">{inStep.length}</span>
              </h2>
              {inStep.map((p) => (
                <Card
                  key={p.id}
                  draggable={canWrite}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", p.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  className={canWrite ? "cursor-grab" : undefined}
                >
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
                    <div>
                      <StalenessBadge
                        pursuit={p}
                        tasks={tasks.filter((t) => t.pursuit_id === p.id)}
                        lastTouchAt={lastTouchByShop.get(p.shop_id) ?? null}
                      />
                    </div>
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

      {proposal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <Card className="w-full max-w-md">
            <CardContent className="pt-5 space-y-3">
              <h2 className="font-heading text-lg font-semibold">Stage a step-change proposal</h2>
              <p className="text-sm text-muted-foreground">
                {shopName(proposal.pursuit.shop_id)}: from{" "}
                <span className="capitalize font-medium">{proposal.pursuit.current_step}</span> to{" "}
                <span className="capitalize font-medium">{proposal.toStep}</span>. Dropping the card
                only stages the proposal; the owner approves or rejects it on the shop record, and
                only that approval moves the pursuit.
              </p>
              <div className="space-y-1">
                <Label htmlFor="proposal-artifact">Artifact note (required)</Label>
                <textarea
                  id="proposal-artifact"
                  className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  placeholder="What artifact proves this step, and where is it?"
                  value={artifactNote}
                  onChange={(e) => setArtifactNote(e.target.value)}
                />
              </div>
              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => setProposal(null)} disabled={proposing}>
                  Cancel
                </Button>
                <Button onClick={submitProposal} disabled={proposing || !artifactNote.trim()}>
                  {proposing ? "Staging..." : "Stage proposal"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
