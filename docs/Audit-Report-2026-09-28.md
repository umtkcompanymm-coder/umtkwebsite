# UMTK REAL ESTATE — MASTER FULL-PROJECT AUDIT REPORT
**Date:** 2026-09-28 · **Branch:** `master` · **HEAD:** `1228811` ("Let admins import QGIS maps, unlock buyer leads with credits, and gate plots behind ward zoom")
**Target of production:** https://www.umtkrealestate.com (⚠️ production currently runs an **older deploy** — see F-15)
**Auditor:** automated code audit (Freebuff/Buffy) — static + local runtime inspection only
**Changelog vs. previous:** supersedes `docs/Audit-Report-2026-09-09.md` (9 Sept 2026)

---

## 0. RULES COMPLIANCE (self-check against the spec's R1–R7)

| Rule | Status |
|---|---|
| R1 — inventory before conclusion | ✅ Done for server (routes/middleware/lib/migrations/CI/env), client (structure, tests, i18n, CSS guards), deps, git-tracked artifacts |
| R2 — no code/config/DB changes, no destructive tests | ✅ **Zero files changed by this audit.** No live production probing, no DB writes, no restore drills |
| R3 — mark Not Audited / Partial honestly | ✅ Section Q + R list every module with its real coverage; confidence given per finding |
| R4 — evidence per finding | ✅ file path + line/function/endpoint on every finding |
| R5 — secrets redacted | ✅ no secret values are reproduced (only file paths + type) |
| R6 — reproduce + fix + affected modules | ✅ in each finding |
| R7 — legal items flagged | ✅ Sections 23/AA flagged "legal review required" |

**Method:** `git grep`/`rg` over tracked files, targeted file reads (routes, middleware, lib), `npm audit` (prod deps) on both workspaces, git history checks, migration/CI/test inventory. No fuzzing, no load testing, no live-URL scanning.

---

## A. EXECUTIVE SUMMARY

This codebase is **unusually security-mature for its size** (549 indexed files, ~67k LOC JS/JSX, 32 migrations). Multiple *defensive* layers are present and working rather than bolted on: helmet + CSP, `x-powered-by` off, CORS whitelist with production/dev split, httpOnly+SameSite session cookies with **CSRF double-submit**, JWT with 7-day expiry **plus** server-side `user_sessions` revocation plus 12-hour idle timeout, bcrypt(10) hashing, login OTP + optional TOTP 2FA, "remember device" tokens **hashed**, account-enumeration-resistant login/forgot responses, per-route RBAC (`requirePerm`, deny-by-default, admin-only destructive perms), AES-256-GCM encryption at rest for settings secrets, magic-byte upload validation, `nosniff` + `Content-Disposition: attachment` on non-media uploads, and an SSRF-hardened Google-Maps link resolver.

**However, this audit found one exposure that must be treated as a live incident (F-01: an admin session JWT committed to git), plus a handful of medium issues** in the areas that are typically last to be hardened: public download path fail-open behaviour, precision location exposure, fail-open security switches, a reset-flow error leak, and migration rollback gaps.

**Overall risk rating: MEDIUM-LOW with one HIGH credential exposure (F-01).**
**Production gate today: ❌ NOT PASSED** — because (a) F-01 requires credential rotation, (b) production is a stale build so **zero** of the security work of the last commits is live, and (c) 35 uncommitted files exist on `master`.

### Scorecard
| Area | Verdict |
|---|---|
| AuthN / AuthZ / RBAC | 🟢 Strong |
| Injection (SQL/command/SSRF) | 🟢 Strong (parameterized SQL everywhere inspected; SSRF allow-list working) |
| Secrets & config | 🟡 One committed session token (F-01); fail-open switches (F-04) |
| File upload / storage | 🟡 Upload is good; **download/authorization of documents is weak** (F-02, F-16) |
| Privacy / PII | 🟡 Precise coordinates public (F-03); no DSAR/retention flow (F-12) |
| DB / migrations | 🟡 Rollback gaps (F-06) |
| i18n (MY/EN/ZH) | 🟡 No Zawgyi/NFKC normalization (F-10) |
| Frontend security | 🟢 No `dangerouslySetInnerHTML`, no token in localStorage |
| Dependencies | 🟢 `npm audit --omit=dev` = **0 vulnerabilities** (server 299 prod deps, client 64) |
| Observability / logging | 🟢 Security event + activity audit logs present |
| Payload/perf | 🟡 20 MB JSON limit, expensive public image endpoint |

---

## B. CRITICAL ISSUES
**None found.** (No unauthenticated RCE, no injection path, no auth bypass, no default credentials.)

---

## C. HIGH ISSUES

### F-01 — An admin session JWT is committed to the repository (credential exposure) · HIGH
- **Category:** Secrets / configuration · Supply-chain of the repo itself
- **Evidence (paths + type only, values redacted per R5):**
  - `lighthouse/report-admin-desktop.report.json` — contains an `"Authorization": "Bearer eyJ…"` request header (an authenticated admin session token captured by the Lighthouse runner)
  - `lighthouse/report-admin-mobile.report.json` — same
  - Both files are **git-tracked**; `lighthouse/` totals **16 MB** of committed reports
  - `git grep -l "Bearer eyJ" -- lighthouse` → 2 files
- **Why it matters:** the token was minted for an admin account. Anyone with repo read access (GitHub access, a clone, a CI artifact, a bundled deploy) can replay it until expiry (JWT lifetime is **7 days** — `server/src/middleware/auth.js:62-67`) or use it to identify a live session. It also proves the Lighthouse CI runs with a real admin account, so every future report risks re-leaking.
- **Potential impact:** unauthorized admin API access (full `ALL_PERMS` for role=admin, `server/src/lib/permissions.js:18`).
- **Safe verify:** `git grep -l "Bearer eyJ" -- lighthouse` (read-only, no network).
- **Recommended fix:**
  1. **Rotate `JWT_SECRET`** (`server/.env`) — this invalidates *all* outstanding tokens (and the leaked one). Treat the leaked token as compromised even though a 7-day window has likely lapsed.
  2. `git rm --cached` the two reports and add `lighthouse/*.report.json` (or all of `lighthouse/`) to `.gitignore` — only `lighthouse/README.md` and, if needed, medians belong in git.
  3. Purge from history (`git filter-repo --path lighthouse --invert-paths`) **or** formally risk-accept with a signed note; history purging is a rewrite → schedule it, don't do it casually.
  4. Make the Lighthouse login script write reports to a temp dir, never the repo.
- **Affected modules:** Auth (all sessions), CI (`lighthouse.yml`), deploy pipeline.
- **Confidence:** High · **Status:** **Confirmed** (files + strings present in the tracked tree)

---

## D. MEDIUM ISSUES

### F-02 — Public photo-download endpoint fails open (watermark bypass) and is unthrottled · MEDIUM
- **Evidence:** `server/src/routes/public.js:1128-1151` — `GET /api/public/download-photo/:filename`
  - Happy path: sharp composites the logo + contact strip, then `res.set('Content-Disposition','attachment…')`.
  - `catch (e) { … res.sendFile(path.join(UPLOAD_DIR, 'photo', req.params.filename)) }` — **the error path serves the ORIGINAL file with no watermark**.
  - The route has **no rate limit** (compare: `/wanted`, `/inquiries`, `/alerts`, `/report`, `/ai/search` all do) and does a full sharp re-encode per request.
- **Why it matters:** (1) watermark protection is the business's content-licensing control — an attacker only needs an image that passes upload magic-byte validation but makes `sharp().composite()` throw (truncated JPEG, odd colour profile) to obtain unwatermarked originals; (2) the unthrottled CPU-heavy endpoint is a cheap DoS amplifier.
- **Safe verify:** request a photo whose bytes are a valid JPEG header but truncated body, and compare `/uploads/photo/x.jpg` against the download endpoint response.
- **Recommended fix:** in the catch, return `500` (or re-encode without composites) instead of `sendFile`; wrap the route in `rateLimit({ keyPrefix: 'dlphoto', max: 30 })`; consider validating images with sharp at **upload** time (reject undecodable files).
- **Affected modules:** Media/upload pipeline, public site, watermark settings, rate limiter.
- **Confidence:** High on the code path; Medium on exploitability (needs a corrupt-but-uploadable file) · **Status:** **Confirmed** (code), **Suspected** (end-to-end exploit not executed, R2)

### F-03 — Exact coordinates and polygon of listings are public · MEDIUM
- **Evidence:** `server/src/routes/public.js:191` — public property detail selects `p.latitude, p.longitude, p.polygon`; served by `GET /api/public/properties/:id` (public.js:819) with no rounding or gating. (Agent `direct_contact` properly gates **phone/email** — public.js:831-846 — but not location.)
- **Why it matters:** for vacant land in Myanmar this enables targeting of unattended plots, and it is a data-minimization problem for owners who did not consent to publishing an exact parcel location. It can also conflict with the platform's own "contact via UMTK" model, since location plus a photo can identify the owner.
- **Recommended fix:** round public coordinates to ~3 decimals (~110 m) or expose a marker jittered within the ward, and gate the exact polygon behind the same lead-unlock/direct-contact condition used for phone numbers.
- **Affected modules:** Public site, SiteMap/MapPage popups, agent portal property form, SEO/meta.
- **Confidence:** High · **Status:** **Confirmed** (code-level)

### F-04 — Security kill-switches warn but do not refuse to start in production · MEDIUM
- **Evidence:** `server/src/index.js:669-677` (`SKIP_RATE_LIMITS=1`), `index.js:698-707` (`AUTO_SETUP=true`), `server/src/middleware/csrf.js:16-23,41` (`CSRF_DISABLED=1`). Each only prints `🚨🔴 [SECURITY] …` and continues. (Good contrast: `OTP_DEV_ECHO` is hard-blocked outside non-production, `server/src/routes/auth.js:192-196`, and `JWT_SECRET` failures are fail-fast, `index.js:45`.)
- **Why it matters:** a `.env` copied from a CI machine into production silently disables CSRF protection, brute-force locking, and rate limiting — a fail-open posture for exactly the three controls attackers probe first.
- **Recommended fix:** `if (NODE_ENV === 'production' && flag) → console.error + process.exit(1)`.
- **Affected modules:** CSRF middleware, rate-limit store, auto-setup path, deploy runbook.
- **Confidence:** High · **Status:** **Confirmed**

### F-05 — Password-reset flow can leak the existence of an account and internal SMTP errors · MEDIUM
- **Evidence:** `server/src/routes/auth.js:548-577` — the success branch is correctly generic ("Email ရှိပါက …"), **but** when the user exists and SMTP send throws: `return res.status(400).json({ error: \`Email ပို့၍မရပါ: ${e.message}\` })` (auth.js:571). Non-existent emails return `200 {ok:true}`.
- **Why it matters:** the response **differs only for existing accounts** → an enumeration oracle in exactly the case where the app's enumeration defences matter most (plus `e.message` may contain SMTP host/user/response-code detail — information disclosure).
- **Recommended fix:** always return the generic 200 response; log the SMTP failure server-side (`logSecurityEvent` / activity log) instead of surfacing it.
- **Affected modules:** Auth, mail lib, login UI messaging.
- **Confidence:** High · **Status:** **Confirmed**

### F-06 — Seven migrations have no `down.sql` (rollback gap) · MEDIUM
- **Evidence:** `server/src/migrations/` → 32 directories, **30 `up.sql`, 23 `down.sql`**. Missing rollback: `014_schema_consolidation`, `015_customer_notifications`, `016_new_projects`, `017_chatbot_learning`, `018_default_brand_color`, `019_secondary_contact_phone`, `020_customer_broadcasts`. The drift guard (`server/test/schema-sync.test.js`) only proves *forward* chain integrity.
- **Why it matters:** the newest data-loss-prone changes (customers, projects, broadcasts, chatbot learning) cannot be rolled back if a deploy goes wrong, which is the exact failure mode that makes a migration risky.
- **Recommended fix:** add `down.sql` for those seven (drop-only is acceptable if data loss is acknowledged in a comment), or record a formal "no-rollback, restore-from-backup" decision in `docs/Deploy-Runbook.md`.
- **Affected modules:** DB migration runner, deploy runbook, restore path.
- **Confidence:** High · **Status:** **Confirmed**

### F-07 — Property/transaction documents are served by a fully public static mount · MEDIUM
- **Evidence:** `server/src/index.js:232` — `app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }))`; uploads dir has `document/` and `video/` beside `photo/` (`server/src/routes/media.js:24,151-166`). The only protection is `Content-Disposition: attachment` + `nosniff` (index.js:189-232) and random filenames.
- **Why it matters:** owners' land documents / ID scans (PDF/photo documents) are, by design, admin-only in the UI, yet the bytes are reachable anonymously by anyone holding the URL. There is no signed URL and no per-file authorization check. Random names reduce brute force but do not constitute access control (URLs leak via exports, emails, chat, logs, and browser history).
- **Recommended fix:** move documents to a non-static path (`/api/media/document/:id`) behind `requireAuth` + ownership check, or issue short-lived signed URLs; keep `/uploads` static only for photos/videos.
- **Affected modules:** Media, transactions, property docs, PDF export, backup.
- **Confidence:** High (code) · **Status:** **Confirmed** (design exposure; no live URL test performed)

### F-08 — No Myanmar Unicode normalization (Zawgyi) anywhere in the stack · MEDIUM
- **Evidence:** `grep -rl "zawgyi|NFKC|normalize('NFC'"` across `server/src` + `client/src` → **0 files**. (`server/src/lib/myanmarText.js` exists but is used for text helpers, not normalization; `client/src/context/LangContext.jsx` = 1114 lines, `lang-en.js` = 3429 lines, `lang-zh.js` = 1441 lines.)
- **Why it matters:** Myanmar users commonly paste Zawgyi. Zawgyi and Unicode look identical but sort, compare and index differently → duplicate listings, failed searches ("ရန်ကုန်" vs. Zawgyi form), broken unique constraints, and mojibake in exports/emails/PDF.
- **Recommended fix:** normalize on ingest (`NFKC` + Zawgyi→Unicode detection/conversion) for searchable fields (title, address, township, notes), store the original alongside; add a guard test with a Zawgyi fixture. Note: converting Zawgyi requires a dedicated library — `NFKC` alone does **not** convert Zawgyi.
- **Affected modules:** Search, imports (xlsx/CSV), QGIS plot names, i18n, PDF/email, DB indexes.
- **Confidence:** High (absence verified) · **Status:** **Confirmed** (absence), **Not Audited** (real-world data quality impact)

### F-09 — Uncommitted work + stale production build = delivery/release-control gap · MEDIUM
- **Evidence:** `git status --short` → **35** modified/new files on `master` (cover reframe, Ward/Plot style presets, import log + rollback, lead-unlock-cost settings, notification-panel CSS, QGIS layer-table CSS, i18n baselines…), and production still serves the **old** upload dialog (user-reported: the native "Upload 54 files to this site?" browser prompt, i.e. the previous `webkitdirectory` drop zone). `HEAD` = `1228811`.
- **Why it matters:** (1) the workspace holds a large unreviewed, unrecoverable-if-lost body of work; (2) every fix described in this report (and everything since `1228811`) is **invisible to users** — including the notification-contrast fix and the QGIS layer fixes; (3) it blocks meaningful production risk assessment.
- **Recommended fix:** commit the work in reviewable slices, run the full verify (`server npm test`, `client vitest`, `vite build`, `test:a11y`), run migrations **030/031** on production, then deploy and re-verify the drop zone in the live site.
- **Affected modules:** whole delivery pipeline.
- **Confidence:** High · **Status:** **Confirmed**

---

## E. LOW ISSUES

| ID | Finding | Evidence | Fix |
|---|---|---|---|
| F-10 | `jwt.verify(token, getSecret())` is called **without pinning `algorithms: ['HS256']`** | `server/src/middleware/auth.js:104`, `:162`; `server/src/routes/settings.js` `optionalAuth`; `auth.js:766` | add `{ algorithms: ['HS256'] }` to every verify (hardens against algorithm-confusion classes) |
| F-11 | Admin MFA exists but is **optional**; bcrypt cost 10; password policy = length ≥ 8 only | `server/src/routes/auth.js:603-660` (TOTP), `:423` (register), bcrypt 10 at `:487`, `:589` | require TOTP for `role='admin'`; consider bcrypt 12; add a breached-password check |
| F-12 | `GET /api/agents` and `/api/agents/:id/detail` require only `requireAuth` → staff phone/email visible to **customer** accounts; same for `GET /api/properties/locations` | `server/src/routes/agents.js:19,34`; `properties.js:318` | add `requirePerm('agents.view')` (or strip contact fields for non-staff roles) |
| F-13 | Global JSON body limit is **20 MB** (`express.json({limit:'20mb'})`) with no per-route cap | `server/src/index.js:138` | lower the global limit; keep the big limit only on import/preview routes |
| F-14 | `POST /api/public/knowledge/:id/view` has no rate limit (view-count inflation) | `server/src/routes/public.js:135` | reuse `rateLimit()` |
| F-15 | 16 MB of Lighthouse artifacts tracked (repo bloat + F-01 vehicle); `lighthouse/report-admin-dom.json` may also capture admin DOM | `du -sh lighthouse` = 16M; `git ls-files lighthouse` | track only README/medians; gitignore the rest |
| F-16 | Notifications/announcement senders (`announcements.js:126-166`) are admin-gated, but **no per-recipient rate limit** for admin-triggered mass mail → accidental spam to the whole client base | `server/src/routes/announcements.js` | confirm-confirmation + dry-run count (audience-count exists ✓) before send |
| F-17 | No cookie/analytics consent layer, no DSAR (access/correction/deletion) flow, no documented retention schedule | no consent component found in `client/src`; no analytics present yet | fine **today** (no analytics = nothing to consent to), but required before adding GA/GTM/pixels; document retention + DSAR contact |
| F-18 | Giant files/components (maintainability) | `lang-en.js` 3429 · `AdminPanel.jsx` 2467 · `properties.js` 1522 · `lang-zh.js` 1441 · `PropertyForm.jsx` 1293 · `MapDrawer.jsx` 1214 · `public.js` 1202 · `HelpPage.jsx` 1193 · `QgisImportPanel.jsx` 1071 | split by domain (per-tab settings sections, per-route sub-routers); low urgency, high long-term payoff |
| F-19 | `.env.example` documents many vars, but production-critical ones remain undocumented-by-example (`SITE_URL`, `SITE_URLS`, `TRUST_PROXY`, `SESSION_IDLE_MS`, `GEMINI_API_KEY`, `TELEGRAM_WEBHOOK_SECRET`, `SETTINGS_ENCRYPTION_KEY`) | `server/.env.example` vs. env usage list (57 vars used) | add commented lines; note `TRUST_PROXY` is a **security-relevant** setting (fake `X-Forwarded-For` bypasses IP limits when enabled without a proxy) |
| F-20 | `docs/` mixes audits, runbooks, HTML/PDF exports and session logs with no index | `ls docs` (20+ files) | add `docs/README.md` index; archive dated reports |

---

## F. SECURITY FINDINGS — OWASP TOP 10 MAPPING

| OWASP 2021 | Status | Evidence / note |
|---|---|---|
| A01 Broken Access Control | 🟢 Good | Every router except the 6 intentionally-public files is closed by a file-level `router.use(requireAuth…)`; `requirePerm` is deny-by-default, strips `ADMIN_ONLY_PERMS` for non-admins, and admin-only deletes; `customer.js` scopes by `req.user.id`; public detail gates owner phone via `direct_contact`. Gaps: F-07, F-12 |
| A02 Cryptographic Failures | 🟢 Good | bcrypt hashes; AES-256-GCM settings secrets (`secretCrypto.js`); SHA-256 for reset tokens; random 32-byte reset tokens; `secure` cookies on HTTPS. Gap: F-11 |
| A03 Injection | 🟢 Good | All inspected SQL is parameterized (`$1…`); `maps.js` SSRF allow-list + manual redirects + re-check per hop + no body return; exec-free command usage |
| A04 Insecure Design | 🟡 | Lead-unlock, direct-contact and audit-log designs are sound; fail-open switches (F-04) and fail-open download (F-02) are design defects |
| A05 Security Misconfiguration | 🟡 | helmet + CSP on, `x-powered-by` off, CORS whitelist and prod/dev origin split, nosniff + attachment on uploads — strong; F-04, F-19 |
| A06 Vulnerable Components | 🟢 | `npm audit --omit=dev`: **0** (server 299 deps, client 64 deps); `exceljs` deliberately used instead of the CVE-prone `xlsx`; lockfiles present |
| A07 Auth Failures | 🟢 | Rate limits on login/register/OTP/forgot/reset, brute-force tracker with lock, CAPTCHA (Turnstile, optional), enumeration-resistant responses, OTP + TOTP, hashed device tokens, session revocation on password reset, 12 h idle + 7 d absolute |
| A08 Integrity Failures | 🟡 | `verifyUploadContent` magic-byte checks; no AV scanning (see AA); npm audit clean |
| A09 Logging/Monitoring Failures | 🟢 | `logSecurityEvent` (login_fail, login_inactive, captcha_fail, register_blocked…) + `logActivity` audit trail; no PII/password logging observed in inspected paths |
| A10 SSRF | 🟢 | `maps.js` is a model implementation; SMS provider URL comes from admin settings (admin-trusted), not user input |

---

## G. FUNCTIONAL BUGS / RELIABILITY

| ID | Bug | Evidence | Impact |
|---|---|---|---|
| G-1 | Download endpoint's error path returns the un-watermarked original (F-02) | `public.js:1146` | functional + IP control |
| G-2 | `download-photo` 404 message style differs from other endpoints (`{error:'Photo not found'}` vs. JSON vs. `sendFile` fallback) | `public.js:1133,1146` | inconsistent API contract, harder client handling |
| G-3 | `report.owner` is set to `null` on any owner-join error (`catch { row.owner = null }`) | `public.js:847` | a DB hiccup silently renders "no owner" instead of an error → confusing UX, hides failures |
| G-4 | `GET /api/public/settings` mutates the shared settings object per-request and deletes fields; relies on `shortCache` + `Vary: Cookie` | `settings.js:150-198` | correct today, but fragile if a future caller caches the object; a stale 30 s cache can briefly show a non-admin payload |
| G-5 | Global 20 MB JSON limit vs. per-route needs (F-13) | `index.js:138` | oversized payload = memory spike |
| G-6 | Migration rollback unavailable for 7 migrations (F-06) | migrations 014–020 | deploy recovery risk |

*Not Audited (could not be verified without a live DB / UI drive):* runtime error rates, race conditions on concurrent lead unlocks, view-counter race, PDF/export rendering edge cases, mobile layout. See R.

---

## H. ARCHITECTURE PROBLEMS

1. **`client/src/pages/admin/AdminPanel.jsx` (2467 lines) is a single mega-page** mixing settings, users, groups, backups, integrations, and AI config. Risk: one React state change re-renders unrelated tabs; high merge-conflict surface (see the 35 uncommitted files).
2. **`server/src/routes/public.js` (1202) and `properties.js` (1522)** carry many unrelated concerns (search, AI, report, download, exports). Splitting improves testability and reviewability.
3. **Duplicate/one-off scripts committed under `client/scripts/`** (`tmp-parcel-i18n2.mjs`, `plots-import.mjs`) — "tmp-" names should not live in the repo; move to `tools/` with a README or delete.
4. **i18n coupling:** three hand-maintained dictionaries (3.4k/1.4k lines) guarded by an `i18nCoverage` ratchet — good discipline, but the baseline JSON means new UI strings silently pass until the baseline is regenerated. A "no bare literal in JSX" lint would catch drift earlier.
5. **Auth/session design is layered beyond what most peers do** (JWT + `user_sessions` + idle + device tokens + `revokeUserSessions`). Keep it, but document it in one page — an undocumented multi-layer auth is where future regressions will hide.
6. **Positive:** `shared/permissions-catalog.js` is imported by **both** server and client with a `permissions-sync.test.js` guard — an excellent anti-drift pattern; extend the same idea to plot style presets and notification CSS guards (already begun).

---

## I. PERFORMANCE PROBLEMS

| ID | Issue | Evidence |
|---|---|---|
| P-1 | Unthrottled, CPU-bound public image endpoint (sharp composite per request) | `public.js:1128-1151` |
| P-2 | 20 MB global JSON parser limit, no route caps | `index.js:138` |
| P-3 | Unbounded `LIMIT 100`-style list queries and many correlated sub-selects in the public property list | `public.js:146-200`, `:674-700` |
| P-4 | 16 MB of Lighthouse reports tracked → clone/build-checkout cost | `lighthouse/` |
| P-5 | Large client bundle contributors (`lang-en/zh` inline dictionaries) | `client/src/context/lang-*.js` |
| P-6 | 7-day static `maxAge` on `/uploads` (correct for photos; **also applies to documents**) | `index.js:232` |

Positive: HTTP compression, short-TTL public caches with `Vary`, precompressed `.br` static serving, `shortCache` on public lists, brotli in build, DB indexes exist for hot paths (per schema tail), rate limiting present.

---

## J. DUPLICATE / DEAD CODE

- One `TODO/FIXME/HACK` across `server/src` + `client/src` (very clean).
- Scratch scripts committed (`client/scripts/plots-import.mjs`, `client/scripts/tmp-parcel-i18n2.mjs`) — treat as duplicate/dead tooling.
- Unused/legacy assets: `client/public/_diagram-check.pdf`, `server/data/props-repair-backup-*.json` are gitignored (good), but `lighthouse/report-admin-dom.json` (a captured DOM dump) is tracked and is effectively dead weight.
- Not Audited: exact duplicate-function detection across 67k LOC was not exhaustively performed (R).

---

## K. DEPENDENCY PROBLEMS

- **`npm audit --omit=dev` (2026-09-28): 0 vulnerabilities** — server (299 prod deps), client (64 prod deps). Dev deps were **not** audited in this pass (`--omit=dev`); run a full `npm audit` before release.
- Deliberate good choice: `exceljs` instead of SheetJS `xlsx` (documented in `server/src/lib/excel.js:1-6`) because of prototype-pollution/ReDoS CVEs — keep that comment, it prevents someone "simplifying" back.
- Lockfiles present in both workspaces (good for reproducible deploys).
- No typosquatting candidates observed in direct deps; no `postinstall` RCE scripts observed in the inspected package manifests (worth a formal `--ignore-scripts` check in CI).
- Risk: Node engine/version pinning was not verified (Not Audited) — a Node major bump can change `fetch`, `AbortSignal.timeout` and `structuredClone` behaviour used in `maps.js`.

---

## L. AUTHENTICATION & AUTHORIZATION FINDINGS

**Verified good:** role values are **server-assigned** (`'customer'`/`'agent'` literals in the INSERT, `auth.js:487`) — **no mass assignment of `role`/`active`/`listing_limit`**; duplicate username/email/phone checks with a suffix-collision loop; `must_change_password` and session revocation on reset; TOTP setup/confirm/disable; Telegram OTP channel with webhook secret; `logout` invalidates the server session; `verify-password` re-auth gate; login timing normalized on inactive accounts; security events logged.

**Gaps:** F-05 (reset enumeration), F-11 (optional admin MFA, bcrypt cost), F-10 (verify without `algorithms`), F-12 (agent contact visible to customers).

---

## M. DATABASE FINDINGS

- 32 migration dirs; canonical tail in `server/src/schema.sql` guarded by `server/test/schema-sync.test.js` (drift guard = excellent practice). Forward chain intact; **rollback chain incomplete (F-06)**.
- Parameterized SQL throughout the inspected routes (`$1…`) — no string-concatenated user input found.
- Transactions used for multi-step writes (plot style patch, media cover swap, plot import) — `client.query('BEGIN')…COMMIT` patterns observed.
- Settings secrets stored AES-256-GCM encrypted with a boot-time plaintext warning (`SETTINGS_ENCRYPTION_KEY`); legacy plaintext rows still readable (documented, backward compatible).
- Not Audited: live index coverage/`EXPLAIN` plans, connection-pool sizing, VACUUM/bloat, RLS vs. role grants, backup retention on the production host, and an **actual restore drill** (the runbook exists; execution not verified — R2).
- PII at rest: see Section 21; encryption at rest depends on host/disk (not verifiable from code).

---

## N. API FINDINGS

- Route inventory: 31 route modules. File-level auth posture: **`admin/ads/agent/agents/ai/announcements/backup/chatbotFaqs/clients/favorites/knowledge/locations/maps/media/plots/properties/reports/salesstats/savedSearches/sessions/socialImport/transactions/translations`** closed by `router.use(requireAuth[, requirePerm])`; intentionally public: `public.js`, plus `auth.js` (login/register/reset/captcha/csrf/me), `boundaries.js`, `customer.js` (scoped per-user), `help.js`, `settings.js` (GET only, secret-filtered), `testimonials.js` (write = `testimonials.manage`).
- **`plots.js` — all endpoints including `GET /` sit behind `router.use(requireAuth, requirePerm('properties.import'))` (line 413)** → QGIS layer data (including landowner-adjacent plot geometry) is **not** public. ✅
- `boundaries.js` accepts only `VALID_LEVELS = {2,4,6,7}` and joins a fixed filename — **no path traversal**. ✅
- Error handling: `sendServerError` centralizes 500s; `requirePerm` forwards internal errors to the central handler rather than leaking messages. ✅
- Gaps: F-02 (no rate limit on a public CPU endpoint), F-14, G-2/G-3 contract inconsistencies, and `plots.js` `GET /import-log` (line 810) returns history to anyone with `properties.import` (acceptable, but note it can contain operator usernames).
- Undocumented/debug endpoints: none found beyond the test-only flags of F-04; a `/api/health`-style endpoint exists by design (`index.js` boot logging includes `corsOrigins` count).

---

## O. FRONTEND FINDINGS

- **No `dangerouslySetInnerHTML` anywhere in `client/src`** (verified by grep) → no React XSS sink by default. ✅
- **No JWT/`auth` token in `localStorage`/`sessionStorage`** → session is cookie-based; XSS cannot trivially exfiltrate the session. ✅
- No hardcoded API keys in the client bundle (only placeholder strings in the admin settings UI). ✅
- CSP is enabled server-side (helmet, `index.js:53-100`), with `upgrade-insecure-requests` relaxed for local http — reasonable.
- RBAC is mirrored client-side from the **shared** catalog (`shared/permissions-catalog.js`) → UI hides actions it cannot perform, with a server-side re-check behind it. ✅
- i18n: EN/ZH dictionaries + coverage baseline + `langKeys` guard (ratchet present). Myanmar is the source language; **no Zawgyi handling (F-08)**.
- Accessibility: `@axe-core/playwright` + `server/tests/a11y.spec.js` + `npm run test:a11y` exist; `client/src/lib/*Css.test.js` guards are a clever way to lock contrast/dark-mode regressions (e.g. the notification empty-state contrast fix). Not Audited: a full WCAG pass on listings/forms/maps/PDF, keyboard trap checks in modals, focus return after closing.
- Responsive: breakpoints exist (`≤700px` hero change, mobile drawer) but a device-matrix pass was not performed.

---

## P. BACKUP / LOGGING / CONFIGURATION FINDINGS

- Backups: `server/src/routes/backup.js` (admin-only via `backup.manage`) with local ZIP, optional ZIP password, Telegram/MEGA cloud destinations, `create-download`, `zip-password-status`, `test-cloud`, `restore`, `reset-preview`/`reset`. Secrets for cloud are stored encrypted. ✅
- **Not verified:** whether backups actually run on schedule in production, whether they are stored offsite, retention, encryption of the archive, and a **tested restore** (RTO/RPO unknown). This is the largest remaining unknown — schedule a restore drill.
- Logging: `logActivity` (audit trail) + `logSecurityEvent` (login fail/inactive, captcha fail, register-blocked, privilege-relevant events). No password/token logging observed. No log-injection sanitization helper found for user-supplied values written into logs (LOW — recommend stripping CR/LF).
- Config: `loadEnv.js` with override precedence logging (secrets masked) is a genuinely thoughtful touch; `TRUST_PROXY` documented as "only enable behind a proxy" (correct warning). F-19 lists missing example entries.

---

## Q. MODULE-BY-MODULE AUDIT STATUS

| Module | Status | Notes |
|---|---|---|
| `server/src/index.js` (boot, headers, CORS, static) | **Audited** | helmet/CSP, CORS whitelist, upload guards, compression, flags |
| `middleware/auth.js`, `csrf.js`, `lib/cookies.js`, `lib/rateLimit.js`, `lib/permissions.js` | **Audited** | strong; F-10, F-11 |
| `routes/auth.js` | **Audited (deep)** | F-05; enumeration/inactive handling verified |
| `routes/settings.js` | **Audited (deep)** | C-1 secret filtering verified for admin/anonymous |
| `routes/public.js` | **Audited (deep)** | F-02, F-03, F-14, G-2/G-3 |
| `routes/maps.js`, `boundaries.js` | **Audited** | SSRF hardening, level allow-list |
| `routes/plots.js` | **Audited (auth posture + style patch)** | gated by `properties.import`; import/rollback logic previously verified |
| `routes/clients.js`, `properties.js`, `media.js`, `agents.js`, `customer.js` | **Partial** | route-by-route permission map verified; not every handler business rule read |
| `routes/ai.js` | **Partial** | all endpoints `requireAuth` + `requirePerm`; Gemini key server-side; prompt-injection/data-leak review not exhaustive |
| `routes/backup.js` | **Partial** | admin-gated, encrypted cloud secrets; restore correctness not executed |
| `routes/announcements.js`, `knowledge.js`, `transactions.js`, `sessions.js`, `ads.js`, `reports.js`, `salesstats.js`, `savedSearches.js`, `socialImport.js`, `translations.js`, `favorites.js`, `locations.js`, `help.js`, `testimonials.js`, `chatbotFaqs.js`, `admin.js` | **Partial** | auth posture + endpoints enumerated; handlers not line-by-line reviewed |
| `lib/gemini.js`, `lib/mail.js`, `lib/sms.js`, `lib/telegram.js`, `lib/pdf.js`, `lib/cloudBackup.js`, `lib/images.js` | **Partial** | key handling and transport looked at; no injection/exhaustive review |
| Client components/pages (`client/src/**`) | **Partial (sampled)** | no XSS sinks, no token storage, permission mirroring, a11y tooling present; not every component read |
| Client CSS guard suites | **Audited (sampled)** | dark-mode/contrast guards exist and are used |
| Migrations + `schema.sql` | **Audited (inventory)** | F-06 |
| CI (`ci.yml`, `lighthouse.yml`) | **Partial** | existence + purpose; Lighthouse leaks a token (F-01) |
| Dependencies | **Audited** | npm audit 0 (prod) |
| **Live production behaviour, load, DB internals, real restore** | **Not Audited** | out of scope under R2 |

---

## R. FILES / MODULES NOT FULLY AUDITED (with reason)

1. **Live production (umtkrealestate.com)** — no probing authorized (R2); also stale deploy (F-09).
2. **Database internals** (indexes, plans, pool, RLS, bloat) — needs DB access/`EXPLAIN`; not attempted.
3. **Backup/restore execution** — destructive; needs a staging drill.
4. **All 66 client test files' coverage quality** — existence counted, contents not reviewed line-by-line.
5. **`reports.js`, `transactions.js`, `sessions.js`, `ads.js`, `socialImport.js`, `knowledge.js`, `chatbotFaqs.js`, `translations.js`, `progress`-related helpers** — endpoints/permissions enumerated, business logic not fully traced.
6. **PDF/Excel/ZIP generation internals** (`lib/pdf.js`, `lib/excel.js` beyond the header, `lib/cloudBackup.js`) — not fully read; CSV/Excel **formula-injection** (`=`, `+`, `-`, `@`) sanitization on **export** was not verified (import side uses `exceljs` string cells; export writes DB values) → **treat as Suspected, LOW-MEDIUM** and check before any external-facing export.
7. **Gemini prompt-injection / PII-to-provider review** — keys are server-side and endpoints are permission-gated, but whether user-controlled text reaches the system prompt/tools unfiltered was not exhaustively traced → **Not Audited**.
8. **Email header-injection (CRLF) sanitization** — `nodemailer` is used (it rejects most invalid addresses), but recipient/subject built from user data (`clients/email`, `announcements`) was not traced to a sanitizer → **Not Audited**.
9. **Accessibility (full WCAG 2.1 AA)** — tooling exists; a manual pass was not performed.
10. **Payments/escrow** — not implemented in this codebase (`stripe|paypal|escrow|payment_intent` matches are CSS-only) → **N/A**.

---

## S. RECOMMENDED FIX PRIORITY

1. **F-01** rotate `JWT_SECRET`, untrack Lighthouse reports, purge/accept history. *(hours)*
2. **F-09** commit the 35 files, deploy, verify live drop zone; then run migrations 030/031 in production with a pre-deploy DB dump. *(hours)*
3. **F-02 / F-07** close the fail-open download path; put documents behind auth + signed URLs; add rate limit. *(1–2 days)*
4. **F-04** turn security kill-switches into production hard-fails. *(minutes)*
5. **F-05** genericize the forgot-password error. *(minutes)*
6. **F-03** round/gate public coordinates. *(hours)*
7. **F-06** add the 7 `down.sql` files **or** document the restore-based policy. *(hours)*
8. **F-08** Zawgyi normalization on the searchable fields + fixtures. *(1–2 days)*
9. **F-10/F-11/F-12** pin JWT algorithms, require admin TOTP, tighten agents/locations perms. *(hours)*
10. **F-13/F-14/P-1** body limits + rate limits. *(hours)*
11. Backup **restore drill** + documented RTO/RPO. *(half day, staging)*
12. **F-18** decompose the giant files (opportunistic, ongoing).

---

## T. OVERALL RISK RATING

| Dimension | Rating | Basis |
|---|---|---|
| Confidentiality | **Medium** | leaked admin token (F-01, mitigated by rotation), public documents (F-07), public coordinates (F-03) |
| Integrity | **Low-Medium** | strong authz/injection posture; fail-open switches (F-04) |
| Availability | **Low-Medium** | unthrottled CPU endpoint (P-1), 20 MB JSON (F-13) |
| Privacy/Compliance | **Medium** | F-03, F-07, no retention/DSAR policy (F-17) |
| Production readiness | **Not ready today** | F-01 unrotated + F-09 stale deploy + uncommitted work |
| **Composite** | **Medium-Low**, with one must-fix High | — |

---

## U. REAL-ESTATE FRAUD / LISTING INTEGRITY

**Present controls (verified in code):**
- Ownership is anchored to `owner_user_id`; agent portal endpoints (`/api/agent/*`) are all behind `requireAuth + requireAgent`, and property mutations are scoped to the owning agent (verified pattern in `agent.js`).
- Media is tied to `property_id` and uploaded by an authenticated user; `created_by` recorded.
- **Lead unlock** monetization exists (`/api/agent/leads/:id/unlock`, cost from settings) — a real anti-scrape control, because owner/agent contact is withheld (`direct_contact`) until unlocked. **This is the single strongest integrity feature in the product.**
- Public reporting: `POST /api/public/properties/:id/report` (reason/details/reporter, rate-limited) → `property_reports` table; admin-side moderation exists.
- Activity/history tables exist (`history.js`) for change trails; `plot_import_log` + rollback for map imports.
- Registration CAPTCHA (Turnstile) and OTP verification reduce fake account creation; phone normalization (`normalizeMyanmarPhone`) fights duplicate/throwaway identities.
- Wanted-listing submissions are folded into the `clients` CRM as leads with `lead_source` (useful for pattern detection).

**Gaps / recommendations:**
- No visible **deduplication/ghost-listing detector** (photo-hash or address-prefix match) — F-03 + duplicates are a classic scam vector; consider a perceptual-hash check on upload and an address-blocking heuristic.
- No visible **stolen-photo detection** or reverse-search integration; watermarking helps, but the F-02 bypass undermines it.
- No **identity verification strength** beyond agent verification flags (`agent_verified`) and `direct_contact`; consider requiring company registration/licence evidence before `agent_verified`.
- No **wire/BEC instruction-change safeguard** (no payments module today, so acceptable) — but property documents being public (F-07) is exactly the material a BEC attacker would mine; fix before enabling any payment flow.
- No moderation SLA/queue metrics surfaced in code (a queue exists).
- **Legal review required:** Fair Housing / advertising-bias in search and recommendations, and any referral/fee disclosure for the unlock credits. Nothing in the code blocks an ad/filter from embedding discriminatory criteria — the risk is data-entry and business policy, not code. Flag for local counsel.

---

## V. PRIVACY / CONSENT / DATA RIGHTS

- **PII collected:** owner/agent names, phones (multiple), emails, addresses, NIC/documents (uploads `document/`), coordinates/polygons, lead inquiries (name/phone/message), wanted-listings, reporter name/phone, client CRM notes/assignees, and login telemetry (IP + user-agent stored in `user_sessions`).
- **Access control:** `direct_contact` gates owner phone/email publicly (verified); `customer.js` scopes to `req.user.id`; settings secrets are filtered by role (verified). **Documents (F-07) and coordinates (F-03) are the two gaps.**
- **Data minimization:** `PUBLIC_SETTINGS` whitelist for anonymous settings is a good example of minimization; `delete s.logo_data/logo_mime` avoids shipping base64 logos.
- **Retention/deletion:** no retention schedule, no soft-vs-hard delete policy, no DSAR workflow, no consent record table (F-17). Soft-delete/`active` flags exist but anonymization on account deletion is not implemented (not verified).
- **Transit/at-rest:** HTTPS assumed at the edge (secure cookies when `x-forwarded-proto=https`); disk encryption depends on hosting; DB secrets encrypted at rest for settings only.
- **PII in URLs/logs:** photo/document URLs are `/uploads/<kind>/<random>` — no PII in filenames (good); `filename`/`original_name` are stored and could appear in exports/logs (`fixMojibake` handled, sanitization not exhaustive).
- **Legal review required:** Myanmar PDP situation, cross-border transfer (Telegram/MEGA/Gemini are foreign processors) and consent for sending customer contact data to AI/cloud providers.

---

## W. i18n (MYANMAR / ENGLISH / CHINESE)

| Check | Result |
|---|---|
| UTF-8 end-to-end | 🟢 Node + PostgreSQL default UTF-8; JSON APIs; `fixMojibake` helper exists for imported names |
| EN/ZH dictionaries | 🟢 `lang-en.js` (3429 lines), `lang-zh.js` (1441) + `i18nCoverage.baseline.json` ratchet + `langKeys.test.js` |
| Naming/keys | 🟢 keyed lookups via `LangContext`; no raw HTML rendering of translations (no XSS sink from locale files) |
| Zawgyi/Unicode handling | 🔴 **Absent (F-08)** — no detection, conversion, or NFKC normalization |
| Index/unique/sort correctness | 🟡 depends on byte-exact storage; Zawgyi input silently defeats it |
| Locale param safety | 🟢 locale drives dictionary selection only; no filesystem path built from locale (no LFI/traversal) |
| Date/number/currency | 🟡 `money_unit`/`currency` settings exist; per-locale number formatting not exhaustively verified |
| Fallback | 🟢 source language (Myanmar) fallback with coverage baseline |

---

## X. MAPS / GEOLOCATION

- **SSRF: hardened.** `/api/maps/resolve` allow-lists `google.com/googleapis.com/goo.gl/g.co` per hop, `redirect: 'manual'`, 10-hop cap, 10 s timeout, returns URL only, never the body (`server/src/routes/maps.js:24-70`). ✅ Model implementation — keep it.
- **Boundary bundles**: `/api/boundaries/:level` restricted to a fixed level set with server-side bbox filtering; no traversal, no external calls per request. ✅
- **Plot/Ward layers**: served only to `properties.import` holders; zoom-gated rendering in the client (Ward at z16-, plots at z17+) previously verified by canvas instrumentation. ✅
- **Coordinates**: precise lat/lng + polygon are public on the public detail endpoint (F-03). 🟡
- **Keys**: Google Maps key is a `secret`-flagged admin setting, never sent to non-admins (`settings.js` CREDENTIAL_KEYS) and never hardcoded in the client. **Not verified:** referrer/API-restriction on the key in the Google Cloud console, quota/billing alerts (configuration, not code) — **action required: restrict by HTTP referrer + API scope and set billing alerts.**
- **EXIF GPS**: no explicit EXIF-strip step observed on upload (client images come from cameras with GPS). sharp re-encodes on download, which strips metadata; the stored original may retain EXIF → **Suspected, LOW** (verify `lib/images.js`).

---

## Y. PHOTO / DOCUMENT / VIDEO / LINK STORAGE

| Control | Status |
|---|---|
| Magic-byte validation (`verifyUploadContent`) | 🟢 present on all inspected uploads |
| Size caps (`MAX_UPLOAD_MB` + per-kind `MAX_PHOTO_MB`/`MAX_VIDEO_MB`/`MAX_DOC_MB`) | 🟢 |
| Random filenames | 🟢 timestamp+random; no user-controlled names on disk |
| Path traversal on download | 🟢 blocked by regex guard **and** `path.join` normalization |
| Stored-XSS via upload | 🟢 `nosniff` + `Content-Disposition: attachment` for non-media; SVG deliberately not inline (`index.js:170-232`) |
| Image re-encode / EXIF strip | 🟡 on download only; originals retain metadata (Suspected) |
| AV/malware scan | 🔴 none |
| Documents private + signed URL + owner authz | 🔴 **Missing (F-07)** |
| Video tokenized streaming / hotlink protection | 🔴 public static, no tokens |
| Download authorization / IDOR on media ids | 🟡 DB-scoped per property for mutations; the static URL bypasses any check |
| Public enumerability | 🟡 random names, but `download-photo` is unthrottled (P-1) |
| External links in listings | 🟡 not audited for `javascript:`/open-redirect sanitization |
| License/watermark of photos | 🟡 watermark present but bypassable (F-02) |

---

## Z. PAYMENTS / ESCROW / WEBHOOKS

**Not applicable — no payment/escrow/PSP integration exists** (`stripe|paypal|escrow|payment_intent` only match CSS). Consequences:
- PCI scope today is **zero** — preserve that by never storing card data.
- The only monetary feature is the **lead-unlock credit** (`lead_unlock_cost` setting + `/api/agent/leads/:id/unlock`). Verified: the cost comes from settings server-side (not the client), unlock is `requireAgent`-scoped, and 9/9 server tests cover the roundtrip. **Recommend:** add an explicit per-user credit ledger with idempotency keys if unlock ever becomes real money, plus a price-change audit trail.
- Webhooks: the only inbound webhook is `POST /api/auth/telegram/webhook` (`telegramWebhookLimit` + `TELEGRAM_WEBHOOK_SECRET` present) — verify the secret is enforced in the handler before enabling Telegram login in production.
- **Before adding payments:** webhook signature verification, idempotency, server-side amount validation, refund permission checks, and BEC safeguards (F-07 must be fixed first).

---

## AA. ACCESSIBILITY / FAIR HOUSING / LICENSING

- **Accessibility:** tooling present (`@axe-core/playwright`, `playwright.config.js`, `tests/a11y.spec.js`, `npm run test:a11y`), CSS contrast/dark-mode guard suites in `client/src/lib/*Css.test.js`, and recent work explicitly fixed an unreadable empty-state (contrast ~5.8 → 11.7 dark, 7.6 light). **Not Audited:** full WCAG 2.1 AA sweep (map keyboard access, modal focus trap/return, form error announcement, PDF accessibility, screen-reader pass on listings).
- **Fair Housing / advertising:** search and ranking are data-driven; nothing in the code enforces non-discriminatory filtering, and listing free-text (`description`, `notes`) plus AI-generated copy can embed prohibited criteria. **Legal review required** for the local jurisdiction (US Fair Housing concepts do not map 1:1 to Myanmar, but any international marketing does).
- **RESPA/referral fees:** the unlock-credit model is a platform fee, not a referral kickback, but disclosure and agent compensation language must be reviewed. **Legal review required.**
- **Licensing:** `agent_verified` is a flag without expiry/revocation tracking → expired or revoked agent licences keep their badge until manually changed. Recommend `licence_no`, `verified_at`, `expires_at`, and auto-hide of the badge on expiry.
- **Advertising claims:** `about_trust` / testimonials are free text with no claim review; consider a moderation step.
- **Disclaimer:** ensure a terms/privacy page and a "listings are user-submitted" disclaimer are live before scaling.

---

## AB. TESTS, TOOLS, LIMITATIONS, ASSUMPTIONS

**Test inventory**
- Server: **28** test files under `server/test/*.test.js`, enumerated in `package.json` scripts (incl. `test:guards` with 11 wiring/sync/CSP/plot guard suites). Last full run in this project's history: **562/562 passing**.
- Client: **66** test files (`.test.js`/`.test.jsx`) — vitest + MSW + jsdom; last full run: **606/606 passing**, plus `vite build` clean. i18n ratchet suites (24/24) and CSS guard suites included.
- E2E/A11y: Playwright (`server/tests/a11y.spec.js`, `npm run test:a11y`), plus CI Lighthouse (`lighthouse.yml`).
- CI: `.github/workflows/ci.yml` and `lighthouse.yml` exist.
- Schema drift: `server/test/schema-sync.test.js` (excellent), `server/test/permissions-sync.test.js` (shared catalog), `server/scripts/check-audit-pdf.mjs` (`test:pdf`).

**Tools used:** ripgrep/`git grep`, targeted file reads, `npm audit --omit=dev`, git history/`ls-files`, migration/CI inventory. **Not used:** live URL scanners, fuzzers, load generators, DB access, restore drills, browser-driven UI walks of every page.

**Limitations & assumptions**
1. Everything here is **static/local** evidence; no production traffic was generated (R2).
2. Exploitability ratings for F-02/F-03/F-07 assume an attacker who can reach the API anonymously (true for `public.js`) — no WAF/CDN rule was assumed.
3. "0 dependency vulnerabilities" is a point-in-time snapshot (`--omit=dev`); dev deps were not audited and new CVEs appear continuously — re-run before every release.
4. The last full test-suite results (562/562, 606/606) are from the previous session; this audit did **not** re-run them, and **35 files are currently uncommitted**, so the green state is not asserted for the working tree.
5. Sections rated **Partial/Not Audited** (Q, R) must not be read as "clean".
6. Legal items (Section 21/23/AA) are flagged for counsel; this report is not legal advice.

---

## ROLE × PERMISSION MATRIX

Roles observed in code: `admin` (all `ALL_PERMS`), `agent` (staff/agency portal), `customer` (public-website account), `guest` (anonymous). Non-admins additionally receive permission sets from `user_groups` ∪ per-user `permissions`, **minus** `ADMIN_ONLY_PERMS` (deletions). `dashboard` is granted to every authenticated user (`server/src/lib/permissions.js:14-42`).

| Action / Resource | Guest | Customer | Agent (staff) | Admin |
|---|---|---|---|---|
| Public property search/list/detail | ✅ | ✅ | ✅ | ✅ |
| Owner **phone/email** | ⛔ (only if `direct_contact`, then 🔓) | ⛔ (same gate) | 🔓 if unlocked | ✅ |
| Public inquiry / wanted / alert / report / testimonial submit | ✅ (rate-limited) | ✅ | ✅ | ✅ |
| Own inquiries (`/api/customer/inquiries`) | ⛔ | ✅ (own rows only) | ✅ | ✅ |
| Favorites / saved searches | ⛔ | ✅ | ✅ | ✅ |
| Agent portal `/api/agent/*` (own profile, own listings, own media, own leads/inquiries) | ⛔ | ⛔ | ✅ (`requireAgent`) | ✅ |
| Lead unlock (credits) | ⛔ | ⛔ | ✅ | ✅ |
| Properties list / view | ⛔ | ⛔ (customer has no admin perms) | ✅ if `properties.view` | ✅ |
| Property create/edit | ⛔ | ⛔ | ✅ if `properties.create`/`edit` | ✅ |
| Property **delete** | ⛔ | ⛔ | ⛔ (admin-only perm) | ✅ |
| Media upload/cover/reorder | ⛔ | ⛔ | ✅ if `properties.edit` | ✅ |
| Clients CRM view/export/email | ⛔ | ⛔ | ✅ if `clients.view`/`clients.export` | ✅ |
| QGIS plots import / style / rollback / layer delete | ⛔ | ⛔ | ✅ if `properties.import` | ✅ |
| Maps link resolve | ⛔ | ✅ (any auth) | ✅ | ✅ |
| Agent directory (`/api/agents`, `/:id/detail`) | ⛔ | ⚠️ **✅ via `requireAuth` only (F-12)** | ✅ | ✅ |
| Reports / sales stats | ⛔ | ⛔ | ✅ if `reports.view`/`manage` | ✅ |
| AI (estimate/search/describe/social/script/integrity) | ⛔ | ⛔ | ✅ if `properties.view`/`edit`/`reports.view` | ✅ |
| Settings read | ✅ (whitelist only) | ✅ (secrets stripped) | ✅ (secrets stripped) | ✅ (full + secrets) |
| Settings write / test integrations | ⛔ | ⛔ | ✅ only if `settings.manage` granted | ✅ |
| Users, groups, sessions | ⛔ | ⛔ | ⛔ (`users.manage`) | ✅ |
| Backups (create/download/restore/reset) | ⛔ | ⛔ | ⛔ (`backup.manage`) | ✅ |
| Announcements / knowledge / chatbot FAQ / testimonials write | ⛔ | ⛔ | per-perm | ✅ |
| Uploads static (`/uploads/photo|video`) | ✅ (by URL) | ✅ | ✅ | ✅ |
| Uploads static (`/uploads/document`) | ⚠️ **✅ (F-07 — should be ⛔)** | ⚠️ | ⚠️ | ✅ |
| Health/diagnostics | per route | per route | per route | ✅ |

Legend: ✅ allowed · ⛔ denied · 🔓 allowed under the paid/`direct_contact` gate · ⚠️ finding.

---

## PRODUCTION DEPLOY — PRIORITIZED CHECKLIST (assessed state)

### P0 (must exist before deploy)
- [ ] **F-01** rotate `JWT_SECRET`; untrack/purge the leaked-token Lighthouse reports → **OPEN**
- [x] Critical issues: **none found**
- [x] Admin↔Customer authorization + IDOR/BOLA spot-checked (customer scoping, agent scoping, admin-only deletes) → **PASS**
- [x] No exposed secrets in tracked source (`git grep` for key patterns clean; `server/.env` gitignored) → **PASS** (except F-01)
- [ ] Bucket/upload security: documents are **public** (F-07) → **OPEN**
- [x] Auth/session/JWT + DB access posture (helmet, CSP, CORS whitelist, CSRF, bcrypt, rate limits, 2FA available) → **PASS**
- [ ] Deploy the pending work (F-09) + run migrations 030/031 with a fresh DB dump → **OPEN**

### P1
- [ ] PII access control & encryption: fix F-03 (coordinates) + F-07 (documents); keep `SETTINGS_ENCRYPTION_KEY` set in production → **OPEN**
- [x] Listing fraud & moderation controls (report endpoint, unlock-gated contacts, verification flags) → **PASS** (add dedupe/photo-hash later)
- [x] Payments/webhooks — no payment module; Telegram webhook secret present
- [x] Map key restriction: **code-side** key never leaks to non-admins; verify Google-console referrer/API restrictions + billing alerts → **verify manually**
- [ ] Dependency vulnerabilities: prod = 0 today, but run a **full** audit (incl. dev) in CI → **OPEN (process)**
- [ ] Backup/restore genuinely tested (RTO/RPO) → **OPEN (unknown)**
- [x] Security logging + events (login fail/inactive, captcha, activity audit) → **PASS** (add alerting)

### P2
- [ ] i18n encoding/normalization (F-08 Zawgyi/NFKC) → **OPEN**
- [ ] Consent + data-deletion (DSAR) flow + retention schedule (F-17) → **OPEN**
- [ ] Accessibility WCAG fixes (tooling exists; manual pass pending) → **OPEN**
- [ ] Performance/load test (P-1, P-2, P-5) → **OPEN**
- [ ] End-to-end + role-based regression (rerun full suites on the committed tree) → **OPEN**

### PRODUCTION GATE
| Condition | State |
|---|---|
| Critical = 0 | ✅ |
| High resolved (or risk-acceptance recorded) | ❌ F-01 open |
| Restore tested | ❌ unknown |
| Permission/security tests passing | ✅ previously (562/562, 606/606); **must re-run on the committed tree** |
| **Gate** | **❌ DO NOT DEPLOY yet** — F-01 + F-09 first |

---

### APPENDIX — EVIDENCE INDEX (paths)
`server/src/index.js` (helmet 53-100, CORS 122-137, JSON 138, static 189-232, flags 669-707, boot 756) ·
`server/src/middleware/auth.js` (sign 62-67, verify 104/162, getSecret 24-26, idle 32-35) ·
`server/src/middleware/csrf.js` (16-23, 41) · `server/src/lib/cookies.js` (4-58) ·
`server/src/lib/permissions.js` (14-42, 44-52) · `shared/permissions-catalog.js` ·
`server/src/routes/auth.js` (login 221-320, register 423-546, forgot 548-577, reset 579-601, TOTP 603-660, telegram webhook 675, logout 730, me 762, change-password 825) ·
`server/src/routes/settings.js` (optionalAuth 122-131, PUBLIC_SETTINGS 135-146, GET 150-198, PUT 199) ·
`server/src/routes/public.js` (agent gating 708/723, wanted→clients 750-798, report 799, detail 819-866, download 1128-1151, watermark preview 1185) ·
`server/src/routes/maps.js` (24-70) · `boundaries.js` (24-89) · `plots.js` (413 gate) ·
`server/src/routes/agents.js` (19, 34) · `clients.js` (47-248) · `media.js` (16-175) ·
`server/src/lib/excel.js` (1-60) · `server/src/migrations/*` (014-020 missing down.sql) ·
`server/.env.example` · `.gitignore` · `lighthouse/report-admin-*.report.json` (F-01) ·
`docs/Audit-Report-2026-09-09.md` (previous audit) · `server/playwright.config.js`, `server/tests/a11y.spec.js`
