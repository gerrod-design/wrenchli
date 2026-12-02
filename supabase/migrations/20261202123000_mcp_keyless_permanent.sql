-- MCP key flow (December 2026): the assessment tool is permanently
-- keyless under a per-source daily cap, replacing the keyless
-- transition window. The call log gains the source hash the cap counts
-- by (SHA-256 of the client IP; the raw IP is never stored), and
-- 'keyless' becomes a caller kind alongside the historical
-- 'keyless_transition' rows.

ALTER TABLE public.mcp_call_log
  ADD COLUMN source_hash TEXT;

ALTER TABLE public.mcp_call_log
  DROP CONSTRAINT mcp_call_log_caller_kind_check;

ALTER TABLE public.mcp_call_log
  ADD CONSTRAINT mcp_call_log_caller_kind_check
  CHECK (caller_kind IN ('keyed', 'keyless', 'keyless_transition'));

CREATE INDEX idx_mcp_call_log_source_time
  ON public.mcp_call_log (source_hash, created_at DESC);
