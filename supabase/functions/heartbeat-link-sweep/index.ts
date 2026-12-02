// Heartbeat link sweep (Brief 7, Part B) — production runner.
// Trigger: pg_cron job "heartbeat-link-sweep-weekly" + manual invoke.
// Does: fetches every target in the sweep rubric (targets and rubric:
// src/lib/heartbeat/linkSweepConfig.ts, copied to _shared/heartbeat/),
// following redirects, evaluates each result with the build's own
// evaluator, records any findings in heartbeat_findings, and returns
// the full sweep report as JSON. The sweep is read-only and never
// auto-fixes anything.
// Never: modifies a link, a page, or any product data.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { LINK_SWEEP_TARGETS } from "../_shared/heartbeat/linkSweepConfig.ts";
import { evaluateSweepResult } from "../_shared/heartbeat/linkSweep.ts";
import { sortFindingsForBriefing } from "../_shared/heartbeat/findings.ts";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 WrenchliLinkSweep/1.0";

async function fetchTarget(target: (typeof LINK_SWEEP_TARGETS)[number]) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(target.url, {
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" },
    });
    const body = await res.text();
    return {
      status: res.status,
      finalUrl: res.url,
      bodyText: body.slice(0, 500000),
    };
  } catch (err) {
    return {
      status: null,
      finalUrl: null,
      bodyText: "",
      error: String((err as Error)?.message ?? err),
    };
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (_req) => {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const now = new Date();
  const results = [];
  for (const target of LINK_SWEEP_TARGETS) {
    const fetched = await fetchTarget(target);
    const evaluated = evaluateSweepResult(target, fetched, now);
    results.push({
      id: target.id,
      surface: target.surface,
      label: target.label,
      url: target.url,
      outcome: evaluated.outcome,
      status: evaluated.status,
      finalUrl: evaluated.finalUrl,
      finding: evaluated.finding,
    });
  }
  const findings = sortFindingsForBriefing(
    results.map((r) => r.finding).filter((f) => f !== null),
  );
  if (findings.length > 0) {
    const { error: insErr } = await supabase.from("heartbeat_findings").insert(
      findings.map((f) => ({
        id: f.id,
        source: f.source,
        severity: f.severity,
        title: f.title,
        detail: f.detail,
        subject: f.subject ?? null,
        detected_at: f.detectedAt,
        status: f.status,
      })),
    );
    if (insErr) {
      return Response.json({ ok: false, error: insErr.message }, { status: 500 });
    }
  }
  return Response.json({
    ok: true,
    sweptAt: now.toISOString(),
    totals: {
      targets: results.length,
      pass: results.filter((r) => r.outcome === "pass").length,
      fail: results.filter((r) => r.outcome === "fail").length,
      inconclusive: results.filter((r) => r.outcome === "inconclusive").length,
    },
    results,
    findings,
  });
});
