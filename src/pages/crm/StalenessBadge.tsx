import { Badge } from "@/components/ui/badge";
import { stalenessFor } from "@/lib/crm/staleness";
import type { CrmTask, Pursuit } from "@/lib/crm/types";

export function StalenessBadge({
  pursuit,
  tasks,
  lastTouchAt,
}: {
  pursuit: Pursuit;
  tasks: CrmTask[];
  lastTouchAt: string | null;
}) {
  const s = stalenessFor(pursuit, tasks, lastTouchAt);

  if (s.level === "quiet") {
    const d =
      s.daysSinceTouch ??
      Math.max(
        0,
        Math.floor(
          (Date.now() - new Date(pursuit.created_at).getTime()) / 86400000
        )
      );

    return <Badge variant="destructive">{`Quiet ${d}d`}</Badge>;
  }

  if (s.level === "overdue") {
    return (
      <Badge
        variant="secondary"
        className="bg-amber-100 text-amber-900 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-200"
      >
        {`Next step ${s.overdueDays}d overdue`}
      </Badge>
    );
  }

  if (s.daysSinceTouch === null) {
    return <Badge variant="outline">No touches yet</Badge>;
  }

  if (s.daysSinceTouch === 0) {
    return <Badge variant="outline">Touched today</Badge>;
  }

  return (
    <Badge variant="outline">{`Touched ${s.daysSinceTouch}d ago`}</Badge>
  );
}
