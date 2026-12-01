/**
 * Production-shaped round-trip worker for the AI-traffic recorder
 * (fix, 2026-12-01). Runs in a Node child process (this repo's Vitest
 * environment is jsdom; this worker needs real HTTP and PGlite's Node
 * filesystem access). Prints one JSON line per scenario result.
 *
 * Why this exists: the first ship's recorder never wrote a row in
 * production and the build tests could not see it, because they mocked
 * fetch synchronously. Here the write path has NO mock:
 *  - the REAL middleware.ts is bundled with esbuild and imported;
 *  - it talks over REAL HTTP to a local server behaving like PostgREST:
 *    apikey checked, inserts into a REAL PostgreSQL (PGlite) running the
 *    REAL migration, as the anon role (INSERT-only RLS applies);
 *  - the server answers with 250ms of latency, which creates the
 *    response-closing race: with a detached fire-and-forget fetch, the
 *    handler resolves BEFORE the row lands and R1 fails; with the
 *    awaited bounded write, the row has landed when the handler resolves.
 *
 * Scenarios:
 *  R1 the race: GPTBot, 250ms latency — at handler resolution, exactly
 *     one row with the exact four fields is already in the table.
 *  R2 a normal browser request writes nothing.
 *  R3 fail open: server answers 500 — response unchanged, no row.
 *  R4 bounded wait: server hangs 5s — handler resolves promptly anyway
 *     (the ~800ms write timeout), response normal, no row.
 *
 * Env knobs for diagnosis runs: ROUNDTRIP_SET_ANON_KEY=1 additionally
 * sets SUPABASE_ANON_KEY (the name the pre-fix code looked up), which
 * separates the env-name defect from the race defect on old code.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { PGlite } from "@electric-sql/pglite";

const TEST_KEY = "roundtrip-test-key";
const GPTBOT_UA =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)";
const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: Boolean(pass), detail: String(detail) });
}

// --- real PostgreSQL with the real migration -----------------------------
const db = new PGlite();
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

let insertQueue = Promise.resolve();
function insertAsAnon(body) {
  insertQueue = insertQueue.then(async () => {
    await db.exec("set role anon;");
    try {
      await db.query(
        `insert into public.ai_traffic_hits (agent, class, path, day)
         values ($1, $2, $3, $4)`,
        [body.agent, body.class, body.path, body.day],
      );
    } finally {
      await db.exec("reset role;");
    }
  });
  return insertQueue;
}

async function getRows() {
  const { rows } = await db.query(
    `select agent, class, path, day::text as day from public.ai_traffic_hits order by path`,
  );
  return rows;
}

// --- a local PostgREST-shaped HTTP server --------------------------------
const server = createServer((req, res) => {
  if (req.method !== "POST" || !req.url?.startsWith("/rest/v1/ai_traffic_hits")) {
    res.writeHead(404).end();
    return;
  }
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (req.headers.apikey !== TEST_KEY) {
      res.writeHead(401, { "content-type": "application/json" }).end("{}");
      return;
    }
    const body = JSON.parse(raw);
    if (body.path === "/fail500") {
      setTimeout(() => res.writeHead(500).end("{}"), 50);
      return;
    }
    if (body.path === "/hang") {
      const t = setTimeout(() => {
        if (!res.destroyed) res.writeHead(201).end();
      }, 5000);
      t.unref?.();
      return;
    }
    // Real latency first (this is the race), then insert, then 201.
    setTimeout(() => {
      insertAsAnon(body).then(
        () => {
          if (!res.destroyed) res.writeHead(201).end();
        },
        (err) => {
          if (!res.destroyed)
            res
              .writeHead(400, { "content-type": "application/json" })
              .end(JSON.stringify({ message: String(err) }));
        },
      );
    }, 250);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

// --- env: the project's real variable names, pointed at the local server -
process.env.SUPABASE_URL = baseUrl;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = TEST_KEY;
delete process.env.VITE_SUPABASE_ANON_KEY;
delete process.env.VITE_SUPABASE_URL;
if (process.env.ROUNDTRIP_SET_ANON_KEY === "1") {
  process.env.SUPABASE_ANON_KEY = TEST_KEY;
} else {
  delete process.env.SUPABASE_ANON_KEY;
}

// --- the real middleware, bundled and imported ----------------------------
const outDir = mkdtempSync(join(tmpdir(), "ai-traffic-mw-"));
const bundlePath = join(outDir, "middleware.mjs");
await build({
  entryPoints: [new URL("../../middleware.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: bundlePath,
  logLevel: "silent",
});
const { default: middleware } = await import(bundlePath);

// Silence the recorder's expected fail-open logging during R3/R4.
const realError = console.error;
console.error = () => {};

async function clearTable() {
  await db.exec(`delete from public.ai_traffic_hits;`);
}

// R1: the race.
{
  await clearTable();
  const res = await middleware(
    new Request("https://wrenchli.net/blog/roundtrip-article", {
      headers: { "user-agent": GPTBOT_UA },
    }),
  );
  const found = await getRows();
  const today = new Date().toISOString().slice(0, 10);
  const ok =
    res.headers.get("x-middleware-next") === "1" &&
    found.length === 1 &&
    found[0].agent === "GPTBot" &&
    found[0].class === "crawler" &&
    found[0].path === "/blog/roundtrip-article" &&
    found[0].day === today;
  record(
    "R1",
    "row landed by handler resolution despite 250ms write latency",
    ok,
    `rows=${JSON.stringify(found)}`,
  );
}

// R2: browser writes nothing.
{
  await clearTable();
  const res = await middleware(
    new Request("https://wrenchli.net/", {
      headers: { "user-agent": CHROME_UA },
    }),
  );
  await new Promise((r) => setTimeout(r, 400));
  const found = await getRows();
  record(
    "R2",
    "normal browser request writes nothing",
    res.headers.get("x-middleware-next") === "1" && found.length === 0,
    `rows=${found.length}`,
  );
}

// R3: fail open on a rejected write.
{
  await clearTable();
  const res = await middleware(
    new Request("https://wrenchli.net/fail500", {
      headers: { "user-agent": GPTBOT_UA },
    }),
  );
  const found = await getRows();
  record(
    "R3",
    "500 from the table leaves the response normal and writes nothing",
    res.headers.get("x-middleware-next") === "1" && found.length === 0,
    `rows=${found.length}`,
  );
}

// R4: bounded wait on a hung write.
{
  await clearTable();
  const started = Date.now();
  const res = await middleware(
    new Request("https://wrenchli.net/hang", {
      headers: { "user-agent": GPTBOT_UA },
    }),
  );
  const elapsed = Date.now() - started;
  const found = await getRows();
  record(
    "R4",
    "hung write is bounded by the timeout; response normal",
    res.headers.get("x-middleware-next") === "1" && elapsed < 2500 && found.length === 0,
    `elapsed=${elapsed}ms rows=${found.length}`,
  );
}

console.error = realError;
server.close();
await db.close();
for (const r of results) console.log(JSON.stringify(r));
process.exit(results.some((r) => !r.pass) ? 2 : 0);
