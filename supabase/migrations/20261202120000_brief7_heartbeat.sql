-- Brief 7 (Heartbeat Package) production wiring, shipped 2026-12-02.
--
-- 1. public.heartbeat_findings: the Finding records produced by the
--    heartbeat checks (processor proof, link sweep). Plain JSON-shaped
--    rows the standing agent briefing reads; deliberately no admin UI
--    in V1 (Gerrod's Decision 3 at build approval). Written only by the
--    heartbeat edge functions (service role).
-- 2. public.processor_proof_rows(text[]): the one aggregate query the
--    daily processor proof runs (PROCESSOR_PROOF_SQL in
--    src/lib/heartbeat/processorProof.ts), exposed as an RPC so the
--    heartbeat-processor-proof edge function can fetch the rows with
--    the service role instead of a direct database connection.
-- The two pg_cron schedules (heartbeat-processor-proof-daily,
-- heartbeat-link-sweep-weekly) are created at ship time, not here:
-- their commands carry the service bearer, which is assembled inside
-- SQL from an existing job's command so the credential is never
-- written into a migration or printed.

create table if not exists public.heartbeat_findings (
  id text not null,
  source text not null,
  severity text not null,
  title text not null,
  detail text not null,
  subject text,
  detected_at timestamptz not null,
  status text not null default 'open',
  recorded_at timestamptz not null default now(),
  primary key (id, detected_at)
);

alter table public.heartbeat_findings enable row level security;
-- No policies on purpose: service role only.

create or replace function public.processor_proof_rows(p_jobnames text[])
returns table (
  jobname text,
  active boolean,
  schedule text,
  last_success_at timestamptz,
  last_run_at timestamptz,
  last_run_status text,
  recent_runs bigint,
  recent_failures bigint,
  consecutive_failures bigint
)
language sql
security definer
set search_path = public, cron
as $$
  SELECT
    j.jobname AS jobname,
    j.active AS active,
    j.schedule AS schedule,
    max(d.end_time) FILTER (WHERE d.status = 'succeeded') AS last_success_at,
    max(d.end_time) AS last_run_at,
    (SELECT d2.status FROM cron.job_run_details d2
       WHERE d2.jobid = j.jobid
       ORDER BY d2.end_time DESC NULLS LAST
       LIMIT 1) AS last_run_status,
    count(*) FILTER (
      WHERE d.start_time > now() - interval '14 days') AS recent_runs,
    count(*) FILTER (
      WHERE d.start_time > now() - interval '14 days'
        AND d.status <> 'succeeded') AS recent_failures,
    (SELECT count(*) FROM (
       SELECT d3.status,
              row_number() OVER (ORDER BY d3.end_time DESC NULLS LAST) AS rn
         FROM cron.job_run_details d3
        WHERE d3.jobid = j.jobid
     ) latest
     WHERE latest.rn <= coalesce(
       (SELECT min(rn) FROM (
          SELECT row_number() OVER (ORDER BY d4.end_time DESC NULLS LAST) AS rn,
                 d4.status AS st
            FROM cron.job_run_details d4
           WHERE d4.jobid = j.jobid) s
        WHERE s.st = 'succeeded'), 1000000)
       AND latest.status <> 'succeeded') AS consecutive_failures
  FROM cron.job j
  LEFT JOIN cron.job_run_details d ON d.jobid = j.jobid
  WHERE j.jobname = ANY(p_jobnames)
  GROUP BY j.jobid, j.jobname, j.active, j.schedule
$$;

revoke all on function public.processor_proof_rows(text[]) from public, anon, authenticated;
grant execute on function public.processor_proof_rows(text[]) to service_role;
