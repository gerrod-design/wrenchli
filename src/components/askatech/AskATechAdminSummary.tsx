import { useEffect, useState } from "react";
import {
  fetchAskATechAdminSummary,
  formatReplyTime,
  type AskATechAdminRow,
} from "@/lib/askATech";

// Ask a Tech pilot feedback (Admin, Brief 9). Per-shop counts
// from the instrumentation events: questions asked, threads,
// first replies with the real average first-reply time shown
// beside the shop's own stated reply window, and the drivers'
// helpfulness answers. This is the evidence surface for the
// pilot question: is a named human in the thread useful?

export default function AskATechAdminSummary() {
  const [rows, setRows] = useState<AskATechAdminRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetchAskATechAdminSummary();
        if (!res.ok) {
          setFailed(true);
          return;
        }
        setRows(res.shops);
      } catch {
        setFailed(true);
      }
    })();
  }, []);

  return (
    <section className="space-y-3" data-testid="askatech-admin-summary">
      <div>
        <h2 className="text-lg font-bold text-foreground">Ask a Tech (pilot feedback)</h2>
        <p className="text-sm text-muted-foreground">
          Per-shop use of Ask a Tech: questions asked, how fast the first answer came back
          next to the window the shop states to drivers, and whether drivers found it helpful.
        </p>
      </div>
      {failed && (
        <p className="text-sm text-muted-foreground">
          Ask a Tech feedback could not be loaded for this sign-in.
        </p>
      )}
      {rows !== null && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No shop has turned Ask a Tech on yet, and no questions have been asked.
        </p>
      )}
      {rows !== null && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground border-b border-border">
                <th className="py-2 pr-3 font-medium">Shop</th>
                <th className="py-2 pr-3 font-medium">On</th>
                <th className="py-2 pr-3 font-medium">Questions</th>
                <th className="py-2 pr-3 font-medium">Threads</th>
                <th className="py-2 pr-3 font-medium">First answer (average)</th>
                <th className="py-2 pr-3 font-medium">Shop states</th>
                <th className="py-2 pr-3 font-medium">Unanswered</th>
                <th className="py-2 pr-3 font-medium">Oldest waiting</th>
                <th className="py-2 pr-3 font-medium">Helpful</th>
                <th className="py-2 font-medium">Email failures</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.shop_id} className="border-b border-border">
                  <td className="py-2 pr-3 font-medium text-foreground">{r.shop_name}</td>
                  <td className="py-2 pr-3">{r.enabled ? "Yes" : "No"}</td>
                  <td className="py-2 pr-3">{r.questions}</td>
                  <td className="py-2 pr-3">{r.threads}</td>
                  <td className="py-2 pr-3">{formatReplyTime(r.avg_first_reply_minutes)}</td>
                  <td className="py-2 pr-3">{r.reply_window_text ?? "No window stated"}</td>
                  <td className="py-2 pr-3">
                    {r.unanswered_count}
                  </td>
                  <td className="py-2 pr-3">
                    {r.oldest_unanswered_age_minutes == null ? "None" : formatReplyTime(r.oldest_unanswered_age_minutes)}
                  </td>
                  <td className="py-2 pr-3">
                    {r.helpful_yes} yes / {r.helpful_no} not really
                  </td>
                  <td className="py-2">
                    {r.notification_dead_letters}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
