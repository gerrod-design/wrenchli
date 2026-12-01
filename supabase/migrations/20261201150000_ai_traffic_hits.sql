-- Weekly AI-traffic pass (2026-12-01): one row per wrenchli.net request
-- whose user-agent identifies a named AI agent, written fire-and-forget by
-- the root Vercel middleware (middleware.ts, recordAiTrafficHit). The table
-- exists so the Monday briefing's agent-traffic line counts real crawler
-- and user-directed AI visits instead of reporting "not yet measured."
--
-- Design: exactly four fields, per the build brief's hard rules.
--   agent  the named agent as identified by its user-agent token
--          (identification, not verification; UAs can be spoofed)
--   class  'crawler' (the company reading on its own schedule) or
--          'user_directed' (a person asked; the assistant came)
--   path   request path only; no query string is ever stored
--   day    UTC date of the hit; no timestamp, nothing finer
-- No IP address, no headers, no personal data of any kind is stored.
--
-- Access: RLS is enabled. The middleware writes with the anon key, so anon
-- gets an INSERT-only policy and nothing else: it cannot read, update, or
-- delete rows. The Monday briefing counts rows via the service role, which
-- bypasses RLS as usual. (Contrast rate_match_log, whose writers are edge
-- functions holding the service role; the middleware deliberately does NOT
-- hold the service-role key, so it writes as anon under this policy.)

create table public.ai_traffic_hits (
  agent text not null check (char_length(agent) between 1 and 64),
  class text not null check (class in ('crawler', 'user_directed')),
  path text not null check (char_length(path) between 1 and 512),
  day date not null
);

alter table public.ai_traffic_hits enable row level security;

create policy "ai_traffic_hits_anon_insert_only"
  on public.ai_traffic_hits
  for insert
  to anon
  with check (true);

grant insert on public.ai_traffic_hits to anon;

create index idx_ai_traffic_hits_day on public.ai_traffic_hits (day);
create index idx_ai_traffic_hits_day_agent on public.ai_traffic_hits (day, agent);
