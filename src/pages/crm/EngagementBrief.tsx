import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Compass, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  fetchAllReviewSnapshots,
  fetchAllTouches,
  fetchDeclines,
  fetchPreCallPlans,
  fetchPursuits,
  fetchRecommendationLog,
  fetchShops,
  fetchTasks,
  insertRecommendationEntries,
  savePreCallPlan,
  updateRecommendationOutcome,
} from "@/lib/crm/api";
import { planFromBriefItem } from "@/lib/crm/plans";
import {
  buildBrief,
  buildEvidence,
  calibrationFromLog,
  likelihoodRange,
  reconcileOutcomes,
  type BriefItem,
  type EngagementBrief as Brief,
} from "@/lib/crm/prospects";
import { kindLabel } from "@/lib/crm/labels";
import { dueRevisits } from "@/lib/crm/revisits";
import type { Decline, PreCallPlan, RecommendationLog } from "@/lib/crm/types";
import { Button } from "@/components/ui/button";
import { usePulseDataLoading } from "./CrmLayout";

// Pulse Engagement Brief (Phase 2, Dec 3, 2026). This view allocates
// founder and team attention against the scorecard proof points. It
// recommends only: it sends nothing, contacts no shop, and changes no
// record. Every recommendation it shows for the current week is written
// to crm.recommendation_log with its rationale, and past entries are
// audited against outcomes on each load, so the calibration panel below
// is the brief's own track record, misses included.

const pct = (x: number) => `${Math.round(x * 100)}%`;

function ItemCard({
  item,
  rank,
  plan,
  onSavePlan,
}: {
  item: BriefItem;
  rank?: number;
  plan?: PreCallPlan | null;
  onSavePlan?: (item: BriefItem) => void;
}) {
  const range = likelihoodRange(item);
  return (
    <Card>
      <CardContent className="pt-4 space-y-2">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <p className="font-heading font-semibold">
            {rank ? `${rank}. ` : ""}
            <Link to={`/crm/shops/${item.shopId}`} className="hover:underline">
              {item.shopName}
            </Link>{" "}
            <span className="text-sm font-normal text-muted-foreground">
              {kindLabel(item.kind)}
            </span>
          </p>
          <Badge variant="secondary">
            EV {item.evPerHour.toFixed(1)} per founder hour
          </Badge>
        </div>
        <p className="text-sm">
          Recommended step: <strong>move to {item.recommendedStep}</strong> ·{" "}
          {pct(range.low)}–{pct(range.high)} likely to succeed (best estimate{" "}
          {pct(item.probability)}) · confidence {pct(item.confidence)} · based on{" "}
          {item.evidenceCount} evidence {item.evidenceCount === 1 ? "item" : "items"} on
          file · step value {item.valueUnits} units, about {item.timeHours} hours of
          founder time
        </p>
        <p className="text-sm text-muted-foreground">Timing: {item.timingWindow}</p>
        <p className="text-sm">{item.rationale}</p>
        <p className="text-sm text-muted-foreground">
          What would change this call: {item.whatWouldChange}
        </p>
        {item.cheapestNextObservation && (
          <p className="text-sm text-muted-foreground">
            Cheapest next observation: {item.cheapestNextObservation}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Serves the scorecard proof point: {item.proofPoint} (by {item.proofPointDate}),
          on the road to the $10M gate on Dec 31, 2027.
        </p>
        {plan ? (
          <p className="text-sm border-t pt-2">
            <span className="font-medium">Pre-call plan saved:</span> move to{" "}
            {plan.recommended_step ?? item.recommendedStep}
            {plan.rationale ? <> · {plan.rationale}</> : null}
          </p>
        ) : (
          item.pursuitId &&
          onSavePlan && (
            <div className="border-t pt-2">
              <Button size="sm" variant="outline" onClick={() => onSavePlan(item)}>
                Save as pre-call plan
              </Button>
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}

export default function EngagementBrief() {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [log, setLog] = useState<RecommendationLog[]>([]);
  const [plans, setPlans] = useState<PreCallPlan[]>([]);
  const [loggedThisWeek, setLoggedThisWeek] = useState(0);
  const [revisitDue, setRevisitDue] = useState<Array<{ decline: Decline; shopName: string }>>([]);
  const [audited, setAudited] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  usePulseDataLoading(loading);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [shops, pursuits, tasks, declines, snapshots, touches, entries] =
          await Promise.all([
            fetchShops(),
            fetchPursuits(),
            fetchTasks(),
            fetchDeclines(),
            fetchAllReviewSnapshots(),
            fetchAllTouches(),
            fetchRecommendationLog(),
          ]);
        // Saved pre-call plans are an overlay on the brief; a failure to
        // load them must never take the brief itself down.
        try {
          const p = await fetchPreCallPlans();
          if (!cancelled) setPlans(p);
        } catch {
          if (!cancelled) setPlans([]);
        }
        if (cancelled) return;

        // Audit first: settle past recommendations against reality.
        const updates = reconcileOutcomes(entries, pursuits, declines);
        for (const u of updates) {
          await updateRecommendationOutcome(u.id, u.outcome);
        }
        const settled = entries.map((e) => {
          const u = updates.find((x) => x.id === e.id);
          return u ? { ...e, outcome: u.outcome } : e;
        });

        const now = new Date();
        const built = buildBrief(buildEvidence(shops, pursuits, tasks, declines, snapshots, touches), now);
        const due = dueRevisits(declines, now.toISOString().slice(0, 10));
        if (!cancelled) {
          setRevisitDue(
            due.map((decline) => ({
              decline,
              shopName: shops.find((s) => s.id === decline.shop_id)?.name ?? "Unknown shop",
            })),
          );
        }

        // Record this week's recommendations if they are not logged yet.
        const already = new Set(
          settled.filter((e) => e.cycle_week === built.generatedForWeek).map((e) => e.shop_id),
        );
        const toLog = [...built.queue.map((i) => ({ item: i, slot: "queue" as const })),
          ...(built.exploration ? [{ item: built.exploration, slot: "exploration" as const }] : []),
        ].filter(({ item }) => !already.has(item.shopId));
        if (toLog.length > 0) {
          await insertRecommendationEntries(
            toLog.map(({ item, slot }) => ({
              cycle_week: built.generatedForWeek,
              shop_id: item.shopId,
              pursuit_id: item.pursuitId,
              recommended_step: item.recommendedStep,
              probability: Number(item.probability.toFixed(4)),
              confidence: Number(item.confidence.toFixed(4)),
              ev_per_hour: Number(item.evPerHour.toFixed(3)),
              rationale: item.rationale,
              evidence: {
                evidenceCount: item.evidenceCount,
                lastConfirmedAt: item.lastConfirmedAt,
                timingWindow: item.timingWindow,
                whatWouldChange: item.whatWouldChange,
                cheapestNextObservation: item.cheapestNextObservation,
              },
              proof_point: item.proofPoint,
              proof_point_date: item.proofPointDate,
              slot,
            })),
          );
        }
        if (cancelled) return;
        setBrief(built);
        setLog(settled);
        setLoggedThisWeek(toLog.length);
        setAudited(updates.length);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to build the brief.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Building the engagement brief…
      </div>
    );
  }

  const calibration = calibrationFromLog(log);
  const anyOutcomes = calibration.some((b) => b.count > 0);

  const planFor = (item: BriefItem): PreCallPlan | null =>
    plans.find((p) => p.shop_id === item.shopId) ?? null;

  const handleSavePlan = async (item: BriefItem) => {
    if (!item.pursuitId) return;
    try {
      const saved = await savePreCallPlan({
        pursuit_id: item.pursuitId,
        shop_id: item.shopId,
        ...planFromBriefItem(item),
      });
      setPlans((prev) => [saved, ...prev.filter((p) => p.pursuit_id !== saved.pursuit_id)]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save the pre-call plan.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold flex items-center gap-2">
          <Compass className="h-6 w-6" /> Engagement brief
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Where founder time earns the most this week. Recommendations only: nothing here
          sends, contacts, or changes a record. Opening this page records the week's
          recommendations in the log below.
        </p>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {brief && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Strategy read</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed">{brief.strategyRead}</p>
              <p className="text-xs text-muted-foreground mt-2">
                Cycle week of {brief.generatedForWeek}.{" "}
                {loggedThisWeek > 0
                  ? `${loggedThisWeek} recommendation(s) were written to the log from this view.`
                  : "This week's recommendations are already in the log."}{" "}
                {audited > 0 ? `${audited} past recommendation(s) were audited against outcomes on this load.` : ""}
              </p>
            </CardContent>
          </Card>

          <section className="space-y-3">
            <h2 className="font-heading text-lg font-medium">This week's decision queue</h2>
            <p className="text-sm text-muted-foreground">
              Ranked by expected value per hour of founder time: probability of success,
              times the value of the step, divided by the hours the step costs. Raw
              likelihood alone never ranks.
            </p>
            {brief.queue.map((item, i) => (
              <ItemCard
                key={item.shopId}
                item={item}
                rank={i + 1}
                plan={planFor(item)}
                onSavePlan={handleSavePlan}
              />
            ))}
            {brief.queue.length === 0 && (
              <p className="text-muted-foreground">No eligible shops to rank yet.</p>
            )}
          </section>

          {brief.exploration && (
            <section className="space-y-3">
              <h2 className="font-heading text-lg font-medium">Exploration slot</h2>
              <p className="text-sm text-muted-foreground">
                One slot per cycle is spent on purpose where reducing uncertainty is worth
                more than exploiting a ranking we already trust. This is the shop the brief
                knows least about among the plausible ones.
              </p>
              <ItemCard
                item={brief.exploration}
                plan={planFor(brief.exploration)}
                onSavePlan={handleSavePlan}
              />
            </section>
          )}

          {brief.doNotPursue.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-heading text-lg font-medium">Not in this week's queue</h2>
              <p className="text-sm text-muted-foreground">
                Each shop below is held out of this week's queue for the reason shown
                beside its name: it declined, it already signed (the work there is
                activation, not pursuit), or its expected value per founder hour sits
                below the queue cut at current evidence. Held out is not a permanent
                verdict: new evidence or a changed circumstance can bring a shop back.
              </p>
              <Card>
                <CardContent className="pt-4 space-y-2">
                  {brief.doNotPursue.map((d) => (
                    <p key={d.shopName} className="text-sm">
                      <strong>{d.shopName}</strong>: {d.reason}
                    </p>
                  ))}
                </CardContent>
              </Card>
            </section>
          )}
        </>
      )}

      {revisitDue.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-heading text-lg font-medium">Decline revisits due</h2>
          <p className="text-sm text-muted-foreground">
            Timing declines whose revisit date has arrived. This list is separate from the
            shops held out of this week's queue.
          </p>
          <Card>
            <CardContent className="pt-4 space-y-2">
              {revisitDue.map(({ decline, shopName }) => (
                <p key={decline.id} className="text-sm">
                  <Link to={`/crm/shops/${decline.shop_id}`} className="font-medium hover:underline">
                    {shopName}
                  </Link>
                  : {decline.reason}
                  <span className="text-muted-foreground">
                    {" "}· declined {decline.declined_on} · revisit after {decline.revisit_after}
                  </span>
                </p>
              ))}
            </CardContent>
          </Card>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-heading text-lg font-medium">Calibration: the brief's track record</h2>
        <Card>
          <CardContent className="pt-4 space-y-2">
            {!anyOutcomes && (
              <p className="text-sm text-muted-foreground">
                No completed recommendations yet. Calibration starts with the first
                outcomes: when a recommended step later happens, the log marks it
                succeeded; when a shop declines, it marks it failed. Misses stay visible
                here, never smoothed over.
              </p>
            )}
            {calibration
              .filter((b) => b.count > 0)
              .map((b) => (
                <p key={b.label} className="text-sm">
                  Said {b.label.toLowerCase()} (about {pct(b.saidMidpoint)}): happened{" "}
                  {b.succeeded} of {b.count} times ({pct(b.actualRate ?? 0)}).
                </p>
              ))}
            <p className="text-xs text-muted-foreground">
              {log.length} recommendation(s) in the log across all cycles. Displayed
              confidence is capped when the evidence under a ranking is thin, and it
              decays as evidence ages; correlated signals are grouped so the same fact
              is never counted twice. The math is ordinary classical statistics.
            </p>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
