/**
 * Worker for roadsideBrief4Migration.test.ts.
 *
 * Boots PGlite (real PostgreSQL), replays the platform stubs, the
 * Referral Phase 1 migration, the Mobility Brief 3 migration, the
 * Mobility Brief 2 migrations (inspection + checklist v3, whose
 * token RPC is the current production version Brief 4 extends),
 * and the Mobility Brief 4 migration
 * (20261128120000_mobility_brief4_roadside_coverage.sql), then
 * runs the roadside-coverage scenarios and prints a JSON array of
 * results: [{ id, name, pass, detail }]. Runs as a plain Node
 * child process because the repo's Vitest setup targets jsdom,
 * while PGlite needs a Node fs.
 *
 * The stubs carry no user_vehicles table; a minimal one (the
 * columns the Brief 4 migration and its token-RPC subquery touch)
 * is created below to simulate the shipped Garage table.
 */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const OWNER = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const SHOP_A = "aaaaaaaa-0000-0000-0000-00000000000a"; // offers pickup/delivery
const CHAIN = JSON.stringify([SHOP_A]);

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: Boolean(pass), detail: String(detail) });
}

const db = new PGlite();
try {
  await db.exec(
    readFileSync(new URL("./referral-migration-stubs.sql", import.meta.url), "utf8"),
  );
  // Simulate shipped state: Brief 1's shop attribute plus the
  // real service_providers address columns (as the inspection
  // worker does), and the Garage vehicle table.
  await db.exec(`
    alter table public.service_providers
      add column address text,
      add column zip_code text,
      add column offers_pickup_delivery boolean not null default false;
    create table public.user_vehicles (
      id uuid primary key default gen_random_uuid(),
      user_id uuid,
      vin text,
      created_at timestamptz not null default now()
    );
  `);
  for (const file of [
    "20261109120000_referral_phase1.sql",
    "20261113140000_mobility_brief3_transport.sql",
    "20261114120000_mobility_brief2_inspection.sql",
    "20261114130000_mobility_brief2_checklist_v3.sql",
    "20261128120000_mobility_brief4_roadside_coverage.sql",
  ]) {
    await db.exec(
      readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8"),
    );
  }
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${OTHER}');
    insert into public.service_providers (id, name, address, zip_code, offers_pickup_delivery) values
      ('${SHOP_A}', 'Shop A', '1 Shop Way', '48201', true);
  `);
} catch (error) {
  console.error(`migration replay failed: ${error.message}`);
  process.exit(1);
}

async function setUid(uid) {
  await db.query(`select set_config('app.uid', $1, false)`, [uid ?? ""]);
}

async function newPackage(token, { transport = false, mode = null, vin = null } = {}) {
  const r = await db.query(
    `insert into public.referral_packages
       (token, user_id, diagnosis_title, transport_requested, vin)
     values ($1, $2, 'Brake wear', $3, $4) returning id`,
    [token, OWNER, transport, vin],
  );
  const id = r.rows[0].id;
  if (mode) {
    await db.query(`update public.referral_packages set transport_mode = $1 where id = $2`, [mode, id]);
  }
  return id;
}

async function newHop(packageId, shopId = SHOP_A) {
  const r = await db.query(
    `insert into public.shop_referrals
       (package_id, shop_id, owner_user_id, chain_id, shop_chain, preference_order, status)
     values ($1, $2, $3, gen_random_uuid(), $4::jsonb, 1, 'sent') returning id`,
    [packageId, shopId, OWNER, CHAIN],
  );
  return r.rows[0].id;
}

async function hop(id) {
  const r = await db.query(`select * from public.shop_referrals where id = $1`, [id]);
  return r.rows[0];
}

async function pkg(id) {
  const r = await db.query(`select * from public.referral_packages where id = $1`, [id]);
  return r.rows[0];
}

async function tokenView(token) {
  const r = await db.query(`select public.get_referral_package_by_token($1) as v`, [token]);
  return r.rows[0].v;
}

async function respond(token, accept) {
  const r = await db.query(`select public.respond_to_referral($1, $2) as v`, [token, accept]);
  return r.rows[0].v;
}

async function setTransport(token, status, charge) {
  const r = await db.query(`select public.set_referral_transport($1, $2, $3) as v`, [
    token,
    status,
    charge,
  ]);
  return r.rows[0].v;
}

async function setOwnerTransport(referralId, status) {
  const r = await db.query(`select public.set_owner_referral_transport($1, $2) as v`, [
    referralId,
    status,
  ]);
  return r.rows[0].v;
}

async function switchToOwner(referralId) {
  const r = await db.query(`select public.switch_referral_transport_to_owner($1) as v`, [
    referralId,
  ]);
  return r.rows[0].v;
}

async function addVehicle({ vin = null, coverage = false, provider = null, name = null }) {
  const r = await db.query(
    `insert into public.user_vehicles (user_id, vin, has_roadside_coverage, roadside_provider, roadside_provider_name)
     values ($1, $2, $3, $4, $5) returning id`,
    [OWNER, vin, coverage, provider, name],
  );
  return r.rows[0].id;
}

// 1. Columns, defaults, and the checks (provider enum, transport
//    mode, transport_status incl. owner_booked). The schema has
//    NO column that could hold a membership/policy identifier.
{
  const id = "columns";
  const name = "migration adds the roadside columns with the brief's types, defaults, and checks";
  try {
    const { rows } = await db.query(`
      select table_name, column_name, data_type, is_nullable, column_default
      from information_schema.columns
      where table_schema = 'public'
        and ((table_name = 'user_vehicles' and column_name in ('has_roadside_coverage','roadside_provider','roadside_provider_name'))
          or (table_name = 'referral_packages' and column_name = 'transport_mode'))
      order by table_name, column_name
    `);
    const byKey = Object.fromEntries(rows.map((r) => [`${r.table_name}.${r.column_name}`, r]));
    const shapeOk =
      rows.length === 4 &&
      byKey["user_vehicles.has_roadside_coverage"]?.data_type === "boolean" &&
      byKey["user_vehicles.has_roadside_coverage"]?.is_nullable === "NO" &&
      byKey["user_vehicles.has_roadside_coverage"]?.column_default === "false" &&
      byKey["user_vehicles.roadside_provider"]?.data_type === "text" &&
      byKey["user_vehicles.roadside_provider"]?.is_nullable === "YES" &&
      byKey["user_vehicles.roadside_provider_name"]?.data_type === "text" &&
      byKey["referral_packages.transport_mode"]?.data_type === "text" &&
      byKey["referral_packages.transport_mode"]?.is_nullable === "NO" &&
      byKey["referral_packages.transport_mode"]?.column_default === "'shop_arranged'::text";

    const { rows: idCols } = await db.query(`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'user_vehicles'
        and (column_name ilike '%membership%' or column_name ilike '%policy%'
          or column_name ilike '%account%' or column_name ilike '%member%')
    `);
    const noIdentifierColumn = idCols.length === 0;

    const vehId = await addVehicle({});
    const v = (
      await db.query(`select * from public.user_vehicles where id = $1`, [vehId])
    ).rows[0];
    const defaultsOk =
      v.has_roadside_coverage === false && v.roadside_provider === null && v.roadside_provider_name === null;

    let providerOk = true;
    for (const p of ["aaa", "insurer", "automaker", "credit_card", "other"]) {
      try {
        await db.query(`update public.user_vehicles set roadside_provider = $1 where id = $2`, [p, vehId]);
      } catch {
        providerOk = false;
      }
    }
    let providerBogusRejected = false;
    try {
      await db.query(`update public.user_vehicles set roadside_provider = 'bogus' where id = $1`, [vehId]);
    } catch {
      providerBogusRejected = true;
    }

    const pkgId = await newPackage("tok-cols4");
    const p = await pkg(pkgId);
    let modeBogusRejected = false;
    try {
      await db.query(`update public.referral_packages set transport_mode = 'bogus' where id = $1`, [pkgId]);
    } catch {
      modeBogusRejected = true;
    }

    const hopId = await newHop(pkgId);
    let ownerBookedAccepted = true;
    try {
      await db.query(`update public.shop_referrals set transport_status = 'owner_booked' where id = $1`, [hopId]);
    } catch {
      ownerBookedAccepted = false;
    }
    let statusBogusRejected = false;
    try {
      await db.query(`update public.shop_referrals set transport_status = 'bogus' where id = $1`, [hopId]);
    } catch {
      statusBogusRejected = true;
    }

    record(
      id,
      name,
      shapeOk && noIdentifierColumn && defaultsOk && p.transport_mode === "shop_arranged" &&
        providerOk && providerBogusRejected && modeBogusRejected && ownerBookedAccepted && statusBogusRejected,
      `shapeOk=${shapeOk}, noIdentifierColumn=${noIdentifierColumn}, defaultsOk=${defaultsOk}, modeDefault=${p.transport_mode}, providerOk=${providerOk}, providerBogusRejected=${providerBogusRejected}, modeBogusRejected=${modeBogusRejected}, ownerBookedAccepted=${ownerBookedAccepted}, statusBogusRejected=${statusBogusRejected}, rows=${JSON.stringify(rows)}`,
    );
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// 2. The token view carries the mode and the coverage AS
//    RECORDED (VIN-matched vehicle); an unmatched VIN serves no
//    coverage rather than another car's.
{
  const id = "token-view-mode";
  const name = "token view shows transport_mode and the VIN-matched coverage as recorded";
  try {
    await addVehicle({ vin: "VIN-AAA", coverage: true, provider: "aaa", name: null });
    await addVehicle({ vin: "VIN-INS", coverage: true, provider: "insurer", name: "Progressive" });
    const pkgId = await newPackage("tok-owner-mode", {
      transport: true,
      mode: "owner_arranged",
      vin: "VIN-INS",
    });
    await newHop(pkgId);
    const view = await tokenView("tok-owner-mode");

    const pkg2 = await newPackage("tok-unmatched", {
      transport: true,
      mode: "owner_arranged",
      vin: "VIN-UNKNOWN",
    });
    await newHop(pkg2);
    const view2 = await tokenView("tok-unmatched");

    const pass =
      view.transport_mode === "owner_arranged" &&
      view.roadside_coverage?.provider === "insurer" &&
      view.roadside_coverage?.provider_name === "Progressive" &&
      view2.transport_mode === "owner_arranged" &&
      view2.roadside_coverage === null;
    record(
      id,
      name,
      pass,
      `view mode=${view.transport_mode}, coverage=${JSON.stringify(view.roadside_coverage)}, unmatched coverage=${JSON.stringify(view2.roadside_coverage)}`,
    );
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// 3. The shop's transport RPC refuses an owner-arranged package:
//    no double dispatch even if a shop surface calls it directly.
{
  const id = "shop-rpc-refuses-owner-arranged";
  const name = "set_referral_transport refuses owner-arranged packages";
  try {
    const pkgId = await newPackage("tok-shop-refused", { transport: true, mode: "owner_arranged" });
    const hopId = await newHop(pkgId);
    await setUid(null);
    await respond("tok-shop-refused", true);
    const set = await setTransport("tok-shop-refused", "arranged", 75);
    const after = await hop(hopId);
    const pass =
      set.ok === false &&
      set.reason === "owner_arranged" &&
      after.transport_status === "requested" &&
      after.transport_charge_stated === null;
    record(id, name, pass, `set=${JSON.stringify(set)}, after=${after.transport_status}/${after.transport_charge_stated}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// 4. The owner advances the owner-arranged thread in order, and
//    only the owner; the shop-arranged branch rejects the owner
//    RPC; 'delivered' is not an owner-set status.
{
  const id = "owner-advances-thread";
  const name = "owner advances owner_booked then picked_up via set_owner_referral_transport, in order, owner only";
  try {
    const pkgId = await newPackage("tok-owner-thread", { transport: true, mode: "owner_arranged" });
    const hopId = await newHop(pkgId);
    await setUid(null);
    await respond("tok-owner-thread", true);

    await setUid(OTHER);
    const denied = await setOwnerTransport(hopId, "owner_booked");

    await setUid(OWNER);
    const skip = await setOwnerTransport(hopId, "picked_up");
    const booked = await setOwnerTransport(hopId, "owner_booked");
    const bookedAgain = await setOwnerTransport(hopId, "owner_booked");
    const picked = await setOwnerTransport(hopId, "picked_up");
    const deliveredTry = await setOwnerTransport(hopId, "delivered");
    const after = await hop(hopId);

    const shopPkg = await newPackage("tok-shop-branch", { transport: true });
    const shopHop = await newHop(shopPkg);
    await setUid(null);
    await respond("tok-shop-branch", true);
    await setUid(OWNER);
    const wrongBranch = await setOwnerTransport(shopHop, "owner_booked");

    const pass =
      denied.ok === false && denied.reason === "not_found_or_not_owner" &&
      skip.ok === false && skip.reason === "invalid_transition" &&
      booked.ok === true && booked.transport_status === "owner_booked" &&
      bookedAgain.ok === false && bookedAgain.reason === "invalid_transition" &&
      picked.ok === true && picked.transport_status === "picked_up" &&
      deliveredTry.ok === false && deliveredTry.reason === "invalid_transport_status" &&
      after.transport_status === "picked_up" &&
      wrongBranch.ok === false && wrongBranch.reason === "not_owner_arranged";
    record(
      id,
      name,
      pass,
      `denied=${JSON.stringify(denied)}, skip=${JSON.stringify(skip)}, booked=${JSON.stringify(booked)}, again=${JSON.stringify(bookedAgain)}, picked=${JSON.stringify(picked)}, deliveredTry=${JSON.stringify(deliveredTry)}, wrongBranch=${JSON.stringify(wrongBranch)}`,
    );
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// 5. The unable fallback: one tap switches a failed shop-arranged
//    request to owner-arranged; the thread reopens at 'requested'
//    and the shop's stated charge is cleared. Switching is
//    refused when the thread is not at 'unable'.
{
  const id = "switch-on-unable";
  const name = "switch_referral_transport_to_owner flips the mode, reopens the thread, and clears the shop charge";
  try {
    const pkgId = await newPackage("tok-switch", { transport: true });
    const hopId = await newHop(pkgId);
    await setUid(null);
    await respond("tok-switch", true);
    await setTransport("tok-switch", "arranged", 75);
    const unable = await setTransport("tok-switch", "unable", null);
    const charged = await hop(hopId);

    await setUid(OWNER);
    const sw = await switchToOwner(hopId);
    const p = await pkg(pkgId);
    const h = await hop(hopId);
    const again = await switchToOwner(hopId);

    const pkg2 = await newPackage("tok-switch-early", { transport: true });
    const hop2 = await newHop(pkg2);
    await setUid(null);
    await respond("tok-switch-early", true);
    await setUid(OWNER);
    const early = await switchToOwner(hop2);

    const pass =
      unable.ok === true &&
      Number(charged.transport_charge_stated) === 75 &&
      sw.ok === true &&
      p.transport_mode === "owner_arranged" &&
      h.transport_status === "requested" &&
      h.transport_charge_stated === null &&
      again.ok === true && again.already === true &&
      early.ok === false && early.reason === "transport_not_unable";
    record(
      id,
      name,
      pass,
      `unable=${JSON.stringify(unable)}, switch=${JSON.stringify(sw)}, pkg mode=${p.transport_mode}, hop=${h.transport_status}/${h.transport_charge_stated}, again=${JSON.stringify(again)}, early=${JSON.stringify(early)}`,
    );
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// 6. Money hygiene at the outcome: an owner-arranged outcome
//    records NO shop transport cost (even if one is passed) and
//    filing it closes the owner thread as delivered. The
//    shop-arranged outcome keeps its separate transport cost.
{
  const id = "outcome-closes-owner-thread";
  const name = "owner-arranged outcome records no transport cost and marks the thread delivered";
  try {
    const pkgId = await newPackage("tok-owner-outcome", { transport: true, mode: "owner_arranged" });
    const hopId = await newHop(pkgId);
    await setUid(null);
    await respond("tok-owner-outcome", true);
    await setUid(OWNER);
    await setOwnerTransport(hopId, "owner_booked");
    await setOwnerTransport(hopId, "picked_up");
    await setUid(null);
    const out = await db.query(
      `select public.submit_referral_outcome('tok-owner-outcome', 'Worn pads', 'Replaced pads', 500, 60) as v`,
    );
    const after = await hop(hopId);

    const shopPkg = await newPackage("tok-shop-outcome4", { transport: true });
    const shopHop = await newHop(shopPkg);
    await respond("tok-shop-outcome4", true);
    await db.query(
      `select public.submit_referral_outcome('tok-shop-outcome4', 'Worn pads', 'Replaced pads', 500, 60) as v`,
    );
    const shopAfter = await hop(shopHop);

    const pass =
      out.rows[0].v.ok === true &&
      Number(after.outcome_cost) === 500 &&
      after.outcome_transport_cost === null &&
      after.transport_status === "delivered" &&
      Number(shopAfter.outcome_transport_cost) === 60;
    record(
      id,
      name,
      pass,
      `outcome=${JSON.stringify(out.rows[0].v)}, owner outcome=${after.outcome_cost}/${after.outcome_transport_cost}, status=${after.transport_status}, shop outcome transport=${shopAfter.outcome_transport_cost}`,
    );
  } catch (error) {
    record(id, name, false, error.message);
  }
}

// 7. Phase 1 / Brief 3 regression: a plain referral with no
//    transport still accepts, files an outcome, and confirms
//    exactly as before, with the mode at its default.
{
  const id = "phase1-regression";
  const name = "plain Phase 1 flow (accept, outcome, owner confirm) is unchanged";
  try {
    const pkgId = await newPackage("tok-regression4");
    const hopId = await newHop(pkgId);
    await setUid(null);
    const acc = await respond("tok-regression4", true);
    const out = await db.query(
      `select public.submit_referral_outcome('tok-regression4', 'Leak', 'Replaced hose', 210) as v`,
    );
    await setUid(OWNER);
    const conf = await db.query(`select public.confirm_referral_completion($1) as v`, [hopId]);
    const after = await hop(hopId);
    const p = await pkg(pkgId);
    const pass =
      acc.ok === true &&
      out.rows[0].v.ok === true &&
      conf.rows[0].v.ok === true &&
      after.status === "completed" &&
      after.transport_status === null &&
      p.transport_mode === "shop_arranged";
    record(id, name, pass, `acc=${JSON.stringify(acc)}, out=${JSON.stringify(out.rows[0].v)}, conf=${JSON.stringify(conf.rows[0].v)}, after=${after.status}, mode=${p.transport_mode}`);
  } catch (error) {
    record(id, name, false, error.message);
  }
}

console.log(JSON.stringify(results));
await db.close();
process.exit(0);
