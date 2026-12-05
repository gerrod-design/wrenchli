-- Wrenchli CRM: Pulse valuation scorecard.
-- Owner-only valuation goals, proof points, and strategic partners supporting
-- the adopted valuation plan. Valuation goals are goal-planning records only;
-- the basis CHECK prevents 409A/FMV records from entering this module.
-- Every table is protected by owner-only row level security.

CREATE TABLE IF NOT EXISTS crm.valuation_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('current', 'target', 'accelerated', 'stretch', 'exit_reference')),
  basis text NOT NULL DEFAULT 'goal_planning' CHECK (basis = 'goal_planning'),
  label text NOT NULL,
  target_value numeric(15,2) CHECK (target_value IS NULL OR target_value >= 0),
  target_date date,
  as_of date,
  note text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE crm.valuation_goals ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS crm.proof_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  goal_id uuid REFERENCES crm.valuation_goals (id) ON DELETE SET NULL,
  label text NOT NULL,
  detail text,
  measure_label text,
  target_count numeric(12,2),
  actual_count numeric(12,2),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'at_risk', 'met', 'missed')),
  evidence text,
  achieved_on date,
  status_updated_at timestamptz NOT NULL DEFAULT now(),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE crm.proof_points ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS crm.strategic_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('data', 'capacity_workflow', 'distribution', 'financing_warranty', 'dealer_access', 'shop_anchor', 'credibility_capital')),
  criticality text NOT NULL DEFAULT 'standard' CHECK (criticality IN ('mission_critical', 'strategic', 'core', 'standard')),
  goal_id uuid REFERENCES crm.valuation_goals (id) ON DELETE SET NULL,
  proof_point_id uuid REFERENCES crm.proof_points (id) ON DELETE SET NULL,
  owner_label text,
  next_step text,
  target_date date,
  status text NOT NULL DEFAULT 'prospect' CHECK (status IN ('prospect', 'in_talks', 'committed', 'signed', 'paused', 'dropped')),
  placeholder boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE crm.strategic_partners ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS crm_strategic_partners_name_category_key
  ON crm.strategic_partners (name, category);

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_valuation_goals_owner_select ON crm.valuation_goals;
  CREATE POLICY crm_valuation_goals_owner_select
    ON crm.valuation_goals
    FOR SELECT
    TO authenticated
    USING (crm.is_owner());

  DROP POLICY IF EXISTS crm_valuation_goals_owner_insert ON crm.valuation_goals;
  CREATE POLICY crm_valuation_goals_owner_insert
    ON crm.valuation_goals
    FOR INSERT
    TO authenticated
    WITH CHECK (crm.is_owner());

  DROP POLICY IF EXISTS crm_valuation_goals_owner_update ON crm.valuation_goals;
  CREATE POLICY crm_valuation_goals_owner_update
    ON crm.valuation_goals
    FOR UPDATE
    TO authenticated
    USING (crm.is_owner())
    WITH CHECK (crm.is_owner());

  DROP POLICY IF EXISTS crm_valuation_goals_owner_delete ON crm.valuation_goals;
  CREATE POLICY crm_valuation_goals_owner_delete
    ON crm.valuation_goals
    FOR DELETE
    TO authenticated
    USING (crm.is_owner());
END;
$$;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_proof_points_owner_select ON crm.proof_points;
  CREATE POLICY crm_proof_points_owner_select
    ON crm.proof_points
    FOR SELECT
    TO authenticated
    USING (crm.is_owner());

  DROP POLICY IF EXISTS crm_proof_points_owner_insert ON crm.proof_points;
  CREATE POLICY crm_proof_points_owner_insert
    ON crm.proof_points
    FOR INSERT
    TO authenticated
    WITH CHECK (crm.is_owner());

  DROP POLICY IF EXISTS crm_proof_points_owner_update ON crm.proof_points;
  CREATE POLICY crm_proof_points_owner_update
    ON crm.proof_points
    FOR UPDATE
    TO authenticated
    USING (crm.is_owner())
    WITH CHECK (crm.is_owner());

  DROP POLICY IF EXISTS crm_proof_points_owner_delete ON crm.proof_points;
  CREATE POLICY crm_proof_points_owner_delete
    ON crm.proof_points
    FOR DELETE
    TO authenticated
    USING (crm.is_owner());
END;
$$;

DO $$
BEGIN
  DROP POLICY IF EXISTS crm_strategic_partners_owner_select ON crm.strategic_partners;
  CREATE POLICY crm_strategic_partners_owner_select
    ON crm.strategic_partners
    FOR SELECT
    TO authenticated
    USING (crm.is_owner());

  DROP POLICY IF EXISTS crm_strategic_partners_owner_insert ON crm.strategic_partners;
  CREATE POLICY crm_strategic_partners_owner_insert
    ON crm.strategic_partners
    FOR INSERT
    TO authenticated
    WITH CHECK (crm.is_owner());

  DROP POLICY IF EXISTS crm_strategic_partners_owner_update ON crm.strategic_partners;
  CREATE POLICY crm_strategic_partners_owner_update
    ON crm.strategic_partners
    FOR UPDATE
    TO authenticated
    USING (crm.is_owner())
    WITH CHECK (crm.is_owner());

  DROP POLICY IF EXISTS crm_strategic_partners_owner_delete ON crm.strategic_partners;
  CREATE POLICY crm_strategic_partners_owner_delete
    ON crm.strategic_partners
    FOR DELETE
    TO authenticated
    USING (crm.is_owner());
END;
$$;

DROP TRIGGER IF EXISTS trg_valuation_goals_updated ON crm.valuation_goals;
CREATE TRIGGER trg_valuation_goals_updated
  BEFORE UPDATE ON crm.valuation_goals
  FOR EACH ROW
  EXECUTE FUNCTION crm.set_updated_at();

DROP TRIGGER IF EXISTS trg_proof_points_updated ON crm.proof_points;
CREATE TRIGGER trg_proof_points_updated
  BEFORE UPDATE ON crm.proof_points
  FOR EACH ROW
  EXECUTE FUNCTION crm.set_updated_at();

DROP TRIGGER IF EXISTS trg_strategic_partners_updated ON crm.strategic_partners;
CREATE TRIGGER trg_strategic_partners_updated
  BEFORE UPDATE ON crm.strategic_partners
  FOR EACH ROW
  EXECUTE FUNCTION crm.set_updated_at();

INSERT INTO crm.valuation_goals
  (slug, kind, label, target_value, target_date, as_of, note, sort_order)
VALUES
  (
    'current-defensible',
    'current',
    'Current defensible value',
    250000,
    NULL,
    DATE '2026-12-03',
    'About $0.02 per share on 13.5M issued shares (range $0.01 to $0.04); central total equity estimate decided Dec 3, 2026. Goal-planning basis only.',
    1
  ),
  (
    'target-10m-2027',
    'target',
    '$10M pre-money',
    10000000,
    DATE '2027-12-31',
    NULL,
    'The adopted Dec 31, 2027 goal.',
    2
  ),
  (
    'accelerated-15m-2028',
    'accelerated',
    '$15M pre-money (accelerated)',
    15000000,
    DATE '2028-06-30',
    NULL,
    'Accelerated case, Jun 30, 2028.',
    3
  ),
  (
    'stretch-40m-2029',
    'stretch',
    '$40M pre-money (stretch)',
    40000000,
    DATE '2029-12-31',
    NULL,
    'Stretch case, Dec 31, 2029.',
    4
  ),
  (
    'exit-reference-80m',
    'exit_reference',
    '$80M strategic-exit reference',
    80000000,
    NULL,
    NULL,
    'Strategic-exit reference only. Not a forecast and not a goal.',
    5
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO crm.proof_points
  (slug, goal_id, label, measure_label, target_count, due_date, sort_order)
SELECT
  v.slug,
  (SELECT id FROM crm.valuation_goals WHERE slug = 'target-10m-2027'),
  v.label,
  v.measure_label,
  v.target_count,
  v.due_date,
  v.sort_order
FROM (
  VALUES
    ('baseline-2026', 'Scorecard live with baseline recorded', 'Scorecard live', 1, DATE '2026-12-31', 1),
    ('five-pilot-shops', 'Five pilot shops signed', 'Pilot shops signed', 5, DATE '2027-01-31', 2),
    ('ten-shops', 'Ten shops signed', 'Shops signed', 10, DATE '2027-03-31', 3),
    ('fifty-repairs', 'Fifty completed repairs', 'Completed repairs', 50, DATE '2027-03-31', 4),
    ('outcome-graph-v1', 'Outcome graph v1 live', 'Outcome graph live', 1, DATE '2027-03-31', 5),
    ('first-accuracy-report', 'First price accuracy report published', 'Accuracy report published', 1, DATE '2027-03-31', 6),
    ('twentyfive-shops', 'Twenty-five shops signed', 'Shops signed', 25, DATE '2027-06-30', 7),
    ('onefifty-repairs', '150 completed repairs', 'Completed repairs', 150, DATE '2027-06-30', 8),
    ('first-capacity-integration', 'One live capacity integration', 'Live capacity integrations', 1, DATE '2027-06-30', 9),
    ('forty-shops', 'Forty shops signed', 'Shops signed', 40, DATE '2027-09-30', 10),
    ('threehundred-repairs', '300 completed repairs', 'Completed repairs', 300, DATE '2027-09-30', 11),
    ('first-strategic-partner', 'One strategic partner signed', 'Strategic partners signed', 1, DATE '2027-09-30', 12),
    ('fifty-shops', 'Fifty shops signed', 'Shops signed', 50, DATE '2027-12-31', 13),
    ('fivehundred-repairs', '500 completed repairs', 'Completed repairs', 500, DATE '2027-12-31', 14),
    ('outcome-completeness-70', 'At least 70% of outcome records complete', 'Outcome records complete (%)', 70, DATE '2027-12-31', 15),
    ('first-fee-revenue', 'First fee revenue collected', 'Fee revenue collected', 1, DATE '2027-12-31', 16)
) AS v (slug, label, measure_label, target_count, due_date, sort_order)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status, owner_label, next_step)
VALUES
  ('MarketCheck', 'data', 'mission_critical', false, 'signed', 'Gerrod', 'Keep the listing feed live; watch for vendor notices.')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('Second live-data partner (to identify)', 'data', 'mission_critical', true, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('Tekmetric', 'capacity_workflow', 'strategic', false, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('RepairPal', 'capacity_workflow', 'strategic', false, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('AutoOps', 'capacity_workflow', 'core', false, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('MCP Registry', 'distribution', 'strategic', false, 'in_talks')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('LLM platforms', 'distribution', 'strategic', false, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('COVESA-type consortium', 'distribution', 'core', true, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('Position B financing and warranty bench', 'financing_warranty', 'strategic', true, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('Dealer group design partner (to identify)', 'dealer_access', 'strategic', true, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status, owner_label, next_step, proof_point_id, goal_id)
VALUES
  (
    'Steve''s European Automotive',
    'shop_anchor',
    'mission_critical',
    false,
    'in_talks',
    'Gerrod',
    'Design partner: reply and one-pager held for Gerrod''s markup.',
    (SELECT id FROM crm.proof_points WHERE slug = 'five-pilot-shops'),
    (SELECT id FROM crm.valuation_goals WHERE slug = 'target-10m-2027')
  )
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status, proof_point_id, goal_id)
VALUES
  (
    'Royal Auto Clinic',
    'shop_anchor',
    'strategic',
    false,
    'prospect',
    (SELECT id FROM crm.proof_points WHERE slug = 'five-pilot-shops'),
    (SELECT id FROM crm.valuation_goals WHERE slug = 'target-10m-2027')
  )
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('TechTown', 'credibility_capital', 'core', false, 'in_talks')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('CES connections', 'credibility_capital', 'core', true, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

INSERT INTO crm.strategic_partners
  (name, category, criticality, placeholder, status)
VALUES
  ('Future seed investors', 'credibility_capital', 'strategic', true, 'prospect')
ON CONFLICT (name, category) DO NOTHING;

-- Seed corrections ship as new migrations, never by editing this one.
-- The resource rule and the 409A separation are stated on the module surface.
-- The basis CHECK keeps any 409A/FMV record out of crm.valuation_goals by construction.

REVOKE ALL ON crm.valuation_goals FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON crm.valuation_goals TO authenticated;
REVOKE ALL ON crm.proof_points FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON crm.proof_points TO authenticated;
REVOKE ALL ON crm.strategic_partners FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON crm.strategic_partners TO authenticated;
