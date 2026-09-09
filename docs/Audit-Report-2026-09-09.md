# UMTK Real Estate — Full-Project Comprehensive Audit Report

**ရက်စွဲ:** 2026-09-09
**Audit နယ်ပယ်:** Source Code, Database, API, Authentication/Authorization, Frontend, Backend, Admin Panel, User Portal, Maps, Forms, Popups, Reports, Email, Backup, AI Features, Configuration, Dependencies, Infrastructure Config — Project တစ်ခုလုံး
**Audit ပုံစံ:** Code ပြင်ဆင်မှု မလုပ်ပါ — Findings Report သာ (Read-only audit)
**Test အခြေအနေ:** Server tests **210/210 pass** · Client tests **65/65 pass**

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
| L-2 | Stale comments — agent.js "လုံးဝ အခမဲ့ · အကန့်အသတ်မဲ့" သို့သော် code က listing_limit enforce လုပ်သည် | `routes/agent.js` |
| L-3 | One-off script များ root တွင် စုနေ (build-blueprint-pdf.mjs, dark-audit*.mjs, e2e-*.mjs, full-ui-audit.mjs, map-admin-popup-test.mjs, generate-*.mjs…) — scripts/ သို့ ရွှေ့/ရှင်း | `server/*.mjs` |
| L-4 | Docs duplicate — `docs/*.html` နှင့် `client/public/docs/*` နေရာနှစ်ခု · print.js ပါ နှစ်နေရာ | `docs/` · `client/public/docs/` |
| L-5 | `home-shell-parts.js` static pre-render သည် `Home.jsx` နှင့် byte-exact ဖြစ်ရမည် — ပြောင်းတိုင်း နှစ်ဖက် လိုက်ပြောင်းရ (fragile, documented) | `home-shell-parts.js` |
| L-6 | `zip_password` ကို backup restore တွင် မည်သို့ verify လုပ်သည်ကို နားလည်ရန် — restore zip ဖိုင်မှ password စစ်မည် (documented) | `routes/backup.js` |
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
| F-3 | `register` → phone-only agent ကို username `u09…` auto-generate — client က ထို username ကို login form တွင် မသိလျှင် (OTP required ဖြစ်ချိန်) ဝင်ရခက် — UI တွင် username ပြသရန် စစ်ပါ | Low |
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
- **Duplicate:** `client/src/lib/myanmarText.js` vs `server/src/lib/myanmarText.js` (နှစ်နေရာ — sync risk, shared/ သို့ ရွှေ့နိုင်)။
- **Duplicate:** one-off audit/e2e scripts root (`server/e2e-*.mjs`, `dark-audit*.mjs`, `full-ui-audit.mjs`…) — scripts/ သို့။
- **Not duplicate (နှစ်ခုစလုံး အသုံးဝင်):** `Reports.jsx` (dashboard) vs `ReportsPage.jsx` (property reports) · `AdminPanel.jsx` vs သီးခြား admin pages — naming ကြောင့် ရှုပ်ထွေးနိုင် — rename သင့် (ReportsPage → PropertyReportsPage)။
- **Duplicated logic:** `normalizeIdentifier` (auth.js) နှင့် `normalizeMyanmarPhone` (sms.js) — phone normalization နေရာနှစ်ခု။

---

## K. Dependency Problems

- Server: **8 vulns** (2 high — nodemailer, sharp; 6 moderate — qs/express, adm-zip, uuid/exceljs)။
- Client: **7 vulns** (5 moderate, 2 high — react-router-dom chain) — browser-side impact နည်း။
- Root `package.json` — zod only, workspaces [] — unused workspace setup။
- နောက်ထပ်: `puppeteer` 25.x (large) · `@zip.js/zip.js` + `adm-zip` နှစ်မျိုးလုံး zip lib (တစ်ခုတည်း လုံလောက်နိုင်) — bundle dedupe။

---

## L. Authentication & Authorization Findings

| Area | Status |
|---|---|
| Login (username/email/phone) + OTP (email/SMS/Telegram/Authenticator) + Remember-device | ✅ Strong — rate-limited, enumeration-resistant |
| Session — httpOnly cookie, jti session rows, DB re-check, idle 12h, absolute 7d | ✅ Strong |
| Logout — server-side session delete + CSRF rotate | ✅ |
| Password reset — hashed 1h token, enumeration-safe | ✅ (reset endpoint rate-limit မရှိ — token 256-bit မို့ risk နည်း) |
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
| P2 | M-4: migrate legacy `server/migrations/` → runner or delete | 2h |
| P2 | M-2/M-7: env-bypass warning + CORS dev origin env-gated | 1h |
| P2 | M-3: Gemini key → header | 30m |
| P3 | M-8/M-10/M-11/M-12 + L-items | sprint |

---

## T. Overall Risk Rating

**🔴 HIGH** — Production deploy မလုပ်မီ **P0 (C-1, C-2)** နှင့် **P1 (H-1, H-2, H-4)** ကို ဦးစွာ ပြင်ရန် လိုအပ်သည်။ Authentication/session/CSRF/upload/XSS/SQL ကဏ္ဍများသည် ခိုင်မာပြီး ပြန်လည်တည်ဆောက်ရန် မလို — ပြဿနာများသည် သတ်မှတ်ထားသော endpoint/fix အနည်းငယ်တွင် စုနေသည်။

---

## Production Deploy မလုပ်မီ — Prioritized Checklist

**အရေးကြီးဆုံး (မလုပ်မဖြစ်):**
- [ ] 1. `GET /api/settings` — non-admin အတွက် secrets ပိတ် (C-1)
- [ ] 2. Telegram webhook secret_token verification (C-2)
- [ ] 3. `npm audit fix` (nodemailer, sharp, express/qs, adm-zip, uuid) (H-1)
- [ ] 4. `/uploads/document` နှင့် transaction/client media download auth-guard (H-2)
- [ ] 5. 500 error generic message (H-4)
- [ ] 6. JWT_SECRET (≥32 chars random) · `DB_SSL=true` (cloud) · SITE_URL/SITE_URLS မှန်ကန်စွာ .env ချိတ်
- [ ] 7. `AUTO_SETUP`/`SKIP_RATE_LIMITS`/`CSRF_DISABLED` production တွင် မဖွင့် — စစ်ပါ

**အရေးကြီး:**
- [ ] 8. Password change/reset → session + device-token revoke (M-1)
- [ ] 9. Permission catalog — shared source + CI sync check (H-3)
- [ ] 10. HTTPS-only (nginx redirect) + HSTS အတည်ပြု
- [ ] 11. `/api/health` မှ CORS/whitelist info ဖယ် (M-12)
- [ ] 12. Gemini key ကို header သို့ ပြောင်း (M-3)

**အကြံပြု:**
- [ ] 13. Migration စနစ် တစ်ခုတည်း ပြုစု (M-4)
- [ ] 14. DB secrets encryption-at-rest (M-5)
- [ ] 15. Register CAPTCHA + security-event logging (M-11, M-10)
- [ ] 16. Per-kind upload caps + video storage policy (M-8)

---
*Report generated by automated full-project audit — 2026-09-09 · UMTK Real Estate (umtknewapp)*