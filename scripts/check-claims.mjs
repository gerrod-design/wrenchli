#!/usr/bin/env node
/**
 * check-claims.mjs — mechanical claims-register scan for Wrenchli public copy.
 *
 * Scans the public copy surfaces (pages, components, FAQ data, journey map,
 * blog content, llms.txt, agent card, openapi.json, SEO-bearing source, and
 * the shop-talk assistant's allowed-facts config) for patterns flagged in
 * docs/CLAIMS-REGISTER.md.
 *
 * Usage:
 *   node scripts/check-claims.mjs [rootDir]     (default: repo root)
 *   npm run check:claims
 *
 * Exit code 1 if any FAIL rule matches. WARN rules report the register's
 * known open contradictions (R-07, R-08) without failing the gate; when a
 * ruling lands, the losing text is corrected and the rule is promoted to
 * FAIL in the same commit as the register update.
 *
 * When a register truth state changes, update the affected rules here in
 * the same commit as the register entry (see docs/CLAIMS-REGISTER.md).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));

const SCAN_DIRS = ["src/pages", "src/components", "src/data", "src/lib", "src/content", "supabase/functions/_shared"];
const SCAN_FILES = ["index.html", "public/llms.txt", "public/.well-known/agent-card.json", "public/openapi.json"];
const EXTENSIONS = new Set([".tsx", ".ts", ".md", ".txt", ".json", ".html"]);
const SKIP_PATH_PARTS = ["__tests__", ".test.", "src/integrations", "node_modules", "dist"];
// Internal (non-public) surfaces are outside the claims perimeter — same
// convention as scripts/audit-copy.mjs: admin, shop portal, agent flow,
// shadcn primitives, and the API docs page (which uses API field names).
const SKIP_PATTERNS = [/\/ui\//, /\/shop-portal\//, /\/agent\//, /AdminDashboard/, /AdminLogin/, /ShopPortal/, /ShopLogin/, /SecurityStatusPanel/, /\/Developers\./, /OptimizationEngine/, /ApiUsageAnalytics/];

function collect(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) collect(p, out);
    else if ([...EXTENSIONS].some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

const files = [];
for (const d of SCAN_DIRS) collect(join(root, d), files);
for (const f of SCAN_FILES) {
  try {
    if (statSync(join(root, f)).isFile()) files.push(join(root, f));
  } catch { /* surface absent in this tree */ }
}
const targets = files.filter(
  (f) => !SKIP_PATH_PARTS.some((s) => f.includes(s)) && !SKIP_PATTERNS.some((p) => p.test(f)),
);

/** Each rule: register entry, regex, why it fails, optional file-scope, optional per-line allowlist. */
const RULES = [
  // R-03 — funding/traction
  { id: "R-03", sev: "fail", re: /proven traction/i, why: "R-03: no traction exists to call proven (revenue 0, outcomes 0, funding none)." },
  // R-04 — no vetted/certified/verified network or badge
  { id: "R-04a", sev: "fail", re: /\bvetted\b/i, why: "R-04: there is no vetted shop network; design partners only." },
  { id: "R-04b", sev: "fail", re: /certified (shops|network|partners)/i, why: "R-04: there is no certification program." },
  { id: "R-04c", sev: "fail", re: /Wrenchli Verified/, why: "R-04: the 'Wrenchli Verified' consumer badge is retired; no verification program exists." },
  // R-15 — no shop software integrations or credential collection
  { id: "R-15a", sev: "fail", re: /shop management system \(SMS\) credentials/i, why: "R-15: Wrenchli never collects shop SMS credentials." },
  { id: "R-15b", sev: "fail", re: /shop management system API keys/i, why: "R-15: Wrenchli never collects shop SMS API keys." },
  { id: "R-15c", sev: "fail", re: /webhook signatures from shop management/i, why: "R-15: no shop integrations or webhooks exist." },
  { id: "R-15d", sev: "fail", re: /shop API credentials/i, why: "R-15: Wrenchli holds no shop API credentials." },
  // R-02 — no present-tense revenue
  { id: "R-02a", sev: "fail", re: /Revenue comes from partners whose products/i, why: "R-02: revenue is zero; the model must be stated as a model." },
  { id: "R-02b", sev: "fail", re: /We make money when shops make money/i, why: "R-02: revenue is zero; present-tense revenue claim." },
  // Operating-tense program claims while R-01 (outcomes) is zero — audited phrases, Dec 20 2026
  { id: "R-01a", sev: "fail", re: /Partner shops receive the referral/i, why: "R-01: referral flow has not run; state it as the pilot flow for founding partners." },
  { id: "R-01b", sev: "fail", re: /Participating shops receive referrals/i, why: "R-01: referral flow has not run; llms.txt must carry the enrolling-now framing." },
  { id: "R-01c", sev: "fail", re: /published range is the ceiling\. For the agreed scope, your price stays within/i, why: "R-06: the range commitment is a term a founding partner agrees to at joining, not a standing condition of a live program." },
  { id: "R-01d", sev: "fail", re: /condition of listing/i, why: "R-04/R-06: nothing is listed; warranty and terms are founding terms agreed at joining." },
  { id: "R-01e", sev: "fail", re: /condition of staying listed/i, why: "R-01/R-04: nothing is listed and no outcome report has been filed." },
  { id: "R-01f", sev: "fail", re: /every partner is approved individually/i, why: "R-04: 'approved' reads as vetted; founding partners join by direct conversation." },
  { id: "R-01g", sev: "fail", re: /pre-qualified leads/i, why: "R-01: no leads have flowed; customers are pre-assessed, not pre-qualified." },
  { id: "R-01h", sev: "fail", re: /We track our symptom-to-repair match rate/i, why: "R-01/R-13: no verified outcomes exist, so no match rate exists to track." },
  { id: "R-01i", sev: "fail", re: /Accuracy Tracked/, why: "R-01: see R-01h." },
  { id: "R-01j", sev: "fail", re: /Completed work builds your record/i, why: "R-01: no completed referred work exists yet; the record builds as the pilot runs." },
  { id: "R-01k", sev: "fail", re: /hold that rate in writing/i, why: "R-06: founding shops GET the rate in writing before anything is charged; none hold signed terms yet." },
  { id: "R-01l", sev: "fail", re: /takes a Wrenchli referral agrees, in writing, to three things\. First/i, why: "R-01/R-06: no shop has taken a referral; the standard is agreed before a founding shop's first referral." },
  // R-13 — Verified Score is not live
  { id: "R-13a", sev: "fail", re: /Shops with higher scores appear earlier/i, why: "R-13: no scores exist; ranking by score is future tense until launch." },
  { id: "R-13b", sev: "fail", re: /Compute shop performance scores used to rank/i, why: "R-13: no performance scores are computed; zero confirmed outcomes." },
  { id: "R-13c", sev: "fail", re: /are computed from confirmed repair outcomes and are visible to consumers/i, why: "R-13: no metrics are computed or visible to consumers." },
  { id: "R-13d", sev: "fail", re: /Contributes to the shop's Verified performance score/i, why: "R-13: no Verified Score exists to contribute to." },
  // R-14 — no lending partner signed
  { id: "R-14", sev: "fail", re: /Enable repair financing through our lending partners/i, why: "R-14: no lending partner is signed; financing must be stated conditionally." },
  // H3 — survey research is not traction (Investors page only)
  { id: "R-03b", sev: "fail", re: /Early Traction/, only: "src/pages/Investors.tsx", why: "R-03: pre-launch survey research is not traction; the section is titled Pre-Launch Research." },
  // R-09 — 'diagnose' banned in Wrenchli's own claims. Prose only: in code
  // files the rules test string literals and JSX text, never identifiers,
  // because 'diagnosis' is also a data-model field name in the product.
  // Allowances: DTC nomenclature ('diagnostic code' — the adjective form is
  // not matched), denials, and comparisons to a professional's diagnosis.
  // Exempt: public/openapi.json (API field/endpoint nomenclature, e.g.
  // /api-diagnose — a naming question tracked separately in the register)
  // and src/pages/DamageDiagnosis.tsx (the damage-photo feature's name,
  // predates this process; flagged for Gerrod, not silently exempted from
  // the monthly human re-audit).
  { id: "R-09a", sev: "fail", prose: true, re: /\bdiagnos(?:is|e|es|ed|ing)\b/i, allow: [/professional diagnosis/i, /not a diagnosis/i, /never presented as a diagnosis/i, /does not provide professional diagnostic/i], why: "R-09: Wrenchli does not diagnose; use 'symptom assessment' / 'likely causes'." },
  { id: "R-09b", sev: "fail", prose: true, re: /\bAI diagnostics?\b/i, why: "R-09: 'AI diagnostics' is a banned claim form; use 'symptom assessment'." },
  { id: "R-09c", sev: "fail", prose: true, re: /\binstant AI diagnostics?\b/i, why: "R-09: see R-09b." },
  { id: "R-09d", sev: "fail", prose: true, re: /\bdiagnose your\b/i, why: "R-09: see R-09a." },
  // Open contradictions — warnings until Gerrod rules (R-07, R-08)
  { id: "R-07a", sev: "warn", re: /only when the shop confirms it is completed/i, only: "shop-talk-config.ts", why: "R-07 OPEN: assistant states shop-confirmation trigger; the published standard is OWNER confirmation. Awaiting Gerrod's ruling (audit K1)." },
  { id: "R-07b", sev: "warn", re: /14-day dispute window/i, only: "shop-talk-config.ts", why: "R-07 OPEN: assistant states a 14-day dispute window; the published standard is 30 days. Awaiting Gerrod's ruling (audit K2)." },
  { id: "R-08", sev: "warn", re: /pre-populate/i, only: "src/pages/Privacy.tsx", why: "R-08 OPEN: privacy policy describes repair-order pre-population; the Stage 1 design sends no owner name/contact/VIN and pre-populates nothing. Awaiting Gerrod's ruling (audit G3)." },
];

const R09_EXEMPT = ["public/openapi.json", "src/pages/DamageDiagnosis.tsx"];

/** Prose fragments of a line: raw line for prose files; string-literal
 *  contents and JSX text for code files (never identifiers). A fragment
 *  counts as prose only if it reads as copy: JSX text with 2+ words, or a
 *  string literal with 3+ words once ${...} interpolations are stripped.
 *  Single tokens (DOM ids, URL params, endpoint names, import paths, type
 *  values) are nomenclature, not claims. */
function proseFragments(line, file) {
  if (/\.(md|txt)$/.test(file)) return [line];
  if (/^\s*import\s/.test(line) || /console\.(error|log|warn|info)/.test(line)) return [];
  const words = (s) => s.replace(/\$\{[^}]*\}/g, " ").trim().split(/\s+/).filter(Boolean).length;
  const frags = [];
  for (const m of line.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`/g)) {
    const frag = m[1] ?? m[2] ?? m[3] ?? "";
    if (words(frag) >= 3) frags.push(frag);
  }
  for (const m of line.matchAll(/>([^<{}]+)</g)) {
    if (words(m[1]) >= 2) frags.push(m[1]);
  }
  return frags;
}

let fails = 0;
let warns = 0;
for (const file of targets) {
  const rel = relative(root, file);
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      if (rule.only && !rel.includes(rule.only)) continue;
      let haystacks = [line];
      if (rule.prose) {
        if (R09_EXEMPT.some((x) => rel.endsWith(x))) continue;
        haystacks = proseFragments(line, file);
      }
      const hit = haystacks.find(
        (h) => rule.re.test(h) && !(rule.allow && rule.allow.some((a) => a.test(h))),
      );
      if (hit === undefined) continue;
      const tag = rule.sev === "fail" ? "FAIL" : "WARN";
      if (rule.sev === "fail") fails++;
      else warns++;
      console.log(`${tag} [${rule.id}] ${rel}:${i + 1} — ${rule.why}`);
      console.log(`     ${line.trim().slice(0, 180)}`);
    }
  });
}

console.log(`\ncheck-claims: scanned ${targets.length} files under ${root}`);
if (warns) console.log(`check-claims: ${warns} warning(s) — open register contradictions (R-07/R-08), not gate-blocking.`);
if (fails) {
  console.log(`check-claims: FAIL — ${fails} register violation(s). See docs/CLAIMS-REGISTER.md.`);
  process.exit(1);
}
console.log("check-claims: PASS — no register violations.");
