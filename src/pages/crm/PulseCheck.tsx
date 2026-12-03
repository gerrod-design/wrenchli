import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  fetchAllReviewSnapshots,
  fetchAllTouches,
  fetchDeclines,
  fetchPursuits,
  fetchShops,
  fetchTasks,
} from "@/lib/crm/api";
import { buildBrief, buildEvidence, type EngagementBrief } from "@/lib/crm/prospects";

// The Pulse Check: the Engagement Brief's short ranked summary, pushed
// onto the board so the week's priorities are seen without opening the
// brief. It is a summary surface only; the brief page is what records
// the week's recommendations into the recommendation log.

export default function PulseCheck() {
  const [brief, setBrief] = useState<EngagementBrief | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [shops, pursuits, tasks, declines, snapshots, touches] = await Promise.all([
          fetchShops(),
          fetchPursuits(),
          fetchTasks(),
          fetchDeclines(),
          fetchAllReviewSnapshots(),
          fetchAllTouches(),
        ]);
        if (!cancelled) {
          setBrief(buildBrief(buildEvidence(shops, pursuits, tasks, declines, snapshots, touches), new Date()));
        }
      } catch {
        if (!cancelled) setBrief(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!brief || brief.queue.length === 0) return null;
  const top = brief.queue.slice(0, 3);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Compass className="h-4 w-4" /> Pulse Check: this week's decision queue
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {top.map((item, i) => (
          <p key={item.shopId} className="text-sm">
            {i + 1}. <strong>{item.shopName}</strong>: move to {item.recommendedStep},{" "}
            {Math.round(item.probability * 100)}% likely, EV {item.evPerHour.toFixed(1)} per
            founder hour. {item.timingWindow}
          </p>
        ))}
        {brief.exploration && (
          <p className="text-sm text-muted-foreground">
            Exploration slot: {brief.exploration.shopName} (the plausible shop we know
            least about).
          </p>
        )}
        <p className="text-sm">
          <Link to="/crm/brief" className="text-accent hover:underline">
            Open the engagement brief
          </Link>{" "}
          <span className="text-muted-foreground">
            for rationale, confidence, evidence freshness, and the do-not-pursue list.
            Opening it records this week's recommendations in the log.
          </span>
        </p>
      </CardContent>
    </Card>
  );
}
