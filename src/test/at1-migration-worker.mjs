import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");

function readMig(name) {
  return readFileSync(resolve(repoRoot, "supabase", "migrations", name), "utf8");
}

const db = new PGlite({ extensions: { pgcrypto } });
const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: !!pass, detail: String(detail ?? "") });
}
async function mig(name) {
  await db.exec(readMig(name));
}
async function q1(sql, params) {
  const r = await db.query(sql, params);
  return r.rows[0];
}
async function setUid(uid) {
  await db.query("select set_config('app.uid', $1, false)", [uid]);
}
async function rpc(fn, args) {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(", ");
  const r = await db.query(`select public.${fn}(${placeholders}) as res`, args);
  return r.rows[0].res;
}

const OWNER    = "11111111-1111-1111-1111-111111111111";
const SHOPUSER = "22222222-2222-2222-2222-222222222222";
const OTHER    = "33333333-3333-3333-3333-333333333333";
const ADMIN    = "44444444-4444-4444-4444-444444444444";
const SHOP_A   = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const SHOP_B   = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const SHOP_C   = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const SHOP_D   = "dddddddd-dddd-dddd-dddd-dddddddddddd";
const SHOP_E   = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
const C_USER   = "12121212-1212-1212-1212-121212121212";
const D_USER   = "34343434-3434-3434-3434-343434343434";

const WINDOW = "We usually answer within one business day";

async function outboxRows(referralId, eventType) {
  const r = await db.query(
    "select * from public.notification_outbox where referral_id = $1 and event_type = $2 order by created_at",
    [referralId, eventType]
  );
  return r.rows;
}

async function newAcceptedReferral(shopId, customerEmail, sessionIdOrNull, confirmationToken) {
  const pkg = await q1(
    "insert into public.referral_packages (token, customer_email, session_id, diagnosis_title, vehicle_year, vehicle_make, vehicle_model) values ($1, $2, $3, 'Rattle at idle', '2019', 'Honda', 'CR-V') returning id",
    [confirmationToken, customerEmail, sessionIdOrNull]
  );
  const ref = await q1(
    "insert into public.shop_referrals (package_id, shop_id, owner_user_id, chain_id, shop_chain, preference_order, status) values ($1, $2, $3, gen_random_uuid(), '[]'::jsonb, 1, 'accepted') returning id",
    [pkg.id, shopId, OWNER]
  );
  return ref.id;
}

try {
  await db.exec(readFileSync(resolve(here, "referral-migration-stubs.sql"), "utf8"));

  await db.exec(`
    alter table auth.users add column if not exists email text;
    alter table public.referral_packages add column if not exists session_id uuid;

    create table public.shop_accounts (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id),
      shop_id uuid not null references public.service_providers(id),
      owner_name text,
      contact_email text,
      contact_phone text,
      is_verified boolean default false,
      verified_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create or replace function public.my_shop_id()
    returns uuid
    language sql
    stable
    security definer
    set search_path to 'public'
    as $$
      select shop_id from public.shop_accounts where user_id = auth.uid() limit 1;
    $$;

    create table public.notification_preferences (
      id uuid primary key default gen_random_uuid(),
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

    insert into auth.users (id, email) values
      ('${OWNER}',    'driver@x.test'),
      ('${SHOPUSER}', 'shopuser@x.test'),
      ('${OTHER}',    'other@x.test'),
      ('${ADMIN}',    'admin@x.test')
    on conflict (id) do update set email = excluded.email;

    insert into public.user_roles (user_id, role) values ('${ADMIN}', 'admin')
    on conflict do nothing;

    insert into public.service_providers (id, name) values ('${SHOP_A}', 'Steve''s European Automotive')
    on conflict (id) do nothing;

    insert into public.shop_accounts (user_id, shop_id, contact_email, is_verified, verified_at)
    values ('${SHOPUSER}', '${SHOP_A}', 'shop-inbox@x.test', true, now())
    on conflict do nothing;
  `);

  await mig("20261109120000_referral_phase1.sql");
  await mig("20261113140000_mobility_brief3_transport.sql");
  await mig("20261127120000_ask_a_tech_v1.sql");
  await mig("20261128130000_brief6_notifications.sql");
  await mig("20261202160000_brief6_preferences_table_fix.sql");
  await mig("20261207190000_at1_ask_a_tech_notifications.sql");

  await db.exec(`
    create table if not exists public.assessment_handoffs (
      id uuid primary key default gen_random_uuid(),
      source_assessment_id text,
      user_vehicle_id uuid,
      created_at timestamptz not null default now()
    );

    insert into public.service_providers (id, name) values
      ('${SHOP_B}', 'Harbor Auto Care'),
      ('${SHOP_C}', 'Northside Motors'),
      ('${SHOP_D}', 'Elm Street Garage'),
      ('${SHOP_E}', 'Precision Auto Works')
    on conflict (id) do nothing;

    insert into auth.users (id, email) values
      ('${C_USER}', 'c-user@x.test'),
      ('${D_USER}', 'd-user@x.test')
    on conflict (id) do update set email = excluded.email;

    insert into public.shop_accounts (user_id, shop_id, contact_email, is_verified, verified_at)
    values
      ('${C_USER}', '${SHOP_C}', 'c-inbox@x.test', true, now()),
      ('${D_USER}', '${SHOP_D}', 'd-inbox@x.test', true, now()),
      ('${OTHER}',  '${SHOP_E}', 'supp@x.test',    true, now())
    on conflict do nothing;

    insert into public.shop_ask_a_tech_settings (shop_id, enabled, reply_window_text, responders)
    values
      ('${SHOP_B}', true, '${WINDOW}', '[{"name":"Dana","role":"Service Advisor"}]'::jsonb),
      ('${SHOP_C}', true, '${WINDOW}', '[{"name":"Dana","role":"Service Advisor"}]'::jsonb),
      ('${SHOP_D}', true, '${WINDOW}', '[{"name":"Dana","role":"Service Advisor"}]'::jsonb),
      ('${SHOP_E}', true, '${WINDOW}', '[{"name":"Dana","role":"Service Advisor"}]'::jsonb)
    on conflict (shop_id) do update
      set enabled = excluded.enabled,
          reply_window_text = excluded.reply_window_text,
          responders = excluded.responders;

    insert into public.notification_suppressions (email, reason)
    values ('supp@x.test', 'manual')
    on conflict do nothing;
  `);

  await setUid(SHOPUSER);
  await rpc("update_ask_a_tech_settings", [
    true,
    WINDOW,
    JSON.stringify([{ name: "Dana", role: "Service Advisor" }])
  ]);

  record("bootstrap", "bootstrap", true, "");
} catch (e) {
  record("bootstrap", "bootstrap", false, e.message);
  console.log(JSON.stringify(results));
  process.exit(0);
}

// S1
try {
  const R1 = await newAcceptedReferral(SHOP_A, "driver@x.test", null, "tok123");
  await setUid(OWNER);
  const body = "There is a rattle at idle. Should I stop driving it until Thursday?";
  const res = await rpc("post_ask_a_tech_message", [R1, body, null, null]);
  const okPass = res && res.ok === true;

  const msgRow = await q1(
    "select id from public.ask_a_tech_messages where referral_id = $1 and sender = 'owner' order by created_at limit 1",
    [R1]
  );
  const msgId = msgRow ? msgRow.id : null;

  const rows = await outboxRows(R1, "shop_ask_a_tech_question");
  const r = rows[0];
  const payload = r ? (typeof r.payload === "object" ? r.payload : JSON.parse(r.payload)) : {};
  const dedupeKey = `asktech:${R1}:q:${msgId}`;

  const pass =
    okPass &&
    rows.length === 1 &&
    r.recipient_role === "shop" &&
    r.recipient_email === "shop-inbox@x.test" &&
    r.status === "pending" &&
    r.dedupe_key === dedupeKey &&
    payload.question_excerpt === body &&
    payload.reply_window_text === WINDOW &&
    payload.link === "https://www.wrenchli.net/shop-portal";

  record("question-enqueues-shop-email", "S1 question enqueues shop email", pass,
    pass ? "" : JSON.stringify({ okPass, rowCount: rows.length, r, payload, dedupeKey, msgId })
  );

  // S2
  try {
    await db.query(
      "select public.enqueue_ask_a_tech_notification($1::uuid, $2::uuid, $3::text) as id",
      [R1, msgId, "shop_ask_a_tech_question"]
    );
    const rows2 = await outboxRows(R1, "shop_ask_a_tech_question");
    const pass2 = rows2.length === 1;
    record("question-enqueue-idempotent", "S2 question enqueue idempotent", pass2,
      pass2 ? "" : `count=${rows2.length}`);
  } catch (e) {
    record("question-enqueue-idempotent", "S2 question enqueue idempotent", false, e.message);
  }

  // S3
  try {
    await setUid(SHOPUSER);
    const res3 = await rpc("post_ask_a_tech_message", [
      R1,
      "That rattle is worth a look in person this week.",
      "Dana",
      "Service Advisor"
    ]);
    const ok3 = res3 && res3.ok === true;
    const orows = await outboxRows(R1, "owner_ask_a_tech_answer");
    const or = orows[0];
    const opayload = or ? (typeof or.payload === "object" ? or.payload : JSON.parse(or.payload)) : {};
    const payloadStr = JSON.stringify(opayload);
    const pass3 =
      ok3 &&
      orows.length === 1 &&
      or.recipient_email === "driver@x.test" &&
      or.status === "pending" &&
      opayload.responder_name === "Dana" &&
      opayload.responder_role === "Service Advisor" &&
      opayload.link === "https://www.wrenchli.net/referral/tok123" &&
      !payloadStr.includes("rattle is worth");
    record("reply-enqueues-owner-email", "S3 reply enqueues owner email", pass3,
      pass3 ? "" : JSON.stringify({ ok3, orows, opayload }));
  } catch (e) {
    record("reply-enqueues-owner-email", "S3 reply enqueues owner email", false, e.message);
  }

  // S3b
  try {
    const R1B = await newAcceptedReferral(SHOP_A, "driver@x.test", "99999999-9999-9999-9999-999999999999", "tok999");
    await db.query(
      "insert into public.assessment_handoffs (source_assessment_id, user_vehicle_id) values ($1, $2)",
      ["99999999-9999-9999-9999-999999999999", "88888888-8888-8888-8888-888888888888"]
    );
    await setUid(OWNER);
    await rpc("post_ask_a_tech_message", [R1B, "Is this vehicle safe to drive?", null, null]);
    await setUid(SHOPUSER);
    await rpc("post_ask_a_tech_message", [R1B, "Yes it is fine.", "Dana", "Service Advisor"]);
    const orows = await outboxRows(R1B, "owner_ask_a_tech_answer");
    const or = orows[0];
    const opayload = or ? (typeof or.payload === "object" ? or.payload : JSON.parse(or.payload)) : {};
    const expectedLink = "https://www.wrenchli.net/garage/vehicles/88888888-8888-8888-8888-888888888888";
    const pass3b = orows.length === 1 && opayload.link === expectedLink;
    record("reply-owner-link-garage-vehicle", "S3b reply owner link uses garage vehicle", pass3b,
      pass3b ? "" : JSON.stringify({ link: opayload.link, expected: expectedLink }));
  } catch (e) {
    record("reply-owner-link-garage-vehicle", "S3b reply owner link uses garage vehicle", false, e.message);
  }

} catch (e) {
  record("question-enqueues-shop-email", "S1 question enqueues shop email", false, e.message);
  record("question-enqueue-idempotent", "S2 question enqueue idempotent", false, "S1 failed");
  record("reply-enqueues-owner-email", "S3 reply enqueues owner email", false, "S1 failed");
  record("reply-owner-link-garage-vehicle", "S3b reply owner link uses garage vehicle", false, "S1 failed");
}

// S4
try {
  const R4 = await newAcceptedReferral(SHOP_B, "driver@x.test", null, "tokB");
  await setUid(OWNER);
  await rpc("post_ask_a_tech_message", [R4, "My brakes feel soft when stopping.", null, null]);
  const rows = await outboxRows(R4, "shop_ask_a_tech_question");
  const r = rows[0];
  const pass =
    rows.length === 1 &&
    r.status === "dead_letter" &&
    String(r.last_error).startsWith("no_recipient_email");
  record("no-shop-email-dead-letters", "S4 no shop email dead letters", pass,
    pass ? "" : JSON.stringify({ rowCount: rows.length, r }));
} catch (e) {
  record("no-shop-email-dead-letters", "S4 no shop email dead letters", false, e.message);
}

// S9
try {
  const R9 = await newAcceptedReferral(SHOP_E, "driver@x.test", null, "tokE");
  await setUid(OWNER);
  await rpc("post_ask_a_tech_message", [R9, "When should I replace my timing belt?", null, null]);
  const rows = await outboxRows(R9, "shop_ask_a_tech_question");
  const r = rows[0];
  const pass = rows.length === 1 && r.status === "suppressed";
  record("suppressed-shop-email", "S9 suppressed shop email", pass,
    pass ? "" : JSON.stringify({ rowCount: rows.length, r }));
} catch (e) {
  record("suppressed-shop-email", "S9 suppressed shop email", false, e.message);
}

// S5
let R5 = null;
let s5QuestionBody = null;
try {
  R5 = await newAcceptedReferral(SHOP_C, "driver@x.test", null, "tokC");
  await setUid(OWNER);
  s5QuestionBody = "What could cause a grinding noise when I turn the steering wheel?";
  await rpc("post_ask_a_tech_message", [R5, s5QuestionBody, null, null]);
  await db.query(
    "update public.ask_a_tech_messages set created_at = now() - interval '25 hours' where referral_id = $1 and sender = 'owner'",
    [R5]
  );
  await db.query("select public.process_ask_a_tech_escalations()");
  const rrows = await outboxRows(R5, "shop_ask_a_tech_question_reminder");
  const rr = rrows[0];
  const rpayload = rr ? (typeof rr.payload === "object" ? rr.payload : JSON.parse(rr.payload)) : {};
  const flagRows = await db.query(
    "select * from public.ask_a_tech_unanswered_flags where referral_id = $1",
    [R5]
  );
  await db.query("select public.process_ask_a_tech_escalations()");
  const rrows2 = await outboxRows(R5, "shop_ask_a_tech_question_reminder");
  const flagRows2 = await db.query(
    "select * from public.ask_a_tech_unanswered_flags where referral_id = $1",
    [R5]
  );
  const pass =
    rrows.length === 1 &&
    rr.status === "pending" &&
    rr.recipient_email === "c-inbox@x.test" &&
    rpayload.question_age_text &&
    rpayload.question_age_text.length > 0 &&
    rpayload.question_excerpt === s5QuestionBody &&
    flagRows.rows.length === 1 &&
    rrows2.length === 1 &&
    flagRows2.rows.length === 1;
  record("reminder-and-flag-exactly-once", "S5 reminder and flag exactly once", pass,
    pass ? "" : JSON.stringify({ reminderCount: rrows.length, rr, rpayload, flagCount: flagRows.rows.length, reminder2: rrows2.length, flag2: flagRows2.rows.length }));
} catch (e) {
  record("reminder-and-flag-exactly-once", "S5 reminder and flag exactly once", false, e.message);
}

// S8
try {
  await setUid(ADMIN);
  const summary = await rpc("get_ask_a_tech_admin_summary", []);
  const shops = Array.isArray(summary) ? summary : (summary && summary.shops ? summary.shops : []);
  const shopC = shops.find(s => s.shop_id === SHOP_C);
  const shopB = shops.find(s => s.shop_id === SHOP_B);
  const passC =
    shopC &&
    Number(shopC.unanswered_count) === 1 &&
    Number(shopC.oldest_unanswered_age_minutes) >= 1400 &&
    Number(shopC.notification_dead_letters) === 0;
  const passB =
    shopB &&
    Number(shopB.notification_dead_letters) === 1;
  const pass = !!passC && !!passB;
  record("admin-summary-unanswered-fields", "S8 admin summary unanswered fields", pass,
    pass ? "" : JSON.stringify({ shopC, shopB, shops }));
} catch (e) {
  record("admin-summary-unanswered-fields", "S8 admin summary unanswered fields", false, e.message);
}

// S6
try {
  const R6 = await newAcceptedReferral(SHOP_D, "driver@x.test", null, "tokD");
  await setUid(OWNER);
  await rpc("post_ask_a_tech_message", [R6, "Why does my car hesitate when I accelerate from a stop?", null, null]);
  await setUid(D_USER);
  await rpc("post_ask_a_tech_message", [R6, "That is likely a fuel delivery issue. Bring it in.", "Dana", "Service Advisor"]);
  await db.query(
    "update public.ask_a_tech_messages set created_at = now() - interval '25 hours' where referral_id = $1 and sender = 'owner'",
    [R6]
  );
  await db.query("select public.process_ask_a_tech_escalations()");
  const rrows = await outboxRows(R6, "shop_ask_a_tech_question_reminder");
  const flagRows = await db.query(
    "select * from public.ask_a_tech_unanswered_flags where referral_id = $1",
    [R6]
  );
  const pass = rrows.length === 0 && flagRows.rows.length === 0;
  record("answered-before-24h-no-reminder", "S6 answered before 24h no reminder", pass,
    pass ? "" : JSON.stringify({ reminderCount: rrows.length, flagCount: flagRows.rows.length }));
} catch (e) {
  record("answered-before-24h-no-reminder", "S6 answered before 24h no reminder", false, e.message);
}

// S7
try {
  await setUid(C_USER);
  await rpc("post_ask_a_tech_message", [R5, "Sorry for the wait, here is what to check first.", "Dana", "Service Advisor"]);
  await db.query("select public.process_ask_a_tech_escalations()");
  const rrows = await outboxRows(R5, "shop_ask_a_tech_question_reminder");
  const passReminder = rrows.length === 1;

  await setUid(ADMIN);
  const summary = await rpc("get_ask_a_tech_admin_summary", []);
  const shops = Array.isArray(summary) ? summary : (summary && summary.shops ? summary.shops : []);
  const shopC = shops.find(s => s.shop_id === SHOP_C);
  const passCount = shopC && Number(shopC.unanswered_count) === 0;
  const pass = passReminder && !!passCount;
  record("answer-after-reminder-clears", "S7 answer after reminder clears", pass,
    pass ? "" : JSON.stringify({ reminderCount: rrows.length, shopC }));
} catch (e) {
  record("answer-after-reminder-clears", "S7 answer after reminder clears", false, e.message);
}

// S10
try {
  const r = await db.query(
    "select event_type, dead_letter_count from public.notification_failure_digest where event_type = 'shop_ask_a_tech_question'"
  );
  const row = r.rows[0];
  const pass = r.rows.length >= 1 && Number(row.dead_letter_count) >= 1;
  record("failure-digest-covers-at1", "S10 failure digest covers at1 events", pass,
    pass ? "" : JSON.stringify({ rows: r.rows }));
} catch (e) {
  record("failure-digest-covers-at1", "S10 failure digest covers at1 events", false, e.message);
}

console.log(JSON.stringify(results));