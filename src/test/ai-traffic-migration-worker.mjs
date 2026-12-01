/**
 * PGlite worker for the AI-traffic recorder migration
 * (20261201150000_ai_traffic_hits.sql). Runs in a Node child process
 * because this repo's Vitest environment is jsdom while PGlite needs a
 * Node filesystem. Prints one JSON line per scenario result.
 *
 * Scenarios:
 *  S1 the table has exactly the four brief fields (agent, class, path, day)
 *  S2 anon can INSERT the exact payload shape the middleware sends
 *  S3 anon cannot read rows back (no SELECT privilege / no policy)
 *  S4 anon cannot UPDATE or DELETE
 *  S5 a class outside ('crawler','user_directed') is rejected by the CHECK
 *  S6 the inserted row is present with exactly the four expected values
 */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: Boolean(pass), detail: String(detail) });
}

const db = new PGlite();
try {
  // Supabase provides the anon role; a bare PostgreSQL does not.
  await db.exec(`create role anon nologin;`);
  await db.exec(
    readFileSync(
      new URL(
        "../../supabase/migrations/20261201150000_ai_traffic_hits.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
} catch (error) {
  console.error(`migration replay failed: ${error.message}`);
  process.exit(1);
}

async function trySql(sql, params = []) {
  try {
    await db.query(sql, params);
    return null;
  } catch (e) {
    return e.message;
  }
}

// S1: exactly four columns with the brief's names.
{
  const { rows } = await db.query(
    `select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_traffic_hits'
      order by ordinal_position`,
  );
  const cols = rows.map((r) => r.column_name);
  record(
    "S1",
    "exactly four columns (agent, class, path, day)",
    JSON.stringify(cols) === JSON.stringify(["agent", "class", "path", "day"]),
    `columns=${cols.join(",")}`,
  );
}

// S2: anon INSERT of the middleware's exact payload shape.
{
  await db.exec("set role anon;");
  const err = await trySql(
    `insert into public.ai_traffic_hits (agent, class, path, day)
     values ($1, $2, $3, $4)`,
    ["GPTBot", "crawler", "/costs/brake-pads", "2026-12-01"],
  );
  record("S2", "anon insert succeeds", err === null, err ?? "inserted");
}

// S3: anon cannot read rows back.
{
  let readErr = null;
  let count = null;
  try {
    const { rows } = await db.query(`select count(*)::int as n from public.ai_traffic_hits`);
    count = rows[0].n;
  } catch (e) {
    readErr = e.message;
  }
  record(
    "S3",
    "anon cannot read rows back",
    readErr !== null || count === 0,
    readErr ? `select error: ${readErr}` : `select returned count=${count}`,
  );
}

// S4: anon cannot UPDATE or DELETE.
{
  const upErr = await trySql(`update public.ai_traffic_hits set agent = 'x'`);
  const delErr = await trySql(`delete from public.ai_traffic_hits`);
  record(
    "S4",
    "anon cannot update or delete",
    upErr !== null && delErr !== null,
    `update=${upErr ?? "ALLOWED"} delete=${delErr ?? "ALLOWED"}`,
  );
  await db.exec("reset role;");
}

// S5: CHECK rejects a class outside the two allowed values (as owner).
{
  const err = await trySql(
    `insert into public.ai_traffic_hits (agent, class, path, day)
     values ('GPTBot', 'bogus', '/', '2026-12-01')`,
  );
  record("S5", "invalid class rejected by CHECK", err !== null, err ?? "inserted (BAD)");
}

// S6: exactly one row, with exactly the four expected values.
{
  const { rows } = await db.query(
    `select agent, class, path, day::text as day from public.ai_traffic_hits`,
  );
  const ok =
    rows.length === 1 &&
    rows[0].agent === "GPTBot" &&
    rows[0].class === "crawler" &&
    rows[0].path === "/costs/brake-pads" &&
    rows[0].day === "2026-12-01";
  record("S6", "one row with the four expected values", ok, JSON.stringify(rows));
}

for (const r of results) console.log(JSON.stringify(r));
const failed = results.filter((r) => !r.pass);
process.exit(failed.length ? 2 : 0);
