/**
 * Worker for askATechMigration.test.ts.
 *
 * Boots PGlite (real PostgreSQL), replays the Ask a Tech V1
 * migration over the platform stubs in askatech-migration-stubs.sql,
 * then runs the feature's behavioral scenarios and prints a JSON
 * array of results: [{ id, name, pass, detail }]. Runs as a plain
 * Node child process because the repo's Vitest setup targets
 * jsdom, while PGlite needs a Node fs.
 */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const OWNER = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const SHOPUSER = "33333333-3333-3333-3333-333333333333";
const ADMIN = "44444444-4444-4444-4444-444444444444";
const SHOP_A = "aaaaaaaa-0000-0000-0000-00000000000a";

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: Boolean(pass), detail: String(detail) });
}

const db = new PGlite();
try {
  await db.exec(
    readFileSync(new URL("./askatech-migration-stubs.sql", import.meta.url), "utf8"),
  );
  await db.exec(
    readFileSync(
      new URL(
        "../../supabase/migrations/20261127120000_ask_a_tech_v1.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${OTHER}'), ('${SHOPUSER}'), ('${ADMIN}');
    insert into public.user_roles (user_id, role) values ('${ADMIN}', 'admin');
    insert into public.service_providers (id, name) values ('${SHOP_A}', 'Marcus Auto Care');
    insert into public.shop_accounts (user_id, shop_id) values ('${SHOPUSER}', '${SHOP_A}');
  `);
} catch (error) {
  console.error(`migration replay failed: ${error.message}`);
  process.exit(1);
}

async function setUid(uid) {
  await db.query(`select set_config('app.uid', $1, false)`, [uid ?? ""]);
}

async function rpc(name, args) {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(", ");
  const r = await db.query(`select public.${name}(${placeholders}) as v`, args);
  return r.rows[0].v;
}

async function newReferral(status) {
  const r = await db.query(
    `insert into public.shop_referrals (shop_id, owner_user_id, status)
     values ($1, $2, $3) returning id`,
    [SHOP_A, OWNER, status],
  );
  return r.rows[0].id;
}

async function eventCount(referralId, type) {
  const r = await db.query(
    `select count(*)::int as n from public.ask_a_tech_events
     where referral_id = $1 and event_type = $2`,
    [referralId, type],
  );
  return r.rows[0].n;
}

const WINDOW = "We usually answer within one business day";
const DANA = JSON.stringify([{ name: "Dana", role: "Service Advisor" }]);

let refAccepted;
let refNoReply;
let refSent;

// SET-1: defaults before anything is saved.
{
  const id = "settings-default-off";
  const name = "settings read defaults to off with no responders";
  try {
    await setUid(SHOPUSER);
    const res = await rpc("get_ask_a_tech_settings", []);
    const pass =
      res.ok === true &&
      res.settings.enabled === false &&
      Array.isArray(res.settings.responders) &&
      res.settings.responders.length === 0;
    record(id, name, pass, JSON.stringify(res));
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// SET-2: turning on with nobody named is refused.
{
  const id = "enable-requires-responder";
  const name = "enabling with no responders is refused (responder_required)";
  try {
    await setUid(SHOPUSER);
    const res = await rpc("update_ask_a_tech_settings", [true, WINDOW, "[]"]);
    record(id, name, res.ok === false && res.reason === "responder_required", JSON.stringify(res));
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// SET-3: save with a responder and the window text; read back
// verbatim; a half-filled responder entry is dropped.
{
  const id = "settings-save-roundtrip";
  const name = "settings save and read back, window text verbatim, bad responder dropped";
  try {
    await setUid(SHOPUSER);
    const withBad = JSON.stringify([
      { name: "Dana", role: "Service Advisor" },
      { name: "NoRole", role: "" },
    ]);
    const save = await rpc("update_ask_a_tech_settings", [true, WINDOW, withBad]);
    const read = await rpc("get_ask_a_tech_settings", []);
    const pass =
      save.ok === true &&
      read.settings.enabled === true &&
      read.settings.reply_window_text === WINDOW &&
      read.settings.responders.length === 1 &&
      read.settings.responders[0].name === "Dana";
    record(id, name, pass, `save=${JSON.stringify(save)}, read=${JSON.stringify(read.settings)}`);
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// ASK-1: the driver cannot ask before the shop accepts.
{
  const id = "ask-before-acceptance-refused";
  const name = "owner question on a sent (not accepted) referral is refused";
  try {
    refSent = await newReferral("sent");
    await setUid(OWNER);
    const res = await rpc("post_ask_a_tech_message", [refSent, "Is this urgent?", null, null]);
    record(id, name, res.ok === false && res.reason === "shop_not_accepted_yet", JSON.stringify(res));
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// ASK-2: after acceptance the question lands and the
// question_asked event is logged.
{
  const id = "question-asked-logged";
  const name = "owner question after acceptance is stored and logs question_asked";
  try {
    refAccepted = await newReferral("accepted");
    await setUid(OWNER);
    const res = await rpc("post_ask_a_tech_message", [
      refAccepted,
      "Should I stop driving it until Thursday?",
      null,
      null,
    ]);
    const msgs = await db.query(
      `select count(*)::int as n from public.ask_a_tech_messages where referral_id = $1 and sender = 'owner'`,
      [refAccepted],
    );
    const events = await eventCount(refAccepted, "question_asked");
    const pass = res.ok === true && msgs.rows[0].n === 1 && events === 1;
    record(id, name, pass, `rpc=${JSON.stringify(res)}, messages=${msgs.rows[0].n}, question_asked events=${events}`);
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// ASK-3: a stranger can neither read nor post on the thread.
{
  const id = "stranger-locked-out";
  const name = "a user who is neither owner nor shop gets not_found on read and post";
  try {
    await setUid(OTHER);
    const read = await rpc("get_ask_a_tech_thread", [refAccepted]);
    const post = await rpc("post_ask_a_tech_message", [refAccepted, "Hello?", null, null]);
    const pass =
      read.ok === false && read.reason === "not_found" &&
      post.ok === false && post.reason === "not_found";
    record(id, name, pass, `read=${JSON.stringify(read)}, post=${JSON.stringify(post)}`);
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// REPLY-1: a reply under an unconfigured name is refused.
{
  const id = "reply-requires-configured-responder";
  const name = "shop reply under an unconfigured responder name is refused";
  try {
    await setUid(SHOPUSER);
    const res = await rpc("post_ask_a_tech_message", [refAccepted, "Answer", "Nobody", "Mechanic"]);
    record(id, name, res.ok === false && res.reason === "responder_not_configured", JSON.stringify(res));
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// REPLY-2: Dana's reply lands, is attributed, and logs exactly
// one first_reply event with a measured time; a second reply
// does not log another.
{
  const id = "first-reply-logged-once";
  const name = "first shop reply logs one first_reply event with minutes; second reply logs none";
  try {
    await setUid(SHOPUSER);
    const r1 = await rpc("post_ask_a_tech_message", [
      refAccepted,
      "Yes, park it until Thursday and we will look first thing.",
      "Dana",
      "Service Advisor",
    ]);
    const r2 = await rpc("post_ask_a_tech_message", [
      refAccepted,
      "We have a loaner if you need one.",
      "Dana",
      "Service Advisor",
    ]);
    const ev = await db.query(
      `select first_reply_minutes from public.ask_a_tech_events
       where referral_id = $1 and event_type = 'first_reply'`,
      [refAccepted],
    );
    const pass =
      r1.ok === true && r2.ok === true &&
      ev.rows.length === 1 &&
      ev.rows[0].first_reply_minutes !== null &&
      Number(ev.rows[0].first_reply_minutes) >= 0;
    record(id, name, pass, `events=${JSON.stringify(ev.rows)}`);
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// RATE-1: helpfulness before any shop reply is refused.
{
  const id = "rating-requires-reply";
  const name = "helpfulness rating before any shop reply is refused (no_reply_yet)";
  try {
    refNoReply = await newReferral("accepted");
    await setUid(OWNER);
    await rpc("post_ask_a_tech_message", [refNoReply, "Any news?", null, null]);
    const res = await rpc("rate_ask_a_tech_helpfulness", [refNoReply, true, null]);
    record(id, name, res.ok === false && res.reason === "no_reply_yet", JSON.stringify(res));
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// RATE-2: rating lands once; re-rating replaces it.
{
  const id = "rating-replaces";
  const name = "helpfulness rating is logged once and a re-rating replaces it";
  try {
    await setUid(OWNER);
    const r1 = await rpc("rate_ask_a_tech_helpfulness", [refAccepted, true, "Clear and fast."]);
    const r2 = await rpc("rate_ask_a_tech_helpfulness", [refAccepted, false, null]);
    const ev = await db.query(
      `select helpful from public.ask_a_tech_events
       where referral_id = $1 and event_type = 'helpfulness_rated'`,
      [refAccepted],
    );
    const pass =
      r1.ok === true && r2.ok === true &&
      ev.rows.length === 1 && ev.rows[0].helpful === false;
    record(id, name, pass, `events=${JSON.stringify(ev.rows)}`);
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// ADMIN-1: a non-admin is refused the founder summary.
{
  const id = "admin-summary-gated";
  const name = "founder summary refuses a non-admin";
  try {
    await setUid(OWNER);
    const res = await rpc("get_ask_a_tech_admin_summary", []);
    record(id, name, res.ok === false && res.reason === "not_admin", JSON.stringify(res));
  } catch (e) {
    record(id, name, false, e.message);
  }
}

// ADMIN-2: the founder summary aggregates the pilot evidence
// for the shop: 2 questions across 2 threads, 1 first reply,
// helpfulness 0 yes / 1 no after the re-rating.
{
  const id = "admin-summary-aggregates";
  const name = "founder summary aggregates questions, threads, first reply, and helpfulness per shop";
  try {
    await setUid(ADMIN);
    const res = await rpc("get_ask_a_tech_admin_summary", []);
    const row = (res.shops ?? []).find((s) => s.shop_id === SHOP_A);
    const pass =
      res.ok === true && row &&
      row.questions === 2 &&
      row.threads === 2 &&
      row.first_replies === 1 &&
      row.avg_first_reply_minutes !== null &&
      row.helpful_yes === 0 &&
      row.helpful_no === 1 &&
      row.reply_window_text === WINDOW &&
      row.enabled === true;
    record(id, name, pass, JSON.stringify(row));
  } catch (e) {
    record(id, name, false, e.message);
  }
}

console.log(JSON.stringify(results));
await db.close();
process.exit(0);
