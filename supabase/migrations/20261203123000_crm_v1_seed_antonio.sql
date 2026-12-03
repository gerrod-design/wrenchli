-- Wrenchli CRM v1 seed (2026-12-03): the first live partner story.
--
-- Antonio / Royal Auto Clinic, from ~/memory/people/antonio.md (updated
-- 2026-09-30) and the record on hand. Facts only: anything not on file is
-- left blank. Fixed UUIDs + ON CONFLICT DO NOTHING keep the seed
-- re-runnable. This migration is applied only at the ship step, together
-- with 20261203120000_crm_v1.sql; it is NOT applied by the build.
--
-- Deliberately blank, because they are not on file:
--   Antonio's last name, his own email/phone, the shop's website
--   (royalautoclinic.com was dead as of 2026-09-25), all capacity fields
--   and capacity_confirmed_at (never confirmed, so it shows as stale),
--   success criteria (none agreed yet; the pursuit sits in Design),
--   outcomes and declines (none have happened).

-- ── Shop: Royal Auto Clinic ──────────────────────────────────────────
INSERT INTO crm.shops (
  id, name, kind, segment, address, city, state, zip, phone, notes
) VALUES (
  'c0000000-0000-4000-8000-000000000001',
  'Royal Auto Clinic',
  'shop',
  'Independent repair shop, east-side Detroit',
  '16500 E Warren Ave',
  'Detroit',
  'MI',
  '48224',
  '(313) 922-4888',
  'Hours on file (web-derived, unverified, 2026-09-25): Mon-Fri 8-5, Sat 9-5. Google 4.2 stars / 157 reviews (web-derived, unverified). royalautoclinic.com was dead as of 2026-09-25; reach the shop by phone. ZIP 48224 is among the most car-dependent in the Detroit dataset (~12,450 of ~14,451 households with a vehicle, 2026-09-27 analysis).'
)
ON CONFLICT (id) DO NOTHING;

-- ── Person: Antonio, owner ───────────────────────────────────────────
INSERT INTO crm.people (
  id, shop_id, full_name, role, notes
) VALUES (
  'c0000000-0000-4000-8000-000000000002',
  'c0000000-0000-4000-8000-000000000001',
  'Antonio',
  'owner',
  'Last name unconfirmed (asked 2026-09-25; no source names him beyond Antonio). Met in person 2026-09-24. Prefers calls, 8am-5pm, via the shop number. Stated motive on file: a desire to help more people in the community (Gerrod''s recollection, 2026-09-27).'
)
ON CONFLICT (id) DO NOTHING;

-- No social profile rows: the 2026-09-25 background pass found no social
-- presence for the shop (Birdeye unclaimed). Nothing is invented to fill
-- the gap.

-- ── Pursuit: the pilot ───────────────────────────────────────────────
INSERT INTO crm.pursuits (
  id, shop_id, kind, title, status, current_step, problem_statement
) VALUES (
  'c0000000-0000-4000-8000-000000000003',
  'c0000000-0000-4000-8000-000000000001',
  'initial',
  'Royal Auto Clinic pilot',
  'open',
  'design',
  'Run the three-act loop with a real shop: the customer''s preliminary assessment reaches the shop before the visit, referrals flow to Royal Auto Clinic, and outcomes are reported back. Pilot runs concierge at first (referrals via Gerrod personally by text). A signed referral agreement carrying the media and SLA clauses comes before any pilot traffic; the draft mutual NDA still has placeholders and needs Michigan counsel review.'
)
ON CONFLICT (id) DO NOTHING;

-- Steps carry artifacts; a step is never claimed on a feeling.
INSERT INTO crm.pursuit_steps (pursuit_id, step, artifact_note, completed_at, recorded_by)
VALUES (
  'c0000000-0000-4000-8000-000000000003',
  'target',
  'Named the real-shop pilot path (2026-09-27): community motive, real reputation, inside the east-side car-dependent audience.',
  '2026-09-27T00:00:00Z',
  'record'
)
ON CONFLICT (pursuit_id, step) DO NOTHING;

INSERT INTO crm.pursuit_steps (pursuit_id, step, artifact_note, completed_at, recorded_by)
VALUES (
  'c0000000-0000-4000-8000-000000000003',
  'engage',
  'In-person meeting at Royal Auto Clinic, 2026-09-24, 4:02-4:13 PM EDT (Limitless lifelog, verified). He read the pre-visit flow as the differentiator and asked Gerrod to call the next day.',
  '2026-09-24T20:13:00Z',
  'record'
)
ON CONFLICT (pursuit_id, step) DO NOTHING;

INSERT INTO crm.touches (shop_id, pursuit_id, person_id, kind, occurred_at, notes, recorded_by)
VALUES (
  'c0000000-0000-4000-8000-000000000001',
  'c0000000-0000-4000-8000-000000000003',
  'c0000000-0000-4000-8000-000000000002',
  'visit',
  '2026-09-24T20:02:00Z',
  'First in-person meeting at the shop. Wrenchli self-assessment pitch; his product read: Wrenchli''s video goes customer-to-shop before the visit, which is the point to sit on.',
  'record'
);

-- The dated next step is deliberately left UNDATED: the follow-up call
-- has been owed since Sept 30, 2026 with no date set, so this pursuit
-- honestly appears on the owed list until a date is set.
INSERT INTO crm.tasks (pursuit_id, shop_id, description, owner_label, due_date, status)
VALUES (
  'c0000000-0000-4000-8000-000000000003',
  'c0000000-0000-4000-8000-000000000001',
  'Follow-up call with Antonio (prefers calls, 8am-5pm). Revisit the concierge pilot signing conversation.',
  'Gerrod',
  NULL,
  'open'
);
