/**
 * Worker for brief6NotificationsMigration.test.ts.
 *
 * Boots PGlite (real PostgreSQL), replays the platform stubs, the
 * Referral Phase 1 migration, the Mobility Brief 3 transport
 * migration, and the Brief 6 notifications migration
 * (20261128130000_brief6_notifications.sql), then runs the
 * notification outbox / pause-rule scenarios and prints a JSON
 * array of results: [{ id, name, pass, detail }]. Runs as a plain
 * Node child process because the repo's Vitest setup targets
 * jsdom, while PGlite needs a Node fs.
 *
 * The stubs' service_providers carries only id + name; Brief 1's
 * offers_pickup_delivery attribute and the real shop_accounts
 * table (migration 20260404123146) plus auth.users.email are
 * added directly below to simulate the shipped state Brief 6
 * builds on.
 *
 * Ship-fix regression (Dec 2, 2026): production already had a
 * Garage-feature table named public.notification_preferences
 * (id, user_id, email_recalls, ...) before Brief 6 existed, so
 * Brief 6's CREATE TABLE IF NOT EXISTS of the same name was a
 * no-op there and its owner enqueues failed. The legacy table is
 * created below (in this worker's own setup, not the shared
 * stubs) so the collision exists here too, and the ship-fix
 * migration (20261202160000) is replayed after Brief 6's, which
 * is what makes the owner scenarios pass again.
 */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const OWNER = "11111111-1111-1111-1111-111111111111";
const SHOP_USER = "33333333-3333-3333-3333-333333333333";
const SHOP_A = "aaaaaaaa-0000-0000-0000-00000000000a";
const SHOP_B = "bbbbbbbb-0000-0000-0000-00000000000b";
const SHOP_NONE = "dddddddd-0000-0000-0000-00000000000d"; // no shop_accounts, no user

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: Boolean(pass), detail: String(detail) });
}

const db = new PGlite();
try {
  await db.exec(
    readFileSync(new URL("./referral-migration-stubs.sql", import.meta.url), "utf8"),
  );
  await db.exec(`
    alter table public.service_providers
      add column offers_pickup_delivery boolean not null default false;
    alter table auth.users add column email text;
    create table public.shop_accounts (
      id uuid not null default gen_random_uuid() primary key,
      user_id uuid not null references auth.users(id) on delete cascade,
      shop_id uuid not null references public.service_providers(id) on delete cascade,
      owner_name text,
      contact_email text,
      contact_phone text,
      is_verified boolean default false,
      verified_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (user_id, shop_id)
    );
    create table public.notification_preferences (
      id uuid not null default gen_random_uuid() primary key,
      user_id uuid,
      email_recalls boolean not null default true,
      inapp_recalls boolean not null default true,
      email_maintenance boolean not null default true,
      inapp_maintenance boolean not null default true,
      email_market_value boolean not null default true,
      inapp_market_value boolean not null default true,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
  `);
  await db.exec(
    readFileSync(
      new URL("../../supabase/migrations/20261109120000_referral_phase1.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      new URL("../../supabase/migrations/20261113140000_mobility_brief3_transport.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      new URL("../../supabase/migrations/20261128130000_brief6_notifications.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      new URL("../../supabase/migrations/20261202160000_brief6_preferences_table_fix.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec(`
    insert into auth.users (id, email) values ('${OWNER}', null), ('${SHOP_USER}', 'shopuser@example.com');
    insert into public.service_providers (id, name, offers_pickup_delivery) values
      ('${SHOP_A}', 'Shop A', true),
      ('${SHOP_B}', 'Shop B', true),
      ('${SHOP_NONE}', 'No Account Shop', false);
    insert into public.shop_accounts (user_id, shop_id, owner_name, contact_email, is_verified)
    values ('${SHOP_USER}', '${SHOP_A}', 'Sam Shop', 'shop@example.com', true);
  `);
} catch (error) {
  console.error(`migration replay failed: ${error.message}`);
  process.exit(1);
}

async function newPackage(token) {
  const r = await db.query(
    `insert into public.referral_packages
       (token, user_id, diagnosis_title, customer_name, customer_email, vehicle_year, vehicle_make)
     values ($1, $2, 'Brake wear', 'Pat Owner', 'owner@example.com', '2019', 'Ford')
     returning id`,
    [token, OWNER],
  );
  return r.rows[0].id;
}

async function newHop(packageId, { shop = SHOP_A, chain = null, order = 1 } = {}) {
  const shopChain = chain ?? JSON.stringify([shop]);
  const r = await db.query(
    `insert into public.shop_referrals
       (package_id, shop_id, owner_user_id, chain_id, shop_chain, preference_order, status)
     values ($1, $2, $3, gen_random_uuid(), $4::jsonb, $5, 'sent') returning id`,
    [packageId, shop, OWNER, shopChain, order],
  );
  return r.rows[0].id;
}

async function hop(id) {
  const r = await db.query(`select * from public.shop_referrals where id = $1`, [id]);
  return r.rows[0];
}

async function outboxFor(referralId, eventType) {
  const r = await db.query(
    `select * from public.notification_outbox where referral_id = $1 and event_type = $2 order by created_at, dedupe_key`,
    [referralId, eventType],
  );
  return r.rows;
}

async function processor() {
  await db.query(`select public.process_referral_escalations()`);
}

function nearTime(actualIso, expectedDate, toleranceMs = 5000) {
  return Math.abs(new Date(actualIso).getTime() - expectedDate.getTime()) < toleranceMs;
}

// Shared fixtures for S1-S3: one hop driven through its lifecycle.
const pkgMain = await newPackage("tok123");
const hopMain = await newHop(pkgMain, { shop: SHOP_A, chain: JSON.stringify([SHOP_A, SHOP_B]) });

// S1: insert hop (status 'sent') -> exactly 1 outbox row.
{
  const id = "s1-received";
  const name = "inserting a sent hop enqueues one shop_referral_received row with the minimal payload";
  try {
    const rows = await db.query(
      `select * from public.notification_outbox where referral_id = $1`,
      [hopMain],
    );
    const keys = await db.query(
      `select jsonb_object_keys(payload) as k from public.notification_outbox where referral_id = $1`,
      [hopMain],
    );
    const row = rows.rows[0];
    const badKeys = keys.rows.map((x) => x.k).filter((k) => /cost|price/i.test(k));
    const pass =
      rows.rows.length === 1 &&
      row.event_type === "shop_referral_received" &&
      row.status === "pending" &&
      row.recipient_role === "shop" &&
      row.recipient_email === "shop@example.com" &&
      row.payload.first_name === "Sam" &&
      row.payload.vehicle_year === "2019" &&
      row.payload.vehicle_make === "Ford" &&
      String(row.payload.link).includes("tok123") &&
      badKeys.length === 0;
    record(id, name, pass, `rows=${rows.rows.length}, row=${JSON.stringify(row)}, badKeys=${JSON.stringify(badKeys)}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S2: idempotency.
{
  const id = "s2-idempotent";
  const name = "processor re-runs and re-fired transitions never duplicate a dedupe_key";
  try {
    await processor();
    await processor();
    const again = await db.query(`select public.enqueue_notification($1, 'shop', 'shop_referral_received', $2) as v`, [
      hopMain,
      `hop:${hopMain}:received`,
    ]);
    const rows = await db.query(
      `select dedupe_key, count(*)::int as n from public.notification_outbox where referral_id = $1 group by dedupe_key`,
      [hopMain],
    );
    const first = await db.query(
      `select id from public.notification_outbox where dedupe_key = $1`,
      [`hop:${hopMain}:received`],
    );
    const pass =
      rows.rows.length === 1 &&
      rows.rows.every((x) => x.n === 1) &&
      again.rows[0].v === first.rows[0].id;
    record(id, name, pass, `groups=${JSON.stringify(rows.rows)}, reenqueue returned=${again.rows[0].v}, original=${first.rows[0].id}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S3: transitions.
{
  const id = "s3-transitions";
  const name = "viewed / accepted+transport / transport changes / outcome transitions enqueue the right owner and shop events";
  try {
    await db.query(`update public.shop_referrals set status = 'viewed' where id = $1`, [hopMain]);
    await db.query(
      `update public.shop_referrals set status = 'accepted', transport_status = 'requested' where id = $1`,
      [hopMain],
    );
    await db.query(`update public.shop_referrals set transport_status = 'arranged' where id = $1`, [hopMain]);
    await db.query(`update public.shop_referrals set transport_status = 'delivered' where id = $1`, [hopMain]);
    await db.query(
      `update public.shop_referrals set status = 'outcome_reported', outcome_reported_at = now() where id = $1`,
      [hopMain],
    );
    const after = await hop(hopMain);
    const viewed = await outboxFor(hopMain, "owner_referral_viewed");
    const accepted = await outboxFor(hopMain, "owner_referral_accepted");
    const transportReq = await outboxFor(hopMain, "shop_transport_requested");
    const transportChanges = await outboxFor(hopMain, "owner_transport_status_changed");
    const outcome = await outboxFor(hopMain, "owner_outcome_reported");
    const expectedCountAt = new Date(new Date(after.outcome_reported_at).getTime() + 14 * 86400_000);
    const pass =
      viewed.length === 1 && viewed[0].recipient_email === "owner@example.com" &&
      accepted.length === 1 && accepted[0].recipient_email === "owner@example.com" &&
      transportReq.length === 1 && transportReq[0].recipient_email === "shop@example.com" &&
      transportChanges.length === 2 &&
      transportChanges.some((x) => x.payload.transport_status === "arranged") &&
      transportChanges.some((x) => x.payload.transport_status === "delivered") &&
      outcome.length === 1 &&
      nearTime(outcome[0].payload.count_at, expectedCountAt);
    record(id, name, pass, `viewed=${viewed.length}, accepted=${accepted.length}, transportReq=${transportReq.length}, transportChanges=${JSON.stringify(transportChanges.map((x) => x.payload.transport_status))}, outcome=${JSON.stringify(outcome.map((x) => x.payload))}, expectedCountAt=${expectedCountAt.toISOString()}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S4 fixtures: a live hop near expiry, and an outcome hop 12 days old.
const pkgS4 = await newPackage("tok-s4");
const hopExpiring = await newHop(pkgS4);
await db.query(
  `update public.shop_referrals set sent_at = now() - interval '2 days', window_expires_at = now() + interval '2 hours' where id = $1`,
  [hopExpiring],
);
const hopClosing = await newHop(pkgS4);
await db.query(
  `update public.shop_referrals set status = 'outcome_reported', outcome_reported_at = now() - interval '12 days' where id = $1`,
  [hopClosing],
);

// S4: processor time events.
{
  const id = "s4-time-events";
  const name = "processor emits half-spent + expiring for a live hop and closing for an 11+ day outcome";
  try {
    await processor();
    const half = await outboxFor(hopExpiring, "shop_response_window_half_spent");
    const expiring = await outboxFor(hopExpiring, "shop_response_window_expiring");
    const closing = await outboxFor(hopClosing, "owner_confirmation_window_closing");
    const after = await hop(hopClosing);
    const expectedCountAt = new Date(new Date(after.outcome_reported_at).getTime() + 14 * 86400_000);
    const pass =
      half.length === 1 && half[0].event_class === "reminder" &&
      expiring.length === 1 &&
      closing.length === 1 &&
      nearTime(closing[0].payload.count_at, expectedCountAt);
    record(id, name, pass, `half=${half.length}, expiring=${expiring.length}, closing=${JSON.stringify(closing.map((x) => x.payload))}, expectedCountAt=${expectedCountAt.toISOString()}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S5: PAUSE.
{
  const id = "s5-pause";
  const name = "a dead-lettered closing email pauses the 14-day count";
  try {
    await db.query(
      `update public.notification_outbox set status = 'dead_letter', dead_lettered_at = now(), terminal_at = now()
       where dedupe_key = $1`,
      [`hop:${hopClosing}:closing`],
    );
    await db.query(
      `update public.shop_referrals set outcome_reported_at = now() - interval '15 days' where id = $1`,
      [hopClosing],
    );
    await processor();
    const after = await hop(hopClosing);
    const paused = await db.query(`select public.confirmation_count_paused($1) as v`, [hopClosing]);
    const pass = after.status === "outcome_reported" && paused.rows[0].v === true;
    record(id, name, pass, `status=${after.status}, paused=${paused.rows[0].v}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S6: PAUSE RESUME BY HUMAN.
{
  const id = "s6-pause-human-resume";
  const name = "resolve_confirmation_pause lets the next processor run complete the referral";
  try {
    const res = await db.query(
      `select public.resolve_confirmation_pause($1, 'founder', 'test') as v`,
      [hopClosing],
    );
    await processor();
    const after = await hop(hopClosing);
    const pass =
      res.rows[0].v === true &&
      after.status === "completed" &&
      after.completion_confirmed_by === "owner-unconfirmed";
    record(id, name, pass, `resolve=${res.rows[0].v}, status=${after.status}, confirmed_by=${after.completion_confirmed_by}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S7: PAUSE RESUME BY DELIVERY.
{
  const id = "s7-pause-delivery-resume";
  const name = "requeue + delivered closing email lifts the pause and the count lands";
  try {
    const pkg = await newPackage("tok-s7");
    const hopId = await newHop(pkg);
    await db.query(
      `update public.shop_referrals set status = 'outcome_reported', outcome_reported_at = now() - interval '12 days' where id = $1`,
      [hopId],
    );
    await processor();
    const closing = await outboxFor(hopId, "owner_confirmation_window_closing");
    await db.query(
      `update public.notification_outbox set status = 'dead_letter', dead_lettered_at = now(), terminal_at = now() where id = $1`,
      [closing[0].id],
    );
    const requeued = await db.query(`select public.requeue_notification($1) as v`, [closing[0].id]);
    const newRow = await db.query(`select * from public.notification_outbox where id = $1`, [requeued.rows[0].v]);
    await db.query(
      `update public.notification_outbox set status = 'delivered', delivered_at = now(), terminal_at = now() where id = $1`,
      [requeued.rows[0].v],
    );
    await db.query(
      `update public.shop_referrals set outcome_reported_at = now() - interval '15 days' where id = $1`,
      [hopId],
    );
    await processor();
    const after = await hop(hopId);
    const pass =
      closing.length === 1 &&
      newRow.rows.length === 1 &&
      newRow.rows[0].status === "pending" &&
      newRow.rows[0].dedupe_key === `hop:${hopId}:closing:g2` &&
      after.status === "completed" &&
      after.completion_confirmed_by === "owner-unconfirmed";
    record(id, name, pass, `closing=${closing.length}, newRow=${JSON.stringify(newRow.rows[0] ?? null)}, status=${after.status}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S8: SUPPRESSION.
{
  const id = "s8-suppression";
  const name = "a suppressed owner address enqueues suppressed rows, and lifting restores pending";
  try {
    await db.query(
      `insert into public.notification_suppressions (email, reason) values ('owner@example.com', 'hard_bounce')`,
    );
    const pkg = await newPackage("tok-s8");
    const hopId = await newHop(pkg);
    await db.query(
      `update public.shop_referrals set status = 'outcome_reported', outcome_reported_at = now() where id = $1`,
      [hopId],
    );
    const outcome = await outboxFor(hopId, "owner_outcome_reported");
    const lifted = await db.query(
      `select public.lift_notification_suppression('owner@example.com', 'test') as v`,
    );
    const pkg2 = await newPackage("tok-s8b");
    const hop2 = await newHop(pkg2);
    await db.query(`update public.shop_referrals set status = 'viewed' where id = $1`, [hop2]);
    const viewed = await outboxFor(hop2, "owner_referral_viewed");
    const pass =
      outcome.length === 1 && outcome[0].status === "suppressed" &&
      lifted.rows[0].v === true &&
      viewed.length === 1 && viewed[0].status === "pending";
    record(id, name, pass, `outcome=${JSON.stringify(outcome.map((x) => x.status))}, lifted=${lifted.rows[0].v}, viewed=${JSON.stringify(viewed.map((x) => x.status))}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S9: CHAIN EXHAUSTED.
{
  const id = "s9-chain-exhausted";
  const name = "expiring the last hop of a chain emits owner_chain_exhausted exactly once";
  try {
    const pkg = await newPackage("tok-s9");
    const hopId = await newHop(pkg, { shop: SHOP_A, chain: JSON.stringify([SHOP_A]), order: 1 });
    const chainId = (await hop(hopId)).chain_id;
    await db.query(
      `update public.shop_referrals set window_expires_at = now() - interval '1 hour' where id = $1`,
      [hopId],
    );
    await processor();
    await processor();
    const after = await hop(hopId);
    const rows = await outboxFor(hopId, "owner_chain_exhausted");
    const pass = after.status === "expired" && rows.length === 1 && rows[0].dedupe_key === `chain:${chainId}:exhausted`;
    record(id, name, pass, `status=${after.status}, rows=${rows.length}, chain=${chainId}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S10: DISPUTE WINDOW CLOSED.
{
  const id = "s10-dispute-closed";
  const name = "processor emits owner_dispute_window_closed once for a 30+ day undisputed owner-unconfirmed completion";
  try {
    const pkg = await newPackage("tok-s10");
    const hopId = await newHop(pkg);
    await db.query(
      `update public.shop_referrals
       set status = 'completed', completion_confirmed_by = 'owner-unconfirmed',
           completion_confirmed_at = now(), outcome_reported_at = now() - interval '31 days'
       where id = $1`,
      [hopId],
    );
    await processor();
    await processor();
    const rows = await outboxFor(hopId, "owner_dispute_window_closed");
    const pass = rows.length === 1;
    record(id, name, pass, `rows=${rows.length}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S11: RETENTION.
{
  const id = "s11-retention";
  const name = "purge deletes old delivered rows but never dead_letter rows";
  try {
    await db.query(
      `insert into public.notification_outbox
         (recipient_role, recipient_email, event_type, event_class, dedupe_key, status, terminal_at)
       values
         ('owner', 'old@example.com', 'owner_referral_viewed', 'critical', 'test:old-delivered', 'delivered', now() - interval '200 days'),
         ('owner', 'old@example.com', 'owner_confirmation_window_closing', 'critical', 'test:old-dead', 'dead_letter', now() - interval '200 days')`,
    );
    const purged = await db.query(`select public.purge_notification_outbox() as v`);
    const left = await db.query(
      `select dedupe_key from public.notification_outbox where dedupe_key in ('test:old-delivered', 'test:old-dead') order by dedupe_key`,
    );
    const pass =
      purged.rows[0].v >= 1 &&
      left.rows.length === 1 &&
      left.rows[0].dedupe_key === "test:old-dead";
    record(id, name, pass, `purged=${purged.rows[0].v}, left=${JSON.stringify(left.rows.map((x) => x.dedupe_key))}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// S12: NO-RECIPIENT.
{
  const id = "s12-no-recipient";
  const name = "a shop with no account and no user email dead-letters with no_recipient_email";
  try {
    const pkg = await newPackage("tok-s12");
    const hopId = await newHop(pkg, { shop: SHOP_NONE });
    const rows = await outboxFor(hopId, "shop_referral_received");
    const pass =
      rows.length === 1 &&
      rows[0].status === "dead_letter" &&
      rows[0].last_error === "no_recipient_email";
    record(id, name, pass, `rows=${JSON.stringify(rows.map((x) => ({ status: x.status, last_error: x.last_error })))}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

console.log(JSON.stringify(results));
await db.close();
process.exit(0);
