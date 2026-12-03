-- Wrenchli CRM v1 (2026-12-03): the light partner record.
--
-- Placement decision (Gerrod, Dec 3, 2026): the record is built first in
-- Supabase (design-brief option C), inside this project, in its OWN schema
-- (`crm`) with clearly named tables, so the module stays carvable at
-- diligence and never tangles into the consumer product tables in `public`.
--
-- Access: authenticated-only. There are no public routes and no anon grants.
-- Every table has Row Level Security enabled. A signed-in user sees nothing
-- until a row in crm.access names them (approved users only; Gerrod first).
-- Operators read and write; viewers read only. Muse operates the record;
-- stage changes are Gerrod-approved operationally (the record keeps the
-- artifact for every step change, see crm.pursuit_steps).
--
-- v1 scope (light record only): shops with capacity + confirmed-at stamp,
-- people with roles, linked social profiles as fields + dated snapshots
-- (no embeds), pursuits across the nine lifecycle steps with artifacts,
-- dated next steps as tasks, success criteria that carry forward to the
-- post-signature scorecard, outcomes with the founding fee terms, and
-- declines with reasons feeding the objection log. Insight dashboards and
-- the intelligence layer are OUT of v1; the schema leaves room for signals
-- and belief states later (no such tables are created here).

-- ── Schema ───────────────────────────────────────────────────────────
CREATE SCHEMA IF NOT EXISTS crm;

REVOKE ALL ON SCHEMA crm FROM public;
REVOKE ALL ON SCHEMA crm FROM anon;
GRANT USAGE ON SCHEMA crm TO authenticated;

-- ── Types ────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE crm.lifecycle_step AS ENUM (
    'target','engage','qualify','design','sign','activate','prove','expand','renew'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Access list (approved users) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm.access (
  user_id    uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'operator' CHECK (role IN ('operator','viewer')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Access helpers. SECURITY DEFINER so policies can consult crm.access
-- without recursion through its own RLS.
CREATE OR REPLACE FUNCTION crm.has_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'crm'
AS $$ SELECT EXISTS (SELECT 1 FROM crm.access WHERE user_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION crm.can_write()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'crm'
AS $$ SELECT EXISTS (SELECT 1 FROM crm.access WHERE user_id = auth.uid() AND role = 'operator') $$;

-- ── updated_at maintenance ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION crm.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'crm'
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ── Shops ────────────────────────────────────────────────────────────
-- Capacity is stamped with capacity_confirmed_at; a NULL stamp means the
-- capacity picture has never been confirmed and must be shown as stale,
-- never as available.
CREATE TABLE IF NOT EXISTS crm.shops (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL,
  kind                  text NOT NULL DEFAULT 'shop'
                          CHECK (kind IN ('shop','dealer','fleet','insurer','other')),
  segment               text,
  address               text,
  city                  text,
  state                 text,
  zip                   text,
  phone                 text,
  email                 text,
  website               text,
  capacity_bays         integer CHECK (capacity_bays IS NULL OR capacity_bays >= 0),
  capacity_techs        integer CHECK (capacity_techs IS NULL OR capacity_techs >= 0),
  capacity_weekly_ceiling integer CHECK (capacity_weekly_ceiling IS NULL OR capacity_weekly_ceiling >= 0),
  capacity_notes        text,
  capacity_confirmed_at timestamptz,
  notes                 text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- ── People ───────────────────────────────────────────────────────────
-- The three roles that matter (owner who signs, day-to-day champion, the
-- person who can slow things down) plus day_to_day and other.
CREATE TABLE IF NOT EXISTS crm.people (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id    uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  full_name  text NOT NULL,
  role       text NOT NULL DEFAULT 'other'
               CHECK (role IN ('owner','champion','day_to_day','blocker','other')),
  title      text,
  email      text,
  phone      text,
  notes      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ── Linked social profiles (fields + dated snapshots, no embeds) ────
CREATE TABLE IF NOT EXISTS crm.person_profiles (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id            uuid NOT NULL REFERENCES crm.people (id) ON DELETE CASCADE,
  platform             text NOT NULL CHECK (platform IN ('linkedin','facebook','instagram','x','other')),
  handle               text,
  url                  text,
  snapshot             jsonb,
  snapshot_captured_at date,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm.shop_profiles (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id              uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  platform             text NOT NULL CHECK (platform IN ('linkedin','facebook','instagram','x','website','other')),
  handle               text,
  url                  text,
  snapshot             jsonb,
  snapshot_captured_at date,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- ── Pursuits and their steps ─────────────────────────────────────────
-- One pursuit per initiative. An expansion or renewal is its own pursuit
-- attached to the same shop (parent_pursuit_id), so one account holds one
-- continuous history with many growth initiatives inside it.
CREATE TABLE IF NOT EXISTS crm.pursuits (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id           uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  parent_pursuit_id uuid REFERENCES crm.pursuits (id) ON DELETE SET NULL,
  kind              text NOT NULL DEFAULT 'initial'
                      CHECK (kind IN ('initial','expansion','renewal')),
  title             text NOT NULL,
  status            text NOT NULL DEFAULT 'open'
                      CHECK (status IN ('open','won','lost','deferred','closed')),
  current_step      crm.lifecycle_step NOT NULL DEFAULT 'target',
  problem_statement text,
  decision_path     text,
  signed_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- A step is never claimed on a feeling: each completed step carries its
-- artifact (a note describing the real thing saved, and/or a link to it).
CREATE TABLE IF NOT EXISTS crm.pursuit_steps (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pursuit_id    uuid NOT NULL REFERENCES crm.pursuits (id) ON DELETE CASCADE,
  step          crm.lifecycle_step NOT NULL,
  artifact_note text,
  artifact_url  text,
  completed_at  timestamptz NOT NULL DEFAULT now(),
  recorded_by   text,
  UNIQUE (pursuit_id, step)
);

-- ── Dated next steps (tasks) ─────────────────────────────────────────
-- A next step becomes a task with an owner and a due date. The owed list
-- is every open pursuit with no open, dated task.
CREATE TABLE IF NOT EXISTS crm.tasks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pursuit_id  uuid REFERENCES crm.pursuits (id) ON DELETE CASCADE,
  shop_id     uuid REFERENCES crm.shops (id) ON DELETE CASCADE,
  description text NOT NULL,
  owner_label text,
  due_date    date,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dropped')),
  completed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ── Success criteria (carry forward to the scorecard) ───────────────
-- Written and agreed in the design step, BEFORE signature. The same rows
-- are scored in the prove step: result + scored_at are filled in later on
-- the same record. No second, softer set of measures is invented after
-- the pilot starts.
CREATE TABLE IF NOT EXISTS crm.success_criteria (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pursuit_id  uuid NOT NULL REFERENCES crm.pursuits (id) ON DELETE CASCADE,
  measure     text NOT NULL,
  target      text,
  review_point text,
  result      text,
  scored_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ── Touches (engagement log, incl. introduction paths) ───────────────
CREATE TABLE IF NOT EXISTS crm.touches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id     uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  pursuit_id  uuid REFERENCES crm.pursuits (id) ON DELETE SET NULL,
  person_id   uuid REFERENCES crm.people (id) ON DELETE SET NULL,
  kind        text NOT NULL DEFAULT 'other'
                CHECK (kind IN ('call','email','visit','intro','message','other')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  notes       text,
  recorded_by text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ── Outcomes and the founding fee terms ──────────────────────────────
-- A completion counts only when the owner confirms it. Founding terms:
-- the first five owner-confirmed completed repairs are free; after that
-- $50 per owner-confirmed completion, capped at $299 per month per shop.
-- No fee is ever charged on an unconfirmed completion (enforced by the
-- fee view below, which only reads owner_confirmed completions).
CREATE TABLE IF NOT EXISTS crm.outcomes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id        uuid NOT NULL REFERENCES crm.shops (id) ON DELETE CASCADE,
  pursuit_id     uuid REFERENCES crm.pursuits (id) ON DELETE SET NULL,
  referral_ref   text,
  status         text NOT NULL DEFAULT 'sent'
                   CHECK (status IN ('sent','accepted','completed','not_completed')),
  reason         text,
  sent_at        timestamptz,
  completed_at   timestamptz,
  owner_confirmed boolean NOT NULL DEFAULT false,
  confirmed_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Monthly fee state per shop, derived from confirmed completions in
-- chronological order: lifetime positions 1-5 are free, later ones bill
-- $50 each inside their month, capped at $299 for that month.
CREATE OR REPLACE VIEW crm.fee_state_monthly
WITH (security_invoker = true) AS
WITH confirmed AS (
  SELECT
    o.shop_id,
    o.id,
    o.confirmed_at,
    date_trunc('month', o.confirmed_at)::date AS fee_month,
    row_number() OVER (PARTITION BY o.shop_id ORDER BY o.confirmed_at, o.id) AS lifetime_seq
  FROM crm.outcomes o
  WHERE o.status = 'completed' AND o.owner_confirmed AND o.confirmed_at IS NOT NULL
)
SELECT
  shop_id,
  fee_month,
  count(*)::integer AS confirmed_completions,
  count(*) FILTER (WHERE lifetime_seq <= 5)::integer AS free_completions,
  count(*) FILTER (WHERE lifetime_seq > 5)::integer AS paid_completions,
  least(299.00, 50.00 * count(*) FILTER (WHERE lifetime_seq > 5))::numeric(10,2) AS fee_owed,
  (299.00 - least(299.00, 50.00 * count(*) FILTER (WHERE lifetime_seq > 5)))::numeric(10,2) AS distance_to_cap
FROM confirmed
GROUP BY shop_id, fee_month;

-- Lifetime free completions remaining per shop (for the shop record page).
CREATE OR REPLACE VIEW crm.shop_fee_summary
WITH (security_invoker = true) AS
SELECT
  s.id AS shop_id,
  COALESCE(c.total_confirmed, 0)::integer AS total_confirmed_completions,
  GREATEST(0, 5 - COALESCE(c.total_confirmed, 0))::integer AS free_completions_remaining,
  GREATEST(0, COALESCE(c.total_confirmed, 0) - 5)::integer AS lifetime_paid_completions
FROM crm.shops s
LEFT JOIN (
  SELECT shop_id, count(*) AS total_confirmed
  FROM crm.outcomes
  WHERE status = 'completed' AND owner_confirmed
  GROUP BY shop_id
) c ON c.shop_id = s.id;

-- ── Declines (feed the objection log) ────────────────────────────────
CREATE TABLE IF NOT EXISTS crm.declines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id     uuid REFERENCES crm.shops (id) ON DELETE SET NULL,
  pursuit_id  uuid REFERENCES crm.pursuits (id) ON DELETE SET NULL,
  category    text,
  reason      text NOT NULL,
  declined_on date NOT NULL DEFAULT CURRENT_DATE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- The objection log: decline reasons grouped so a repeated reason is
-- visible as a market signal, not five separate decisions.
CREATE OR REPLACE VIEW crm.objection_log
WITH (security_invoker = true) AS
SELECT
  COALESCE(category, 'uncategorized') AS category,
  reason,
  count(*)::integer AS times_raised,
  max(declined_on) AS last_raised_on
FROM crm.declines
GROUP BY COALESCE(category, 'uncategorized'), reason;

-- ── Indexes ──────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_crm_people_shop ON crm.people (shop_id);
CREATE INDEX IF NOT EXISTS idx_crm_person_profiles_person ON crm.person_profiles (person_id);
CREATE INDEX IF NOT EXISTS idx_crm_shop_profiles_shop ON crm.shop_profiles (shop_id);
CREATE INDEX IF NOT EXISTS idx_crm_pursuits_shop ON crm.pursuits (shop_id);
CREATE INDEX IF NOT EXISTS idx_crm_pursuits_step ON crm.pursuits (current_step);
CREATE INDEX IF NOT EXISTS idx_crm_steps_pursuit ON crm.pursuit_steps (pursuit_id);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_pursuit ON crm.tasks (pursuit_id);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_open_due ON crm.tasks (due_date) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_crm_criteria_pursuit ON crm.success_criteria (pursuit_id);
CREATE INDEX IF NOT EXISTS idx_crm_touches_shop ON crm.touches (shop_id);
CREATE INDEX IF NOT EXISTS idx_crm_outcomes_shop ON crm.outcomes (shop_id);
CREATE INDEX IF NOT EXISTS idx_crm_outcomes_confirmed ON crm.outcomes (shop_id, confirmed_at)
  WHERE status = 'completed' AND owner_confirmed;

-- ── updated_at triggers ──────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shops','people','person_profiles','shop_profiles','pursuits','tasks','success_criteria','outcomes'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_crm_%s_updated ON crm.%s', t, t);
    EXECUTE format('CREATE TRIGGER trg_crm_%s_updated BEFORE UPDATE ON crm.%s FOR EACH ROW EXECUTE FUNCTION crm.set_updated_at()', t, t);
  END LOOP;
END $$;

-- ── Row Level Security: on, for every table ──────────────────────────
ALTER TABLE crm.access ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.people ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.person_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.shop_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.pursuits ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.pursuit_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.success_criteria ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.touches ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.declines ENABLE ROW LEVEL SECURITY;

-- crm.access: a user can read only their own access row (so the client can
-- verify "am I approved, and as what"). Writes to the access list are made
-- with the service role / SQL editor only, never from the client.
DROP POLICY IF EXISTS crm_access_read_own ON crm.access;
CREATE POLICY crm_access_read_own ON crm.access
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Data tables: any approved user (access row exists) may read; only
-- operators may write. No policies exist for anon, and no grants are made
-- to anon, so unauthenticated access is denied twice over.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shops','people','person_profiles','shop_profiles','pursuits','pursuit_steps','tasks','success_criteria','touches','outcomes','declines'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS crm_read_approved ON crm.%I', t);
    EXECUTE format('CREATE POLICY crm_read_approved ON crm.%I FOR SELECT TO authenticated USING (crm.has_access())', t);
    EXECUTE format('DROP POLICY IF EXISTS crm_write_operator ON crm.%I', t);
    EXECUTE format('CREATE POLICY crm_write_operator ON crm.%I FOR INSERT TO authenticated WITH CHECK (crm.can_write())', t);
    EXECUTE format('DROP POLICY IF EXISTS crm_update_operator ON crm.%I', t);
    EXECUTE format('CREATE POLICY crm_update_operator ON crm.%I FOR UPDATE TO authenticated USING (crm.can_write()) WITH CHECK (crm.can_write())', t);
    EXECUTE format('DROP POLICY IF EXISTS crm_delete_operator ON crm.%I', t);
    EXECUTE format('CREATE POLICY crm_delete_operator ON crm.%I FOR DELETE TO authenticated USING (crm.can_write())', t);
  END LOOP;
END $$;

-- ── Grants (RLS still gates every row) ───────────────────────────────
REVOKE ALL ON ALL TABLES IN SCHEMA crm FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA crm TO authenticated;
-- Views read through to the base tables with security_invoker, so the
-- caller's own RLS applies; grant select on them to authenticated.
GRANT SELECT ON crm.fee_state_monthly, crm.shop_fee_summary, crm.objection_log TO authenticated;

-- First approved user (run once, after Gerrod's Supabase Auth account
-- exists; ship step, NOT part of this migration's seed):
--   INSERT INTO crm.access (user_id, role)
--   SELECT id, 'operator' FROM auth.users WHERE email = '<gerrod account email>';
