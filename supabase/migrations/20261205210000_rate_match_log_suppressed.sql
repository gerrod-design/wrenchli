-- Brief 8 (price verdict gate enforcement): count suppressions.
--
-- Adds a `suppressed` flag to public.rate_match_log so every matcher
-- outcome where an entry matched but its figures were held by the
-- verdict gate (verdict not SOUND) is a counted fact per pipeline,
-- alongside the existing matched/missed outcomes. Written only by edge
-- functions using the service role through _shared/rate-match-log.ts,
-- which sends the field only when true, so inserts keep working before
-- this migration is applied; the column is fully populated once it is.
-- Ship order: apply this migration before or with the edge-function
-- deploy that carries Brief 8.

alter table public.rate_match_log
  add column suppressed boolean not null default false;

create index idx_rate_match_log_suppressed
  on public.rate_match_log (pipeline, created_at)
  where suppressed;
