# Merge Gap Analysis — umtknewapp-master → merge-main

Date: 2026-09-03 · Method: `diff -rq` on `client/src` + `server/src`, plus targeted grep for
`monetization` / `exchangeRates` / `exchange_rates` / `wanted` usage in both trees.

## Summary

| Check | Result |
|---|---|
| Files only in newapp (client/src) | **0** — every newapp client file exists in merge-main |
| Files only in newapp (server/src) | **0** — every newapp server file exists in merge-main |
| Files present in both but content differs | client/src **46**, server/src **36** (mostly intentional — merge-main keeps its live/fixed versions) |
| Extra files only in merge-main | `ShareMenu.jsx`, test suites, `server/src/migrations/` (correct) |
| Monetization core (server) | ✅ already merged — `public.js` + `agent.js` both call `getMonetizationConfig()`/`isEffectivelyPaid()`; libs `monetization.js` + `exchangeRates.js` are byte-identical in both projects |

So nothing is "missing as a file" anymore — the remaining work is **feature content inside
shared files** that exists in newapp but was never ported. Three gaps found.

---

## Gap 1 — 🛒 Public "Wanted" submission form on the website (missing UI)

- **newapp has** — `client/src/pages/public/SiteContact.jsx`: full section
  "🛒 ဝယ်လိုသည့် စာရင်း တင်ရန် (Wanted)" that POSTs `/api/public/wanted`
  (buyer purpose/type/location/budget form + toast on success).
- **merge-main has** — no wanted section anywhere on the public site
  (`SiteContact.jsx` clean; grep for `wanted|ဝယ်လို` in public pages → nothing).
- **Already merged (no work needed)** — server endpoint `POST /api/public/wanted`
  (auto-creates a Client-CRM lead) and the admin page `/app/wanted` (WantedPage + nav badge).
- **Work needed**: port the wanted form UI into merge-main's `SiteContact.jsx`
  (or its own page), matching merge-main's existing form conventions.

## Gap 2 — 💱 Exchange-rate setting + admin editor + currency-aware price alerts

This is the main leftover of the `exchangeRates`/`monetization` work the user flagged.

- `server/src/lib/exchangeRates.js` — ✅ identical in both projects (`DEFAULT_EXCHANGE_RATES`,
  `getExchangeRates()`, `priceToKyat()`, `currencySymbol()`, `priceTextFor()`) but **unused in
  merge-main server** (only imported by identical `agent.js`).
- **newapp server `routes/settings.js`** adds an `exchange_rates` JSON default
  (`{"USD":2900,"THB":85,...}`) — **merge-main settings defaults lack the key**, and the live DB
  `settings` table has no `exchange_rates` row either (verified).
- **newapp client `AdminPanel.jsx`** has the admin editor: "💰 ငွေလဲနှုန်း (Exchange Rates)" input
  grid (USD/THB/CNY/SGD/EUR/JPY → MMK), saved as the JSON setting — **merge-main AdminPanel has 0
  references** (no CURRENCIES list, no exchange UI).
- **newapp `lib/propertyAlerts.js`** is currency-aware: `SELECT ... p.currency`, compares
  `priceToKyat(p.price, p.currency)` against the alert max in kyat, and emails the matched price via
  `priceTextFor()`. **merge-main `propertyAlerts.js` assumes everything is MMK** — raw number
  comparison and hardcoded `...သိန်း` text, so a USD/THB listing would match/format wrongly.
- DB: `properties.currency` column exists in merge-main ✅ (data can already be foreign currency).

**Work needed (port newapp's version, don't blind-copy — merge-main may hold newer fixes in other
parts of the same file):**
1. Add `exchange_rates` JSON default to merge-main `routes/settings.js` + seed it into the live DB.
2. Add the Exchange Rates editor + `CURRENCIES` to merge-main `AdminPanel.jsx` (+ lang-en keys).
3. Re-apply the currency conversion block to `lib/propertyAlerts.js` (async `matches`, kyat
   conversion, `priceTextFor` in alert text).

## Gap 3 — 👤 Paid-plan management UI for users (admin)

- **newapp `AdminPanel.jsx`** shows a `plan_tier` badge on each user (paid + not-expired) and an
  editor dialog (`plan_tier: free|paid`, `plan_until`) → `PUT /api/admin/users/:id`.
- **merge-main AdminPanel** — 0 references to `plan_tier`/`plan_until`.
- Server is ready: `users.plan_tier` / `users.plan_until` columns exist in the live DB and in
  migration 003; `public.js`/`agent.js` already enforce paid gating via `isEffectivelyPaid()`.
- **Work needed**: port the plan badge + editor UI into merge-main's user management
  (AdminPanel), and make sure the merge-main admin `users/:id` PUT route accepts/stores the plan
  fields.

---

## Intentional differences (NOT merge candidates — keep merge-main's version)

The 46 + 36 differing shared files are mostly merge-main's newer/live-tested code
(hydration shell, watermarks, branding, mail, rate limiting, AI parse, etc.). Re-merging them
blindly from newapp would reintroduce fixed bugs. Revisit only if a specific newapp feature inside
one of those files is requested.

## Suggested order

1. Gap 1 (wanted form) — endpoint + admin page exist; smallest, closes the last public hole.
2. Gap 2 (exchange rates) — the flagged monetization-related work; needs settings + admin UI +
   propertyAlerts.
3. Gap 3 (plan editor) — finishing touch for the paid model already enforced server-side.

---

## ✅ Update — all three gaps completed (2026-09-03, same day, each commit-tested)

| Gap | Commit | Status / verification |
|---|---|---|
| 1 — 🛒 Wanted form | `ad41d37` | SiteContact.jsx wanted section + lang-en keys · live E2E (row + auto Client-CRM lead) · tests 46/46 |
| 2 — 💱 Exchange rates | `d268d7f` | settings default + DB seed · AdminPanel editor · propertyAlerts currency-aware (`priceToKyat`/`priceTextFor`) · functional test USD 100 → 111,100 kyat |
| 3 — 👤 Plan editor | `9a26ffd` | admin users GET/PUT plan fields · AdminPanel badge + Plan dialog · monetization gating wired |

Re-checked 2026-09-03 17:xx — file-level diff still shows **0 files only in newapp**;
monetization.js / exchangeRates.js still byte-identical; `isEffectivelyPaid()` used in the same
route files on both sides. Nothing remains open from this analysis.
