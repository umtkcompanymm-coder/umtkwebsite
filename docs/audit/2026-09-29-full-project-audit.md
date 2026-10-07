# UMTK Real Estate — Master Full-Project Audit

- **Target:** https://www.umtkrealestate.com (production) · audit performed against the **local working copy** `umtknewapp-master` (branch `master`)
- **Date:** 2026-09-29 · **Revision audited:** working tree at commit `3c37d1f` + 3 unpushed local commits + 1 uncommitted change set (see §Inventory → Repo state)
- **Method:** static review of source/migrations/config/CI + existing test suites. **No production probing, no data access, no code/DB/config change** (R2). Every finding carries `file:line` evidence (R4) and secrets are never printed (R5).
- **Confidence policy:** anything not directly verified is marked `Suspected`, `Partial`, or `Not Audited` (R3). No guessing.
- **Tools used:** `git ls-files`, `grep`, file reads, `npm audit --omit=dev`, existing test suites (`client` vitest 631/631 ✓, `server` node:test 595/595 ✓, `vite build` ✓).

> ⚠️ **Repo state matters for this report.** Production currently serves an **older bundle** (`/assets/index-BHI4hOfl.js`, admin chunk `AdminPanel-a600PAjb.js`) than this working copy — three commits (signup-OTP hardening, the Settings → API Keys single-home + removed admin Email tab, the portal popup) and the uncommitted sidebar-page change are **not deployed**. Findings that depend on deployment state are flagged.

---

## A. Executive Summary

**Overall risk rating: Medium** (production-readiness: **conditional** — see the gate list at the end).

The project is **unusually well-hardened for its size** and shows the product of previous audits (finding IDs `F-01…F-07`, `M-1…M-11`, `H-2…H-4`, `L-1` appear in code comments next to their fixes). Verified positives:

- httpOnly **session cookie** (no JWT in `localStorage`), `jti` + `user_sessions` row check so logout/password-change **really revokes** (7-day JWT is not the only lifeline), idle timeout (12 h), `requireStrongSecret()` **fail-fast** on a weak `JWT_SECRET`.
- **Double-submit CSRF** with fail-fast if `CSRF_DISABLED=1` in production; `security event` logging on reject.
- **helmet CSP** without `unsafe-eval`, `frame-ancestors 'self'`, explicit tile/geocode allow-lists.
- **RBAC**: every router applies a global guard (`router.use(requireAuth …)`), per-route `requirePerm`, deletes are admin-only, permission catalog is **single-sourced** (`shared/permissions-catalog.js`) and guarded by a sync test.
- **Portal tenant isolation** for agents (`owner_user_id` in every query, 404 instead of 403 to avoid enumeration), customer favorites/saved-searches scoped by `user_id`.
- **Upload pipeline**: extension allow-list per kind, **magic-byte** verification, per-kind size caps, dangerous-extension block, documents kept out of public responses, **HMAC-signed 5-minute document URLs** with `timingSafeEqual`.
- **Public PII gating**: agent direct contact (phone/email) only when the agent's plan is paid; documents excluded from `/api/public/properties/:id`.
- **SQL injection posture**: parameterised everywhere; the few template-interpolated fragments are whitelist-driven (`TABLES[table].order/limit`, `SORTS[sort]`).
- **PII guard regression suite**: `server/test/public-pii-guard.test.js` (added after the audit body was written) — a static, repo-wide scanner over `server/src/routes/*.js`: every route not chained with `requireAuth`/`requirePerm`/`requireAgent` must not use `SELECT *`/`RETURNING *`, must not project PII columns (phones, `owner_name`, `agent_name`, `created_by`/`updated_by`/`last_editor_name` — including inside resolved column allow-lists), and any `${…}` interpolation must resolve to a column allow-list. So this leak class cannot silently return on another endpoint. 6/6 green; verified by mutation testing.
- **No** `eval`/`new Function`/user-controlled `child_process`; no `dangerouslySetInnerHTML`; the one `innerHTML` assignment is static markup.
- Dependency audit: root + client **0 vulnerabilities**; server has **1 moderate** (nodemailer, below).
- No third-party analytics/ad pixels; service worker caches **assets only** (no API/response caching).

The three things that actually need owner attention are: **(H-1)** a public endpoint that leaks `owner_phone`/`agent_phone`, **(H-2)** settings secrets stored in plaintext whenever `SETTINGS_ENCRYPTION_KEY` is not configured (confirmed in the dev database; production value unknown), and **(H-3)** a deploy-time trap — the pending migration turns the signup OTP gate **ON**, which will reject every new registration if production has no working Email/SMS channel.

---

## Inventory (evidence)

| Item | Count / value | Source |
|---|---|---|
| Tracked files | 565 (209 `.js`, 154 `.jsx`, 56 `.sql`, 48 `.mjs`, 20 `.md`) | `git ls-files` |
| Client source | 225 files under `client/src` (68 test files) | `git ls-files` |
| Server source | 155 files under `server/src` (30 route modules, 33 test files) | `git ls-files` |
| Migrations | 31 applied (`schema_migrations`) · 74 `CREATE INDEX` in migrations + 72 in `schema.sql` | dev DB + grep |
| API surface | 32 routers mounted; ~330 route handlers; largest: `admin.js` 39, `public.js` 27, `properties.js` 23, `auth.js` 22 | `server/src/index.js:402-439` |
| Middleware | `auth.js` (186), `csrf.js` (58), `upload.js` (264) | `server/src/middleware/` |
| Client bundle (latest local build) | `index` 255.5 kB · `lang-en` 475.1 kB · `charts` 348.8 kB · `leaflet` 216.8 kB · `lang-zh` 174.7 kB (brotli pre-compression configured) | `vite build` |
| Test suites | client **631/631** in 68 files · server **595/595** in 112 suites · CI runs both (+ dependency audit weekly) | `client`, `server`, `.github/workflows/ci.yml` |
| Deploy | git-bundle based (`deploy/update.sh`, `deploy/update-zcom.py`, `deploy-zcom.py`), migrates on deploy | `deploy/` |
| Secrets in git | **none** — only `server/.env.example`; `.env`, `uploads/`, `backups/`, `*.bundle`, lighthouse reports ignored | `.gitignore`, `git ls-files` |
| npm audit (omit dev) | root 0 · client 0 · server **1 moderate** | `npm audit` |

---

## Findings

Format: **Critical/High** findings get the full 12-field block; Medium/Low are condensed (severity, category, location, problem, impact, fix, confidence, status).

### H-1 — Public property detail leaks `owner_phone` / `agent_phone` and internal staff identity (High)

1. **Severity:** High
2. **Category:** Privacy / PII · Broken access control (monetisation bypass)
3. **Location:** `server/src/routes/public.js:823` (`GET /api/public/properties/:id`), query at `:827-828`, response `{ property: row, … }`
4. **Endpoint / function:** `publicPropertiesRouter.get('/properties/:id')`
5. **Problem + evidence:** the handler deliberately blanks direct contact for unpaid agents — `if (!ow.direct_contact) { ow.phone = ''; ow.email = ''; }` (`public.js:847`) — **but the base row is `SELECT p.*`** (`public.js:827`), and the `properties` table has `owner_name`, `owner_phone`, `agent_name`, `agent_phone`, `agent_phone2` (`server/src/schema.sql:164-168`; entered by hand in `client/src/pages/admin/PropertyForm.jsx:1109-1110`). The whole row (plus `created_by`/`updated_by`) is returned to an **unauthenticated** caller, so the paid-plan gate is bypassable by reading `property.owner_phone`.
6. **Why it matters:** the paid Plan exists to sell direct contact; leaking it devalues the monetisation and publishes owner phone numbers (Myanmar PDP-style PII) that the owner may never have agreed to have shown.
7. **Impact:** PII disclosure at scale (enumerate ids), revenue bypass, trust/legal exposure for owners whose number is exposed.
8. **Safe reproduce:** (read-only) `curl -s "https://www.umtkrealestate.com/api/public/properties/<id>"` and inspect for `owner_phone`/`agent_phone`; or `curl -s '…/api/public/properties'` (list endpoint is safe — explicit column list at `public.js:196-205`).
9. **Recommended fix:** replace `SELECT p.*` with an explicit public column allow-list (as the list endpoint already does) and delete `created_by`, `updated_by`, `owner_phone`, `agent_phone` from the response; serve contact only through the already-gated `owner` object. Add a regression test asserting the public payload contains **no** `*_phone` keys.
10. **Affected modules:** public site listing/detail, portal plan gating, admin property form, SEO/JSON-LD, exports.
11. **Confidence:** High (code path is unambiguous; whether the columns hold real values is data-dependent).
12. **Status:** Confirmed (code) / data-dependent — **FIXED — shipped in commit `14610d9` (2026-09-29)** (regression tests in `server/test/api.test.js`, `describe('Public property payload — PII guard (H-1)')`; further hardening in progress, see Fix log).

### H-2 — Settings secrets are stored in plaintext unless `SETTINGS_ENCRYPTION_KEY` is set (High)

1. **Severity:** High (in the audited environment) — production value **Not Audited**
2. **Category:** Secrets & configuration · Cryptographic failure
3. **Location:** `server/src/lib/secretCrypto.js:50` (warning + encryption disabled), `server/.env.example` (`#SETTINGS_ENCRYPTION_KEY=` commented), `server/src/lib/ensureSetup.js:56-60`
4. **Function:** `encryptSecret`/`decryptSecret` + every caller (`settings.js`, Telegram/MEGA/mail libs, `zipPassword.js`)
5. **Problem + evidence:** when the key is absent the module logs "encryption disabled" and `encryptSecret` returns the value as-is. The dev environment confirms the consequence: `settings.smtp_pass` holds the Gmail app password **in clear text** and `server-restart.log` carries the boot warning. Secrets in that table include `smtp_pass`, `mail_api_key`, `tg_token`, `mega_password`, `gemini_api_key`, `zip_password`, `tg_webhook_secret`.
6. **Why it matters:** any DB dump, backup ZIP, replica, or SQL-injection read exposes third-party credentials that are directly usable (mail account, Telegram bot, MEGA storage, Gemini billing).
7. **Impact:** account takeover of the mail/Telegram/MEGA/Gemini accounts; mail account compromise also enables password-reset interception for the whole platform.
8. **Safe reproduce:** `grep -c SETTINGS_ENCRYPTION_KEY server/.env` (0 = unset) and read the boot log line; **do not** print secret values.
9. **Recommended fix:** set a 64-hex `SETTINGS_ENCRYPTION_KEY` on the VPS, then **re-save each secret** through Settings → 🔑 API Keys (the value must be re-encrypted); rotate the Gmail app password, Telegram bot token, MEGA password and Gemini key because they were at-rest plaintext. Back up first: the key is non-rotatable for existing ciphertext.
10. **Affected modules:** settings, mail, Telegram, MEGA backup, AI, backup ZIP password.
11. **Confidence:** High for the audited environment; the VPS value is unknown.
12. **Status:** Confirmed (dev) / **Unknown (prod) — must verify before deploy.** — **fixed 2026-09-30 — fail-closed code fix + regression tests in the working tree (see Fix log); VPS key + secret rotation still owner-run.**

### H-3 — Pending migration turns the signup OTP gate ON; production needs a working channel first (High, deploy-time)

1. **Severity:** High (business availability)
2. **Category:** Deployment / authentication
3. **Location:** `server/src/migrations/032_signup_otp_required/up.sql`, `server/src/routes/auth.js:485-520` (fail-closed register)
4. **Function:** migration `INSERT/UPDATE settings register_otp_enabled = '1'`; `POST /api/auth/register`
5. **Problem + evidence:** the migration (already committed locally, applied to the dev DB) flips `register_otp_enabled` to `'1'`. With the OTP gate on, `auth.js:494-505` **rejects registration with 400 whenever no channel can deliver the code** (`register_otp_enabled=1 && !canSms && !canMail`). Whether production can deliver depends on `smtp_pass`/`mail_api_key` or an SMS gateway being configured there — which this audit cannot see.
6. **Why it matters:** a deploy could silently stop **all new sign-ups** (agents and customers) — an availability incident that looks like a broken website.
7. **Impact:** every new registration fails with "အတည်ပြုကုဒ် ပို့ရန် နည်းလမ်း မရှိသေးပါ"; no accounts are created.
8. **Safe reproduce:** after deploy, `GET /api/admin/otp-channel-audit` as admin, or read the new `RegisterOtpWarning` banner on the admin panel; `/api/health` stays green either way.
9. **Recommended fix:** (a) verify the Email channel on the VPS **before** deploying (`/api/settings/test-email` from Settings → API Keys); (b) if it cannot be verified, deploy and then immediately set `register_otp_enabled=0` (Admin → Settings) or fix SMTP; (c) keep the new fail-closed behaviour (it is correct — the previous auto-login bypass was worse).
10. **Affected modules:** registration, OTP delivery, admin settings, email/SMS.
11. **Confidence:** High.
12. **Status:** Confirmed (code + migration) / production channel state unknown.

### M-1 — Internal staff identity published on public endpoints (Medium)

- **Category:** Information disclosure · **Location:** `server/src/routes/public.js:198` (list) and `:828` (detail) — `last_editor_name`
- **Problem:** both public listing and detail responses include the full name of the staff member who last edited the record, plus `created_by`/`updated_by` ids (detail, via `SELECT p.*`).
- **Impact:** internal staff enumeration; minor social-engineering input.
- **Fix:** drop both from public payloads (keep for admin/portal responses).
- **Confidence:** High · **Status:** Confirmed — **fixed 2026-09-29 — shipped in commit `14610d9` (see Fix log)**.

### M-2 — `?sig=` on any media URL skips authentication for the whole router (Medium)

- **Category:** Broken access control (defense-in-depth) · **Location:** `server/src/routes/media.js:19-23` (`authUnlessSigned`), download at `:252`, sign at `:230`
- **Problem:** `router.use(authUnlessSigned)` skips `requireAuth` whenever `req.query.sig` is **present**, not when it is **valid**. Today this is not exploitable — the download handler verifies the HMAC and every other route carries `requirePerm` (which 401s without a user) — but the pattern is fragile: any future route added under `media.js` without an inline guard would silently become reachable with `?sig=x`.
- **Impact:** latent; a one-line future mistake turns into unauthenticated media access.
- **Fix:** narrow the bypass to the exact route (`GET /document/:table/:id`) and keep `requireAuth` for everything else; or make `authUnlessSigned` verify the signature before skipping.
- **Confidence:** High · **Status:** Confirmed (design risk, not currently exploitable) — **fixed 2026-09-29, uncommitted working tree (see Fix log)**.

### M-3 — Unsubscribe is a GET with a token in the URL (Medium)

- **Category:** Privacy / CSRF-by-design · **Location:** `server/src/routes/public.js:1106` (`GET /api/public/alerts/unsubscribe?token=…`)
- **Problem:** e-mail scanners, link prefetchers and chat previews open links automatically → users can be unsubscribed without consent; the token also lands in access logs, `Referer` and browser history.
- **Impact:** silent loss of alert subscribers (business), token leakage (low).
- **Fix:** make the e-mail link open a confirmation page (POST with CSRF) or at minimum require a POST from that page.
- **Confidence:** High · **Status:** Confirmed — **fixed 2026-09-29, uncommitted working tree (see Fix log)**.

### M-4 — `nodemailer` moderate advisory; CI audit job will fail (Medium)

- **Category:** Dependency / supply chain · **Location:** `server/package-lock.json` (nodemailer 5–10.0.1), `.github/audit-allowlist.json` (empty)
- **Problem:** `npm audit --omit=dev` reports 1 moderate: *Nodemailer process-global DNS cache reuses TLS `servername` across transports, enabling cross-tenant SMTP credential disclosure* (GHSA-6vj9-mwq6-2f5v). The fix is nodemailer ≥ 10.0.12 — a **breaking** major.
- **Impact:** this deployment builds one transport per process, so real exploitability is low; but the weekly/CI dependency-audit step turns red until it is fixed or explicitly waived with an expiry date.
- **Fix:** upgrade to 10.x and re-run the mail tests (`server/test/*mail*`), or add a dated allowlist entry with the reason.
- **Confidence:** High (audit output) · **Status:** Confirmed.

### M-5 — Backup confidentiality is coupled to a human password, and the seed password is `admin123` (Medium)

- **Category:** Backup & recovery / authentication · **Location:** `server/src/lib/ensureSetup.js:44-60`, `server/src/routes/backup.js:216-302`, `server/src/lib/zipPassword.js`
- **Problem:** on a true first run the seed admin is created with `admin123` (bcrypt 10, `must_change_password=true`) and the same string becomes the **backup ZIP password** (re-encrypted whenever the admin changes their password). A weak/forgotten admin password means weak/unreadable backups; nobody can restore a backup the admin password no longer opens.
- **Impact:** restore failure in a real incident (availability), weak encryption on backups held offsite (MEGA/mail).
- **Fix:** generate a random backup passphrase at install, store it in `.env`/secret manager separately from the account password, and document the restore drill.
- **Confidence:** High · **Status:** Confirmed (production data unverifiable here).

### M-6 — No malware/AV scanning on uploads (Medium)

- **Category:** File upload · **Location:** `server/src/middleware/upload.js` (extension + magic bytes only)
- **Problem:** magic-byte checks stop disguised executables but not a malicious PDF/DOCX payload; documents are private-by-URL but still downloadable by staff/agents.
- **Impact:** a malicious document can reach an internal user's machine; PDF parsing is a common exploit vector.
- **Fix:** scan on ingest (ClamAV/`clamd` or a scanning API) for `document`/`video`, and keep `Content-Disposition: attachment` + `nosniff` (already present, `media.js:288-292`).
- **Confidence:** High (absence of any scan call) · **Status:** Confirmed.

### M-7 — `jwt.verify` does not pin the algorithm (Medium/Low)

- **Category:** Authentication hardening · **Location:** `server/src/middleware/auth.js:104`, `:162` (`jwt.verify(token, getSecret())`)
- **Problem:** `jsonwebtoken` defaults are safe for an HMAC secret (`alg: none` is rejected), but pinning `{ algorithms: ['HS256'] }` removes a whole class of configuration-dependent confusion attacks.
- **Fix:** pass explicit `algorithms` on both verify calls (and to `signToken`).
- **Confidence:** High · **Status:** Confirmed (hardening).

### M-8 — `optionalUser` ignores revocation and idle timeout (Medium/Low)

- **Category:** Session management · **Location:** `server/src/middleware/auth.js:155-172`
- **Problem:** public routes that attribute work to a logged-in visitor (`optionalUser`, e.g. inquiry history) accept a revoked or idle-expired token and still treat the visitor as authenticated, while `requireAuth` correctly rejects it. Inconsistent session semantics.
- **Impact:** low (no privileged data on those routes), but a revoked session keeps "identity" on public writes.
- **Fix:** reuse the same checks as `requireAuth` (or look up `user_sessions.last_seen`).
- **Confidence:** High · **Status:** Confirmed.

### M-9 — 1,357 untranslated Chinese keys (i18n debt) (Medium)

- **Category:** i18n (§24) · **Location:** `client/src/lib/i18nCoverage.baseline.json` (`missingZh: 1357`, `missingEn: 0`)
- **Problem:** admin/portal pages fall back to English/Myanmar when 中文 is selected; the ratchet prevents **new** debt but the backlog is large. Customer-facing pages are clean (strict guard).
- **Impact:** inconsistent UX for 中文 users; the Translation workbench (`/app/translations`, per-table permissions) exists precisely to burn this down.
- **Fix:** prioritise by page traffic; the ratchet guarantees no regression.
- **Confidence:** High · **Status:** Confirmed (measured).

### M-10 — Client payload weight on first paint (Medium)

- **Category:** Performance · **Location:** latest `vite build` output (`lang-en` 475 kB, `charts` 349 kB, `leaflet` 217 kB, `index` 256 kB)
- **Problem:** the English dictionary is the largest single chunk and admin charts/maps are separate but eager on their routes; brotli pre-compression helps (~109 kB gzip for `lang-en`), but mobile first-paint on 3G is dominated by these.
- **Fix:** split dictionaries by namespace/route, lazy-load the chart library only when a chart mounts (already route-lazy), and keep the existing Lighthouse CI budget (`lh-budget.test.js`) enforced.
- **Confidence:** High (build evidence) · **Status:** Confirmed.

### M-11 — No consent surface or published privacy terms detected (Medium — legal review)

- **Category:** Privacy/consent (§21, §27) · **Evidence:** no analytics/ad/pixel code anywhere in `client/` (good), and **no cookie-consent component or privacy-policy route** found.
- **Problem:** the platform stores owner/buyer/agent contact data, uploads (ID/contract documents) and location data. A published privacy notice, a lawful-basis record, and a DSAR (access/correction/deletion) path are expected.
- **Status:** Flagged for **legal review** (Myanmar PDP law / sector rules); not a code bug.
- **Fix:** add privacy policy + consent record fields, document retention/deletion for `property_media`/`document` and inquiry PII.

### L-1 — Upload filenames use `Math.random()` (Low)
`server/src/middleware/upload.js:25` → predictable names. Extensions are whitelisted and documents are access-controlled, so impact is low; use `crypto.randomUUID()`.

### L-2 — `POST /api/public/knowledge/:id/view` has no rate limit (Low)
`server/src/routes/public.js:139` → view-count inflation. Add the same `rateLimit` helper used by the other public writes.

### L-3 — Login response discloses `attempts_left` (Low, Suspected)
`server/src/routes/auth.js:221,226`. Verify that unknown-user and wrong-password responses are byte-identical (they appear to share `baseError`); if they differ, it is an account-enumeration hint. **Status:** Suspected — needs a live two-request comparison on staging.

### L-4 — Oversized components / test files (Low, maintainability)
`client/src/pages/admin/AdminPanel.jsx` 2,224 lines (reduced this session by removing two tabs), `server/test/api.test.js` 5,075 lines, `client/src/context/lang-en.js` 3,457 lines. Splitting improves reviewability and diff risk.

### L-5 — Possible duplicate admin pages (Low, Partial)
`client/src/pages/admin/Agents.jsx` and `AgentsManage.jsx` are both routed (`/app/agents`, `/app/agents/manage`). **Not fully audited** — verify whether one is dead.

### L-6 — Legal/compliance items to hand to counsel (flag only)
Fair-housing-style content neutrality in search/filters/recommendations, referral/fee disclosure, agent licence verification and expiry handling, advertising-claim accuracy, and **map-provider attribution/ToS** (OSM/Esri tiles with explicit attribution requirements). Per R7 these are **legal review** items, jurisdiction-dependent.

---

## B–AB. Section-by-section results

| § | Area | Result |
|---|---|---|
| B | Critical issues | **None confirmed.** |
| C | High issues | H-1, H-2, H-3 (see above). |
| D | Medium issues | M-1…M-11. |
| E | Low issues | L-1…L-6. |
| F | Security findings | See H/M/L; positives listed in the Executive Summary (CSP, CSRF, RBAC, tenant isolation, signed URLs, magic bytes, no XSS sinks). |
| G | Functional bugs | No broken route found in the audited routers; suites are green (`client` 631, `server` 595). `server/src/routes/auth.js` import crash fixed this session is the only functional defect confirmed. |
| H | Architecture | Clean layering (`routes → lib → db`), single-sourced permission catalog and translatable-field list, `shared/` for cross-cutting schemas. Main debt: file sizes (§L-4) and the two-dictionary i18n design. |
| I | Performance | Queries are index-backed (146 index definitions total) and listing facets run in `Promise.all`; payload weight is the main cost (§M-10). |
| J | Duplicate/dead code | i18n baseline debt (intentional ratchet); §L-5 candidate duplicate pages; no orphan modules — `wiring-sync.test.js` fails the build on dead modules/dangling imports. |
| K | Dependencies | 3 lockfiles, Dependabot configured, audit 0/0/1 (§M-4); no `postinstall`/`preinstall` scripts (no install-time RCE surface). |
| L | Auth & authz | Strong (see summary). Gaps: §M-7, §M-8, §M-2; `ADMIN_ONLY_PERMS` = all `*.delete` enforced in `requirePerm`. |
| M | Database | Parameterised SQL; whitelist-driven dynamic fragments; integrity via FKs/unique indexes; backup/restore implemented with media (see §M-5). Row-level security not used (single-tenant app) — acceptable. |
| N | API findings | ~330 handlers; global per-router guards; deny-by-default on document downloads (404 not 403); signed-URL TTL ≤ 15 min. |
| O | Frontend | No token in storage; CSRF header plumbed; CSP-compatible builds; static `innerHTML` only; a11y tests exist (Playwright) but were not run in this audit. |
| P | Backup/logging/config | Backup + restore implemented, admin-only, encrypted ZIP, local retention policy; audit log (`activity_logs`, `logSecurityEvent`) exists with PII-minimising fields; no secrets printed to logs (one seed-password line is intentional). |
| Q | Module audit status | See table below. |
| S | Fix priority | P0: H-1, H-2, H-3, plus production config verification. P1: M-2…M-8, M-11. P2: M-9, M-10, L-1…L-6. |
| T | Overall risk rating | **Medium**; production readiness **conditional on the gate**. |
| U | Fraud / listing integrity | Present: `agent_verified`, `property_reports` moderation queue, inquiry routing, plan-gated contact, `property_history` audit trail, activity log. Gaps (Partial): no identity/KYC beyond the verified flag, no automated duplicate/ghost-listing detection found, no wire/BEC guidance in listing flows. |
| V | Privacy/consent | §M-11 — no consent/privacy surface; PII gating on public endpoints is otherwise good once H-1 is fixed. |
| W | i18n | UTF-8 throughout; mojibake repair tooling + guard tests exist; `lang-zh` backlog §M-9; no locale-driven path traversal (locale is normalised to `en/zh/base`). |
| X | Maps/geolocation | No Google/Mapbox key shipped to the client (OSM + Esri + Nominatim with explicit CSP allow-lists) → low key-exposure risk; EXIF/GPS stripping on photos **not verified** (Partial); custom tile URL SSRF not applicable (fixed provider list); ToS/attribution → §L-6. |
| Y | Media pipeline | Strongest area: extension allow-list, magic bytes, size caps, private documents, signed URLs, watermarked downloads with fail-closed error path; missing AV (§M-6), video tokenisation absent (public video URLs). |
| Z | Payments/escrow/webhooks | **Not applicable / not present** — no payment provider integration found (plans and lead-unlock credits are internal). No webhook endpoints found to audit. |
| AA | Accessibility / Fair Housing / Licensing | Playwright a11y config + tests exist (not run here → Partial); Fair Housing/RESPA/licensing → legal review (§L-6). |
| AB | Limitations | See "Not audited" below. |

---

## Role × Permission Matrix (verified from code)

Roles: `admin`, `manager`, `staff`, `viewer`, `agent`, `customer`, `guest` (`server/src/schema.sql:28`).

| Resource / action | admin | manager | staff | viewer | agent (portal) | customer | guest |
|---|---|---|---|---|---|---|---|
| Admin panel access | ✅ all | per group perms | per group perms | read-only perms | ❌ | ❌ | ❌ |
| Properties view | ✅ | ✅ (perm) | ✅ (perm) | ✅ (`properties.view`) | own only (`owner_user_id`) | public endpoints only | public only |
| Properties create/edit | ✅ | ✅ | ✅ | ❌ | own listings only | ❌ | ❌ |
| Properties delete | ✅ | ❌ (`*.delete` admin-only) | ❌ | ❌ | own listing (soft, `is_active`) | ❌ | ❌ |
| Documents (ID/contract) | ✅ | ✅ if perm | ✅ if perm | ❌ | own property/transaction docs only | ❌ | ❌ (404) |
| Client/transaction PII | ✅ | ✅ if perm | ✅ if perm | ✅ view if granted | own assigned only | own data only | ❌ |
| Users/groups/settings | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Backup/restore | ✅ (`backup.manage`) | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Translations workbench | ✅ | per-table perm | per-table perm | ❌ | ❌ | ❌ | ❌ |
| Public writes (inquiry/wanted/report/testimonial/alert) | — | — | — | — | — | — | rate-limited |

Permission groups: 33 groups in `shared/permissions-catalog.js`; client and server import the same file (drift impossible; enforced by `permissions-sync.test.js`).

---

## Module-by-module audit status

| Module | Status |
|---|---|
| Auth (login/register/OTP/reset/sessions/devices) | **Audited** |
| RBAC / permissions | **Audited** |
| Uploads / media / documents | **Audited** |
| Public API (listing, detail, inquiry, wanted, report, alerts, agents) | **Audited** (H-1, M-1, M-3) |
| Admin routes (`admin.js`) | **Audited** (spot-checked 39 handlers, guards verified) |
| Portal (`agent.js`, `socialImport.js`) | **Audited** (tenant isolation verified) |
| Settings / secrets / API Keys hub | **Audited** (H-2) |
| Backup / restore / cloud backup | **Audited** (M-5); restore **not executed** |
| AI (Gemini, translation suggestions, public AI search) | **Audited** (server-side key, whitelisted rows, suggestions only) |
| Translations workbench | **Audited** |
| Maps / plots / QGIS import / boundaries | **Partial** (server authz + CSP reviewed; geometry validation not exhaustively tested) |
| Reports / exports (xlsx) | **Partial** (authz verified; formula-injection sanitisation not verified line-by-line, `lib/excel.js` reads values as text) |
| Mail / notifications / Telegram | **Partial** (escaping present; CRLF-in-header behaviour of Nodemailer assumed safe) |
| Frontend pages/components | **Partial** (security sinks checked; per-page UX/a11y not walked) |
| i18n | **Audited** for coverage/guards; content quality **Partial** |
| Deploy scripts / CI | **Partial** (reviewed; not executed) |
| Postgres server, OS, nginx, pm2, firewall, TLS | **Not Audited** (no server access) |
| Production runtime config & data | **Not Audited** (read-only public fingerprint only) |
| Legal (PDP, Fair Housing, licensing, map ToS) | **Not Audited — legal review required** |

---

## Files / modules not fully audited (R3)

- Everything outside this repository: VPS OS hardening, nginx/TLS, Postgres grants/`pg_hba`, pm2 user, firewall, fail2ban, Redis (if any), DNS, mail deliverability (SPF/DKIM/DMARC).
- Production `server/.env` (JWT_SECRET strength, `SETTINGS_ENCRYPTION_KEY`, `CSRF_DISABLED`, `NODE_ENV`, `REDIS_URL`).
- Production database contents (PII volumes, index bloat, whether H-1 columns hold data).
- Playwright/a11y/E2E suites (present in `server/`, not executed here), Lighthouse reports.
- External provider dashboards (Google Cloud, Cloudflare Turnstile, MEGA, Gemini quota/billing), map-provider ToS.
- Restore drill, penetration test, load test — none performed (R2).

---

## Recommended fix priority

**P0 — before the next production deploy**
1. **H-1**: ~~strip `owner_phone`/`agent_phone`/`created_by`/`updated_by` from public property detail (and `last_editor_name`; M-1)~~ — **done, commit `14610d9`.**
2. **H-2**: set `SETTINGS_ENCRYPTION_KEY` on the VPS, re-save all secrets, then **rotate** the mail app password, Telegram token, MEGA password and Gemini key.
3. **H-3**: verify the Email/SMS channel is working *before* running the deploy that applies migration 032 — otherwise every new sign-up will be rejected.
4. Verify production runtime config: `JWT_SECRET` (≥32 random chars), `NODE_ENV=production`, `CSRF_DISABLED` unset, admin password changed from `admin123` (`must_change_password`).

**P1 — next sprint**
5. M-2 (narrow the `?sig=` auth bypass), M-4 (nodemailer upgrade or dated waiver), M-3 (POST unsubscribe), M-5 (independent backup passphrase + restore drill), M-7 (pin JWT algorithm), M-8 (revocation in `optionalUser`), M-11 (privacy policy + consent record), M-6 (upload AV scan).

**P2 — backlog**
7. M-9 (Chinese coverage), M-10 (dictionary/chunk splitting), L-1 (crypto filenames), L-2 (view-endpoint rate limit), L-3 (enumeration check), L-4/L-5 (component split, duplicate page), L-6 (legal items), EXIF/GPS verification, video tokenisation.

**Production gate (per your checklist):** Critical = 0 ✓ · High fixed or risk-accepted in writing (**H-1 fixed — `14610d9`**; H-2 code-side fixed in the working tree — fail-closed encryption + unchanged-secret passthrough + regression tests; VPS key/rotation still owner-run; H-3 needs a pre-deploy channel check) · restore tested (not yet) · permission/security tests green (`client` 631 ✓, `server` 615 ✓ — now covering H-1's payload shape via the committed regression tests).

---

---

## Fix log (report follow-up)

### 2026-09-29 — H-1 + M-1 fixed — shipped in commit `14610d9`

- `server/src/routes/public.js` — the public detail route no longer uses `SELECT p.*`; it selects an explicit **column allow-list** (`PUBLIC_PROPERTY_COLUMNS`, 59 columns). The list route lost its `last_editor_name` sub-select too (M-1).
- Columns now excluded from every public property payload: `owner_name`, `owner_phone`, `agent_name`, `agent_phone`, `agent_phone2`, `created_by`, `updated_by`, `last_editor_name`. Contact is served only through the already-gated `owner` object (`direct_contact`).
- Public **write** endpoints follow suit: `/api/public/wanted` and `/api/public/inquiries` no longer `RETURNING *` (explicit column lists; `routed_to`/`client_id` still resolved where the handler uses them), and the detail route's media query dropped `SELECT *` from `property_media` (excludes `created_by` and the base64 `data` column).
- New regression tests: `server/test/api.test.js` → `describe('Public property payload — PII guard (H-1)')` (4 tests: phone keys **and** phone values absent from detail; staff/internal fields absent; same for the list; UI-required fields still present so the allow-list cannot be over-trimmed).
- Verified: mutation check (re-introducing `SELECT p.*` turns 2 of the 4 tests red), live dev API for property 1 → 65 keys with `owner_phone`/`agent_phone`/`agent_phone2` **before**, 57 keys and zero phone keys/values **after**; public detail page renders unchanged (title, price, area, views, map, related strip). Server 599/599 ✓ · client 631/631 ✓.
- Still open from the audit: **H-2** (`SETTINGS_ENCRYPTION_KEY` + secret rotation) and **H-3** (verify the Email/SMS channel before applying migration 032), plus M-4…M-11 / L-1…L-6.

### 2026-09-30 — H-2 fixed — fail-closed encryption + unchanged-secret passthrough (uncommitted working tree)

- **`server/src/lib/secretCrypto.js`** — when `SETTINGS_ENCRYPTION_KEY` is absent, `encryptSecret` no longer silently stores plaintext: it throws `SecretsKeyError` (fail-closed). `decryptSecret` still reads both legacy plaintext and `enc:v1§§` ciphertext so the app keeps working on existing secrets; `encryptionKeyConfigured()` exposes the state.
- **`server/src/routes/settings.js`** — `PUT /api/settings` now encrypts only **new/changed** secrets. The admin form round-trips the GET-returned secrets on every save, so previously *any* save (e.g. the Cloud Auto Backup toggle) re-encrypted unchanged values and failed closed with 409 `secrets_key_missing`. Now: stored value fetched and compared in plaintext — unchanged + (already encrypted **or** no key configured) → the key is dropped from the UPDATE, stored row untouched; unchanged + key configured + legacy plaintext → at-rest upgrade to `enc:v1§§`; **new/changed** secret + no key → 409 (fail-closed preserved).
- Boot fail-fast: `NODE_ENV=production` without a ≥24-char key → `process.exit(1)`; boot-time plaintext-secret scan warns with a 🚨🟡 list. Key provisioning automated in `deploy/setup.sh` + CI workflows; `npm run secrets:encrypt -- --apply` encrypts at-rest plaintext rows (runbook: `docs/H2-Secrets-Encryption-Key-Runbook.md`).
- User-visible bug this closed: Telegram **Cloud Backup Test / Auto Backup toggle** 409'd with `secrets_key_missing` whenever the key was unset, because every settings save carried unchanged secrets. Unchanged secrets now save without a key; only *new/changed* secrets require one.
- New regression tests: `server/test/env-failfast.test.js` → H-2 describe now 7 tests (prod fail-fast, weak key, dev boot continues, changed secret → 409 + no DB write, **unchanged secret → 200 + toggle saves without key**, **legacy plaintext unchanged → at-rest upgrade**, source guard).
- Verified: full server suite **626/626 ✓**. Still owner-run: set the key on the VPS, run `secrets:encrypt --apply`, then rotate the 4 previously-plaintext dev secrets (`smtp_pass`, `tg_token`, `mega_password`, `gemini_api_key`).

### 2026-09-29 — M-2 + M-3 fixed (uncommitted working tree)

- **M-2** (`server/src/routes/media.js`) — `authUnlessSigned` no longer skips auth just because `?sig=` is **present**: the bypass is now scoped to exactly `GET /document/:table/:id` (the three media tables) and the HMAC signature is **verified** before it counts (tampered/expired/garbage signatures → `401`, not a silent fall-through). All other media endpoints require a session regardless of `?sig=` — a future route added under this router can no longer be silently exposed.
- **M-3** (`server/src/routes/public.js`, `server/src/index.js`, `server/src/middleware/csrf.js`) — `GET /api/public/alerts/unsubscribe?token=…` no longer mutates anything: it renders a **confirmation page** (Myanmar-language HTML form, `no-store`) embedding a **60-second one-time CSRF token**; `POST /api/public/alerts/unsubscribe` (form-urlencoded, exempted from double-submit CSRF because browser HTML forms cannot set headers — OWASP synchronizer-token pattern) performs the unsubscribe. Token replay → 403; reopening a used link → 404 page (`unsubscribeAlert` clears the token, making links single-use). New `express.urlencoded` parser for the form. Alert emails updated to "အကြောင်းကြားချက် ဖြုတ်ရန် (နှိပ်ပြီး အတည်ပြုပါ)".
- New regression suites: `server/test/signed-doc-urls.test.js` (5 new M-2 tests — garbage sig → 401, sig on non-document route → still 401, tampered/swapped/expired → 401) and `server/test/public-unsubscribe.test.js` (7 tests — GET does not mutate, POST requires one-time token, replay 403, cookie-carrying browser still works, single-use link). Both wired into `npm test` / `test:guards`.
- Verified: mutation check — reverting M-2 to the old `?sig=`-presence bypass turns 4 of the 5 M-2 tests red, restored → green. Full server suite **624/624 ✓**.

---

*Report generated from a static review of the local working copy. It is not a substitute for a penetration test, a restore drill, or legal advice.*
