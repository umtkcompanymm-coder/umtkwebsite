# UMTK Real Estate — Full-Project Comprehensive Audit Report

**ရက်စွဲ:** 2026-09-09
**Audit နယ်ပယ်:** Source Code, Database, API, Authentication/Authorization, Frontend, Backend, Admin Panel, User Portal, Maps, Forms, Popups, Reports, Email, Backup, AI Features, Configuration, Dependencies, Infrastructure Config — Project တစ်ခုလုံး
**Audit ပုံစံ:** Code ပြင်ဆင်မှု မလုပ်ပါ — Findings Report သာ (Read-only audit)
**Test အခြေအနေ:** Server tests **249/249 pass** · Client tests **65/65 pass**

---

## A. Executive Summary

Project သည် ယေဘုယျအားဖြင့် **လုံခြုံရေး အလွှာပေါင်းစုံ ကောင်းမွန်စွာ တည်ဆောက်ထားသည်** —
httpOnly session cookie + JWT (jti) + DB re-check + idle timeout + device tokens · double-submit CSRF · helmet CSP · CORS whitelist · upload magic-byte verification · parameterized SQL (SQL injection မတွေ့) · bcrypt password · XSS-safe rendering (dangerouslySetInnerHTML မသုံး) · brute-force rate limiting · activity audit log။

သို့သော် **Security ဆိုင်ရာ Critical ပြဿနာ ၂ ခု** တွေ့ရှိရသည် — နှစ်ခုလုံးသည် **Server-Side** ဖြစ်ပြီး
(၁) ဝင်ထားသော user တိုင်း (အလွတ်မှတ်ပုံတင်ရုံဖြင့်) Admin ၏ Email/Cloud/AI လျှို့ဝှက်ချက်များကို ဖတ်နိုင်ခြင်း၊
(၂) Telegram OTP channel ကို မည်သူမဆို ပြန်လွှဲ (rebind) လုပ်နိုင်ခြင်း တို့ဖြစ်သည်။
ထို့ပြင် **High ပြဿနာ ၄ ခု** (dependency vulnerabilities, public uploads, permission catalog drift, error-message leakage) နှင့် **Medium/Low အများအပြား** ရှိသည်။

**Overall Risk Rating: HIGH** (Critical 2 + High 4 ရှိပြီး — production deploy မလုပ်မီ အောက်က checklist အတိုင်း ဦးစားပေး ပြင်သင့်သည်)

---

## B. Critical Issues

### C-1 — ဝင်ထားသော User တိုင်း Admin ၏ လျှို့ဝှက်ဆက်တင်အားလုံး ဖတ်နိုင်ခြင်း (Sensitive Data Exposure)
- **Severity:** Critical
- **Category:** Broken Access Control / Cryptographic Failures / Data Exposure
- **File:** `server/src/routes/settings.js` → `router.get('/')` (line ~150) · `optionalAuth`
- **Problem:** `GET /api/settings` တွင် `optionalAuth` က token ရှိ/မရှိသာ စစ်ပြီး **role ကို မစစ်ပါ**။ Anonymous ဖြစ်လျှင်သာ secrets ဖျောက်ပြီး — **ဝင်ထားသော user တိုင်း (customer/agent/staff မရွေး) full payload ရသည်** — `smtp_pass`, `mail_api_key`, `tg_token`, `mega_password`, `gemini_api_key`, `google_maps_api_key`, `zip_password` မှလွဲ၍ အားလုံး။
- **Why:** `if (!req.user) { strip secrets }` — authenticated ဖြစ်ရုံဖြင့် admin မလို။
- **Impact:** Public `POST /api/auth/register` သည် agent/customer အကောင့်ကို အလွတ်ဖွင့်ပေးသည် → attacker က အကောင့်ဖွင့် → login → `GET /api/settings` → SMTP password / MEGA cloud backup password / Telegram bot token / Gemini API key အားလုံး ခိုးယူ → ဖောက်သည်များထံ phishing email ပို့၊ backup ဒေတာ ခိုးယူ၊ AI key သုံးစားနိုင်သည်။
- **Reproduce (safe):** `curl -c c.txt -X POST localhost:3001/api/auth/register -H 'Content-Type: application/json' -d '{"full_name":"t","email":"t@t.com","password":"12345678","account_type":"customer"}'` ပြီး `curl -b c.txt localhost:3001/api/settings | grep smtp_pass`
- **Fix:** `requirePerm('settings.manage')` ဖြင့် အစားထိုး (သို့) secrets keys ကို `req.user.role === 'admin'` မှသာ ပြ — plus SMTP_PRIVATE_KEYS ကို non-admin အားလုံးတွင် ဖျောက်။ **AdminLayout/AuthContext မှ settings payload သုံးသည့်နေရာ စစ်ပြီး ချိန်ညှိရန်** (admin ဖောင်အတွက် full payload လိုသည်)။
- **Affects:** Admin panel, Portal, Email, Backup (Cloud), AI — modules အားလုံး။

### C-2 — Unauthenticated Telegram Webhook ဖြင့် မည်သူ့မဆို OTP Channel ပြန်လွှဲနိုင်ခြင်း (Account-Takeover Vector)
- **Severity:** Critical
- **Category:** Broken Access Control / Authentication Failure
- **File:** `server/src/routes/auth.js` → `POST /telegram/webhook` (line 574)
- **Problem:** Webhook သည် **auth မလို**၊ Telegram `secret_token` ကိုလည်း မစစ်ပါ။ Message `/start link_<userId>` ပို့ရုံဖြင့် ထို user ရဲ့ `telegram_chat_id` ကို **ပို့သူ၏ chat id** ဖြင့် အစားထိုးသည်။
- **Impact:** Attacker က မိမိ Telegram မှ `/start link_123` ပို့ → victim (id=123) ၏ Telegram OTP များ attacker ထံ ရောက် → (password ရရှိပြီးသား/ပေါက်ကြားထားလျှင်) full account takeover · victim ၏ OTP channel ကို DoS လည်း လုပ်နိုင်။ User id များသည် sequential integer ဖြစ်၍ enumerate လွယ်သည်။
- **Reproduce (safe):** Bot သို့ `/start link_<id>` message ပို့ပြီး DB တွင် telegram_chat_id ပြောင်းသွားခြင်း စစ် (test bot ဖြင့်သာ)။
- **Fix:** (1) webhook ကို Telegram မှ ပေးသော `secret_token` (setWebhook ချိတ်ချိန်တွင်) ဖြင့် စစ်ပါ (header `X-Telegram-Bot-Api-Secret-Token`) · (2) link မှ userId ကို အသစ်မသတ်မှတ်မီ — ထို user ကို ၎င်း၏ လက်ရှိ session ဖြင့် verify · (3) webhook ကို rate-limit ထည့်။
- **Affects:** Telegram OTP (2FA) module ။

---

## C. High Issues

### H-1 — အားနည်း/ခေတ်မမီသော Dependencies (Supply-Chain)
- **Severity:** High
- **File:** `server/package.json` · `client/package.json` (npm audit)
- **Findings:**
  - **nodemailer** (installed ≤9.1.0) — **High** × 4: recipient-domain validation bypass (GHSA-cc9r-2j5m-2m83, GHSA-wmmp-3585-3rmp), resolveContent file-access bypass (GHSA-8m3c-c648-2xjj), addressparser DoS (GHSA-2x7j-588g-ccc2) → `npm audit fix` (9.1.0+ ရှိ)
  - **sharp** <0.35.4 — **High**: libheif vulnerabilities (GHSA-rgj7-g3m4-5g8c) — server `^0.35.3` → 0.35.4+ သို့ တင်ရန်
  - **qs** via express 4.22.2/body-parser — Moderate DoS (GHSA-x5fp-wj9c-mxmx, GHSA-4mjr-xmp4-gh2g) → express 4.22.3+ (ရှိနေပြီး fix)
  - **adm-zip** — Moderate: symlink arbitrary overwrite (GHSA-vwc7-r8mq-g2x9) — backup zip ဖတ်ရာတွင် သုံးသည်
  - **uuid** via exceljs — Moderate
  - Client: 7 vulns (5 moderate, 2 high) — react-router-dom range; **`npm audit` ကို CI တွင် ထည့်ရန်**
- **Impact:** Remote DoS, crafted email → attacker domain သို့ ပို့ခံရခြင်း, malformed image → crash.
- **Fix:** `cd server && npm audit fix` · sharp → ^0.35.4 · express patch · `npm audit fix --force` ကို breaking change မဖြစ်စေရန် exceljs နေရာတွင် manual စစ်ပါ။

### H-2 — Uploads အားလုံး Auth မပါဘဲ Public ကျွေးခြင်း (IDOR-by-URL)
- **Severity:** High
- **File:** `server/src/index.js` — `app.use('/uploads', express.static(UPLOAD_DIR, ...))` · `serveDbPhoto` · `routes/media.js` · `routes/clients.js`
- **Problem:** `/uploads/document/…` (contracts, client ID cards, စာချုပ်များ) အပါအဝင် ဖိုင်အားလုံးကို **login မလို** မည်သူမဆို ဒေါင်းလုဒ်လုပ်နိုင်သည်။ ကာကွယ်မှုမှာ filename (timestamp+random) ၏ guessability သာ ဖြစ်သည်။ Public property detail မှ media URLs များ ထုတ်ပေးထား၍ document URL များ ပေါက်နိုင်သည်။
- **Impact:** Client ကိုယ်ရေးကိုယ်တာ စာရွက်စာတမ်း (ID, contract) ပေါက်ကြားနိုင်ခြင်း။
- **Fix:** အနည်းဆုံး `document/` folder ကို auth-guard (staff/agent ပိုင်ရှင်) ထားရန် — `GET /uploads/document/:file` ကို route ဖြင့် စစ်ပြီး original_name → 404 · photo/video ကို public ထားနိုင်။
- **Affects:** Clients CRM, Transactions, Property docs.

### H-3 — Client/Server Permission Catalog ကွဲနေခြင်း (Drift)
- **Severity:** High
- **Files:** `server/src/lib/permissions.js` (source of truth) vs `client/src/lib/permissions.js`
- **Problem:** Server တွင်သာ ရှိသော perms — `clients.export`, `agents.manage`, `knowledge.manage`, `testimonials.manage` (client စာရင်းတွင် မပါ)။ Client က `can()` ဖြင့် UI ပြ/မပြ ဆုံးဖြတ်သောကြောင့် — ဤ perms ရှိသော user များအတွက် ခလုတ်များ ပေါ်မည်မဟုတ် (သို့) perm assignment UI တွင် မပြ၍ ပေးလို့မရခြင်း။ Sync check မရှိ။
- **Impact:** Functional inconsistency, authorization UX bug — security မဟုတ်သော်လည်း မှားယွင်းစွာ "မပေးထား" ထင်စေနိုင်။
- **Fix:** Shared module (ဥပမာ `shared/permissions.js`) မှ နှစ်ဖက်စလုံး import · CI/test တွင် catalog equality check ထည့် (client `ssrParity.test.js` ပုံစံ)။

### H-4 — Error Handler မှ Internal Error Message ပေါက်ကြားခြင်း
- **Severity:** High
- **Files:** `server/src/index.js` error middleware (`res.status(500).json({ error: err.message })`) · `server/src/lib/permissions.js` (`requirePerm` catch → `e.message`)
- **Problem:** 500 error တိုင်း raw `err.message` (SQL detail, file path, library internals) ကို client သို့ ပြန်ပေးသည်။ Upload/route error များလည်း 400 တွင် `e.message` ပါတတ်သည်။
- **Impact:** Internal structure/info disclosure — attacker အတွက် reconnaissance အထောက်အကူ။
- **Fix:** Production တွင် generic `{ error: 'Server error' }` ပြန်၍ server log သို့သာ detail ရေး။

---

## D. Medium Issues

| ID | Finding | File |
|---|---|---|
| M-1 | **Password change/reset ပြီးနောက် session များ မရုပ်သိမ်း** — `change-password` / `reset-password` သည် `user_sessions` နှင့် `device_tokens` ကို မဖျက် → ခိုးယူထားသော session cookie 7 ရက်အထိ ဆက်အလုပ်လုပ်နိုင် | `routes/auth.js` |
| M-2 | **`SKIP_RATE_LIMITS=1` · `CSRF_DISABLED=1` env bypass** — production တွင် မှားဖွင့်မိပါက rate-limit/CSRF အားလုံး ပိတ်သည် · boot-time warning/log ထည့်ရန် | `index.js` · `middleware/csrf.js` |
| M-3 | **Gemini API key ကို URL query (`?key=`) ဖြင့် ပို့သည်** — reverse proxy/access log တွင် key မှတ်တမ်းဝင်နိုင် → `x-goog-api-key` header သုံးရန် | `lib/gemini.js` |
| M-4 | **Migration စနစ် နှစ်ထပ်** — legacy `server/migrations/*.sql` (005-007) ကို runner မှ မလည်ပတ် (dead) · `schema.sql` နှင့် `src/migrations/001_initial_schema/up.sql` နှစ်ခုလုံး schema source → drift risk | `server/migrations/` vs `server/src/migrations/` |
| M-5 | **Secrets များကို DB settings table တွင် plaintext သိမ်းသည်** (smtp_pass, tg_token, mega_password, gemini_api_key, zip_password) — encryption-at-rest မရှိ · zip_password ကို backup ZIP ကာကွယ်ရန်သာ သုံး | `schema.sql` |
| M-6 | **Login မှ account inactive ခွဲခြားပြ** — `'အကောင့် ပိတ်ထားပါသည်'` vs `'username/password မမှန်ပါ'` → mild user enumeration (forgot-password/resend-otp မှာတော့ ကောင်းစွာ ကာထား) | `routes/auth.js` |
| M-7 | **CORS တွင် `http://localhost:5173` အမြဲ ပါသည်** (production ပါ) — dev origin ကို env မှသာ ထည့်ရန် | `index.js` |
| M-8 | **Video/document upload size limit မရှိသလောက်** — MAX_UPLOAD_MB=200 (ပုံသေ) · per-kind cap + virus/malware scan မရှိ · storage exhaustion risk | `middleware/upload.js` |
| M-9 | **HTTP → HTTPS redirect မရှိ** (app-level) — nginx conf တွင် ရှိနိုင်သော်လ်ား deploy config အပေါ် မူတည် · `strict-transport-security` helmet မှ ရသည် | `index.js` |
| M-10 | **Security event logging မပြည့်စုံ** — failed login/brute-force/CSRF reject များကို activity_logs တွင် မမှတ် (successful actions သာ) · access log (morgan) မရှိ | `lib/audit.js` |
| M-11 | **Register သည် auto-login + no CAPTCHA** (rate 30/hr/IP) — bot account mass-creation နိုင် (C-1 နှင့် တွဲ၍ ဆိုးသည်) · CAPTCHA/turnstile ထည့်ရန် | `routes/auth.js` |
| M-12 | **`/api/health` က CORS whitelist ပါ ပြန်သည်** — ops အတွက် ရည်ရွယ်သော်လည်း config info disclosure (သေး) | `index.js` |

---

## E. Low Issues

| ID | Finding | File |
|---|---|---|
| L-1 | `users.role` · `properties.status/purpose/type` · `transactions.kind` တို့တွင် CHECK constraint မရှိ (code-level သာ) — DB-level integrity အတွက် ထည့်သင့် | `schema.sql` |
| L-2 | Stale comments — agent.js "လုံးဝ အခမဲ့ · အကန့်အသတ်မဲ့" သို့သော် code က listing_limit enforce လုပ်သည် ✅ **ပြင်ပြီး (2026-09-14)** | `routes/agent.js` |
| L-3 | One-off script များ root တွင် စုနေ (build-blueprint-pdf.mjs, dark-audit*.mjs, e2e-*.mjs, full-ui-audit.mjs, map-admin-popup-test.mjs, generate-*.mjs…) — scripts/ သို့ ရွှေ့/ရှင်း ✅ **ပြင်ပြီး (2026-09-14 — `server/scripts/`)** | `server/*.mjs` |
| L-4 | Docs duplicate — `docs/*.html` နှင့် `client/public/docs/*` နေရာနှစ်ခု · print.js ပါ နှစ်နေရာ ✅ **ပြင်ပြီး (2026-09-14 — sync script ဖြင့် single-source)** | `docs/` · `client/public/docs/` |
| L-5 | `home-shell-parts.js` static pre-render သည် `Home.jsx` နှင့် byte-exact ဖြစ်ရမည် — ပြောင်းတိုင်း နှစ်ဖက် လိုက်ပြောင်းရ (fragile, documented) ✅ **ပြင်ပြီး (2026-09-14 — full-tree parity test `homeShellParity.test.js` — renderToString(SiteLayout+Home) ↔ prerenderHomeShell — hydration-drift drift ၁ ခု ဖမ်းမိ (`/portal/login` → `/login` nav link) — client tests 78/78 pass)** | `home-shell-parts.js` |
| ~~L-6~~ ✅ **ပြင်ပြီး (2026-09-14)** — `routes/backup.js` restore flow တွင် zip password verify လုပ်ပုံ doc comments ထည့်ပြီး — `extractFullZip()` (WinZIP AES-256 HMAC auth tag verify · မှားလျှင် throw → 400) + upload restore ('' → admin စကားဝှက် fallback) + `POST /:id/restore` (server-local JSON — password မလို) | `routes/backup.js` |
| L-7 | Property/knowledge view-log cleanup သည် 30 ရက် — background job မရှိလျှင် manual/interval ဖြင့် သေချာ run ရန် | `lib/views.js` |

---

## F. Security Findings (Summary)

- ✅ **အလွန်ကောင်း:** SQL injection (parameterized queries အကုန်) · stored XSS (React escaping + dangerouslySetInnerHTML မသုံး + upload magic-byte + Content-Disposition attachment) · CSRF double-submit + rotation · CSP/helmet · CORS whitelist · JWT_SECRET fail-fast · httpOnly session cookie (JWT localStorage မဟုတ်) · password hashing bcrypt(10) · rate limiting (login/OTP/forgot/register/resend/ai/inquiry/wanted/alert) · session idle timeout + server-side revocation · device-token hashing · backup gitignore · upload path-traversal sanitize · boundary level whitelist · enumeration-resistant forgot-password/resend-otp · per-user scoping (favorites/saved-searches/sessions/inquiries/agent portal) · XSS in email templates (escapeHtml)။
- ❌ **အဓိက အားနည်းချက်:** C-1 (settings secrets), C-2 (Telegram webhook), H-2 (public uploads), H-4 (error leakage), dependency vulns (H-1)။
- OWASP Top 10 ချဉ်းကပ်မှု — Broken Access Control (C-1, C-2) · Cryptographic Failures (M-5, H-1) · Injection (SQL/XSS မတွေ့ — solid) · Security Misconfiguration (M-2, M-7, H-4) · Vulnerable Components (H-1) · Authentication Failures (M-1, C-2) · Data Exposure (C-1, H-2)။

---

## G. Functional Bugs

| # | Bug | Severity |
|---|---|---|
| F-1 | `verify-otp` သည် username ကို `.trim()` မလုပ် — client က space ပါပို့လျှင် OTP verify fail (resend-otp မှာ trim ရှိ) — minor inconsistency | Low |
| F-2 | `getBrand()` ပထမဆုံး fail ဖြစ်လျှင် cache က stale ဆက်သုံး၍ request တိုင်း DB retry (perf) — `at` timestamp ကို fail ချိန်တွင်လည်း set သင့် | Low |
| ~~F-3~~ ✅ **စစ်ပြီး — ပြဿနာ မရှိ (2026-09-14)** — server က register response (`otp_required` 202) တွင် `username` ပြန်ပေးပြီး · client Login.jsx က OTP step ၌ `📋 အကောင့်ဖွင့်ရန် နီးစပ်ပါပြီ — <username>` ဟု ပြသသည် — phone-only user လည်း မိမိ username သိမြင်ရသည်
| F-4 | NotificationsBell သည် 30s regular polling — hidden tab တွင်ပါ fetch (network waste) · `visibilitychange` ဖြင့် pause သင့် | Low |
| F-5 | `settings.js` code_prefix change — `WHERE code ~ $2` regex — old prefix ထဲ regex metachar ပါလျှင် escape လုပ်ထားသည် (escapeRegExp) ✅ | — |

---

## H. Architecture Problems

1. **Schema source နှစ်ခု** — `schema.sql` (idempotent full) + `migrations/001_initial_schema` — အနာဂတ် migration အသစ်များက ဘယ်ဟာပေါ်မှာ မူတည်မလဲ မရှင်းလင်း → **schema.sql ကို canonical အဖြစ် သတ်မှတ်ပြီး 001 ကို schema.sql မှ generate လုပ်ရန်** (သို့) reverse။
2. **Monorepo ဖွဲ့စည်းမှု** — root `package.json` workspaces အလွတ် · server/client သီးခြား lockfiles — dependency dedupe မရ → hoisting ဖြင့် ပေါင်းနိုင်သည်။
3. **`server/migrations/` legacy ဖိုင်များ** — dead code (005-007 ကို schema.sql တွင် ပြီးသား) — ဖျက်ရန်။
4. **Shared code** — `shared/schemas.js` (zod) ကို server/client နှစ်ဖက် import လုပ်ထား ✅ — permissions ကိုလည်း ဤပုံစံ ရွှေ့ရန် (H-3)။
5. **Admin panel page များစွာ** — 25+ lazy routes, individual permissions — well-organized; သို့သော် page-per-permission granularity ကြောင့် route တိုးတိုင်း sync လိုအပ်သည်။

---

## I. Performance Problems

- **N+1:** agent portal `/me` တွင် 5 scalar subqueries (ပေါင်းထားသော် OK) · NotificationsBell 30s polling · `brandCache` stale-on-failure retry (F-2)။
- **Index:** schema တွင် index များစွာ ထည့်ထားသည် ✅ (properties active/status/type/township/region, transactions status+deal_date, view_log unique day…) — query audit တွင် slow-query သိသာမှု မတွေ့။
- **Bundle:** client code-split + inline entry CSS + Brotli precompress ✅ · Lighthouse reports folder တွင် အဟောင်းများ ရှိ — လတ်တလော စစ်ရန်။
- **Uploads:** video များကို transcode/stream မလုပ် — original သာ သိမ်း → bandwidth/storage။

---

## J. Duplicate / Dead Code

- **Dead:** `server/migrations/005_remember_device.sql`, `006_agency_logo.sql`, `007_phone_ready.sql` (runner မှ မခေါ် — schema.sql တွင် ပြီးသား)။
- **Duplicate:** `docs/` vs `client/public/docs/` HTML reports + `print.js`။
- ~~**Duplicate:** `client/src/lib/myanmarText.js` vs `server/src/lib/myanmarText.js`~~ ✅ **ပြင်ပြီး (2026-09-14)** — `shared/myanmarText.js` (myanmarOnly + hasForeignLetters) တစ်နေရာတည်း · နှစ်ဖက် shim re-export (H-3 catalog pattern အတိုင်း)
- **Duplicate:** one-off audit/e2e scripts root (`server/e2e-*.mjs`, `dark-audit*.mjs`, `full-ui-audit.mjs`…) — scripts/ သို့။
- ~~**Not duplicate (နှစ်ခုစလုံး အသုံးဝင်):** `Reports.jsx` (dashboard) vs `ReportsPage.jsx` (property reports)~~ ✅ **ပြင်ပြီး (2026-09-14)** — `ReportsPage.jsx` → `PropertyReportsPage.jsx` rename (git mv · App.jsx route + component name လိုက်ပြင်) — naming ရှုပ်ထွေးမှု ရှင်း
- **Duplicated logic:** `normalizeIdentifier` (auth.js) နှင့် `normalizeMyanmarPhone` (sms.js) — phone normalization နေရာနှစ်ခု။

---

## K. Dependency Problems

- Server: **8 vulns** (2 high — nodemailer, sharp; 6 moderate — qs/express, adm-zip, uuid/exceljs) — ✅ **ပြင်ပြီး** — nodemailer ^9 · sharp ^0.35 · qs/uuid overrides (H-1) · adm-zip ကို @zip.js/zip.js ဖြင့် အစားထိုးပြီး (prod src တွင် မကျန် · test မှသာ reference ကျန်)
- Client: **7 vulns** (5 moderate, 2 high — react-router-dom chain) — browser-side impact နည်း။
- Root `package.json` — zod only, workspaces [] — unused workspace setup။
- နောက်ထပ်: ~~`puppeteer` 25.x (large)~~ ✅ **စစ်ပြီး — runtime dep ဖြစ်နေသည် (2026-09-14)** — help manual PDF (routes/help.js → manual-pdf.js → pdf-html.js) မှ prod တွင် တိုက်ရိုက် သုံးသဖြင့် dependencies တွင်သာ မှန်ကန် · render.yaml buildCommand က `node node_modules/puppeteer/install.mjs` ဖြင့် browser ထည့်သည် · ~~adm-zip + zip.js နှစ်မျိုး~~ adm-zip ဖယ်ရှားပြီး

---

## L. Authentication & Authorization Findings

| Area | Status |
|---|---|
| Login (username/email/phone) + OTP (email/SMS/Telegram/Authenticator) + Remember-device | ✅ Strong — rate-limited, enumeration-resistant |
| Session — httpOnly cookie, jti session rows, DB re-check, idle 12h, absolute 7d | ✅ Strong |
| Logout — server-side session delete + CSRF rotate | ✅ |
| Password reset — hashed 1h token, enumeration-safe | ✅ (rate-limit ထည့်ပြီး — 2026-09-14: `POST /reset-password` per-IP ၁ နာရီ/၁၀ · token 256-bit မို့ brute-force မဖြစ်နိုင်သော်လည်း probing ကန့်သတ်) |
| Role gate — `requireRole` / `requireAgent` / `requirePerm` (DB-fresh role) | ✅ Solid |
| Permission model — group ∪ per-user, admin-only deletes enforced server-side | ✅ Solid (catalog drift H-3 မှလွဲ) |
| **Password change → session revoke** | ❌ M-1 — မလုပ် |
| **Settings secrets access** | ❌ **C-1** |
| **Telegram webhook auth** | ❌ **C-2** |
| MFA/2FA | ✅ Authenticator (TOTP) + backup codes + Email/SMS/Telegram OTP |
| Admin protection | ✅ requirePerm + adminOnly deletes + password-on-save option |

---

## M. Database Findings

- **SQL injection:** မတွေ့ — queries အားလုံး parameterized ✅ (spot-check ~80 queries)။
- **Password/secret storage:** bcrypt(10) ✅ · settings table plaintext secrets ❌ (M-5)။
- **Constraints:** FK + UNIQUE + CHECK (sales_stats.month/count) အများစု ✅ · role/status CHECK မရှိ (L-1) · email/phone partial unique ✅။
- **Indexes:** rich ✅ — N+1 သိသာမှု မရှိ။
- **Data integrity:** duplicate-property detection (application-level) · property_history (full change log) ✅ · inquiry ↔ client ↔ user linkage ✅။
- **Backup/restore:** JSON full dump + ZIP password + cloud (Telegram/MEGA) auto-backup + restore endpoints (admin-only) ✅ — local backups gitignored ✅။
- **PII:** property_view_log တွင် sha256(IP) only ✅ — privacy-aware။

---

## N. API Findings

- **Insecure endpoints:** C-1 (`GET /api/settings`), C-2 (`POST /api/auth/telegram/webhook`)။
- **Missing per-endpoint auth:** မတွေ့ — router-level guards အကုန် စစ်ပြီး (chatbotFaqs/announcements/backup/knowledge/testimonials/settings အားလုံး guarded) ✅။
- **Rate limiting:** login/otp/forgot/register/resend/ai-search/inquiry/wanted/alert/agent-post ✅ · `/api/ai/*` (requirePerm) ✅ · public maps/boundaries cache ✅။
- **CSRF:** global double-submit + rotate-on-login ✅ · Bearer API client bypass (by design) ✅။
- **Validation:** zod shared schemas (client/server) + hand-rolled checks — body size 20mb cap · numeric/date normalization ✅။
- **Error responses:** H-4 — internal messages ပေါက်ကြား။

---

## O. Frontend Findings

- **XSS:** no dangerouslySetInnerHTML · no eval · React default escaping ✅ · API error messages များကို text အနေဖြင့်သာ render (documented) ✅။
- **Sensitive data:** JWT httpOnly cookie · CSRF non-httpOnly double-submit ✅ · localStorage တွင် public settings/brand cache သာ ✅။
- **Permissions UI:** RequirePerm route guards + sidebar များတွင် can() ✅ (H-3 drift မှလွဲ)။
- **State:** AuthContext/SettingsContext/FavoritesContext clean · reauth event on 401 ✅ · ErrorBoundary + chunk retry ✅။
- **Responsive/a11y:** aria-labels, keyboard handling (NotificationsBell), focus states ✅ · playwright axe a11y specs ရှိ။
- **NotificationsBell portal:** `createPortal(…, document.body)` ✅ — topbar CSS မသက်ရောက် (P1 fix ပြီးစီး)။
- **Minor:** long polling (F-4) · `/app/account` & `/app/help` သည် RequireAuth သာ (fine) · Home SSR shell byte-exact maintenance (L-5)။

---

## P. Backup / Logging / Configuration Findings

- **Backup:** `server/backups/*.json` plaintext full-dump — disk ပေါ်တွင် မကာကွယ် · cloud (Telegram/MEGA) password-protected ZIP ✅ · restore admin-only + password verify ✅ · gitignored ✅။
- **Logging:** activity_logs (mutations) ✅ · failed-login/security events မမှတ် (M-10) · no access log · console.error သာ — log centralization မရှိ။
- **Configuration:** `.env` gitignored + `.env.example` documented ✅ · JWT_SECRET fail-fast ✅ · TRUST_PROXY env-gated ✅ · `SKIP_RATE_LIMITS`/`CSRF_DISABLED` bypasses (M-2) · AUTO_SETUP=true boot-time (CI/Render) — production တွင် မှားဖွင့်မိပါက schema reset risk — သတိထားရန်။
- **Deploy:** deploy/ scripts (zcom/nginx/setup/update) · DEPLOYMENT.md ရှိ ✅ · nginx conf static files + proxy — HSTS/security headers nginx ဘက်တွင်လည်း စစ်ရန် (not audited line-by-line)။

---

## Q. Module-by-Module Audit Status

| Module | Status |
|---|---|
| Auth (login/register/OTP/TOTP/Telegram/SMS/session/password) | ✅ Audited — C-2, M-1, M-6, M-11 |
| Permissions / RBAC | ✅ Audited — H-3, H-4(part) |
| Properties (CRUD/import/export/dup-check) | ✅ Audited (routes) — clean |
| Agent Portal | ✅ Audited — tenant isolation solid |
| Clients CRM + follow-ups + media | ✅ Audited — H-2(part) |
| Transactions + media | ✅ Audited — H-2(part) |
| Reports / SalesStats / MarketWatch / Ads | ✅ Audited (guards) — clean |
| Public site (listing/detail/inquiry/wanted/alerts/download-photo) | ✅ Audited — clean (rate-limited) |
| Settings / brand / logo | ✅ Audited — **C-1** |
| Backup / restore / cloud | ✅ Audited (guards) — M-5 |
| AI (Gemini estimate/search/describe/social) | ✅ Audited — M-3, prompt-injection surface (rate-limited, output narrative only) |
| Email / SMTP / Mail API | ✅ Audited — H-1 (nodemailer), escapeHtml ✅ |
| Telegram bot/OTP | ✅ Audited — **C-2** |
| SMS OTP groundwork | ✅ Audited (config-gated) — no provider key committed |
| Maps (Leaflet/OSM/CARTO/Overpass fallback/boundaries) | ✅ Audited — CSP whitelist ✅ |
| Uploads (photo/video/document + magic-byte) | ✅ Audited — H-2, M-8 |
| Frontend routing/state/permissions | ✅ Audited — H-3, F-4, L-5 |
| Database schema/indexes | ✅ Audited — M-4, M-5, L-1 |
| Scheduled jobs (alerts/follow-up/plan-expiry/view cleanup) | ✅ Audited — intervals set |

---

## R. Files/Modules Not Fully Audited (Line-by-Line မဟုတ်)

- Client admin pages တစ်ခုချင်း (PropertyForm.jsx ~large, Dashboard.jsx, SettingsPage.jsx, MapPage.jsx, AiPage.jsx, SocialEditor/Import…) — API contract + route-gating အဆင့်သာ စစ်ပြီး UI logic line-by-line မဟုတ်။
- Client public pages (Home.jsx, Listing.jsx, SitePropertyDetail.jsx, LoanCalculator.jsx…) — အလားတူ။
- `deploy/*` scripts (deploy-zcom.py, update.sh, nginx conf) — configuration review သာ၊ execution မဟုတ်။
- `docs/` · `README.md` (39KB) · `DEPLOYMENT.md` — documentation accuracy မစစ်ရ။
- `lighthouse/*` report JSONs — performance evidence အဟောင်း။
- `shared/schemas.js` (140 lines) — zod contracts မြင်ပြီး၊ test pass။
- Playwright `server/tests/a11y.spec.js` — test files pass မဟုတ် (not run — Chromium မလို)။
- Database rows/data quality (real data inspection) — schema-level သာ။

---

## S. Recommended Fix Priority

| Priority | Fix | Effort |
|---|---|---|
| P0 (ချက်ချင်း) | C-1: `/api/settings` secrets — `requirePerm('settings.manage')` သို့ admin-only filter | 1h |
| P0 | C-2: Telegram webhook — secret_token verify + auth/rate-limit | 1-2h |
| P1 | H-1: `npm audit fix` + sharp/nodemailer/express update | 1h |
| P1 | H-2: `/uploads/document` auth guard (staff/agent-owner) | 2h |
| P1 | H-3: shared permissions module + sync test | 3h |
| P1 | H-4: generic 500 error + server-side logging | 1h |
| P2 | M-1: password change → revoke sessions/device tokens | 2h |
| P2 | ~~M-4: migrate legacy `server/migrations/` → runner or delete~~ ✅ ပြင်ပြီး | 2h |
| P2 | M-2/M-7: env-bypass warning + CORS dev origin env-gated | 1h |
| P2 | M-3: Gemini key → header | 30m |
| P3 | M-8/M-11 + L-items | sprint |

---

## T. Overall Risk Rating

**🔴 HIGH → ✅ Resolved (P0/P1)** — C-1, C-2 (P0) နှင့် H-1, H-2, H-4 (P1) အားလုံး ပြင်ပြီး (2026-09-11) · P2 မှ M-1, M-2, M-3, M-6, M-7 ပါ ပြင်ပြီး — ကျန်ရှိသော risk သည် Medium/Low items (M-5, M-8, M-11, L-items) သို့ သိသိသာသာ လျှော့ကျသည်။ Production deploy မလုပ်မီ checklist #6 / #10 (env/HTTPS config) ကို မဖြစ်မနေ စစ်ပါ။ Authentication/session/CSRF/upload/XSS/SQL ကဏ္ဍများသည် ခိုင်မာပြီး ပြန်လည်တည်ဆောက်ရန် မလို — ပြဿနာများသည် သတ်မှတ်ထားသော endpoint/fix အနည်းငယ်တွင် စုနေသည်။

---

## Production Deploy မလုပ်မီ — Prioritized Checklist

> **Status update (2026-09-11):** Critical/High အားလုံး (C-1, C-2, H-1, H-2, H-3, H-4) နှင့် Medium အများစု (M-1, M-2, M-3, M-4, M-5, M-6, M-7, M-8, M-10, M-11, M-12) **ပြင်ပြီး** — server tests **266/266 pass** · client tests **77/77 pass** · ကျန်ရှိသော fix များကို အောက်ဆုံး "ကျန်ရှိသေးသော Fix များ" တွင် ပြန်စာရင်းထားသည်။

**အရေးကြီးဆုံး (မလုပ်မဖြစ်):**
- [x] 1. `GET /api/settings` — non-admin အတွက် secrets ပိတ် (C-1) ✅ ပြင်ပြီး
- [x] 2. Telegram webhook secret_token verification (C-2) ✅ ပြင်ပြီး
- [x] 3. `npm audit fix` (nodemailer, sharp, express/qs, adm-zip, uuid) (H-1) ✅ ပြင်ပြီး
- [x] 4. `/uploads/document` နှင့် transaction/client media download auth-guard (H-2) ✅ ပြင်ပြီး
- [x] 5. 500 error generic message (H-4) ✅ ပြင်ပြီး
- [ ] 6. JWT_SECRET (≥32 chars random) · `DB_SSL=true` (cloud) · SITE_URL/SITE_URLS မှန်ကန်စွာ .env ချိတ် — *deploy အချိန် manual စစ်ရန်* — ✅ **documented** — DEPLOYMENT.md ၏ "Deploy-time Security Checklist (Audit #6/#10)" တွင် စာရင်းအပြည့်အစုံ: setup.sh က JWT_SECRET (`openssl rand -hex 48`) + SITE_URL/SITE_URLS (`--domain`) ကို အလိုအလျောက် ချိတ်ပေးပုံ · DB_SSL သည် z.com local-DB တွင် မလို (cloud DB မှသာ `true`) · M-5 `SETTINGS_ENCRYPTION_KEY` / M-11 `TURNSTILE_*` optional keys
- [x] 7. `AUTO_SETUP`/`SKIP_RATE_LIMITS`/`CSRF_DISABLED` production တွင် မဖွင့် — boot-time loud warning ထည့်ပြီး (M-2) ✅

**အရေးကြီး:**
- [x] 8. Password change/reset → session + device-token revoke (M-1) ✅ ပြင်ပြီး
- [x] 9. Permission catalog — shared source + sync test (H-3) ✅ ပြင်ပြီး
- [ ] 10. HTTPS-only (nginx redirect) + HSTS အတည်ပြု (M-9) — *deploy အချိန် manual စစ်ရန်* — ✅ **documented** — DEPLOYMENT.md #10 table: HTTP→HTTPS redirect ကို `curl -sI` ဖြင့် verify · **HSTS header ထွက်ရန် `TRUST_PROXY=true` လိုအပ်ပုံ** (helmet က secure request မှသာ `Strict-Transport-Security` ထုတ်သည် — nginx proxy နောက်မှာ flag မထည့်လျှင် header မထွက်) · certbot renewal timer စစ်နည်း
- [x] 11. `/api/health` မှ CORS/whitelist info ဖယ် (M-12) — ✅ ပြင်ပြီး — origin စာရင်း မပါဘဲ `corsOrigins` count သာ ပြန်သည် (ops စစ်ရန်)
- [x] 12. Gemini key ကို header သို့ ပြောင်း (M-3) ✅ ပြင်ပြီး
- [x] 13. CORS dev origin gating — `localhost:5173` သည် development/test မှသာ whitelist ထဲ ပါ · production (NODE_ENV=production) တွင် မပါ (M-7) ✅ ပြင်ပြီး (test: "M-7 — CORS dev origins are env-gated")
- [x] 14. Inactive account login enumeration-resistant — generic 401 message (M-6) ✅ ပြင်ပြီး

**အကြံပြု:**
- [x] 15. Migration စနစ် တစ်ခုတည်း ပြုစု (M-4) ✅ ပြင်ပြီး — legacy `server/migrations/` (005-007) ဖျက် · schema.sql canonical · 014_schema_consolidation migration ဖြင့် drift ပိတ် · drift-guard test (`test/schema-sync.test.js`) ထည့်
- [x] 16. DB secrets encryption-at-rest (M-5) ✅ ပြင်ပြီး — `SETTINGS_ENCRYPTION_KEY` env + AES-256-GCM (`lib/secretCrypto.js`) — encrypt-on-write (settings PUT) / decrypt-on-read (settings GET · mail · telegram · gemini · cloudBackup · zipPassword) · legacy plaintext rows ဆက်လည်ပတ် (backward compat — key မချိတ်ရသေးလျှင် plaintext ဆက်သိမ်း + boot warning)
- [ ] 17. Register CAPTCHA (M-11) — ✅ **ပြင်ပြီး (code) — keys ချိတ်မှ ဖွင့်** — server `lib/captcha.js` (Cloudflare Turnstile siteverify — fail-closed · `GET /api/auth/captcha-config` site key) + register gate (token မပါ → 400 `captcha_failed` + `captcha_fail` security log) · client `TurnstileBox.jsx` (invisible `interaction-only` widget — config disabled ဖြစ်လျှင် ဘာမှ မပြ၊ submit မတား) — Login.jsx (agent, step 2) · AccountPage.jsx (customer) register forms ထဲ ထည့်ပြီး · CSP `challenges.cloudflare.com` (script/frame) ရှိပြီးသား · production boot warning (keys မပါ) · ops — `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` (server/.env) + `VITE_TURNSTILE_SITE_KEY` (client build) ချိတ်မှ အလုပ်လုပ်သည် (Cloudflare test keys ဖြင့် စမ်းနိုင်) · tests — server 3 (config off/on · gated 400 + security log · ungated unchanged) + client 6 (TurnstileBox unit) + register-flow integration
- [x] 18. Security event logging — failed login / brute-force lock / CSRF reject → activity_logs (M-10) ✅ ပြင်ပြီး — `logSecurityEvent()` fire-and-forget · Admin Activity Log တွင် `entity_type='security'` အနေဖြင့် မြင်ရ (test: "M-10 — security events logged into activity_logs") · 🛡️ review UI — HistoryPage (မှတ်တမ်းများ) တွင် "လုံခြုံရေး အဖြစ်အပျက်များ" quick filter + အနီ badge (badge-security) — login_fail · login_inactive · brute_force_lock · csrf_reject · captcha_fail များကို တစ်နှိပ်တည်း စစ်နိုင် (ip/user-agent/identifier hint details ပါ)
- [x] 19. Per-kind upload caps + video storage policy (M-8) — ✅ **ပြင်ပြီး** — `middleware/upload.js` — `UPLOAD_CAPS` (photo 15MB · video MAX_UPLOAD_MB · document 50MB — env `MAX_PHOTO_MB`/`MAX_VIDEO_MB`/`MAX_DOC_MB` ဖြင့် ချိန်နိုင် · 0 = ထို kind ပိတ်) + `verifyUploadSize` middleware (size ကျော်လျှင် 400 + မြန်မာ label + batch ဖိုင်များ ဖျက် — orphan မကျန်) · route ၁၅ နေရာအားလုံး (media/agent/agents/announcements/auth/clients/knowledge/properties/salesstats/settings) တွင် `verifyUploadContent` ရှေ့မှာ ခေါ်ပြီး · backup restore (admin-only · ကိုယ်ပိုင် 1GB limit) ကို exempt ထားသည် (full-dump ZIP/JSON ကြီးများ ပြန်ထည့်နိုင်ရန်) · MAX_UPLOAD_MB သည် global hard ceiling (multer limits) အနေဖြင့် ဆက်ရှိ · video transcode/stream မပါ (original သိမ်း — Performance ကဏ္ဍ ကြည့်ပါ) · tests — unit 2 (UPLOAD_CAPS defaults · verifyUploadSize oversized/ok/single) + integration 1 (MAX_PHOTO_MB=0.001 server — 64KB photo → 400 / 64KB video → ကျော်)

### ကျန်ရှိသေးသော Fix များ (Remaining — 2026-09-11 အထိ)

**Code fix လိုသေးသည် (Medium):**
- (မရှိတော့ပါ — M-8 ပါ ပြင်ပြီး — 2026-09-11)

**ပြင်ပြီး (2026-09-11 update):**
- **M-8** — per-kind upload size caps — `UPLOAD_CAPS` + `verifyUploadSize` (အသေးစိတ် — checklist #19) · malware/virus scan မပါ (signature (magic-byte) check ရှိပြီး — full AV scan သည် ops/infra ဆုံးဖြတ်ချက်)
- **L-7** — view-log cleanup — `lib/views.js` `startViewLogCleanup()` background job (၆ နာရီတစ်ခါ · boot ပြီး ၅ မိနစ်မှ စ · `timer.unref()` — shutdown မတား) — property_view_log + knowledge_view_log 30-day retention တို့ကို သေချာစောင့်ရှောက် (ယခင် view ခေါ်တိုင်း 5% probability နည်း — traffic နည်းရင် log စုနေနိုင်) · `countPropertyView`/`countKnowledgeView` မှ random cleanup ဖယ် · `VIEW_CLEANUP_FIRST_MS` env (test override) · test — spawned server (VIEW_CLEANUP_FIRST_MS=0) အတွင်း 31 ရက်ဟောင်း rows ဖျက်ပြီးကြောင်း · လတ်တလော row ကျန်ကြောင်း end-to-end အတည်ပြု
- **M-10** — security event logging — `logSecurityEvent()` (audit.js) ဖြင့် failed login (`login_fail`) · inactive-account login (`login_inactive`) · brute-force lock (`brute_force_lock`) · CSRF reject (`csrf_reject`) များကို activity_logs တွင် မှတ်ပြီး (password/OTP မသိမ်း · fire-and-forget — flow မနှောင့်နှေး)
- **M-12** — `/api/health` သည် whitelist အပြည့်အစု မပြန်တော့ — `corsOrigins` (count) သာ · origin တစ်ခုချင်း စစ်ရန် CORS preflight သုံး (test: "M-12 — /api/health does not disclose CORS whitelist")
- **M-4** — legacy `server/migrations/` (005-007 — runner မလည်ပတ်) ဖျက်ပြီး · `src/schema.sql` ကို canonical single schema source အဖြစ် သတ်မှတ် · schema.sql တွင်သာ ရှိခဲ့သော parts (device_tokens ဇယား · `idx_users_email_unique` · `idx_properties_featured` · `telegram_link_token` C-2 fix · agent_verified/agency_logo စသည်) ကို **014_schema_consolidation** migration ဖြင့် migration chain ထဲ ပြန်ထည့် (boot-path DB များလည်း ရရှိ) · drift guard — `test/schema-sync.test.js` သည် schema.sql ↔ migration chain (tables/indexes/columns/RLS) ကို နှိုင်းယှဉ်၍ ကွဲပြားလျှင် fail
- **M-5** — settings-table secrets (smtp_pass · mail_api_key · tg_token · mega_password · gemini_api_key · zip_password · tg_webhook_secret) **encryption-at-rest** — `lib/secretCrypto.js` (AES-256-GCM, per-value random IV + auth tag) · env `SETTINGS_ENCRYPTION_KEY` (hex 64 chars — အကြံပြု · သို့ passphrase ≥24 chars scrypt derive) · encrypt-on-write — settings PUT + zip-password route + ensureSetup seed · decrypt-on-read — settings GET (admin payload) · `lib/mail.js` (getSmtpConfig) · `lib/telegram.js` (bot token + webhook secret) · `lib/gemini.js` · `lib/cloudBackup.js` · `lib/zipPassword.js` · legacy plaintext rows များ prefix-guard ဖြင့် မထိဘဲ ဖတ်ရ (backward compatible — key မချိတ်ရသေးလျှင် plaintext ဆက်သိမ်းပြီး boot warning ထုတ်သည် · decrypt fail လျှင် ထို key '' ထား၍ service degrade) · tests — `test/secretCrypto.test.js` (9 unit) + API integration 2 (DB raw value plaintext မဟုတ်ရ · legacy row passthrough)
- **M-11** — register CAPTCHA (Turnstile) — **code ပြင်ပြီး** · server gate (`lib/captcha.js` siteverify fail-closed · token မပါ → 400 + `captcha_fail` security event) · client invisible widget (`TurnstileBox.jsx` — Login.jsx agent register step 2 + AccountPage.jsx customer register) · keys မချိတ်ရသေးလျှင် လုံးဝ ပိတ် (backward compatible — config endpoint disabled ပြန်၊ widget မပြ၊ server မစစ်) · production boot warning · tests — server 3 + client 6 + register-flow integration

**Deploy အချိန် manual စစ်ရန် (code fix မဟုတ်):**
- Checklist #6 / #10 — **DEPLOYMENT.md → "Deploy-time Security Checklist (Audit #6/#10)"** တွင် အသေးစိတ် စစ်ဆေးနည်း အပြည့်အစုံ ပါပြီ — setup.sh auto-config (JWT_SECRET/SITE_URL) · DB_SSL မလိုအပ်ပုံ (z.com local DB) · HTTPS redirect + HSTS verify commands · M-5/M-11 optional env keys
- nginx security headers — deploy တိုင်း response header များ (`X-Frame-Options` · `Strict-Transport-Security`) လက်တွေ့ စစ်ရန်

**Low (L-items):** L-1 (role/status CHECK constraints ✅) · ~~L-2 (stale comments)~~ ✅ **ပြင်ပြီး (2026-09-14)** — agent.js header + POST /properties comments ကို အမှန် behavior (plan listing_limit + anti-spam rate-limit) နှင့် ကိုက်ညီစေ ပြင် · ~~L-3 (one-off scripts)~~ ✅ **ပြင်ပြီး (2026-09-14)** — root .mjs ၁၂ ဖိုင်ကို `server/scripts/` သို့ git mv · relative paths (imports/outputs/.env) လိုက်ပြင် · node --check ၂၃ ဖိုင် OK · ~~L-4 (docs duplicate)~~ ✅ **ပြင်ပြီး (2026-09-14)** — `docs/` canonical · `client/public/docs/` ကို build/dev-time sync script (`client/scripts/sync-public-docs.mjs` — dev/predev + build) ဖြင့် auto-copy (stale App-Blueprint copy ပါ update) · ~~L-5 (SSR shell byte-exact)~~ ✅ **ပြင်ပြီး (2026-09-14)** — full-tree parity guard test (`client/src/lib/homeShellParity.test.js`) — client renderToString (SettingsProvider→AuthProvider→Toast→SiteLayout→Home) ↔ `prerenderHomeShell()` ကြား hydration-relevant drift ကို CI က ဖမ်း (style canonicalization + attr sort + react-router `data-*` ignore) · တွေ့ရှိချက် — shell nav login link `/portal/login` သည် client `/login` နှင့် ကွဲ (redirect ရှိသော်လည်း hydration attr mismatch) → shell ကို `/login` သို့ ပြင် · ~~L-6 (restore zip password verify doc)~~ ✅ **ပြင်ပြီး (2026-09-14)** — backup.js restore flow တွင် doc comments ထည့် (AES HMAC auth-tag verify · '' → admin pw fallback · server-local restore path — password မလို) · Functional — ✅ **ပြင်ပြီး (2026-09-11):** F-1 (`verify-otp` username `String().trim()` — resend-otp convention အတိုင်း) · F-2 (brand cache fail ဖြစ်ချိန် `at` timestamp set — TTL အတွင်း request တိုင်း DB retry/2.5s timeout မဖြစ်တော့) · F-4 (NotificationsBell polling `visibilitychange` ဖြင့် hidden tab တွင် ရပ် · ပြန်မြင်လျှင် ချက်ချင်း reload + interval ပြန်စ) · L-7 (view-log cleanup — background job — အပေါ်တွင်)

---
*Report generated by automated full-project audit — 2026-09-09 · Checklist status update — 2026-09-11 · UMTK Real Estate (umtknewapp)*
<!-- stale-probe (temporary) — CI freshness guard verification 1789366749 -->
