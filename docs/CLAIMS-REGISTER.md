# Wrenchli Claims Register

The single source of truth for what Wrenchli may claim in public. Every public
surface — marketing pages, partner and shop pages, legal pages, the FAQ, the
investors page, blog posts, `public/llms.txt`, `public/.well-known/agent-card.json`,
`public/openapi.json`, SEO meta, and assistant configuration copy — must agree
with this register. If copy and this register disagree, the copy is wrong until
Gerrod changes the register.

**How it is enforced**

1. `scripts/check-claims.mjs` (run: `npm run check:claims`) mechanically scans
   the public copy surfaces for the flagged patterns below. It runs at every
   ship gate for any public surface: a FAIL blocks the ship.
2. Every ship gate for a public surface carries a claims-register diff line:
   which register entries the change touches, and confirmation that the copy
   matches the register's current truth states (producer is never the checker
   of that line).
3. A monthly re-audit (first Monday, Wrenchli agent operating cadence) re-runs
   the full-surface audit against this register.
4. When a truth state changes, the register entry, its change-log line, and
   any affected rules in `scripts/check-claims.mjs` are updated in the same
   commit. Copy that was previously flagged may become true; copy that was
   true may become false. Both directions get re-checked.

**Last updated:** 2026-12-20 (seeded from the Dec 20, 2026 partner claims audit)

---

## Truth states

### R-01 — Confirmed repair outcomes: ZERO
- **May say:** the pilot is enrolling founding shops; the first referred repairs are still ahead of us; outcome reports are what shops *agree* to file.
- **May not say:** anything that states or implies a referred repair has completed, an outcome report has been filed, a match rate exists, or shops are ranked by outcomes — in present tense.
- **Trigger that changes it:** the first owner-confirmed completed repair recorded in production. Update this entry with the count and the date; counts in copy must match the production count.

### R-02 — Revenue: ZERO
- **May say:** the business model, stated as a model ("the model is…", "once partners are signed…").
- **May not say:** present-tense revenue ("revenue comes from…", "we make money when…") or any traction claim built on revenue.
- **Trigger:** the first Partner Standard fee actually charged to a shop.

### R-03 — Funding: NONE raised; pre-seed; actively seeking investors
- **May say:** pre-seed, raising now, pre-launch research labeled as research.
- **May not say:** "proven traction" or any phrase implying funding, revenue, or usage that does not exist.
- **Trigger:** a signed term sheet / first close.

### R-04 — Shop network: DESIGN PARTNERS ONLY
- Steve's European Automotive is the first design partner. There is no vetted,
  certified, or verified shop network, and no verification program. The
  "Wrenchli Verified" badge is retired from consumer display (Dec 20, 2026);
  partner shops display as "Pilot Partner" / "New Partner".
- **May say:** founding partners join one at a time through direct conversation; founding terms are agreed in writing before a shop's first referral.
- **May not say:** "vetted", "certified", or "verified" shops or network; listing conditions stated as currently enforced across a network.
- **Trigger:** a signed partner agreement plus a written verification standard that has actually been applied to at least one shop — both, not either.

### R-05 — Pilot availability: OPEN NATIONALLY
- **May say:** the referral pilot is open nationally; referrals happen wherever participating shops have joined.
- **May not say:** any city-gated, paused, or waitlist framing of the pilot.
- **Trigger:** a Gerrod decision to gate the pilot, recorded here with its date.

### R-06 — Partner Standard terms (the fee model)
- $50 per **owner-confirmed** completed repair; first five referred repairs free; $299/month cap; founding rate and cap locked 24 months; the fee is never a percentage of the repair bill. A 90-day waiver exists **only** for the first 2–3 design partners, in exchange for signed data rights, confirmation participation, and automatic conversion. No blanket freemium.
- Founding terms (range commitment, 12-month/12,000-mile warranty declaration) are things a founding partner **agrees to in writing before its first referral** — copy must keep them in that conditional, at-joining form until R-01 changes.
- **Trigger:** any change to these terms by Gerrod's decision, recorded here first.

### R-07 — Counting trigger and dispute window — OPEN CONTRADICTION
- Published standard (all public pages, and this register): a repair counts **only when the car owner confirms it**; a counted completion disputed **within 30 days** is removed from the count.
- **Known defect, awaiting Gerrod's ruling:** the shop-talk assistant's allowed-facts config (`supabase/functions/_shared/shop-talk-config.ts`) tells shops the opposite on both points (shop confirmation; 14-day window). Audit items K1/K2. `check-claims.mjs` reports these as warnings until the ruling lands and the losing text is corrected.
- **Trigger:** Gerrod's ruling; then the register, the pages, and the assistant config are aligned in one commit and the warnings become hard failures.

### R-08 — What a shop receives (Stage 1 package) — OPEN CONTRADICTION
- The pilot design (Stage 1 package): the shop receives the vehicle and the concern — vehicle details, symptom description, likely causes, fair cost range — **never** the owner's name, contact details, or VIN. After acceptance, the owner contacts the shop directly. No repair order is pre-populated.
- **Known defect, awaiting Gerrod's ruling:** the privacy policy (§§5–6) still describes name/contact/VIN being sent to the shop and a repair order being pre-populated. Audit item G3; the Stage 1 design is the version the pilot pages and the assistant config already state. `check-claims.mjs` reports the privacy wording as a warning until the ruling lands.
- **Trigger:** Gerrod's ruling; then the privacy policy is corrected to the winning design in one commit and the warning becomes a hard failure.

### R-09 — "Diagnose" is banned in Wrenchli's own claims
- Wrenchli does not diagnose and never claims to. Allowed: "diagnostic trouble code" / "diagnostic code" (the literal name of a DTC), and denials ("does not provide professional diagnostic services", "not a professional inspection").
- **Known nomenclature exemptions (tracked, not forgotten):** the public API's field and endpoint names (`diagnosis`, `/api-diagnose` in public/openapi.json) and the damage-photo feature's name (DamageDiagnosis) use the word as nomenclature, not as a claim. `check-claims.mjs` exempts exactly those two surfaces for this rule; the monthly re-audit reviews them by eye. Renaming either is a product/API decision for Gerrod, separate from copy.
- **Trigger:** none. This is a standing language rule, not a state.

### R-10 — MOTOR: NOT LICENSED (evaluation only)
- MOTOR data has been evaluated in a sandbox. No license is signed; MOTOR is not integrated and must never be presented as a data source of the live product.
- **Trigger:** a signed MOTOR license. Naming/attribution rights are whatever the license grants — check the license before any public mention.

### R-11 — Smartcar: NOT ON PRODUCTION
- Smartcar is integrated on the dev staging project only (wrenchli-dev). No production vehicle is connected through Wrenchli. Connected-car copy may describe the Garage design only in future/conditional form.
- **Trigger:** the production ship of the Smartcar integration plus the first live production connection.

### R-12 — NHTSA: LIVE
- NHTSA vPIC VIN decode and the recalls API are live in the product, and a weekly sensing feed runs. This one may be stated in present tense.
- **Trigger:** if the integration is removed or the feed stops, this entry is corrected the same day.

### R-13 — Verified Score: NOT LIVE
- The Verified Score is a design. A score can only exist after a shop has at least 5 owner-confirmed outcomes (R-01: zero). No shop has a score; no shop is ranked by score in consumer results.
- **Trigger:** the first shop reaching 5 owner-confirmed outcomes, plus a launch decision recorded here.

### R-14 — Repair financing: NO LENDING PARTNER SIGNED
- **May say:** financing is in its onboarding state; no partner is presented until one is signed; any partner will be named at the point of application before anything is shared.
- **May not say:** "our lending partners" or any present-tense financing arrangement.
- **Trigger:** a signed lending partner agreement; the partner is then named where the register entry is updated.

### R-15 — Shop software integrations: NONE EXIST
- Wrenchli does not connect to any shop management system, does not collect or store shop SMS credentials or API keys, and receives no shop webhooks. The privacy policy states this affirmatively (Dec 20, 2026 fix).
- **Trigger:** a real integration shipping — at which point the privacy policy is updated *before or with* the launch, never after.

### R-16 — Price ranges
- Published ranges come from Wrenchli's graded price book (only SOUND-graded entries are served) and are planning information: not a quote, a bid, or a guaranteed price. A shop prices the actual job after a hands-on look. Outcome reports will inform ranges only once R-01 changes.
- **Trigger:** none standing; the grading rule changes only by Gerrod's decision.

---

## Flagged patterns (enforced by `scripts/check-claims.mjs`)

Hard failures while the states above hold: "proven traction"; "vetted" /
"certified" network language and the "Wrenchli Verified" consumer badge;
shop-management-system credential or API-key collection claims; present-tense
partner revenue; the audited operating-tense phrases for the referral flow,
outcome loop, scoring/ranking, and listing conditions (see the Dec 20, 2026
audit); "diagnos*" in Wrenchli's own claims outside the R-09 allowances.

Warnings (open contradictions, R-07/R-08): the shop-talk assistant's
shop-confirmation trigger and 14-day dispute window; the privacy policy's
pre-population data-flow wording.

## Change log

- 2026-12-20 — Register created and seeded from the Dec 20, 2026 partner
  claims audit (49 claims: 14 supported, 25 overstated, 10 unsupported).
  Approved replacement copy shipped the same day in the
  `fix/partner-claims-pass-2026-12-20` batch. R-07 and R-08 opened as
  contradictions awaiting Gerrod's rulings (audit K1, K2, G3).
