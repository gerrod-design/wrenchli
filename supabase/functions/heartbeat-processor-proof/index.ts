// Heartbeat processor proof (Brief 7, Part A) — production runner.
// Trigger: pg_cron job "heartbeat-processor-proof-daily" + manual invoke.
// Does: fetches cron health rows through the processor_proof_rows RPC,
// evaluates them with the build's own evaluator
// (src/lib/heartbeat/processorProof.ts, copied to _shared/heartbeat/),
// and records any findings in heartbeat_findings, the records the
// standing briefing reads. Returns the full evaluation as JSON.
// Never: modifies a job, restarts anything, or takes corrective action.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  evaluateProcessorProof,
  WATCHED_JOBS,
} from "../_shared/heartbeat/processorProof.ts";
import { sortFindingsForBriefing } from "../_shared/heartbeat/findings.ts";

Deno.serve(async (_req) => {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const jobnames = WATCHED_JOBS.map((j) => j.jobname);
  const { data, error } = await supabase.rpc("processor_proof_rows", {
    p_jobnames: jobnames,
  });
  if (error) {
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }
  const result = evaluateProcessorProof(data ?? [], new Date());
  const findings = sortFindingsForBriefing(result.findings);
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
    findings,
    healthy: result.healthy,
    absentOptional: result.absentOptional,
  });
});
