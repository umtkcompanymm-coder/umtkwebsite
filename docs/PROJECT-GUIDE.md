# 📘 UMTK Real Estate — Project လမ်းညွှန် (Step by Step)

| | |
|---|---|
| **ရည်ရွယ်ချက်** | အသစ်ရောက်လာသူ (developer / agent) တစ်ဦးသည် ဒီစာတမ်းကို အပေါ်မှ အောက်သို့ ဖတ်ရုံဖြင့် **စက်ထဲ run နိုင်ရန် · feature ထည့်နိုင်ရန် · test/deploy လုပ်နိုင်ရန်** |
| **အခြေခံအချက်** | repo ကို clone ပြီးသား · Node ≥ 22.22 · PostgreSQL ရှိပြီးသား |
| **နောက်ဆုံး စစ်ဆေးချိန်** | 2026-09-22 (server tests 332 · client tests 292) |
| **အခြား စာတမ်းများ** | အဆင့် ၁၂ တွင် ကြည့်ပါ — ဒီစာတမ်းက လမ်းညွှန်ချုပ်၊ အသေးစိတ်က ထိုစာတမ်းများတွင် |

**လိုက်နာပုံ** — အဆင့် ၀ (နားလည်ရန်) → အဆင့် ၁ (run ရန်) → အဆင့် ၂–၅ (အတွင်းပိုင်း သိရန်) → အဆင့် ၆ (အလုပ်လုပ်ရန်) → ၇–၈ (test/deploy) → ၉–၁၀ (ပြဿနာဖြေ/လုံခြုံရေး)။

---

## ၀။ တစ်မိနစ်အတွင်း နားလည်ရန်

**UMTK Real Estate** = monorepo တစ်ခုတည်းထဲတွင် —
**Express API** (PostgreSQL) + **React SPA** (Admin Webapp + Customer Website + Agent Portal) + **shared/** (နှစ်ဖက်လုံး သုံးသည့် Zod schema / permission catalog)။

### ၀.၁ Folder တစ်ခုချင်း

| လမ်းကြောင်း | ဘာလဲ | အရေးကြီးသည့် ဖိုင် |
|---|---|---|
| `server/` | Express API · DB · PDF/Excel · backup | `src/index.js` (entry) · `src/db.js` · `src/schema.sql` · `src/routes/**` · `src/lib/**` · `src/middleware/**` · `test/**` |
| `client/` | React + Vite SPA | `src/App.jsx` (route အားလုံး) · `src/api.js` (fetch wrapper) · `src/pages/{admin,public,portal}` · `src/components` · `src/context` · `src/styles` · `public/` (sw.js·icons) |
| `shared/` | နှစ်ဖက်သုံး module | `schemas.js` (Zod) · `permissions-catalog.js` · `myanmarText.js` |
| `docs/` | စာတမ်းများ + generated PDF/HTML | `PROJECT-GUIDE.md` (ဒီဖိုင်) · `TESTING-GUIDE.md` · `deploy-zcom.md` · `App-Blueprint.html` |
| `deploy/` | deploy script များ | `setup.sh` (VPS အသစ်) · `update.sh` (update bundle) · `deploy-zcom.py` · `nginx-*.conf` |
| `.github/workflows/ci.yml` | CI (job ၄ ခု) | client tests · server guards · npm audit · audit-PDF freshness |

### ၀.၂ UI မျက်နှာပြင် ၃ ခု (route prefix ဖြင့် ခွဲထားသည်)

| မျက်နှာပြင် | URL | ဝင်ခွင့် | route ဖိုင် |
|---|---|---|---|
| **Customer Website** | `/` `· /properties · /knowledge · /about · /wanted · /compare · /favorites · /agents · /loan-calculator` | အများပြည်သူ | `client/src/pages/public/**` |
| **Admin Webapp** | `/app` `· /app/properties · /app/reports · /app/admin · /app/broadcasts …` | `RequirePerm` (permission အလိုက်) | `client/src/pages/admin/**` |
| **Agent Portal** | `/portal` `· /portal/properties · /portal/inquiries · /portal/settings` | `agent` role | `client/src/pages/portal/**` |
| **🛡️ Super Admin Security** | `/app/security` (Admin → စနစ် စီမံခန့်ခွဲမှု → Security tab) | `superadmin` role သာ (API ကပါ 403) | `client/src/pages/admin/SuperAdminSecurity.jsx` |
| Login | `/login` · `/reset-password` | — | `client/src/pages/Login.jsx` |

### ၀.၃ နည်းပညာ (တကယ့် version — `package.json` မှ)

- **Frontend:** React 18.3 · Vite 7.3 · React Router 7.18 · Leaflet 1.9 (မြေပုံ) · Recharts 2.12 · Turf.js 6 (ဧရိယာတွက်) · Zod 3
- **Backend:** Node ≥ 22.22 (CI/`.nvmrc` = 24) · Express 4.19 · PostgreSQL (pg 8) · JWT · bcryptjs · multer · nodemailer · Puppeteer (မြန်မာစာ PDF) · exceljs · sharp · pdf-lib/pdfkit · megajs · ioredis (optional)
- **ဘာသာစကား ၃ မျိုး:** default = မြန်မာ · English (`context/lang-en.js` ~1,670 key + admin/portal-only `context/lang-en-admin.js` ~2,146 key — **၂ ပိုင်း ခွဲထားသည်**: AdminLayout/PortalLayout က `ensureAdminDict()` ဖြင့် လိုအပ်မှ ဆွဲသဖြင့် ဧည့်သည် မျက်နှာပြင် English chunk က ~185 KB သာ) · 中文 (`context/lang-zh.js` 1,174 key) — နှစ်ခုလုံး lazy · first paint အတွက် `EN_SITE`/`ZH_SITE` (161 key) · **Data (DB) လည်း ဘာသာပြန်နိုင်** — အပိုင်း ၅.၁

---

## ၁။ စတင် setup — အဆင့်လိုက်

### အဆင့် ၁.၁ — Node version စစ်
```bash
node -v          # ≥ 22.22 လိုသည် (jsdom 30 / puppeteer 25 က ဆုံးဖြတ်သည်)
nvm use          # repo root ၏ .nvmrc (= 24) အတိုင်း — CI နှင့် တူ
```

### အဆင့် ၁.၂ — Repo ရယူ
```bash
git clone https://github.com/heinzawkoservice/umtknewapp.git
cd umtknewapp
git checkout master      # ⚠️ branch **master** သာ — `main` မရှိတော့ပါ
```

### အဆင့် ၁.၃ — Repo-root install (shared/ အတွက် zod)
```bash
npm install
```

### အဆင့် ၁.၄ — `server/.env` ဖန်တီး
```bash
cd server
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # JWT_SECRET အတွက်
```
ဖြည့်ရမည့် တန်ဖိုး —

| key | တန်ဖိုး |
|---|---|
| `DATABASE_URL` | `postgres://postgres:PASSWORD@localhost:5432/realestate` |
| `PORT` | `3001` (Vite proxy က 3001 ကို hard-code ထားသည် — မပြောင်းပါနှင့်) |
| `JWT_SECRET` | အထက်က command မှ ရသည့် ၉၆ လုံး random — **32 လုံးအောက် ဖြစ်လျှင် server မတက်** (fail-fast) |
| `SITE_URL` / `SITE_URLS` | production တွင် သာ (CORS whitelist) — local တွင် မလို |
| `SETTINGS_ENCRYPTION_KEY` | optional — ထည့်လျှင် settings secret များ AES-256-GCM ဖြင့် သိမ်း |

> local PostgreSQL ကို trust auth ဖြင့် သုံးလျှင် password အပိုင်း ဗလာထား၍ `postgres://postgres@localhost:5432/realestate` ဖြစ်နိုင်သည်။

### အဆင့် ၁.၅ — Server dependency + PDF browser
```bash
npm install
npx puppeteer browsers install chrome    # PDF/Excel export အတွက် (တစ်ကြိမ်သာ)
```

### အဆင့် ၁.၆ — DB + schema + admin
```bash
npm run setup     # database (မရှိလျှင် ဖန်တီး) + schema.sql + admin user + default settings — idempotent
npm run seed      # (optional) sample data
npm run migrate   # versioned migration 020 အထိ apply (setup ပြီးလျှင် မလိုနိုင် · status ဖြင့် စစ်)
```

### အဆင့် ၁.၇ — Server စတင်
```bash
npm run dev       # node --watch → http://localhost:3001  (production: npm start)
curl -s http://localhost:3001/api/health
```

### အဆင့် ၁.၈ — Client စတင် (terminal အသစ်)
```bash
cd ../client
npm install
npm run dev       # sync:docs → vite → http://localhost:5173  (API ကို proxy)
```

### အဆင့် ၁.၉ — စစ်ဆေးသည့် checklist
- [ ] http://localhost:5173/ — Website ပေါ်သည် · ဓာတ်ပုံ/ဈေးနှုန်း ပြသည်
- [ ] http://localhost:5173/app → `admin` / `admin123` → ပထမဆုံး ဝင်ပြီးလျှင် **password ချက်ချင်း ပြောင်းရန် ဖိအားပေးမည်**
- [ ] `curl http://localhost:3001/api/health` → `{ ok: true … }`
- [ ] server log တွင် `✅ Real Estate API running on http://localhost:3001`

> ⚠️ `client/dist` ရှိနေလျှင် API server (:3001) က ထို **build အဟောင်း** ကို ကျွေးမည်။ client ပြင်ပြီးတိုင်း :3001 မှာ စမ်းလိုလျှင် `cd client && npm run build` ပြန်လုပ်ပါ။

---

## ၂။ Request တစ်ခု ဖြတ်သွားသည့် လမ်း (`server/src/index.js`)

အစီအစဉ်အတိုင်း —

1. **helmet + CSP** — `script-src 'self' + Turnstile` · `frame-ancestors 'self'` (clickjacking) · `referrerPolicy: strict-origin-when-cross-origin` (OSM tile policy အတွက် လိုအပ်)
2. **CORS whitelist** — `SITE_URL` + `SITE_URLS`; `NODE_ENV !== 'production'` ဖြစ်မှ `localhost:5173` ပါသည်
3. **`express.json({ limit: '20mb' })`** → **`compression()`** → **`csrfProtect`** (double-submit)
4. **`TRUST_PROXY`** ရှိမှ `app.set('trust proxy', …)` — nginx နောက်ကွယ်တွင်သာ ဖွင့်ရမည် (မဟုတ်လျှင် IP အတုဖြင့် rate limit ကျော်နိုင်)
5. **`/uploads`** — `nosniff` + ပုံ/ဗီဒီယို မဟုတ်သော ဖိုင် (.html/.svg/.js) ကို `Content-Disposition: attachment` (stored XSS ကာကွယ်) · ဓာတ်ပုံ thumbnail route `/uploads/photo/t/:file`
6. **`/robots.txt` · `/sitemap.xml` · `/favicon.ico`** — runtime တွင် generate
7. **`/api/*`** — route ဖိုင် ၂၈ ခု mount (အောက်တွင်)
8. **`client/dist` ရှိလျှင်** — `/assets` ကို **brotli** (startup တွင် precompress q11) · `index.html`/`sw.js` = `no-cache` · SPA fallback (route အားလုံး → index.html)
9. **error handler** — `LIMIT_FILE_SIZE` → 400 စသည်

**Route ဖိုင် → URL (server ထဲမှ တိုက်ရိုက်):**

| URL | route ဖိုင် | အသုံး |
|---|---|---|
| `/api/auth` | `routes/auth.js` | login · 2FA OTP · register · reset · CSRF rotate |
| `/api/properties` `/api/ads` `/api/transactions` `/api/clients` | `routes/{properties,ads,transactions,clients}.js` | Admin CRUD (CRM + Ads/Market) |
| `/api/admin` `/api/settings` `/api/locations` | `routes/{admin,settings,locations}.js` | user/group/permission · settings · မြို့နယ်/ရပ်ကွက် |
| `/api/agents` `/api/agent` `/api/agent/social-import` | `routes/{agents,agent,socialImport}.js` | Admin agents · **Agent Portal** (tenant isolation) |
| `/api/public` | `routes/public.js` | Website ဖတ်ရန် (cache ရှိ) |
| `/api/favorites` `/api/saved-searches` `/api/customer` | `routes/{favorites,savedSearches,customer}.js` | ဝယ်သူ/ငှားသူ အကောင့် |
| `/api/knowledge` `/api/chatbot-faqs` `/api/ai` `/api/help` | `routes/{knowledge,chatbotFaqs,ai,help}.js` | အသိပညာ · chatbot · AI · Help (+PDF) |
| `/api/reports` `/api/sales-stats` `/api/media` `/api/backup` | `routes/{reports,salesstats,media,backup}.js` | report/PDF/Excel · မီဒီယာ · backup/restore |
| `/api/maps` `/api/boundaries` | `routes/{maps,boundaries}.js` | မြေပုံ tile/နယ်နိမိတ် |
| `/api/announcements` `/api/testimonials` `/api/sessions` | `routes/{announcements,testimonials,sessions}.js` | ကြေညာချက် + customer broadcast · testimonials · session စီမံ |
| `/api/health` | `index.js` | uptime check |

---

## ၃။ Auth & Permission — စည်းမျဉ်း ၅ ခု

1. **Token ကို `localStorage` မှာ မသိမ်း** — httpOnly cookie `re_session` (JWT · ၇ ရက် absolute)
2. **CSRF** — `re_csrf` cookie ကို `X-CSRF-Token` header ဖြင့် ပြန်ပို့ရမည်; `Bearer` header ဖြင့် လာသော API client များ ကျော်ခွင့်ရသည် (cross-site မှ header ထည့်၍ မရ)
3. **Idle timeout** — ၁၂ နာရီ (`SESSION_IDLE_MS`) · DB write ကို ၅ မိနစ်တစ်ကြိမ်သာ (`SESSION_TOUCH_MS`)
4. **Permission** — `shared/permissions-catalog.js` (single source) · server: `requirePerm('properties.edit')` · client: `<RequirePerm perm="…">` (route တိုင်း ကာထားသည်)
5. **2FA/OTP** — Email/SMS/Telegram/Authenticator · role `agent`/`customer` သာ OTP မမေး (website အကောင့် — log တွင် `login_otp_skipped`) · ⚠️ **၂၀၂၆-၁၀-၀၄ မှ** Admin/Manager/Staff/Viewer ကို code ပို့နိုင်သော လမ်း (Email · SMS · Telegram · Authenticator) မရှိလျှင် **၄၀၃ `otp_no_channel` ဖြင့် ဝင်ခွင့် မပေး** (log တွင် `login_otp_blocked`) — စကားဝှက်ဖြင့်သာလည်း မဝင် · admin endpoint `/api/admin/otp-channel-audit` (Admin → ဆက်တင် → 🔐 လုံခြုံရေး · OTP) က ထိုအကောင့်များကို စာရင်းပြသည် · `npm run otp:on|off|otp:status` ဖြင့် ထိန်း· 🔐 **code တစ်ခုလျှင် ၃ ကြိမ်သာ** (2026-11-12) — မှားယွင်းမှု ၃ ကြိမ် ပြည့်လျှင် `users.otp_attempts` ပြည့်၍ **ကုဒ်ကို ဖျက်** (DB မှ `otp_code/otp_code_expires = NULL`, `code_reset:true` ပြန်သည်) · client က “ကုဒ် ပြန်ပို့” ကို ချက်ချင်း ဖွင့်ပေးသည် · IP+username lock (၅ ကြိမ် → ၁၅ မိနစ်) နှင့် သီးခြား အလုပ်လုပ်သည်

**အားနည်းသော `JWT_SECRET`** (32 လုံးအောက်) ဖြစ်လျှင် server က **မတက်ဘဲ ရပ်သည်** — ရည်ရွယ်ချက်ရှိရှိ (fake token မထုတ်နိုင်ရန်)။

---

## ၄။ Database & Migration

- **`server/src/schema.sql` = canonical** (ဖိုင်တစ်ခုတည်း) — `test/schema-sync.test.js` က `migrations/**` နှင့် ကိုက်ညီမှုကို ကာထားသည်
- **Migration 001 → 020** (`server/src/migrations/…/up.sql` · **007 မရှိ** — အလွတ်ကျန်ခဲ့သည်)
- **Command:**
  ```bash
  cd server
  npm run migrate:status     # ဘယ်ဟာ apply ပြီး/ကျန်
  npm run migrate            # ကျန်သည်များ apply
  npm run migrate:rollback   # နောက်ဆုံး တစ်ခု ပြန်ဖျက်
  npm run migrate:stamp      # (သတိထား) history ကို stamp လုပ်သည် — လက်ဖြင့် ပြင်ခဲ့လျှင် သာ
  ```
- **Connection** (`src/db.js`) — `pg` pool (max 10 · idle 30s) · password ထဲ `@`/special char ပါလျှင်လည်း ကောင်းစွာ parse · cloud DB အတွက် `.env` တွင် `DB_SSL=true`
- **Query** — `query(text, params)` / `q1(text, params)` (parameter binding — string ဖြင့် SQL မဆောက်ပါ)

---

## ၅။ Client ဖွဲ့စည်းပုံ

| အလွှာ | ဖိုင် | မှတ်ချက် |
|---|---|---|
| Route အားလုံး | `src/App.jsx` | public → `/` · admin → `/app` · portal → `/portal`; ၃ ခုစလုံး lazy import |
| API call | `src/api.js` | `api.get/post/put/del` · cookie တွဲပို့ · CSRF header ထည့် · `fmtMoney/fmtDate/timeAgo` helper များ |
| State | `src/context/*` | `AuthContext` · `SettingsContext` (theme/brand) · `LangContext` (**my / en / zh**) · `FavoritesContext` |
| ဘာသာပြန် (UI) | `context/lang-en.js` + `context/lang-zh.js` (lazy) + `LangContext.EN_SITE/ZH_SITE` (first paint) | `t('မြန်မာစာ')` → English/中文; **key တစ်ခုစီ တစ်ကြိမ်သာ** — `lib/langKeys.test.js` က ကာထားသည်။ မြန်မာ (default) မှာ `t()` က စာသားကို မထိ (မူရင်း အတိုင်း) |
| ဘာသာပြန် (Data) | `server/src/lib/i18n.js` + ဇယားတိုင်း၏ `i18n` JSONB | မြန်မာ မူရင်း ကော်လံများ **ဘယ်တော့မှ မပြောင်း** — en/zh ကိုသာ သီးသန့် သိမ်း (အသေးစိတ်: အပိုင်း ၅.၁) |
| CSS | `src/styles/*.css` | `base` · `admin` · `site` · `map` — placement ကို test ဖြင့် ကာထားသည့် rule များ ရှိသည် (`lib/*Placement.test.js`) |
| PWA | `public/sw.js` (v5) | navigation = network-only · hashed asset ကို bucket အလိုက် cache/cleanup |

### ၅.၁ ဘာသာစကား ၃ မျိုး (မြန်မာ / English / 中文) — UI နှင့် Data

**UI စာသား** — `LangContext` ကို `LANGS = my | en | zh` ဖြင့် ချဲ့ထားသည် (`context/LangContext.jsx` တွင် တစ်နေရာတည်း)။
Switcher ၃ ခု (admin topbar · Website footer · ဖုန်း hamburger menu) သည် **`components/LangSwitch.jsx` တစ်ခုတည်း** ကို သုံးသည် —
လက်ရှိ ရွေးထားသည့် ဘာသာစကား တစ်ခုသာ ပြပြီး click လုပ်မှ စာရင်း ပွင့်သည် (button ၃ ခု segmented bar မဟုတ်တော့ပါ)။
ဘာသာစကား အသစ် ထပ်ထည့်လျှင် `LANGS` array တစ်နေရာတည်း ပြင်ရုံပင်။

⚠️ **Website နှစ်ခုကို SSR shell နှင့် တွဲပြင်ရမည်** — home page ကို server က ကြိုတင် render လုပ်သဖြင့် `server/src/home-shell-parts.js`
ထဲက `langSwitch()` markup သည် client ၏ **ပထမ render (ပိတ်ထား state)** နှင့် တူရမည် — `client/src/lib/homeShellParity.test.js` က ဖမ်းသည်။

* fallback အစီအစဉ်: `lang-zh.js` → `lang-en.js` → မြန်မာမူရင်း (中文 မရှိသေးလျှင် English — မြန်မာ ပြန်မပြ)
* ⚠️ English key အသစ် ထည့်ချိန် — **public/shared ဖိုင်** (pages/public · components · lib) တွင် သုံးလျှင် `lang-en.js` · **admin/portal-only** ဖိုင် (pages/admin · pages/portal) တွင်သာ သုံးလျှင် `lang-en-admin.js`။ မှားထည့်လျှင် ဧည့်သည် chunk ပြန်ကြီးလာသည် (ဒါမှမဟုတ် admin တွင် မြန်မာစာ ကျန်မည်) — `i18nCoverage.js` က နှစ်ဖိုင်လုံးကို ပေါင်းစစ်သဖြင့် `npm run i18n:baseline` က မည်သည့် ဖိုင်တွင် လွတ်သည်ကို မခွဲပြပါ။
* ဘာသာပြန် ထည့်ရန်: `context/lang-zh.js` တွင် `'မြန်မာစာ': '中文'` တစ်ကြောင်း ထည့်ပါ။ **ZH_SITE** (LangContext.jsx) ထဲ ပါသော key များကို တန်ဖိုး တူညီအောင် နှစ်နေရာလုံး ထားရမည် (`langKeys.test.js` က parity စစ်သည်)။
* `t()` ထဲ မရောက်သေးသည့် (hard-code) ကျန်စာသား — `cd client && npm run i18n:audit` ဖြင့် **ဖိုင်:လိုင်း** အလိုက် ထောက်ပြသည် (admin/portal ကို ဦးတည် · flags: `--file=` · `--top=` · `--json` · `--strict` · `--content`)။

**Data စာသား (အိမ်ခြံမြေ ခေါင်းစဉ်၊ အသိပညာ၊ ကြေညာချက် …) — အရေးကြီးဆုံး မူ:**

| | မြန်မာ (default) | English | 中文 |
|---|---|---|---|
| သိမ်းရာ | ဇယား၏ **မူရင်း ကော်လံ** (title/description…) | `i18n.en.title` | `i18n.zh.title` |
| ပြသရာ | မူရင်း ကော်လံ | `?lang=en` | `?lang=zh` |

* ဇယားများ: `properties` · `knowledge` · `announcements` · `testimonials` · `chatbot_faqs` · `plans` · `settings` (migration `021_content_i18n`) · `locations` (migration `023_locations_i18n`)
* **ဘာသာပြန် လွှမ်းခြုံမှု တိုင်းတာရန် — အလွှာ ၂ ခု သီးသန့်:** ① UI → `cd client && npm run i18n:audit` ② **ဒေတာ (DB)** → `cd server && npm run i18n:data` (read-only · `--json` · `--table=…` · `--missing=N` · `--strict`)။
  လက်ရှိ ဒေတာ အခြေအနေ — မြန်မာစာ ပါသည့် တန်ဖိုး ၁၂၅ ခုအနက် **EN လွတ် ၀ · 中文 လွတ် ၀** ✓ (2026-09-22 — `npm run i18n:fill` ဖြင့် ဖြည့်ပြီး) (properties ၅၂ · knowledge ၁៦ · announcements ၆ · plans ၂ · settings `dropdown_options` ၁)။
  ⚠️ **EN မရှိသည့် အကွက်** သည် 中文/English နှစ်မျိုးလုံးတွင် **မြန်မာစာ** ပေါ်မည် (`zh → en → မြန်မာ` — ဒေတာ ဖြစ်သဖြင့် `i18n:audit` က မဖမ်းနိုင်)။ ဖြည့်ရန် — Admin ဖောင်၏ 🇲🇲/🇬🇧/🇨🇳 tab သို့မဟုတ် `PUT /api/<resource>/i18n`။
* **အစုလိုက် ဖြည့်ရန် — `cd server && npm run i18n:fill`** (default = dry-run · `--apply` ဖြင့် တကယ် ရေး · `--table=…` · `--json`)။
  အဘိဓာန် (`server/data/i18n-translations.json`) ထဲက key သည် **မြန်မာမူရင်း စာသား** ဖြစ်သဖြင့်
  ဒေတာ မတူသည့် DB (dev → production) တွင်လည်း တူတူ run နိုင် — id မဟုတ်ဘဲ စာသားဖြင့် ကိုက်သည် (space အားလုံး ဖြုတ်၍ လည်း ကိုက်)။
  · ရှိပြီးသား ဘာသာပြန် ကို **မဖျက်** — လွတ်နေသည့် အကွက်သာ ဖြည့်သည် (ထပ် run လျှင် ဘာမှ မ ပြောင်း)။
  · မြန်မာမူရင်း ကော်လံများကို **လုံးဝ မ UPDATE** — `i18n` JSONB သာ ရေးသည်။
  · `--apply` လုပ်လျှင် ရေးမည့် row များ၏ **i18n အဟောင်း တန်ဖိုး** ကို `server/data/i18n-backup-<timestamp>.json` ထဲ အရင် သိမ်းသည်။
  · glossary ထဲ မရှိသေးသည့် စာသားများကို "unmatched" အဖြစ် ပြသည် — ထို စာသားကို ထည့်ပြီး ပြန် run ပါ။
  · production တွင် — commit/push အပြီး server ပေါ်၌ `npm run i18n:fill -- --apply` (သို့) Admin ဖောင်မှ တစ်ခုချင်း ဖြည့်နိုင်သည်။
  · guard — `test/i18n-fill.test.js` (ဖြည့်ခြင်း idempotent ဖြစ်မှု · ရှိပြီးသား ဘာသာပြန် မဖျက်မှု · အဘိဓာန် ဖိုင် မှန်ကန်မှု · ဇယား/ကော်လံ အမည် `TRANSLATABLE` နှင့် ကိုက်မှု)။
  ✅ `locations` (45/45) — နေရာနာမည် en/zh ဖြည့်ပြီး (2026-09-22)။ ပြသရာတွင်သာ ပြောင်းသည် — စစ်ထုတ်သည့် တန်ဖိုး (`?township=တောင်ဒဂုံ`) က မြန်မာမူရင်း အတိုင်းပဲ (`lib/locationNames.js` → `nameLabel()` + `/api/public/location-names`)။
  ⚠️ `settings.dropdown_options` ကို တစ်ခုလုံး ဘာသာပြန် **မလုပ်ရ** — ထို စာရင်းများ၏ တန်ဖိုးသည် ပြသစာသား သာမက **သိမ်းသည့် တန်ဖိုး** လည်း ဖြစ်သည် (`properties.type` …)။ `i18n.value` ဖြည့်လျှင် ဘာသာပြန်စာသား သိမ်းမိပြီး ဒေတာ ကွဲမည် — label/value ခွဲသည့် ဒီဇိုင်း အရင် လိုသည်။
    · **ဤစည်းမျဉ်းကို audit က ကိုင်ထားပြီ** — `src/lib/i18n.js` ၏ `CANONICAL_SETTINGS` ထဲက key များကို
      `npm run i18n:data` က ချန် (output တွင် "canonical" ဟု ရှင်းလင်း ပြသည်) · `npm run i18n:fill` ကလည်း မထိ · `test/i18n-fill.test.js` က ကာ။
* English/中文 ဖြည့်လိုက်ခြင်းက မြန်မာစာ ကို **လုံးဝ မထိ** — ထို့ကြောင့် ဘာသာပြန် ဖျက်ပစ်/ပြင်လိုက်လျှင်ပင် မြန်မာ မူရင်း ရှိနေသည်။
* ဘာသာပြန် မဖြည့်ထားသော အကွက် → fallback: `zh → en → မြန်မာမူရင်း` (ဘာသာလွဲမှု မဖြစ်စေရန် **အကွက် တစ်ခုချင်းစီ** အလိုက်)
* Client `api.js` က `/api/public/*` တောင်းခံမှုတိုင်းတွင် `?lang=` ကို အလိုအလျောက် ထည့်သည် (မြန်မာ ဖြစ်လျှင် မထည့်)။
  ဘာသာစကား ပြောင်းလျှင် `main.jsx` က route tree ကို `key={lang}` ဖြင့် remount လုပ်သဖြင့် data အားလုံး အသစ် ပြန်ဆွဲသည်။
* Admin ဖောင်များတွင် `TranslatableInput` component (🇲🇲 / 🇬🇧 / 🇨🇳 tab) — မြန်မာ tab က မူရင်း ကော်လံ၊ en/zh tab များက `i18n` JSONB ကို ရေးသည်။
  💡 component သည် ဘာသာပြန် အကွက် အောက်တွင် **မြန်မာ မူရင်း စာသား** ကို အမြဲ ပြပေးသည် (ဘာသာပြန်သူ အလွယ်တကူ နှိုင်းယှဉ်ရန်)။
* ⚠️ **`Accept-Language` ကို မသုံးပါ** — website ၏ ဘာသာစကားက localStorage (`site_lang`) က ဆုံးဖြတ်သည်။ browser ရဲ့ Accept-Language ကို လိုက်လျှင် မြန်မာ website ကြည့်နေသူပါ English data ရမည်။

**ဘာသာပြန် အခြေအနေ တိုင်းတာရန်:** `cd client && npm run i18n:audit` — **ဖတ်ရုံသာ** (ဘာကိုမှ မ run ခြင်း မပြောင်း)။ ၅ ပိုင်း ပြသည် —
① အဘိဓာန် လွှမ်းခြုံမှု (ratchet baseline နှင့် တိုက်စစ်) ② `t()` အပြင်ဘက် ကျန်နေသည့် မြန်မာစာ (wrap လုပ်နိုင် / ဘာသာပြန် အရင် လိုသည် ဟူ၍ ခွဲ) ③ ဖိုင် အလိုက် အများဆုံး နေရာ ④ **မြန်မာ mode တွင် အင်္ဂလိပ် လို ကျန်နေသည့် စာသား** ⑤ `t`/`tr` ကို parameter အမည်အဖြစ် သုံးထားသည့် scope (wrap လုပ်မီ စစ်ရန်)။

⚠️ **④ က ဘာလို့ လိုသလဲ** — `LangContext` ၏ `t()` သည် `lang === 'my'` ဖြစ်လျှင် စာသားကို **အတိုင်း ပြန်** သည် (ဘာသာပြန် အဘိဓာန် မဖွင့်)။ ဤ codebase ၏ key များသည် မြန်မာမူရင်း ဖြစ်သဖြင့် — **key ကိုယ်တိုင် အင်္ဂလိပ် ဖြစ်နေလျှင် မြန်မာ UI တွင်လည်း အင်္ဂလိပ် အတိုင်း** ပေါ်နေမည်။ အဘိဓာန်ထဲ EN/ZH ဖည့်ထားသည့်တိုင် (`'Dashboard': 'Dashboard'` ကဲ့သို့ identity) — my mode က **မဖတ်**သဖြင့် မသက်ရောက်ပါ။ ① ၏ `t()` key coverage စစ်ဆေးမှုသည်လည်း English key များကို **လုံးဝ မဖမ်းနိုင်**ပါ။
④ ၏ scope သည် `src` တစ်ခုလုံး ဖြစ်သည် (① ② ③ ၏ scope သည် admin/portal သာ) — အကြောင်းမှာ sidebar label များသည် `components/AdminLayout.jsx` တွင် ရှိသဖြင့် admin/portal scope ဖြင့် စစ်လျှင် လွတ်ကျသည်။

လက်ရှိ (2026-09-22) — ဤ အမျိုးအစား **key ၉၉ ခု · နေရာ ၁၇၉** (t() ၄၇ · label/prop ၁၀၃ · attr ၂၉)၊ ထဲမှ **၂၁ ခုက အဘိဓာန် EN တွင် ရှိပြီးသား (identity)** — ဆိုလိုသည်မှာ "ဘာသာပြန်ပြီး" ဟု ထင်ရသော်လည်း မြန်မာ UI တွင် အင်္ဂလိပ်လိုပင် ကျန်သည်။
ထဲတွင် **ရည်ရွယ်ချက်ဖြင့် အင်္ဂလိပ် ထားသည့် အမည်များ** (platform/brand — Facebook · TikTok · WhatsApp · Telegram · Gemini · MEGA · SMTP · PDF · CRM) နှင့် placeholder နမူနာ (email · `1400px` · API key) များလည် ပါဝင်သည် — ဤအရာများကို ဘာသာပြန်ရန် မလိုပါ။
**ဘာသာပြန်ရန် လိုသည့် အစစ်** — admin sidebar ၈ ခု (`Dashboard` · `Social Post Import` · `Client CRM` · `Website` · `Chatbot FAQ` · `Administration` · `Backup & Restore` · `Customer View`), portal sidebar ၂ ခု (`📊 Dashboard` · `📥 Social Post Import`), tab/status (BackupPage ၄ · `Auto Backup` · `Log out` · `Email` · Agent/Company/Client · Follow-up · Verified · Last Update · Keywords · Sort · Caption · Pin · Plan …)။
ပြင်လိုလျှင် — key (`label: '…'`) ကို **မြန်မာလို ပြောင်း**ပြီး `lang-en.js` + `lang-zh.js` ထဲ key အသစ်အတွက် ဘာသာပြန် ၂ ခု ထည့်ပါ (my mode = key · en/zh = အဘိဓာန် တန်ဖိုး)။ ① ၏ ratchet က ထို key အသစ်များကို `missingEn` အဖြစ် ဖမ်းသဖြင့် ဘာသာပြန် မဖည့်ဘဲ ကျန်နိုင်မည် မဟုတ်ပါ။

လက်ရှိ — `t()` key ၂,၅၁၈ ခု (နေရာ ၄,၃၀၅) · **English လွတ် ၀** ✓ · ဖောက်သည် မြင် (strict) လွတ် ၀ ✓ · 中文 လွှမ်းခြုံ ၁,၀၈၀/၂,၅၁၈ (၄၃%)။
中文 မရှိသေးသည့် key ၁,၄၂၅ ခုကို fallback က English ပြသည် (မြန်မာ ပြန်မပြ) — ဤအကြွေးကို `i18nCoverage.baseline.json` (ratchet) တွင် မှတ်ထားသည်။
  ✅ Sidebar/NAV (`AdminLayout` NAV ၃၃ label) — en/zh အားလုံး ဖြည့်ပြီး (2026-09-22) — **English/中文 mode** တွင် sidebar တစ်ခုလုံး ပြောင်းသည်။
  ⚠️ သို့သော် **မြန်မာ mode** တွင် ထို label ၈ ခု (`Dashboard` · `Social Post Import` · `Client CRM` · `Website` · `Chatbot FAQ` · `Administration` · `Backup & Restore` · `Customer View`) သည် **အင်္ဂလိပ်လိုပင် ကျန်** သည် — မြန်မာစာဖြင့် ရေးထားသော ကျန် item များ (`အိမ်ခြံမြေစာရင်း` · `ဈေးကွက် စာရင်းများ` …) နှင့် ရောနေသည်။ အကြောင်းရင်း — `t()` က my mode တွင် key ကို အတိုင်း ပြန်သဖြင့် အင်္ဂလိပ် key = အင်္ဂလိပ် UI (အပေါ် ④ ကြည့်)။
admin/portal ထဲ `t()` အပြင်ဘက် ကျန်နေသည့် မြန်မာစာ — **၃၇၈ နေရာ** (အဘိဓာန် key ရှိပြီး · `t()` ဖြင့် wrap လုပ်ရုံ) + **၂၁၁ နေရာ** (ဘာသာပြန် အရင် ထည့်ရန်)။
Help လက်စွဲ content ၂ ဖိုင် (`HelpPage` · `PortalHelpPage`) ကို **ချန်ထားသည်** — ၎င်းသည် admin တည်းဖြတ်၍ PDF ထုတ်သည့် ဒေတာ (UI chrome မဟုတ်) · ထည့်ရန် `--content`။
အကြွေး ချုံ့ပြီးတိုင်း `npm run i18n:baseline` ဖြင့် baseline ပြန်ထုတ်ပါ — မဟုတ်လျှင် `i18nCoverage.test.js` က CI ကို ကျစေသည်။

### ၅.၂ ရိုက်ရှာ၍ ရွေးသည့် dropdown (`SearchableSelect`) — "အသစ်ထည့်မည်" စည်းမျဉ်း

`components/SearchableSelect.jsx` ကို အိမ်ခြံမြေ ဖောင် (တိုင်း/မြို့နယ်/ရပ်ကွက်/အမျိုးအစား/ငွေကြေး…),
Admin ၏ နေရာစာရင်း, client/အကျိုးဆောင် select များတွင် သုံးသည်။ menu အောက်ဆုံး row = **"➕ အသစ်ထည့်မည်…"**။

| အခြေအနေ | `SearchableSelect` က ခေါ်သည့်ပုံစံ |
|---|---|
| စာ မရိုက်ဘဲ ➕ နှိပ် | `onAdd()` — **argument မပါ** → မိဘက ရိုက်ထည့်ရန် box (သို့) form ဖွင့်ရမည် |
| စာ ရိုက်ပြီး ➕ နှိပ် (သို့) Enter (ရှာမတွေ့) | `onAdd('ရိုက်ထားသောစာ')` → မိဘက တိုက်ရိုက် သိမ်း/box တွင် ဖြည့်သည် |
| ရှာတွေ့နေသော်ငြား ↓ ဖြင့် ➕ row ပေါ် ရောက်ပြီး Enter | `onAdd('စာ')` — တူညီသော စာလုံး ပါသော တန်ဖိုးများ ရှိသည့်တိုင် အသစ် ထည့်လို့ရ |
| ရိုက်ထားသောစာ = ရှိပြီးသား တန်ဖိုး (အတိအကျ) | အသစ် မ ထည့် — ထိုတန်ဖိုးကို ရွေး (`onChange`) |
| မိဘ handler က `false` ပြန်လျှင် | လက်မခံသည့် အမည် — trigger တွင် **မ ပြရ** (မသိမ်းဘဲ ပေါ်နေမှု ကာကွယ်) |

* မိဘ handler ရေးရာတွင် — `if (!name) return;` ဖြင့် **ပြန်မသွားရ**; ဗလာ ဖြစ်လျှင် ရိုက်ထည့်ကွက် ဖွင့်ရမည် (`PropertyForm.addNewOpt` ကဲ့သို့)။
  ပြန်သွားလျှင် ➕ ခလုတ်က ဘာမှ မလုပ်တော့ဘဲ **အသစ်ထည့်လို့ မရ** (2026-09-22 တွင် ဤ bug ဖြစ်ခဲ့သည်)။
* တိုင်း/မြို့နယ်/ရပ်ကွက် စာသားများ — **မြန်မာစာဖြင့်သာ** (`shared/myanmarText.js` → `myanmarOnly`)။ English/中文 mode တွင် အင်္ဂလိပ်စာ ရိုက်လျှင် စာလုံး ဖြုတ်ချပြီး warning toast ပြသည် (တန်ဖိုး မ သိမ်း)။
* Guard — `components/SearchableSelect.test.jsx` (row/Enter/argument စည်းမျဉ်း) + `pages/admin/__tests__/PropertyForm.test.jsx` (➕ → box ပေါ်ခြင်း · Enter → တန်ဖိုး ဝင်ခြင်း)။
* JSX text ထဲ မတော်တဆ ကျန်နေသော `)}` — Babel/build က ဖြတ်သွားသော်လည်း (JSX text အဖြစ် ဖတ်သည်) စာမျက်နှာတွင် စာသားအဖြစ် ပေါ်လာသည် · vitest (oxc) က parse error ပြသည် — PropertyForm တွင် ၂ နေရာ ရှိခဲ့ပြီး 2026-09-22 တွင် ဖျက်ပြီး။

### ၅.၃ ဈေးနှုန်း ယူနစ် (သိန်း ↔ ကျပ်) — UI · DB · Excel import

| အလွှာ | စည်းမျဉ်း |
|---|---|
| **DB** | `price` · `rent_price` · `price_per_sqft` သည် **ကျပ် (MMK)** ဖြင့်သာ သိမ်းသည် (1 သိန်း = 100,000 ကျပ်) |
| **ဖောင်** (`PropertyForm`) | input သည် **သိန်း** — `lakhToKyat` ဖြင့် ကျပ် ပြောင်းသိမ်း · ဈေး/ဧရိယာ ထည့်လျှင် `autoPerSqft` က 1sqft ဈေးကို တွက် (ဈေး ÷ (ဧရိယာ × ယူနစ် factor)) |
| **Excel import** | `lib/importMoney.js` — ① "ဈေးနှုန်း" ကော်လံက **1 သိန်းအောက်** (MMK) ဖြစ်လျှင် သိန်းဖြင့် ရေးထားသည် ⇒ ×100,000 (row အရေအတွက်ကို `priceLakhRows` ဖြင့် ပြန်ပို့ — တိတ်တဆိတ် မ ပြောင်းရ) ② 1sqft ဈေး ကော်လံ ("1Sft Rate" စသည်) ပါလျှင် ဈေး ÷ ဧရိယာ နှင့် နှိုင်းယှဉ်ပြီး ကျပ်/သိန်း ဆုံးဖြတ် — ကော်လံ မပါ/ဗလာလျှင် တွက်သည် |

⚠️ **ဘာကြောင့် လိုသလဲ** — Excel တွင် `ဈေးနှုန်း = 2,250` (သိန်း 2,250 = ကျပ် 225,000,000) ဟု ရေးထားလျှင် ယခင် import က ကျပ် 2,250 ဟု ယူသဖြင့် 1sqft ဈေး = **1 ကျပ်** (ဖောင်တွင် "0.00 သိန်း") ဖြစ်ခဲ့သည် — လက်ဖြင့် ရိုက်သလို မ တွက်ပေးသလို ခံစားရသည်။ ဤ bug ကို 2026-09-23 တွင် ပြင်ပြီး — ဇယားမှ တင်သွင်းသည့် row များသည် ယခု ဖောင် (လက်ဖြင့် ရိုက်) နှင့် တူညီစွာ တွက်သည်။
* Test — `server/test/import-money.test.js` (pure ၁၉) + `server/test/api.test.js` ("ဈေးနှုန်း သိန်းဖြင့် ရေးထားသည့် ဇယား" e2e) · `client/src/lib/importHints.test.js` (မြေပုံဆွဲ အဆင့် သတိပေးချက်)
* ပြောင်းလဲလျှင် — ဖိုင် ၃ ခု တစ်ချိန်တည်း ညှိရမည် (server lib · ဖောင် `autoPerSqft` · `Labels.kyatToLakh`) — မဟုတ်လျှင် ဖောင် နှင့် import ကွာဟမည်။

### ၅.၄ ဟောင်း မှတ်တမ်းများ၏ ဈေးနှုန်း — `npm run props:repair`

အထက်ပါ bug မပြင်မီ တင်သွင်းခဲ့သည့် row များ ဒေတာထဲ ကျန်နိုင်သည် (ဈေး 100,000 ဆ သေး · 1sqft ဈေး "0.00 သိန်း")။
```
cd server
npm run props:repair                          # dry-run (default) — ဘာမှ မ ပြောင်း
npm run props:repair -- --rules=price-lakh     # စည်းမျဉ်း တစ်ခုတည်း (price-lakh | per-sqft)
npm run props:repair -- --json                 # machine-readable
npm run props:repair -- --apply                # တကယ် ရေး → data/props-repair-backup-<ts>.json အရင် သိမ်း
npm run props:repair -- --restore=data/props-repair-backup-<ts>.json   # ပြန်ထည့်
```

* စည်းမျဉ်း (`server/src/lib/propertyPriceRepair.js` — pure · `test/property-price-repair.test.js` ၂၀ test)
  * **price-lakh** — MMK · `price` > 0 ဖြစ်ပြီး **1 သိန်းအောက်** ⇒ ဇယားက သိန်းဖြင့် ရေးထားသည် ⇒ ×100,000
  * **per-sqft** — `price_per_sqft` ဗလာ ⇒ ဈေး ÷ (ဧရိယာ × ယူနစ်) ဖြည့် · တန်ဖိုး **1,000 ကျပ် အောက်** ရှိပြီး တွက်ချက်မှုနှင့် မတူလျှင် အစားထိုး
* **မထိသော အရာ** — `rent_price` (1 သိန်းအောက် ငှားဈေး ဖြစ်နိုင်) · `updated_at`/`entry_date` (Last Update မပျက်ရန်) · MMK မဟုတ်သော row (skip) · `price_per_sqft` ≥ 1,000 (ကိုယ်တိုင် ထည့်ထားသည့် တန်ဖိုးဟု လေးစား)
* 🔎 **သတင်းပို့ရုံ (အလိုအလျောက် မ ပြင်ရ)** — ① ဈေးနှုန်း **10 သိန်းအောက်** ဖြစ်နေလျှင် (`lowPrice`) ဈေး ၁ · ထို ဈေးမှ ဆင်းသက်သည့် 1sqft ဈေး ၂ ကိုပါ မလုပ်ပါ (မှားသည့် အခြေခံမှ တန်ဖိုး ဆင်းသက်လျှင် နောက်တွင် ပြင် ရ ခက်သည်) — ဈေးကို လက်ဖြင့် ပြင်ပြီးမှ ပြန် run ② 1sqft ဈေး ≥ 1,000 ဖြစ်သော်လည်း တွက်ချက်မှုနှင့် **၃ ဆ ကျော်** ကွာလျှင် (`inconsistent`)
* **Idempotent** — `--apply` ပြီးနောက် ထပ် run လျှင် "ပြင်ရန် မရှိပါ" ဖြစ်ရမည် (test က ကာ)
* ⚠️ `--restore` ၏ "အခြားသူ ပြင်ထားသလား" စစ်ဆေးမှုသည် `sameMoney()` ဖြင့် **ကိန်းအဖြစ်** နှိုင်းယှဉ်ရမည် — postgres `numeric` က `"2700000000.00"` (string) ပြန်သဖြင့် `String()===` နှိုင်းယှဉ်လျှင် row အားလုံး ကျော်သွားသည် (2026-09-23 တွင် တကယ် တွေ့၍ ပြင်ပြီး)
* rollback ဖိုင်များ (`server/data/props-repair-backup-*.json`) — `.gitignore` တွင် ချန်

### ၅.၅ Deploy freshness + cache policy — "undefined နှစ် ခန့်က" ပြန်မဖြစ်စေရန် (2026-09-23)

**ဖြစ်ခဲ့သည့် အမျိုးအစား** — `day1` fix ("undefined နှစ် ခန့်က" → "မနေ့က") သည် HEAD source ထဲ ရောက်နေပြီးဖြစ်သော်လည်း production bundle က **အဟောင်း build** ဖြစ်နေခဲ့သည် — source နှင့် live site ကွာနေမှုကို ဘယ် test ကမှ မဖမ်း။ ယခု guard ၃ ထပ် —

| Guard | ဖိုင် | ဖမ်းသည့် အမှား |
|---|---|---|
| **Deploy freshness** | `client/src/lib/deployFreshness.test.js` | build output (dist) ထဲ အရေးကြီး fix (timeAgo day1 — "မနေ့က"·"1d ago"·"1 天前") မရောက် · index.html ↔ bundle hash ကွဲ · sw.js ပျက် — build ပြီးတိုင်း run (dist မရှိလျှင် skip) |
| **Cache policy** | `server/test/static-cache-policy.test.js` | hashed asset ကို immutable မလုပ် · HTML/sw.js ကို cache မိ · SW က HTML cache လုပ်မိ (stale deploy ၏ အဓိက အကြောင်းရင်းများ) |
| **Constants sync** | `client/src/lib/constantsSync.test.js` | `KYAT_PER_LAKH` (client ၂ · server ၂ နေရာ) · `DOC_APPROVER_ROLES`/100MB (upload role gate) တစ်ဘက်တည်း ပြင်မိ |

**Deploy runbook နိုင်ငံသား စည်းမျဉ်း** — client ပြောင်းလဲမှု တိုင်း → `cd client && npm test && npm run build` → `npx vitest run src/lib/deployFreshness.test.js` (dist စစ်) → ထို့နောက်မှ deploy။ **Build အဟောင်းဖြင့် deploy မလုပ်ရ** — ဤ guard က အဟောင်း dist ကို ဖမ်းပေးသည်။

* User browser cache — hashed asset = `immutable` ၇ ရက် · index.html/sw.js = `no-cache` · SW navigation = network-only (brotli-static + express.static + sw.js v5) — policy ပြောင်းလျှင် `static-cache-policy.test.js` fail မည်
* production တွင် user မြင်ရသေးပါက — hard refresh မလုပ်မီ **deploy ရောက်ထားခြင်း ရှိ/မရှိ** `curl -sk https://<domain>/assets/index-<hash>.js | grep -c 'မနေ့က'` ဖြင့် စစ်ပါ (0 ပါနေလျှင် deploy မရောက်သေးပါ)

### ၅.၆ QGIS အကွက် → App မြေပုံပေါ်တွင် ပြခြင်း (qgis2web export)

QGIS တွင် ဆွဲထားသည့် အကွက်များကို **qgis2web** plugin ဖြင့် export (`index.html` + layer data) → ဖိုင် `index.html` ကို browser တွင် ဖွင့်ရုံဖြင့် ကြည့်နိုင်သည် (server မလိုပါ)။

qgis2web တွင် renderer **နှစ်မျိုး** ရွေးနိုင်ပြီး ဖိုဒါ ဖွဲ့စည်းပုံ ကွာသည် — **နှစ်မျိုးလုံးကို App က ဖတ်နိုင်သည်**:

| renderer | data | style · label · zoom |
|---|---|---|
| **OpenLayers** (မူလ) | `layers/<name>.js` | `styles/<name>_style.js` + `layers/layers.js` |
| **Leaflet** | `data/<name>.js` | **`index.html` ထဲသာ** (`styles/`·`layers/` ဖိုဒါ လုံးဝ မရှိ) — `function style_X_0()` · `layer_X.eachLayer(…)` · `map.getZoom()` · label ဘောင် (halo) သည် `css/qgis2web.css` ထဲ (ထိုဖိုင် တစ်ဖိုင်သာ ဖတ်သည်) |

export ဖိုဒါ အတွင်းရှိ အခြား `.js` (leaflet · labelgun · labels · rbush · Leaflet.VectorGrid … vendored library) များကို **တိတ်ဆိတ်စွာ ကျော်**သည် — layer data မဟုတ်သဖြင့် "ဖော်မတ် မမှန်/ဖတ်၍ မရပါ" သတိပေးချက် လုံးဝ မထုတ်တော့ပါ။
zip တင်၍ဖြစ်စေ · ဖိုဒါ တိုက်ရိုက် ရွေး၍ဖြစ်စေ **နှစ်နည်းလုံးတွင်** ထို filter တူတူ အလုပ်လုပ်သည် (client အဟောင်း/cache ရှိသည့် browser တစ်ခုက export ဖိုဒါ တစ်ခုလုံး ပို့လာလျှင်လည်း server က ချန်လှပ်သည်) — `server/test/plots-api.test.js` တွင် ထို အခြေအနေကို ကာထားသည် (၂၀၂၆-၀၉-၂၄ တွင် ပြင်)။

Leaflet export အတွက် QGIS ကိန်းများ အတိအကျ ယူသည် — `fillColor`/`color`/`weight` · label ကော်လံ · label အရောင်/ဖောင့် (**`font-size: 10pt` → 13.3px** ပြောင်း) · halo (`css/qgis2web.css`) · zoom အပိုင်းအခြား · အကွက်နံပါတ်ကို **polygon အတွင်းအမှတ် (interior point)** တွင် ချထားသဖြင့် အကွက် အလယ်တည့်တည့် ပေါ်သည် (Leaflet ၏ bbox-center မဟုတ်)။

**🎨 တင်ပြီးနောက် ချိန်ညှိရန် (2026-09-24) — QGIS ပြန် export မလိုတော့ပါ:** Admin → မြေပုံ → "တင်ထားသည့် QGIS layer များ" ဇယားတွင် layer တစ်ခုချင်းစီအတွက် **"ချိန်ညှိရန်"** —

| ချိန်နိုင်သည့် အချက် | အသေးစိတ် |
|---|---|
| **fill အရောင် + ဖျော့မှု** | QGIS က fill ကို အပြည့် (`rgba(…,1.0)`) ထားတတ်သဖြင့် ဂြိုဟ်တု မြေပုံ မမြင်ရ — ဖျော့မှု 0–100% slider ဖြင့် ချိန်သည် (hex fill ဖြစ်လျှင် `fillOpacity` ဖြင့် ဖျော့သည် · QGIS ၏ `rgba` alpha ကို ကနဦး တန်ဖိုးအဖြစ် ဖတ်သည် — မခွဲလျှင် ကော်လံ တစ်ခုတည်း ချိန်ရုံဖြင့် ဖျော့မှု ပျောက်မည်) |
| **နယ်နိမိတ်** | stroke အရောင် + အထူ (0.5–8) |
| **🖌 အဖြည့် ပုံစံ (Fill style)** | QGIS ၏ `Solid` · `No Brush` · `Horizontal` · `Vertical` · `Cross` · `BDiagonal` · `FDiagonal` · `Diagonal X` · `Dense 1–7` (၁၅ မျိုး)။ qgis2web က pattern ကို မထုတ်သဖြင့် **app ကိုယ်တိုင် ဆွဲသည်** — `lib/plotPatterns.js` က offscreen canvas ပေါ်တွင် tile ဆွဲ၍ `createPattern` ဖြင့် ပုံစံ အဖြစ် ပြောင်းပြီး Leaflet canvas renderer ၏ `fillColor` အဖြစ် ပေးသည် (SVG/jsdom ကဲ့သို့ မရလျှင် အရောင် တစ်မျိုးတည်း ပြန်ကျ · app မကျ) · `No Brush` = အဖြည့် လုံးဝ မပြ · key စာရင်းကို server (`lib/plotPatterns.js`) နှင့် `constantsSync.test.js` က ညီအောင် ကာ |
| **နံပါတ် (label) ကော်လံ** | layer ၏ **တကယ့် ကော်လံ များ** (`Plot_No` · `Ward` …) ကို checkbox ဖြင့် ရွေး — တစ်ခုချင်းသော် ၄ ခုအထိ၊ `' · '` ဖြင့် ဆက်ပြသည်။ QGIS export ထဲ "အကျယ်/Size" ကော်လံ မပါလျှင် **အကျယ် (စတုရန်းပေ/မီတာ/ဧက)** ကို **polygon မှ client ကိုယ်တိုင် တွက်၍** ပြနိုင်သည် (`__area_sqft` … အတုအယောက် key · server က လက်ခံ) |
| **နံပါတ် အရောင်/အရွယ်** | QGIS ၏ label color/font — အရွယ်ကို ၈–၆၄px |
| **🎨 ရွေးချယ်မှု အရောင် (Selection color)** | ရှာဖွေရေး (§၅.၈) တွင် အကွက်ကို ဘောင်ခတ်သည့် အရောင် (`style.selectColor`)။ QGIS export ထဲ **selection color မပါ** သဖြင့် app ဘက်မှ — ဤနေရာမှ — ချိန်သည် (ပုံသေ `#ea4335`) · layer တစ်ခုချင်း + 🎨 အုပ်စု နှစ်မျိုးလုံး |
| **zoom အပိုင်းအခြား** | မည်သည့် zoom တွင် layer ပေါ်မည် (min/max · ဗလာ = အကန့်အသတ်မရှိ) |
| **သိမ်းခြင်း** | `PATCH /api/plots/:id/style` (perm `properties.import`) — geojson/hash မထိသဖြင့် browser cache မပျက် · **ဖွင့်ထားသူများ ၁ မိနစ်အတွင်း အလိုအလျောက် ပြောင်း** |
| **export အသစ် ပြန်တင်လျှင်** | ထို layer ၏ ချိန်ညှိချက်/label ကော်လံ ရွေးချယ်မှုကို QGIS အတိုင်း ပြန်ချိန်သည် (export သည် source of truth)။ **ခြွင်းချက် — 🎨 ရွေးချယ်မှု အရောင်** သည် QGIS export ထဲ မပါသဖြင့် မပျောက်စေရ — `saveRows()` (routes/plots.js) က လက်ရှိ `selectColor` ကို ဆက်ထိန်းသည် (မဟုတ်လျှင် "ချိန်ပြီး ပြန်တင်တိုင်း ပြန်ပျောက်") |
| **🎨 အုပ်စု တစ်ပြိုင်နက်** | "အားလုံးကို တစ်နေရာတည်းမှ ချိန်ညှိရန်" ကတ် — **layer အားလုံး / အကွက် layer များ / ရပ်ကွက် layer များ** ကို တစ်ကြိမ်တည်း အရောင် · အဖြည့် ပုံစံ · ဖျော့မှု · stroke · နံပါတ် · halo ချိန်သည် (`PATCH /api/plots/style` · ကော်လံ တစ်ခုချင်း၏ "ထိ" checkbox မထားလျှင် ထို အချက် မပြောင်း)။ ⚠️ `zoom` (အကွက် z17+ · ရပ်ကွက် z3–16) နှင့် `labelFields` ကို **မထိ** — ၎င်းတို့သည် layer တစ်ခုချင်း၏ သဘောသဘာဝ။ validation သည် `lib/plotStylePatch.js` တစ်နေရာတည်းမှ ဖြစ်သဖြင့် layer တစ်ခုချင်း ချိန်သည့် route နှင့် တိတိကျကျ တူသည် |

#### (က) လွယ်ဆုံး — အကွက်နေရာများကို App မြေပုံပေါ်တွင် ပြရန်

**⭐ Admin upload (2026-09-23 — production တွင်ပါ အလုပ်လုပ်သည် · CLI/deploy မလို):**

```
QGIS → Export → Export to web map (qgis2web) ထုတ်
→ export ဖိုဒါကို zip လုပ် (ညာဖက်ကလစ် → Send to → Compressed folder)
→ App → Admin → မြေပုံ → "QGIS တင်သွင်းရန်" → zip တင် → preview စစ် → "မြေပုံပေါ် သွင်းမည်"
```

| အချက် | အသေးစိတ် |
|---|---|
| **လိုအပ်သည့် ဖိုင်** | OpenLayers — `layers/<name>.js` + `layers/layers.js` + `styles/<name>_style.js` · Leaflet — `data/<name>.js` + `index.html` (QGIS က ထုတ်ပေးပြီးသား) — `images/`·webfont/vendored `js/` များ မလို (zip ထဲ ပါလာလျှင်လည်း ကျော်သည်) |
| **ဖိုဒါ တိုက်ရိုက်** | zip မလုပ်ဘဲ ဖိုဒါကို အက်ပ် popup ထဲ **ဆွဲထည့်** နိုင်သည် (recursive traversal · dialog မရှိ)။ browser ၏ ဖိုဒါ ရွေးချယ်မှု dialog ကို **လုံးဝ မထည့်ထားပါ** — `showDirectoryPicker` က “Allow this site to view and copy files?”၊ `<input webkitdirectory>` က “Upload N files to this site?” မေးသဖြင့် (2026-11-12 အပြီးသတ် ဖယ်)။ Keyboard အတွက် **zip ဖိုင် တင်ရန်** ခလုတ် ရှိသည် (ဖိုင် တစ်ခုသာ — ခွင့်ပြုချက် dialog မ ပေါ်)။ popup တွင် **အဆင့် ၃ ဆင့် လမ်းညွှန်** (ဖိုဒါ ဆွဲချ → အကြိုပြ → တင်) ကို ကတ်ပုံစံ ဖြင့် ပြထားသည် (2026-11-12) |
| **ဖိုဒါ ရွေးလျှင် browser dialog ပေါ်တယ်** | ① **"Allow this site to view and copy files?"** — ယခင် `showDirectoryPicker` (FSA) ကြောင့်။ 2026-11-12 မှစ၍ ထို API ကို မသုံးတော့ပါ (hidden `webkitdirectory` input) — ဤ ခွင့်ပြုချက် မ ပေါ်တော့။ ② **"Upload N files to this site?"** — Chromium ၏ ဗားရှင်း အလိုက် folder input တွင် မေးနိုင် (browser security)။ dialog လုံးဝ မလိုလျှင် drag & drop သို့မဟုတ် zip |
| **သိမ်းရာ** | server DB `plot_layers` ဇယား (migration 025 · label ကော်လံ ရွေးချယ်မှုက 026) — ဆာဗာ restart လည် မပျောက် |
| **ကျွေးသည့် route** | `GET /plots/index.json` + `/plots/<id>.geojson` — **DB တွင် ရှိလျှင် ဦးစားပေး** · မရှိလျှင် build-time bundle ဆက်ကျွေး (backward compatible) |
| **🔄 Auto-update** | Admin တင်ပြီး/ချိန်ညှိပြီးလျှင် မြေပုံ ဖွင့်ထားသော စာမျက်နှာများက **၆၀ စက္ကန့်အတွင်း အလိုအလျောက် ပြန်ဆွဲသည်** (refresh မလုပ်ရ — PlotsLayer က index fingerprint တွင် အရောင် · ဖျော့မှု · label ကော်လံ · zoom များကိုပါ ထည့်စစ်၍ layer များကို ပြန်ဆွဲသည်) · ခလုတ် ပြန်နှိပ်လျှင်လည်း ချက်ချင်း အသစ် ဆွဲသည် |
| **ခွင့်ပြုချက်** | `properties.import` ရှိသူ (admin) · server ကလည်း ထို perm ဖြင့် ကာထား · zip ≤ 25MB · feature ≤ 100k/layer |
| **စမ်းသပ်ချက်** | `server/test/qgis-export.test.js` (၄၃ — OL + Leaflet format · `font-size: pt→px` · halo (index.html + css) · label ကော်လံ ရွေးခြင်း · vendored js တိတ်ဆိတ်မှု · zoom/resolution) · `server/test/plots-api.test.js` (၂၀ — upload/delete/auth · 🖌 fillStyle patch · 🎨 bulk (`scope`/`ids`) · `/plots/search` · Leaflet zip end-to-end · vendored js အားလုံး ပါလာလျှင်လည်း သတိပေးချက် ၀ · `labelFields` patch နှင့် ကော်လံ စာရင်း) · `client/src/components/PlotsLayer.test.jsx` (၁၇ — auto-update · **QGIS zoom အလိုအလျောက် ပေါ်/ပျောက် (auto)** · label စာသား · 🖌 အဖြည့် ပုံစံ အပါ) · `client/src/components/QgisImportPanel.test.jsx` (၁၁ — label ကော်လံ · 🎨 အုပ်စု ချိန်ညှိမှု `buildBulkBody` + UI → `PATCH /api/plots/style`) · `client/src/lib/plotPatterns.test.js` (၁၄ — QGIS Fill style ၁၅ မျိုး · tile ဆွဲမှု · canvas မရလျှင် အရောင် ပြန်ကျ) |

**CLI နည်း (programmer သုံးရန် — dev စက်တွင်သာ အလွယ်):**

```
cd client
npm run plots:import                             # QGIS export အသစ်ဆုံးကို အလိုအလျောက် ရှာသည်
npm run plots:import -- --from="D:/export"        # folder (သို့) .js/.geojson ဖိုင် တိုက်ရိုက်
npm run plots:import -- --from=... --name=dagon --label="ဒဂုံ အကွက်များ"
npm run plots:import -- --list                   # လက်ရှိ အကွက်အစုများ ကြည့်
npm run plots:import -- --remove=dagon           # ဖျက်

# 🔍 zoom ပေါ်/ပျောက် စစ်ဆေးမှု — layer တိုင်းအတွက် zoom 3–20 ကို တစ်လှမ်းချင်း လျှောက်ကြည့်သည်
npm run plots:zoom-audit                          # build-time bundle (client/public/plots/index.json)
npm run plots:zoom-audit -- --url http://localhost:3001/plots/index.json   # လက်ရှိ dev DB
npm run plots:zoom-audit -- --url https://umtkrealestate.com/plots/index.json  # ထုတ်လုပ်မှု ဒေတာ
npm run plots:zoom-audit -- --url https://umtkrealestate.com/plots/index.json --legacy  # မတိုင်မီ စည်းမျဉ်း (အဟောင်း အပြုအမူ)
npm run plots:zoom-audit -- --from 15 --to 22 --json    # zoom အပိုင်းအခြား ရွေး · JSON ထုတ်
```

| အချက် | အသေးစိတ် |
|---|---|
| **ဘာပြသည်** | layer တစ်ခုချင်း × zoom တစ်ခုချင်း ဇယား (`●` မြင်ရ · `·` မမြင်ရ) + ပေါ်သည့်/ပျောက်သည့် zoom အပိုင်းအခြား + သတိပေးချက်များ |
| **🚫 အကွက် (plot) စည်းမျဉ်း** | အကွက် layer သည် **zoom ချဲ့လာစဉ် ပြန်မပျောက်ရ** — ချိုးဖောက်လျှင် `✖` ပြ၍ **exit 1** (CI/check အဖြစ် သုံးနိုင်)။ အကွက် ဖတ်ရန် ချဲ့တတ်သဖြင့် QGIS ၏ `minResolution` → `maxZoom` ကို အကွက် အတွက် **မလိုက်နာတော့ပါ** (2026-09-29 · ထုတ်လုပ်မှုတွင် DagonSeikkan_0 z ≤ 17 ဖြစ်၍ z18 တွင် အကွက် ၃၈၆ ကွက် လုံးဝ ပျောက်ခဲ့သည်) |
| **🏠 Ward ဦးစားပေး ပါ တွက်သည်** | စစ်ဆေးမှုသည် `visibleSets` အတိုင်း — ရပ်ကွက်/နယ်နိမိတ် မြင်ရစဉ် အကွက် ဖျောက်သည် (ချုံ့ထားစဉ် တကယ် မပေါ်သည်ကို ပေါ်သည့်ဟန် မပြရ) |
| **အစစ်အမှန် ဒေတာ** | `--url` ဖြင့် မည်သည့် index.json (dev API · ထုတ်လုပ်မှု) ကိုမဆို စစ်နိုင် — deploy မလုပ်မီ ထုတ်လုပ်မှု ဒေတာကို `--legacy` ဖြင့် စစ်၍ "ဟောင်း build တွင် ဘယ် zoom မှာ ပျောက်မည်" ကို ကြိုမြင်နိုင် |
| **စမ်းသပ်ချက်** | `client/src/lib/zoomAudit.test.js` (၉ — bundle ဒေတာ · ထုတ်လုပ်မှု ပုံစံ (max 17 / max 0) · စည်းမျဉ်း အဟောင်း ဖမ်းမိကြောင်း · `visible=false` · `--from/--to`) · helper `client/src/lib/zoomAudit.js` (pure) |

| အချက် | အသေးစိတ် |
|---|---|
| **ထွက်ရှိသည့် ဖိုင်** | `client/public/plots/<id>.geojson` + `index.json` — layer တစ်ခုချင်း၏ **QGIS style** (fill/stroke အရောင် · weight · label font/အရောင်/halo · offset) · label field · **zoom အပိုင်းအခြား** · content hash တို့ ပါသည် |
| **မြေပုံပေါ်တွင် (QGIS အတိုင်း)** | Admin → မြေပုံ · Website → မြေပုံ — **zoom ရောက်သည်နှင့် အလိုအလျောက် ပေါ်/ပျောက်** (QGIS layer scale visibility ကဲ့သို့ — ခလုတ် မနှိပ်ရ; ဒေတာ နေရာ မြင်ကွင်းထဲ ရောက်မှ ဖိုင်ဆွဲသည်) · ညာဘက်အောက် **"အကွက်"** ခလုတ်ဖြင့် လက်ဖြင့် ဖွင့်/ပိတ်လည် ရ (နှိပ်ပြီးလျှင် လူ၏ ဆုံးဖြတ်ချက်သာ အတည်) · `auto={false}` prop ဖြင့် အလိုအလျောက် ပိတ်နိုင်။ QGIS web map နှင့် တူညီစွာ — ① **အရောင်** (fill + stroke မူရင်း) ② **label** (`Plot_No` = အကွက်နံပါတ် · `Ward` = ရပ်ကွက်) အမြဲ မြင်ရ + halo ③ **zoom အပိုင်းအခြား** (QGIS `min/maxResolution` မှ ပြောင်း — ဥပမာ အကွက် grid က zoom ≥ 17 · ရပ်ကွက်နယ်နိမိတ်က zoom ≤ 16) ④ အကွက်ပေါ် click → popup (အကွက်အမှတ် + ရပ်ကွက်) ⑤ legend တွင် အရောင် အတိုက်အခံ |
| **မသွင်းရသေးလျှင်** | ခလုတ် **လုံးဝ မပေါ်** (မြေပုံ UI မပျက်) · `index.json` format မှား/geojson မရလျှင် ချက်ချင်း ပြန်ပိတ် + သတိပေး |
| **stale cache (၂ ကြိမ် ဖြစ်ခဲ့သည်)** | ① static server က data ဖိုင်များကို ၇ ရက် cache ပေးထားသဖြင့် ပြန်သွင်းပြီးလျှင်လည်း browser က အဟောင်း အကွက် ဆက်ပြခဲ့သည် ⇒ geojson URL တွင် `?v=<content hash>` + `index.json` ကို `cache: 'no-cache'` + server က `/plots/` ကို no-cache (`static-cache-policy.test.js` က ကာ)။ ② (2026-09-24) **service worker** က `/plots` အပါ GET အားလုံးကို stale-while-revalidate ဖြင့် cache လုပ်သဖြင့် — Admin ချိန်ညှိချက် ပြီးနောက် စာမျက်နှာ ပထမဆုံး ဖွင့်ချက်တွင် **အဟောင်း အရောင်/နံပါတ်** ပြခဲ့သည် (server ၏ no-cache ကို SW cache က လွှမ်းမိုးသည်) ⇒ `sw.js v6` မှ `/plots` ဖိုင်များကို cache မလုပ်တော့ (guard — `static-cache-policy.test.js` + `swAssets.test.js`)။ |
| **ကာထားသည်** | `src/lib/plots.test.js` (၇၆ — label ကော်လံ ရွေးချယ်မှု · ဧရိယာ တွက်ချက် · fingerprint · `autoShowAtView` အပါ) · `src/components/PlotsLayer.test.jsx` (၁၆) · `server/test/static-cache-policy.test.js` (`/plots` no-cache) |
| **deploy** | `client/public/` သည် `vite build` တွင် `dist/plots/` သို့ အလိုအလျောက် ကူး ⇒ **`plots:import` ပြီးတိုင်း `npm run build` ပြန် run ရမည်** (မဟုတ်လျှင် dist ထဲ အဟောင်း data ဆက်ပါနေမည်) |
| **အမျိုးအစား ခွဲခြားမှု** | plot နံပါတ် ကော်လံ (`Plot_No`/`Lot`/`Plot`) ပါသော layer = **plot** (ခလုတ်၏ အရေအတွက်/ခလုတ် စာသား) · မပါသော layer (ဥပမာ `Wards`) = **area** — ချန်လှပ်ခြင်း မဟုတ်တော့ဘဲ နယ်နိမိတ်အဖြစ် QGIS အရောင်/label ဖြင့် ပြသည် |

#### (ခ) ရွေးချယ်နိုင် — အကွက်ကို စာရင်း (property) တစ်ခုချင်းနှင့် တွဲ၍ DB ထဲ သိမ်းရန်

```
cd server
npm run qgis:plots                          # inspect — export ထဲ အကွက် ဘယ်နှကွက် / ဘယ်အကွက်အမှတ်
npm run qgis:plots -- match                  # စာရင်း ↔ အကွက် တွဲချက် (ဘာမှ မ ရေး)
npm run qgis:plots -- apply --apply           # တကယ် ရေး (backup ဖိုင် အရင် သိမ်း)
npm run qgis:plots -- apply --apply --code=UMTK-0186 --plot=773   # အကွက် တိုက်ရိုက် သတ်မှတ်
npm run qgis:plots -- export --out=plots.geojson                  # GeoJSON အဖြစ် ထုတ်
npm run qgis:plots -- inspect --src=C:/path/to/export             # export folder ညွှန်း
```

| အချက် | စည်းမျဉ်း |
|---|---|
| **format** | qgis2web layer သည် GeoJSON (CRS84 = `[lng,lat]`) — App ၏ `properties.polygon` JSONB နှင့် တူညီ |
| **တွဲသည့် နည်းလမ်း** | ① `lot_no` ⇄ `Plot_No` တိုက်ရိုက် ကိုက် (မြန်မာဂဏန်း `၉၈၄` → `984` · `773.0` → `773` · `498+499` → အပိုင်း တစ်ခု ကိုက်လျှင် လက်ခံ) ② စာရင်း၏ lat/lng အကွက် **အတွင်း** ကျ ③ အလယ်ဗဟို `--max-meters` (default 300) အတွင်း **အနီးဆုံး** |
| **တွဲမှု မရလျှင်** | `--max-meters` တိုး (သို့) `--code=` + `--plot=` ဖြင့် ကိုယ်တိုင် သတ်မှတ် |
| **မသုံးရသည့် layer** | အကွက်အမှတ် (Plot_No) **မပါသော** polygon — ဥပမာ ရပ်ကွက်နယ်နိမိတ် (`Wards`) — ဧရိယာ ကြီးသဖြင့် စာရင်း အားလုံးကို မှားဆွဲမည် ⇒ တွဲမှုမှ အလိုအလျောက် ချန် (`boundaries` အဖြစ် ရေတွက်ပြရုံ) |
| **ဧရိယာ** | `src/lib/area.js` (Turf.js နှင့် တူ) — `polygon_area_acres/sqft/sqm` ၃ ကော်လံ မွမ်းမံ |
| **လုံခြုံရေး** | default dry-run · `--apply` ဖြင့်သာ ရေး · `--overwrite` မပေးလျှင် polygon ရှိပြီးသား row ကို မထိ · backup `data/qgis-plot-apply-<ts>.json` → `--restore=` |

⚠️ **ဧရိယာ bug (2026-09-23)** — `area.js` သည် x/y လွဲ၍ တွက်ခဲ့သဖြင့် `polygon_area_acres/sqft/sqm` **~၉ ဆ သေး** ခဲ့သည် (မြေပုံ popup က client turf ဖြစ်၍ မှန် — စာရင်း/MarketWatch/PDF က မှား)။ ပြင်ပြီး — `test/area.test.js` ဖြင့် ကာ။ **ဟောင်း row များ ပြန်တွက်ရန်** `cd server && npm run polygon:areas` (dry-run) → `-- --apply` (backup/restore ရှိ)။

#### (ဂ) 🚀 အမြန် ဆွဲခြင်း — snapping · auto-increment · CSV · bulk (2026-11-11)

`ParcelDrawEditor` (Admin → မြေပုံ → "ဧရိယာထည့်ရန်" tab အောက်) တွင် —

| လုပ်ဆောင်ချက် | အသေးစိတ် |
|---|---|
| **📌 ကပ်မှု (snap)** | ရှိပြီးသား ကွက်၏ ထောင့်နှင့် **12px** အတွင်း ဆိုလျှင် click အမှတ်သည် ထိုထောင့်သို့ အလိုအလျောက် ကပ် (`nearestWithin`) · mouse ရွှေ့စဉ် အပြာစက်ဝိုင်းဖြင့် ပြ · checkbox ဖြင့် ပိတ်နိုင် |
| **🔢 နံပါတ် တိုး** | ရှိပြီးသား ဂဏန်း နံပါတ်၏ နောက်တစ်လုံး (`nextAutoLotFrom` — 773 → 774) · တစ်ကွက် ဆွဲပြီး ရပ်မသွားဘဲ ဆက်ဆွဲနိုင် (`repeatMode`) |
| **📥 CSV တင်** | `lot,ward,wkt` (QGIS "Save Features As → CSV" ၏ WKT) သို့မဟုတ် `geojson` ကော်လံ → ကွက် **အစုလိုက်** မြေပုံပေါ် ထည့် · polygon မပါဘဲ `lot,ward` သာ ပါလျှင် **နံပါတ် တန်းစီ** ဖြစ်၍ ဆွဲသည့်အတိုင်း အစဉ်လိုက် ဖြည့် |
| **✅ အစုလိုက်** | ကွက်များ ရွေး (checkbox / အားလုံး) → **နံပါတ် ပြန်စဉ်** (စမည့် နံပါတ် ပေး) · **Ward သတ်မှတ်** · **ဖျက်** |
| **⚠️ ကာကွယ်ချက်** | နံပါတ် ထပ်နေလျှင် သတိပေး၍ သိမ်း ခလုတ် ပိတ် · အကွက် အများဆုံး ၅၀၀၀ · CSV မမှန်သော လိုင်းများ (၃ ခုအထိ) ပြ |
| **စမ်းသပ်ချက်** | `client/src/lib/parcelCsv.test.js` (၉ — header alias · quote · WKT/GeoJSON · CRLF/BOM · error) · `client/src/lib/parcelDraw.test.js` (`nextAutoLotFrom` · `renumberParcels` · `nearestWithin`) |

### ၅.၇ မြေပုံ ရှာဖွေရေး box (`MapSearchBox`) — ဖုန်း layout + CSP (2026-09-24)

မြေပုံပေါ်ရှိ နေရာရှာ box (`components/MapSearchBox.jsx`) ၏ ဖြစ်ခဲ့သည့် ပြဿနာ ၂ ခု —

| ပြဿနာ | အကြောင်းရင်း | ဖြေရှင်းချက် |
|---|---|---|
| **ဖုန်းပေါ်တွင် box အလွန်ကျယ်၍ ရိုက်လို့မရ** | `width: min(320px, 100% - 24px)` — မြေပုံ ၃၄၄px တွင် box ၃၂၀px ဖြစ်၍ ညာဘက်အပေါင်ထောင့် ခလုတ်များ (မြေပုံ/ဂြိုဟ်တု · fullscreen) အောက် ရောက်ပြီး ထိုခလုတ်များက box ကို ဖုံး | `@media (max-width: 900px)` တွင် ဘယ်ဘက်ကပ် + `width: min(320px, 100% - 150px)` (ညာဘက်ခလုတ်များအတွက် နေရာ ချန်) · ၉၀၀px အထက် အလယ်တည့်တည့် အတိုင်း |
| **ဂဏန်း (အိမ်အမှတ်/အကွက်အမှတ်) ရှာလျှင် ရလဒ် မပေါ်** | Overpass mirror ၃ ခုထဲက primary (`overpass-api.de`) သာ CSP `connect-src` တွင်ပါ — mirror နှစ်ခုကို browser က CSP ဖြင့် ဖြတ်သဖြင့် (production တွင်) အမြဲ ကျ | CSP တွင် mirror ၃ ခုလုံး ထည့် · mirror များကို **တစ်ပြိုင်နက်** ခေါ် (`Promise.any` — အမြန်ဆုံး အောင်သည့်က ယူ; အရင် ၈ စက္ကန့် × ၃ အစဉ်လိုက်) · `csp-geocoder.test.js` ဖြင့် ကာ |

* ဖုန်း/ကျဉ်း layout — `styles/map.css` (`@media (max-width: 900px)` ၏ `.map-search` + `.map-ward-filter-chip`)
* စမ်းသပ်ချက် — `components/MapSearchBox.test.jsx` (mirror fallback · mirror အားလုံးကျလျှင် သတိပေးချက် · Nominatim) · `server/test/csp-geocoder.test.js` (source တိုက်စစ်)

### ၅.၈ မြေပုံ ရှာစကွင်း — QGIS layer ဒေတာ (Ward · Plot_No) ရှာဖွေမှု

ရှာစကွင်းသည် OSM (နေရာအမည် · လမ်း · အိမ်အမှတ်) အပြင် **မြေပုံ ကိုယ်တိုင်၏ ဒေတာ** — Admin တင်ထားသည့်
QGIS layer ထဲက အကွက် နံပါတ် (`Plot_No`) · ရပ်ကွက် (`Ward`) စသည့် property မည်သည့် တန်ဖိုးမဆို — ကို ပါ ရှာသည်။

* **Server** — `GET /plots/search?q=…&limit=` (`routes/plots.js` → `lib/plotSearch.js`)။
  layer များကို `packLayer` ဖြင့် ပေါ့ပါးသည့် အညွှန်း အဖြစ် ၃၀ စက္ကန့် cache လုပ်ထားသည် (layer မဖွင့်ထားလည် ရ)။
  DB ဗလာလျှင် build-time bundle (`client/public/plots/`) မှ ဖတ်သည် — `index.json` ကျွေးသည့် ယုတ္တိ အတိုင်း။
* **တန်ဖိုး နှိုင်းယှဉ်မှု** — မြန်မာဂဏန်း ↔ အာရပ် (`၃၉၅` = `395`) · စာလုံးအကြီး/အသေး · ပိုလျှံ ကွက်လပ်။
  `fid` မပါ · `lot` မိတ္တူ (Plot_No ရှိလျှင်) မထပ်။
* **🔎 တွဲရှာနည်း — ရပ်ကွက် + အကွက် (၂၀၂၆-၁၀-၀၇)** — "16 Ward က 102 ကွက်" ကို တိုက်ရိုက် ရှာနိုင်ရန်
  စကားလုံး ၂ လုံး (`16B 103` · `16,103` · `16 103`) သာမက **မည်သည့် အမှတ်အသား ဖြစ်ပါစေ**
  (`16/103` · `16-103` · `16:103` · `16;103` · `16_103` · `16|103` · `16،103` · `၁၆။၁၀၃`) တူညီသည် —
  `QUERY_SEP_RE` က အမှတ်အသား အားလုံးကို အကွက်လပ် ပြောင်းသည် (ကော်မာ · မြန်မာ `၊`/`။` · slash · hyphen · colon …)။
  ⚠️ `+` ကို မထိ — "499+498" ကဲ့သို့ **တွဲနံပါတ်** ကို အတိအကျ ရှာနိုင်ရမည်။ token တိုင်း **တစ်ကွက် တည်း** ၏
  တန်ဖိုး တစ်ခုခုထဲ တိကျစွာ ကိုက်ရသည် (`16` သည် `16 Ward` ကိုသာ — `16A`/`16B` ကို မ ဆွဲယူရ၊ `102` သည် `1024` ကို မ မိရ)။
  ⚠️ တိတိကျကျ မ ကိုက်လျှင် `includes` အဆင့်သို့ ဆင်း (ရပ်ကွက် layer မရှိသည့် export များတွင် ရလဒ် မ ပျောက်စေရ)။
* **🗣 အဓိပ္ပာယ် မပါသည့် စကားလုံး (fallback · ၂၀၂၆-၁၀-၀၇)** — ရလဒ် **လုံးဝ မ ရလျှင်** ဒုတိယ အလှည့် တစ်ကြိမ် —
  `ရပ်ကွက်` · `အကွက်` · `ကွက်` · `အမှတ်` · `ward` · `plot` · `no` … ကို ဖယ်၍ ပြန်ရှာသည်
  ("ရပ်ကွက် ၁၆ အကွက် ၁၀၂" → "16 102" · "ward 16 plot 102" → "16 102")။ ပထမ အလှည့် ရလဒ် ရှိလျှင် လုံးဝ မ ထိ
  ("59 ward" ၏ ယခင် အဆင့်သတ်မှတ်ချက် — Ward အုပ်စု ဦးစား — မ ပြောင်း)။
* **🏘 ရပ်ကွက် chip** — အကွက် နံပါတ် တူညီသည့် အကွက် များစွာ (103 → 16A · 16B · 16 Ward) အတွက် server က
  `ringWards` (ring တစ်ခုချင်း ပိုင် ရပ်ကွက်) ပို့၍ client က chip များ ပြသည် — နှိပ်လျှင် **ထို ရပ်ကွက် ၏ အကွက်သာ** ချဲ့သည်။
  (ရှာဖွေမှု ခောငီးစီးတွင်လည်း မည်သည့် ပုံစံများ ရှာနိုင်ကြောငး် ကြိုပြထားသည် — `16B 103 · 16,103 · 16 103 · 16/103 · 16-103`)
* **အုပ်စုဖွဲ့မှု** — တူညီသည့် တန်ဖိုး (ဥပမာ ရပ်ကွက် တစ်ခုထဲက အကွက် ၃၀၀) ကို အုပ်စု တစ်ခုတည်း ပြ၍
  `count` + ပေါင်းစပ် bbox + ring များ ပြန်သည် → ရွေးလျှင် ထို အကွက်(များ)ကို **ရွေးချယ်မှု အရောင်** dashed ဖြင့် ဘောင်ခတ်၍
  ၎င်းတို့ အားလုံး မြင်ရသည့် zoom သို့ ချဲ့သည်။
* **🎯 fit zoom စည်းမျဉ်း (`fitMaxZoom` · `lib/plots.js`)** — အကွက် = **၁၉** အထိ (အနီးကပ်) · ရပ်ကွက်/နယ်နိမိတ် = ၁၆။
  ⚠️ QGIS ဒေတာထဲက `maxZoom` ကို **တိုက်ရိုက် မယူရ** — ထုတ်လုပ်မှုတွင် `NorthDagon_1` က `maxZoom: 0` ပါလာသဖြင့်
  `flyToBounds(…, { maxZoom: 0 })` ဖြစ်ကာ **မြေပုံ တစ်ကမ္ဘာလုံး ချုံ့သွား** ခဲ့သည် ("Plot_No/Ward ရှာလျှင် zoom out ဖြစ်သည်၊
  အကွက်ကို အနီးကပ် မပြဘူး" — 2026-10-06 အသုံးပြုသူ တိုင်ချက်)။ အကွက်သည် `maxZoom` ဖြင့် မဖျောက်ခံရသည့် စည်းမျဉ်း
  (`layerVisibleAtZoom`) နှင့် ညီအောင် fit တွင်လည်း maxZoom ကို မယုံတော့ပါ။ `minZoom` က default ထက် ကြီးလျှင် ထိုတန်ဖိုးကို လေးစားသည် (အကွက် မပျောက်စေရ)။
* **🎨 ရွေးချယ်မှု အရောင် (2026-10-06)** — ရှာရွေးလျှင် အကွက် ဘောင်ခတ်သည့် အရောင်ကို Admin → မြေပုံ → QGIS တင်သွင်းရန် →
  "ချိန်ညှိရန်" (layer တစ်ခုချင်း) သို့မဟုတ် 🎨 အုပ်စု ကတ်မှ ချိန်သည် (`PATCH /api/plots/:id/style` · `PATCH /api/plots/style` → `style.selectColor`)။
  `/plots/search` ရလဒ်တွင် `selectColor` ပါလာ၍ client က ထို အရောင်ဖြင့် dashed ဘောင်ခတ်သည် · မမှန်/မရှိလျှင် ပုံသေ `#ea4335`
  (`selectColorOf` — Leaflet ထဲ ကျပန်း စာသား မရောက်စေရ)။
* **အမြန် ပေါ်မှု** — မြေပုံ ဒေတာ (local) နှင့် OSM ကို တစ်ပြိုင်နက် ခေါ်ပြီး local ရလဒ်သည် ချက်ချင်း ပေါ်သည်
  (OSM ၏ ၉–၁၂ စက္ကန့် timeout ကို စောင့်နေစရာ မလို) · seq guard ဖြင့် ရလဒ် အဟောင်း မလွှမ်းစေရ။
* **စမ်းသပ်ချက်** — `server/test/plot-search.test.js` (၃၉ — pure · `selectColor` ပို့ · တွဲရှာနည်း အမှတ်အသား ၁၅ မျိုး · fallback) · `server/test/plots-api.test.js` (၂၂ — `/plots/search` API · `selectColor` patch/ဖျက် · re-import တွင် မပျောက်မှု) ·
  `client/src/lib/plots.test.js` (`fitMaxZoom` · `selectColorOf` — zoom out ပြန်မဖြစ်စေရ) ·
  `client/src/components/MapSearchBox.test.jsx` (၁၅ — 🗺 ရလဒ် ပြ · **ရွေးလျှင် အနီးကပ် ချဲ့ခြင်း (zoom out မဖြစ်ရ)** · ရွေးချယ်မှု အရောင်)

---

### ၅.၉ Website AI Chatbot — RAG + Multi-Provider AI ("train" မလိုဘဲ domain AI)

> **"AI ကို train လုပ်ရနိုင်လား" ဆိုတဲ့အတွက် အဖြေ** — ရနိုင်ပါတယ်၊ ဒါပေမယ့် **fine-tune မလိုပါ**။
> real-estate လိုသော domain တစ်ခုအတွက် အကောင်းဆုံး နည်းလမ်းက **RAG + prompt** ဖြစ်ပြီး၊ fine-tune လုပ်ရင်
> dataset (input→output ၅၀၀+ pairs) လိုပါတယ်လောက် ပိုများပြီး Burmese tone တစ်ခုတည်းသာ ပိုကောင်းလို့ လာမယ်။

**Chatbot အဖြေပေးမှု အဆင့် ၄ ဆင့်** (`routes/public.js` → `searchSiteContent()`)

| အဆင့် | ဘာလုပ်သလဲ | ကုန်စရိတ် |
|---|---|---|
| 1. rule-based | greeting · Admin FAQ · ဆက်သွယ်ရန် · ကုမ္ပဏီအကြောင်း · built-in feature ရှင်းပြမှု | **မရှိ** (DB query) |
| 2. ဆောင်းပါး/ကြော်ငြာ | `knowledge` + `announcements` token ကိုက်ညီမှု | မရှိ |
| 3. **AI step (RAG)** | `lib/chatRag.js` — အောက်ပါ context ကို ပေါင်းစပ်ပြီး `lib/aiProviders.js` မှတစ်ဆင့် prompt အဖြစ် ပေးပို့ | **Groq ဆို → OpenRouter ဆို** failover call (**နောက်ဆုံးအဆင့်တွင်သာ**) |
| 4. fallback | "အဖြေ မရှိသေးပါ" + suggestion chips | မရှိ |

**context ထဲ ဘာတွေ ပါသလဲ** — သင့် site အချက်အလက်ပါပဲ (hallucination မဖြစ်ရ) —
ကုန်စရိတ်/ဆက်သွယ်ရန် (secret မပါ) · လက်ရောင်းချောင်း စာရင်း/မြို့နယ်/ဈေးနှုန်းအတွက် site အကျဉ်း · FAQ (top 3) · ဆောင်းပါး (top 3) · ကြော်ငြာ (top 2)

* **ကာကွယ်မှု** — context ≤ 4,000 chars · တူညီသော မေးခွန်း များကို မေးခွန်း cache (၁၀ မိနစ်) · endpoint rate limit (၁ မိနစ်/၂၀) ·
  key မရှိ/အမှားတွေကို swallow လုပ်ပြီး **နဂရိတ် rule-based အဖြေပြန်** (bot က ဘယ်တော့မှ ရပ်ကြောင်းမဟုတ်) ·
  system prompt တွင် OTP/password/admin/API key မဖော်ရန် ပိတ်ဆိုင်းချက် · markdown/code fence ဖျောက်ပြီး plain text ပြသည်
* **ဘာသာ** — `?lang=my|en|zh` (မြန်မာဘာသာ default) — system prompt ကို ဘာသာနိုင်သည်
* **စမ်းသပ်ချက်** — `server/test/chat-rag.test.js` (retrieval/prompt/cleanup pure + public.js wiring guard) · `server/test/ai-providers.test.js` (chain parse · failover · 429)

**Provider chain (`server/src/lib/aiProviders.js`)** — `groq` ကို အသင့်ပြန်ရှိသလို ပထမဆုံးလိုက်ပြီး၊
အမှား (key မရ/429/5xx) ဖြစ်လျှင် chain ထဲက နောက်တစ်ခုသို့ အလိုအလျောက်တိုက်ရိုက်ပါသည် — **နဂရိတ် error မပြပါ**။
provider အားလုံး ကျသွားလျှင် `null` → rule-based အဖြေသို့ ပြန်ပြီး bot မရပ်ပါ။

| provider | ဘာကိုသုံးသလဲ | အကန့်အသတ် | မှတ်ချက် |
|---|---|---|---|
| **groq** ⚡ | OpenAI-compatible (`/openai/v1/chat/completions`) | ၃၀ RPM · **၁,၀၀၀/day** · 128K ctx | default ပထမဆုံး · card မလို |
| **openrouter** 🌐 | OpenAI-compatible (`/api/v1/chat/completions`) | ၂၀ RPM · ၅၀/day · credit ဖြည့်ရင် ၁,၀၀၀/day | free model ၂၀+ (`nvidia/nemotron-3-super-120b-a12b:free` default) |
| **gemini** | native REST | free tier | ⚠️ geo-block (အောက်က ကြည့်ပါ) |

* **Settings သစ်** — `groq_api_key` · `groq_model` · `openrouter_api_key` · `openrouter_model` · `ai_provider_chain` (ဥပမာ `groq,openrouter`) —
  env fallback — `GROQ_API_KEY`/`GROQ_MODEL` · `OPENROUTER_API_KEY`/`OPENROUTER_MODEL` · `AI_PROVIDER_CHAIN`
* **စမ်းသပ်ချက် endpoint** — `POST /api/settings/test-ai-provider` `{ provider, apiKey?, model? }` → Admin → API Keys ရှိ 🔀/⚡/🌐 card တိုင်း ရဲ `"Test connection"`
* **Admin UI** — `client/src/pages/admin/AdminPanel.jsx` → `ApiKeysTab()` (`GROUPS` array — 🔀 chain · ⚡ Groq · 🌐 OpenRouter)

⚠️ **Gemini ကို မြန်မာ/တရုတ် network ကနေ ခေါ်လို့ မရပါ** — API က `User location is not supported for the API use.`
ပြန်ပါသည် (key မှန်ကန်ဖြစ်သော်လည်း network ကြောင့်)။ ထိုအခါ AI step က `null` ပြန်ပြီး rule-based အဖြေပဲ ပေးမယ် —
ဒါကြောင့် **default chain က `groq,openrouter`** ဟု သတ်မှတ်ထားပြီး (၂ ခုလုံး ဒီနိုင်ငံက ရောက်နိုင်)။

⚠️ **Model** — Gemini အတွက် `gemini-2.5-flash` က Google က *"no longer available to new users"* ဟု ပြောပြီး API က `gemini-3.8-flash`
ကို အကြံပြုထားသည် → `DEFAULT_MODEL` ကို ပြောင်းထားပြီး၊ DB ထဲက အဟောင်းတန်ဖိုးကို **Admin → ဆက်တင် → `gemini_model`**
တွင် ပြောင်းပြီး "Test connection" နှိပ်စစ်ရမည် (သို့မဟုတ် env `GEMINI_MODEL`)။ OpenRouter model များကိုလည်း
အချိန်နဲ့တူ ပြောင်းနေသည် (`:free` suffix မပါသည့် model = ငွေကုန်) — free အသုံးပြုရန် `:free` ထည့်ပါ။

---

### ၅.၁၀ Website Live Chat — ဖောက်သည် widget ↔ ဝန်ထမ်း inbox (`/app/chat`)

> **အတိုချုပ်** — Website ကို လာကြည့်သူက ဝန်ထမ်းနှင့် တိုက်ရိုက် စကားပြောနိုင်သည်။ Website/SSE dependency မရှိ —
> နှစ်ဖက်လုံး **၃ စက္ကန့် polling** ဖြင့် သာ အလုပ်လုပ်သည် (tab မမြင်ရချိန် ရပ်)။

**ဘယ်သူ ဘာမြင်ရသလဲ**

| ဘက် | နေရာ | လိုအပ်ချက် |
|---|---|---|
| ဖောက်သည် | Website ညာဘက်အောက်ထောင့် 💬 → ခေါင်းစဉ်ရှိ `💬 ဝန်ထမ်းနှင့် စကားပြော` toggle | မလို — နာမည် + ဖုန်း ရိုက်ထည့်ရုံ (token ကို `localStorage` ထဲ သိမ်း → ပြန်ဝင်နိုင်) |
| ဝန်ထမ် / အက်ဒမင် | `/app/chat` (Sidebar → **Website → Website Live Chat**) | permission **`chat.manage`** (မရှိသူဆို sidebar တွင် မပေါ် · URL တိုက်ရိုက် ရိုက်လျှင်လည်း ပိတ်) |

**ဝန်ထမ်း inbox တွင် ဘာတွေ ရှိသလဲ**

| အစိတ်အပိုင်း | အလုပ် |
|---|---|
| ဘယ်ဘက် စာရင်း | နာမည် · ဖုန်း · နောက်ဆုံးစာ · အချိန် · `🤝 လက်ခံထားသူ` · မဖတ်ရသေး **အနီ badge** · အောက်ခြေတွင် `1–2 / 2` စာမျက်နှာ |
| ညာဘက် စကားပြော | စာ အားလုံး (ဖောက်သည် = ဘယ် · ဝန်ထမ်း = ညာ အစိမ်း) + ရိုက်ကွက် (Enter ပို့) |
| 🔊 / 🖥️ | စာ အသစ် တိုးတိုင်း အသံ + Desktop notification (device အလိုက် မှတ် · tab title တွင် `(n)`) |
| `လက်ခံမည်` / `လွှတ်မည်` | `POST /threads/:id/assign` — တစ်ခန်းတည်း နှစ်ဦး ဖြေမိခြင်း မဖြစ်စေရ (idempotent · activity log မှတ်) |
| `ဖွင့်ထား / ပိတ်ထား` | status filter · `ပိတ်မည်` / `ဖွင့်မည်` / `ဖျက်မည်` |
| `တာဝန်` dropdown | `အားလုံး` / **`ကျွန်ုပ်၏ ခန်းများ`** / `မလက်ခံရသေး` — `GET /threads?assigned=me\|unassigned` |
| 🔒 lock bar | ခန်းကို **အခြားသူ** လက်ခံထားလျှင် ရိုက်ကွက် ပိတ် + `X လက်ခံထားသည်` · `POST messages` ကလည်း **409 `ASSIGNED_TO_OTHER`** ပြန် (UI က `takeover: true` ပါမှ ခေါ်ယူပြီး ပို့) |
| `⚙️ စနစ်စာ` | အလုပ်ချိန်ပြင် အလိုအလျောက် ပြန်ကြားစာ (`sender='system'`) — လူစာနှင့် မတူအောင် အလယ်တည့်တည့် `.lc-system` |

**“ဝန်ထမ်း အွန်လိုင်း / အော့ဖ်လိုင်း” ကို ဘယ်လို ဆုံးဖြတ်သလဲ** — `chat_presence` ဇယား (user_id · last_seen_at) +
`/app/chat` ဖွင့်ထားသူက **၃၀ စက္ကန့်တစ်ချက်** heartbeat (`POST /api/live-chat/presence`)။ `last_seen_at` က **၉၀ စက္ကန့်** အတွင်း
ဖြစ်နေလျှင် အွန်လိုင်း။ widget က ဤတန်ဖိုးကို `staff_online` အဖြစ် `GET /api/public/chat/:token/messages` နှင့် `POST /start` တွင် ရသည်။

**🤖 အလိုအလျောက် တာဝန်ခွဲ (auto-assign)** — ခန်းအသစ် ဖွင့်ချိန် (`POST /api/public/chat/start`) အွန်လိုင်း (presence ၉၀ စက္ကန့်)
ဝန်ထမ်း — `role IN ('superadmin','admin')` သို့ `chat.manage` perm ရှိသူ — ထဲမှ **နောက်ဆုံး တာဝန်ရခဲ့သည့် အချိန် အနည်းဆုံးသူ** ကို ရွေးသည် (လှည့်ပတ် ·
round-robin · `chat_threads.assigned_at` နှိုင်းယှဉ်)။ မည်သူမျှ အွန်လိုင်း မရှိလျှင် မ ခွဲ (inbox တွင် «မလက်ခံရသေး» အဖြစ် ကျန်)။ activity log = `chat_auto_assign` (actor = system)။
ဝန်ထမ်းများ အွန်လိုင်း ဖြစ်ရန် `/app/chat` ကို ဖွင့်ထားရမည် (heartbeat က presence ရေးသည်)။

**အလုပ်ချိန်ပြင် အလိုအလျောက် ပြန်ကြားစာ** — ဝန်ထမ်း heartbeat မရှိချိန် ဖောက်သည် စာ ပို့တိုင်း `sender='system'` စာ တစ်စောင် ထည့်သည် ·
`chat_threads.offline_reply_at` ဖြင့် **၁၈၀ မိနစ် cooldown** (တစ်ခန်းလျှင် ၃ နာရီ တစ်ကြိမ်) · ဝန်ထမ်း အွန်လိုင်း ရှိနေလျှင် လုံးဝ မပို့။

**🔔 Telegram အကြောင်းကြားချက် ဖွင့်နည်း (အဆင့် ၃)**

1. Telegram တွင် **@BotFather** → `/newbot` → token ရယူ → Admin → **API Keys → 💬 Telegram** card တွင် ထည့်/သိမ်း (`tg_token` — Super Admin သာ ပြောင်းနိုင် ·
   သိမ်းပြီးနောက် plaintext ပြန်မပြ · mask + `•••••••• (သိမ်းပြီး)` badge)
2. Bot ကို အဖွဲ့/chat ထဲ အဒမင်အဖြစ် ထည့် → chat id ကို `https://api.telegram.org/bot<token>/getUpdates` ဖြင့် ယူ → Admin → **ဆက်တင် → အကြောင်းကြားချက် Chat ID** (`notify_telegram_chat`)
3. `notify_telegram_enabled` ကို ဖွင့် (tick) — ပိတ်ထားလျှင် မပို့

- trigger — ဖောက်သည် စာ **ပထမဆုံး** ရောက်ချိန် (`staff_unread` ၁ ဖြစ်ချိန်) တစ်ခေါ်တစ်ကြိမ် (`sendChatTelegram()` · fire-and-forget — စာ သိမ်းမှုကို မထိခိုက်)
- `notify_telegram_chat` မထည့်လျှင် env `TELEGRAM_NOTIFY_CHAT` ကို သုံးသည် · မေးမြန်းချက် အသိပေးချက်နှင့် **တူညီသော ဆက်တင်** (သီးသန့် key မရှိ)
- Bot token မရှိ/chat id မရှိ/ပိတ်ထားလျှင် တိတ်တဆိတ် ကျော် — စကားပြောခြင်း ဘယ်တော့မှ မရပ်

**ဒေတာ · API · စမ်းသပ်ချက်**

| အမျိုးအစား | အသေးစိတ် |
|---|---|
| Migration | `037_live_chat` (`chat_threads` · `chat_messages`) · `038_live_chat_staff` (`assigned_to` · `assigned_at` · `offline_reply_at` · `chat_presence`) |
| Public API | `POST /api/public/chat/start` · `GET`/`POST /api/public/chat/:token/messages` |
| Staff API | `GET /api/live-chat/threads` · `…/:id/messages` · `POST …/:id/messages` (ပြန်ဖြေ) · `PATCH …/:id` (ပိတ်/ဖွင့်) · `POST …/:id/assign` · `DELETE …/:id` · `GET /unread-count` · `POST /presence` |
| Rate limit | start 5/10m · send 20/m · poll 100/m · token = ၄၈ လုံး hex သာ |
| Permission | `chat.manage` (shared/permissions-catalog.js) |
| Tests | `server/test/live-chat.test.js` **8/8** · `client/src/components/LiveChatPanel.test.jsx` · guards `api-sync` · `schema-sync` · `public-pii-guard` · `permissions-sync` |

---

### ၅.၁၁ DB index — စာရင်း/inbox မြန်စေရန် (2026-11-11)

**ထည့်ပြီးသား index ၂ ခု** (`server/src/schema.sql` — boot တွင် `IF NOT EXISTS` ဖြင့် အလိုအလျောက် ရှိလာ)

| index | သုံးသည့် နေရာ | 100k row bench (မရှိ → ရှိ) |
|---|---|---|
| `idx_inquiries_status_created (status, created_at DESC)` | inquiry inbox / badge filter | **27.77 → 0.065 ms** |
| `idx_properties_list (is_active, status, created_at DESC)` | properties စာရင်း (ORDER BY expression မပါလျှင်) | **55.87 → 0.115 ms** |
| `idx_properties_facets (is_active, status, township, region, ward_village) WHERE is_active` | count + facet ၄ ခု (township/region/ward/region×township) | **count 43.7 → 8.6 · township 53.1 → 9.2 · region 60.9 → 13.2 · ward 84.0 → 19.5 · rt 82.5 → 34.5 ms** (အားလုံး Index Only Scan) |

**သတိထားရန်** — `public.js` ၏ `ORDER BY (p.featured_until IS NOT NULL AND p.featured_until > now()) DESC, p.created_at DESC`
သည် **volatile expression** ဖြစ်သဖြင့် index ကို sort အတွက် မ သုံးနိုင်ပါ (58 ms → 58 ms၊ မပြောင်း)။
ထို expression ကို ဖြုတ်ပြီး `ORDER BY p.created_at DESC, p.id DESC` သုံးလျှင် index က **~၄၈၅ ဆ** အကျိုးရှိမည်။
`inquiries` badge `COUNT(*) WHERE status='new'` သည် selectivity ၃၃% မို့ index ဖြင့်လည်း seq scan ပဲ ရွေးသည် (အကျိုးမ ရှိ)။

**index အသုံးပြုမှု စစ်ဆေးရန် (2026-11-11)** — ဒေတာ များလာချိန် (သို့) index ဖျက်ခင် ခြေရာခံရန် —

```bash
cd server
npm run db:index-usage                    # ဇယားအလိုက် scan/အရွယ်/[dup]/[scan 0]
npm run db:index-usage -- --json          # စက်ဖတ်ရ
npm run db:index-usage -- --fail-on-unused  # row ≥1000 တွင် scan 0 ပါလျှင် exit 1
```

**⏱ ဒေတာ များလာချိန် ပြန်စစ်ရန် — မှတ်တမ်း (history) (2026-11-12)** — `npm run db:index-watch` က
ယခု တိုင်းတာမှုကို **deploy က မ ဖျက်သည့်** `~/.local/state/umtk/index-usage-history.jsonl`
(`UMTK_INDEX_HISTORY` / `--history <file>` ဖြင့် ပြောင်းနိုင်) ထဲ ထည့်ပြီး
**ယခင် snapshot နှင့် နှိုင်းယှဉ်** သည် — row တိုးလာသော်လည်း scan 0 ဖြစ်နေသည့် index များ (ဖျက်ရန် စဉ်းစားရန်)
ကို တိုက်ရိုက် ပြသည်။

```bash
cd server
npm run db:index-watch                        # တိုင်းတာ + မှတ်တမ်းထဲ သိမ်း + ယခင်နှင့် နှိုင်းယှဉ်
npm run db:index-usage -- --save --min-growth 500   # row တိုးမှု ၅၀၀ မှ စ၍ flag
npm run db:index-usage -- --json              # trend ပါ JSON (စောင့်ကြည့်မှု tool များအတွက်)
```

**⏰ အပတ်စဉ် အလိုအလျောက် + [dup] သတိပေးချက် (2026-11-12)** — ဆာဗာပေါ် တစ်ကြိမ်

```bash
bash /opt/realestate/deploy/install-index-cron.sh      # /etc/cron.d/realestate-index-usage (တနင်္လာ 03:20)
cd /opt/realestate/server && node scripts/index-usage.mjs --alert-test   # သတိပေး လမ်းကြောင်း စမ်း
```

cron က `--save --alert` ဖြင့် ပြေးသည် — **[dup] သို့ row တိုးလာသော်လည်း scan 0** တွေ့လျှင် settings ၏
`notify_email` သို့ email ပို့သည် (email မ ရလျှင် `/root/.local/state/umtk/index-usage-alerts.log` နှင့်
`/var/log/realestate-index-usage.log` ထဲ ကျန်)။ [dup] ပါလျှင် exit 1 ဖြစ်သဖြင့် cron/CI က မိနိုင်သည်။
အချိန် ပြောင်းလိုလျှင် `SCHEDULE='30 4 * * 5' bash deploy/install-index-cron.sh` ဖြင့် ပြန်တပ်ပါ။

ရက်သတ္တပတ် တစ်ကြိမ် (သို့) ဒေတာ အသိသာ တိုးပြီးတိုင်း ပြေးပါ။ `pg_stat_user_indexes` သည်
**ဆာဗာ restart တွင် ပြန်စ** သဖြင့် counter အနုတ်ဖြစ်လျှင် ထို ကာလကို နှိုင်းယှဉ်မှု မ လုပ်ဘဲ `reset` ဟု မှတ်သည်။

`[dup → X]` ဆိုသည်မှာ ထို index ၏ ကော်လံများကို `X` ၏ **ရှေ့ဆုံးကော်လံများ** က ဖုံးထားခြင်း
⇒ ဖျက်ရန် ပထမဆုံး ကိုယ်လောင်း။ `[scan 0]` သည် row < 1000 တွင် ပုံမှန် ဖြစ်သည်။

**2026-11-11 [dup] ၆ ခု ဖျက်ပြီးနောက်** — `idx_plan_expiry_user` · `idx_security_alerts_sent_ip` ·
`idx_customer_favorites_user` · `idx_locations_region` · `idx_sales_stats_period` · `idx_users_phone` များ ဖျက်ပြီး
(ဖုံးထားသည့် unique/pkey index များသာ ကျန်)။ `idx_users_email_unique` (`lower(email)` WHERE email<>'') ကို
**မ ဖျက်ရ** — expression index ဖြစ်၍ ကော်လံ prefix စစ်ဆေးမှုတွင် false positive ဖြစ်သည်။

**QGIS ပြန်တင်လျှင် APP အရောင် ဆက်ထိန်း (2026-11-12)** — `plot_layers.set_id` သည် qgis2web ဖိုင်
အမည်မှ `_<layer index>` ပါလာသဖြင့် layer အစီအစဉ် ပြောင်းတိုင်း ပြောင်းသည်။ ထို့ကြောင့်
`styleFrom=app` ၏ ယခင် style ကို **id → layer နာမည် အခြေခံ → အခြေခံ id** အစဉ်အတိုင်း ရှာသည်
(`prevStyleOf`/`prevZoomOf` · `loadPrevStyles` က label cache ဖြည့်သည်)။ layer နာမည် မပြောင်းသရွေ့
အရောင်/zoom မ ပျောက်ပါ။

**မြေပုံ ရှာဖွေမှု — cancelPendingSearch (2026-11-17, refactor)** — `pick()` / `clear()` နှစ်ခုလုံးတွင် `seqRef.current += 1` + `setLoading(false)`
ကို `cancelPendingSearch()` တစ်နေရာတည်း စုထားသည် (လည်နေဆဲ ရှာဖွေမှု အလကား + spinner ရပ်). အပြုအမူ မ ပြောင်း.

**အကောင့် ဖျက်ခြင်း မူဝါဒ (2026-11-17)** — အကျိုးဆောင်/ဝန်ထမ်း အကောင့်တွင် အရောင်းအဝယ်/ရောင်း/ငှား မှတ်တမ်း (သူ ဖန်တီးသည့် သို့ သူပိုင် အိမ်၏ မှတ်တမ်း) ရှိလျှင် **ဖျက်၍ မ ရ** (409);
အစား အကောင့် “ပိတ်” (`active=false`) သို့ **Merge** (အိမ် + transactions ကို target သို့ ရွှေ့) ကို သုံးသည်။ ဤစည်းမျဉ်းက `AdminPanel` users list မှ ဖျက်ခြင်း အားလုံးနှင့် သက်ဆိုင်သည်။

**အိမ်ခြံမြေ ဖျက်ခြင်း မူဝါဒ (2026-11-17)** — `transactions` မှတ်တမ်း ရှိသော အိမ်ကို **ဖျက်၍ မ ရ** (server 409) — Status ကို `withdrawn` ပြောင်းသည်;
ဖျက်ခွင့် ရှိလျှင် **၂ ဆင့်**: (၁) `DeletePropertyModal` warning (ဓာတ်ပုံ/ဗီဒီယို/စာရွက် · မေးမြန်းချက် ကိန်းဂဏန်း) (၂) ကိုယ်ပိုင် စကားဝှက် — admin ဆိုလျှင် အိမ် ကုဒ် ပါ။
Agent ကိုယ်တိုင် ဖျက်လျှင် သူ့ စကားဝှက် (admin က agent ၏ စကားဝှက် မ သိနိုင် — hash သာ သိမ်း)။ ဖျက်ခင့် media ဖိုင် + thumb ကို disk မှ ရှင်းသည် (`purgePropertyMediaFiles`).

**ဇယား အတန်း မျဉ်း ပြတ်ခြင်း — `<td className="row">` (2026-11-17)** — `.row` သည် `display: flex` ဖြစ်သဖြင့် **td ပေါ် တိုက်ရိုက် မတပ်ရ**;
flex ဖြစ်လျှင် ထို ကော်လံသည် table-cell မ ဖြစ်တော့ဘဲ အတန်း၏ `border-bottom` က ထို နေရာတွင် ပြတ်သွားသည် (အတန်း မျဉ်း အပေါ်သို့ ခုန်သကဲ့သို့ မြင်ရ).
ခလုတ် အုပ်စုများကို `<td><div className="row">…</div></td>` ပုံစံဖြင့် ထည့်ပါ (InquiriesPage · PropertyReportsPage · WantedPage တို့တွင် ပြင်ထားသည်).

**Company Name font — Helvetica + Bold (2026-11-17)** — ကုမ္ပဏီအမည် ပြသည့် နေရာ အားလုံး (site header · footer · home brand hero · admin sidebar · admin topbar · login panel)
က `var(--brand-font)` = `"Helvetica", "Pyidaungsu", "Noto Sans Myanmar", sans-serif` ကို သုံးသည် — Helvetica ဖိုင်တွင် လက်တင် သာ ပါသဖြင့် အင်္ဂလိပ်/နံပါတ် → Helvetica Bold,
မြန်မာစာ → Pyidaungsu (browser က စာလုံး အလိုက် face ရွေး). Helvetica @font-face ကို `font-weight: 400 800` ဖြင့် ကြေညာထားသဖြင့် Bold (700/800) သည်
synthetic မ ဟုတ်ဘဲ တကယ့် Bold cut ဖြစ်သည်. CSS ကို တိုက်ရိုက် `font-family: "Helvetica"` မ ရေးရ — token မှတဆင့်သာ (`brandFontCss.test.js` က ကာထားသည်).

**အစီရင်ခံစာ နေရာ ခွဲခြမ်းရေး (2026-11-17)** — အိမ်ခြံမြေ တစ်လုံး၏ စွမ်းဆောင်ရည် = `PropertyDetail` ၏ **“📊 အစီရင်ခံစာ (ဤအိမ်)”** tab;
အိမ် အားလုံး ချုပ်/နှိုင်းယှဉ်ချက် = စနစ် `/app/reports` (tab · ကာလ · filter). PropertyDetail တွင် “စနစ် အစီရင်ခံစာတွင် ဤအိမ် filter ဖြင့် ကြည့်ရန်” link
(`/app/reports?tab=timeline&tl_id=<id>`) နှင့် ဖြေရှင်းရန် ကျန် တိုင်ချက် badge/link ရှိသည်; ကိန်းဂဏန်းကို `GET /api/properties/:id` ၏ `open_report_count` မှ ရသည်.
တူညီ ဇယားကို နှစ်နေရာ မ ရေးရ — အိမ် တစ်လုံး ဒေတာ = property detail, စုစည်းချက် = reports.

**နံပါတ် အနားလိုက် (halo) — stroke (2026-11-16)** — label ၏ အနားလိုက်ကို `plotLabelDom.haloStrokeOf(color, width)` က ဆုံးဖြတ်သည်:
`-webkit-text-stroke: 2×width px color` (stroke သည် glyph အနား အလယ်ချိန်ဖြစ်သဖြင့် ၂× ပေးမှ အပြင် ဘက် width px ရ) · `paint-order: stroke fill` က
`.plot-label` CSS ထဲ (စာ မပါးစေရ · label တိုင်း တူညီသဖြင့် inline မရေး · `plotLabelCss.test.js` က ကာထားသည်).
width 0 / အရောင် ဗလာ → ဗလာ တန်ဖိုး ရေး၍ ရှင်းသည် (ယခင် `text-shadow` blur နည်းလမ်း ကို ဖြုတ်ပြီး — glow မဟုတ်ဘဲ အနားသတ် ဖြစ်သည်).
Browser: `-webkit-text-stroke` နှင့် `paint-order` (Firefox 100+) ကို ပရောဂျက်၏ build target (Chrome/Edge 107 · Firefox 104 · Safari 16) က ဖုံးသဖြင့် fallback မ လို.

**မြေပုံ ရှာဖွေမှု — loading မရပ်ခင် ရွေးချယ်မှု (2026-11-16)** — `MapSearchBox` တွင် မြေပုံ ဒေတာ (`/plots/search`) ရလဒ် ကို OSM မရောက်မီ
ချက်ချင်း ပြသည်; ထို အခိုက် (spinner လည်နေစဉ်) ရလဒ် ရွေးလျှင် `pick()` က `seqRef` ကို တိုး၍ လည်နေသည့် ရှာဖွေမှုကို အလကား ဖြစ်စေပြီး `setLoading(false)` လုပ်သည် —
မဟုတ်လျှင် ထို ရှာဖွေမှု ပြီးချိန် `setOpen(true)` က dropdown ကို ပြန်ဖွင့်မည် (ရွေးပြီးသားနေရာတွင် ရွေးစရာ ပြန်ပေါ်). `clear()` တွင်လည်း spinner ရပ်သည်။

**Live chat alerts global (2026-11-16)** — popup/heartbeat ကို ChatInbox မှ **`components/ChatAlerts.jsx`** (AdminLayout) သို့ ရွှေ့ပြီး;
မည်သည့် admin စာမျက်နှာတွင်မဆို အလုပ်လုပ်သည်။ ရင်းမြစ် = `GET /api/live-chat/alerts` (filter ကင်းလွတ် · timeout sweep ပါ မောင်း)
= `{ mine, open, unread_total, waiting, staff_online }`။ “လက်ခံမည်” → `/app/chat?thread=<id>`။

**Live chat ပိတ်/ပြန်ဖွင့် — တာဝန် အချက်အလက် (2026-11-16)** — `PATCH /api/live-chat/threads/:id` က status ပြောင်းလျှင်
`assigned_to`/`assigned_at`/`assigned_ack_at` ကို **တစ်ပြိုင်နက် ရှင်း**သည် (ပိတ်ချိန် · ပြန်ဖွင့်ချိန် ၂ မျိုးလုံး; legacy ပိတ်ထားစဉ်
တာဝန်ရသူ ကျန်ခဲ့သော ခန်းကိုလည်း ပြန်ဖွင့်ချိန် ပြန်လည် သန့်ရှင်းပေးသည်)။ status မ ပြောင်းလျှင် (open → open) ရှိနေသော
တာဝန်ကို မ ထိပါ — ထို့ကြောင့် ပြန်ဖွင့်ပြီးချင်း `assigned_at` အိုနေမှုကြောင့် ၉၀ စက္ကန့် timeout sweep က ချက်ချင်း ပြန်လွှဲပစ်ခြင်း မ ရှိတော့ပါ။

**Live chat popup dedupe key (2026-11-16)** — popup ကို `<thread id>:<assigned_at>` key ဖြင့် တစ်ကြိမ် သာ ပြသည် (open thread = `<id>:open`)။
ခန်း ကို ပြန်လွှဲ/ခေါ်ယူခံရလျှင် `assigned_at` အသစ် ဖြစ်သဖြင့် popup/အသံ ပြန် တက် (assignment အသစ် = ၉၀ စက္ကန့် အသစ်)။

**Live chat popup — တစ် browser တစ် tab သာ (2026-11-16)** — tab များစွာ ဖွင့်ထားလျှင် tab တိုင်း popup/အသံ ထွက်ခဲ့သည်။
ပြင် — `client/src/lib/chatAlertBus.js`: ပြပြီးသား key (`<id>:<assigned_at>`) ကို **localStorage** (`umtk:chat:popupSeen`) တွင် မှတ်၍
`claimKey()` ဖြင့် tab တစ်ခုသာ ရယူသည် · **BroadcastChannel** (`umtk-chat-alerts`) ဖြင့် `{type:'shown', key, id}` ကို ကျန် tab များ ချက်ချင်း
မှတ်ပြီး တူညီ popup ကို ပိတ်သည် · chime ကို ၂.၅ စက္ကန့် window (`claimChime`) · presence heartbeat ကို ၂၀ စက္ကန့် window (`claimPresence`)
— tab အားလုံး တစ်ပြိုင်နက် မပို့/မမြည်။ poll ကို jitter (၀–၁.၂ စက္ကန့်) ထည့်၍ claim race ကို လျှော့ထားသည်; tab အသစ် ဖွင့်လျှင်လည်း
localStorage မှ ပြပြီးသား key ကို သိသဖြင့် ထပ် မ တက်။ localStorage မ ရ (private/quota) လျှင် memory fallback (tab တစ်ခုအတွင်း)။

**QGIS export ဖိုဒါ — ရွေးနိုင် + popup ပိတ် (2026-11-16)** — `QgisFolderModal` တွင် ဆွဲထည့်ခြင်း/zip သာ ရှိသဖြင့်
ဖိုဒါ ရွေးလို့ မ ရ ဖြစ်ခဲ့သည်။ ယခု hidden `<input type="file" webkitdirectory>` + “📂 ဖိုဒါ ရွေးချယ်ရန်” ခလုတ် ထည့်သည် —
panel က `handleFolderFiles()` ဖြင့် `webkitRelativePath` ပါ ဖိုင်များကို `filterParts()` စစ်ပြီး တိုက်ရိုက် တင်သည်။
ဖိုဒါ ရွေးချယ်ခြင်း · ဆွဲထည့်ခြင်း အောင်မြင်လျှင် popup အလိုအလျောက် ပိတ်သည် (အရင် — မ ပိတ်ဘဲ ကျန်ခဲ့).
`showDirectoryPicker()` ကို မ သုံးပါ (browser ၏ “Upload N files to this site?” prompt ကို ဖိုဒါ ရွေးလျှင် တစ်ကြိမ် ခွင့်ပြုရမည်).

**မေးမြန်းချက် (Inquiry) — အီးမေးလ် မဖြစ်မနေ (2026-11-16)** — ဖောက်သည် စာ ပြန်ရန် အဓိက လမ်းကြောင်းသည် email ဖြစ်ပြီး
SMS ပြန် မ ရသေးသဖြင့် `shared/schemas.js` ၏ `inquirySchema` တွင် **`email` ကို required** ပြောင်းသည် (old rule
“ဖုန်း သို့မဟုတ် အီးမေးလ် အနည်းဆုံး တစ်ခု” ကို ဖြုတ်). ထို schema ကို server (`POST /api/public/inquiries`) နှင့်
client ဖောင်များ အတူ သုံးသဖြင့် တစ်နေရာတည်း စစ်သည် — မရှိလျှင် 400 `အီးမေးလ် ထည့်ရပါမည်`, ပုံစံ မမှန်လျှင်
`အီးမေးလ် ပုံစံ မမှန်ပါ`. ဖောင် UI: `/about#contact` (InquiryForm) · အိမ်ခြံမြေ အသေးစိတ် မေးမြန်းချက် · ချေးငွေ တွက်စက် CTA ·
AI chat ဆက်သွယ်ရန် ဖောင် — ၄ ခုလုံးတွင် email ကွက် ထည့်/မဖြစ်မနေ စစ်သည် (native `required` မ သုံးဘဲ zod/toast ဖြင့်
မြန်မာ စာ တူညီစွာ ပြရန်).

**Live chat popup — test (2026-11-16)** — `client/src/components/ChatAlerts.test.jsx` (vitest · jsdom · ၁၁ ခု) က popup logic ကို
ချုပ်ထားသည်: ရင်းမြစ် `/api/live-chat/alerts` သာ · dedupe key `<id>:<assigned_at>` (open = `<id>:open`) · assignment အသစ်တွင် ပြန် တက် ·
popup တက်သည့် tick တွင် chime တစ်ချက် (unread တိုးလျှင် ထပ် မ မြည်) · တစ် tick ခန်း ၂ ခု = popup တစ်ခု · ကျန် tab က ပြပြီး key → မ တက် ·
BroadcastChannel အကြောင်းကြား/ပိတ် · accept/release · `chat.manage` မ ရှိလျှင် poll မ လုပ်။ `chatAlertBus.js` ၏ memory/localStorage ကို တကယ်
သုံးသဖြင့် dedupe ကို mock မ လုပ်ထားပါ — key ပုံစံ ပြောင်းလျှင် test ၆ ခု ချက်ချင်း ကျသည် (mutation ဖြင့် စစ်ပြီး)။

**Live chat popup — ကာလာ (2026-11-16)** — popup ကို `#fff` နောက်ခံ hard-code ထားသဖြင့် **dark mode** တွင် စာ အရောင်
(`var(--text)` = အဖြူနီး) နှင့် နောက်ခံ အဖြူ ထပ်၍ စာ မ မြင်ရ ဖြစ်ခဲ့သည်။ ယခု `background: var(--surface)` · `color: var(--text)` ·
`border: var(--border)` · `box-shadow: var(--shadow)` ဖြင့် theme ၂ မျိုးလုံး တွင် ဖတ်နိုင်သည်; `lineHeight: 1.55` ဖြင့် မြန်မာ စာ
အပေါ်/အောက် သင်္ကေတ မ ညပ်ရ။

**Live chat timeout sweep (2026-11-16)** — `sweepStaleAssignments()` ကို `GET /threads` နှင့် `GET /unread-count` (sidebar poll ၃၀ စက္ကန့်) ၂ ခုလုံးတွင် ခေါ်သည်;
`assigned_at` + `ACCEPT_TIMEOUT_SECONDS` (၉၀) ကျော်၍ `assigned_ack_at` မ ရှိသေးလျှင် ပြန်လွှတ် → အွန်လိုင်း နောက်တစ်ဦး ခွဲ (timeline `timeout`).

**Live chat alerts (2026-11-16)** — `/api/live-chat/threads` သည် query filter နှင့် ကင်းလွတ်သော `alerts` ကို ပြန်သည်:
`mine` = ကျွန်ုပ်ထံ ခွဲပေးခံရပြီး ack မ ရှိ (မ ဖွင့်ရသေး) · `open` = မ ခွဲရသေး · မ ဖတ်ရသေး။
Client popup သည် `alerts` ကို သာ မှီခို၍ ခန်း id တစ်ခုလျှင် session တစ်ကြိမ် သာ တက် (`popupSeenRef`); unread chime က popup တက်သည့် tick တွင် ထပ် မ မြည်။

**Live chat closed guard (2026-11-16)** — `POST /threads/:id/assign` (accept/takeover) သည် `status = 'open'` ဖြစ်မှသာ ရသည်;
ပိတ်ထားလျှင် **409 `THREAD_CLOSED`** (တာဝန်ရသူ/timeline မ ပြောင်း)။ Release (`assign:false`) ကို မ တားပါ။
Client — ပိတ်ထားသော ခန်းတွင် လက်ခံ ခလုတ် မ ပြ, popup မ တက်။

**Live chat hand-off report (2026-11-16)** — `/api/live-chat/analytics` ၏ `handoffs` = { total, by_reason{busy,shift_end,not_my_area,timeout}, by_staff[] };
source = `chat_thread_events` action `reject` (reason ပါ) နှင့် `timeout` (auto-release · reason ဗလာ)။
UI — ChatInbox 📊 panel ၏ ဒုတိယ ဇယား (ဝန်ထမ်း × အကြောင်းရင်း + စုစုပေါင်း တန်း)။

**Live chat noti popup (2026-11-16)** — popup mode ၂ မျိုး: `mine` (ကျွန်ုပ်ထံ ခွဲပေးခံရသူ · ၉၀ စက္ကန့် countdown · auto-release)
နှင့် `open` (မ ခွဲရသေး · အွန်လိုင်း ဝန်ထမ်း အားလုံး မြင် · “လက်ခံမည်” ဖြင့် atomic accept)။
ခလုတ် — လက်ခံမည် / မအားပါ လွှဲမည် / ပိတ်မည်။ Popup သည် အခြား ခန်း ဖွင့်ထားလျှင်လည်း တက်သည်။

**Live chat assign (2026-11-16, refactor)** — accept/takeover သည် `POST /threads/:id/assign` တစ်ခုတည်း;
server က `WITH before … UPDATE … WHERE ($3::boolean OR assigned_to IS NULL OR assigned_to = $1) … RETURNING` ဖြင့် atomic ဖြစ်သည်
(`$3` = takeover)။ ငြင်းရသည့် အကြောင်းရင်း ခွင့်ပြုစာရင်း = `REJECT_REASONS` Set (busy · shift_end · not_my_area) —
မပါလျှင် `release` အဖြစ် reason ဗလာဖြင့် မှတ်သည်။ Client — `claimThread(takeover)` · `rejectThread(reason, threadId?)`။

**Live chat analysis (2026-11-16)** — `GET /api/live-chat/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD` (perm `chat.manage`) က ကာလ အတွင်း
ခန်း/ဖြေပြီး/မ ဖြေရသေး/ပျမ်းမျှ ပထမ ဖြေချိန် နှင့် ဝန်ထမ်း တစ်ဦးစီ၏ ဖြေစာ · ခန်း · ပထမ ဖြေချိန် · လက်ခံ · လွှဲ · အချိန်ကုန် ကို ပြန်သည်။
ဖြေသူ = `chat_messages.sender_user_id` (အဟောင်း စာများတွင် null ဖြစ်နိုင် → မည်သူမျှ မ ချီးမြှင့်); events = `chat_thread_events`။
UI — ChatInbox header ၏ 📊 ခလုတ် (ကာလ မူလ = နောက်ဆုံး ရက် ၃၀)။

**Live chat timeout (2026-11-16)** — `sweepStaleAssignments()` က `/threads` poll တိုင်း `assigned_at` + `ACCEPT_TIMEOUT_SECONDS` (၉၀) ကို စစ်၍ `assigned_ack_at` မ ရှိသေးသော ခန်းကို ပြန်လွှတ်ပြီး အွန်လိုင်း နောက်တစ်ဦးကို ခွဲသည်
(timeline `timeout` · activity `chat_assign_timeout` · `seconds` ၉၀)။ ခန်း ဖွင့်ကြည့်/လက်ခံလျှင် `assigned_ack_at = now()` ဖြစ်၍ timeout မ သက်ရောက်။
Column — migration `042_chat_assign_timeout` (`assigned_ack_at`).

**Live chat noti (2026-11-16)** — `/api/live-chat/threads` သည် `staff_online` (presence ၉၀ စက္ကန့်) နှင့် `waiting` (မ ခွဲရသေး · မ ဖတ်ရသေး) ပြန်သည်။
ChatInbox က ကျွန်ုပ်ထံ ခွဲပေးခံရသော ခန်းအတွက် popup + အသံ ပြ (“ဖွင့်မည်” / “မအားပါ — လွှဲမည်” → reason `busy`);
အွန်လိုင်း ဝန်ထမ်း မ ရှိဘဲ `waiting > 0` ဖြစ်လျှင် 🟡 banner ဖြင့် သတိပေးသည်။ Polling — ၅ စက္ကန့် (tab မြင်နေချိန်) / ၁၅ စက္ကန့် (နောက်ခံ)။

**Live chat တာဝန်ခံမှု (2026-11-16)** — `POST /api/live-chat/threads/:id/assign`: `{assign:true}` = **atomic accept** (ဗလာ/မိမိ ဖြစ်မှသာ;
မရလျှင် 409 `ASSIGNED_TO_OTHER` + `assignee_name`), `{assign:true, takeover:true}` = သိကျွမ်းစွာ ခေါ်ယူ,
`{assign:false, reason}` = လွှဲ/ငြင်း (`busy` · `shift_end` · `not_my_area`)။
ဖြစ်ရပ်များကို **`chat_thread_events`** တွင် မှတ်ပြီး `GET /threads/:id/messages` ၏ `events` ဖြင့် ChatInbox timeline တွင် ပြသည်။

**Wanted စာရင်း PDF (2026-11-13)** — `GET /api/admin/wanted/pdf` — Excel နှင့် တူညီသော filter (`status` · `q`), default **A4 landscape**,
`?format=Legal` / `?landscape=0` ဖြင့် ချိန်နိုင်။ စာမျက်နှာ၏ **PDF** ခလုတ်က လက်ရှိ filter အတိုင်း ခေါ်သည်။

**Wanted စာရင်း Excel export (2026-11-13)** — `GET /api/admin/wanted/export` သည် **filter နှင့် ကိုက်ညီသူ အားလုံး** (စာမျက်နှာ ကန့်သတ်ချက် မ ပါ · အများဆုံး ၂၀,၀၀၀ တန်း) ကို
xlsx အဖြစ် ထုတ်သည် — query: `status` · `q` (နာမည်/ဖုန်း/email)။ စာမျက်နှာ၏ **Excel** ခလုတ်က လက်ရှိ filter အတိုင်း ခေါ်သည်။
⚠️ route အစီအစဉ် — `/wanted/export` ကို `/wanted/:id` အပေါ်တွင် ထားရမည်။

**schema ↔ migration column guard (2026-11-13)** — `server/test/schema-sync.test.js` သည် `src/schema.sql` ရှိ column **အားလုံး**
(CREATE TABLE body + `ALTER TABLE … ADD COLUMN`) ကို `src/migrations/*/up.sql` chain နှင့် ဇယားအလိုက် တိုက်စစ်သည်။
column အသစ် ထည့်တိုင်း **migration ဖိုင်လည်း ထည့်ရမည်** — schema.sql တစ်ခုတည်း ပြင်လျှင် test ကျမည် (`cd server && npm run test:guards`)။

**OTP code reset မှတ်တမ်း (2026-11-13)** — ကြိုးစားမှု ရေတွက်ခြင်းသည် DB ထဲတွင် **atomic** (`UPDATE … RETURNING` — parallel မှားချက် အားလုံး ရေတွက်ခံရ၊
`AND otp_code = $2` ဖြင့် ပြိုင်တိုက် resend ကုဒ်အသစ်ကို မ ဖျက်)။ ကုဒ် မရှိ/သက်တမ်းကုန်လျှင် ကြိုးစားမှု မ ရေတွက် — “ပြန်ပို့” ရုံသာ လိုသည်။
code တစ်ခုကို ၃ ကြိမ် မှား၍ ပျက်သွားတိုင်း `security event: otp_code_reset`
(IP/UA · username · method · attempts) နှင့် `activity log: login_otp_code_reset` ကို `activity_logs` သို့ ရေးသည်။
Admin က **Security** (`/app/security`) တွင် အဖြစ်အပျက် အမည် “OTP ကုဒ် ပျက် (၃ ကြိမ် မှား)” ဖြင့်၊ **History** တွင်
ထို သုံးစွဲသူ၏ လုပ်ဆောင်ချက် အဖြစ် တွေ့နိုင်သည် — ဖောက်သည် “ကုဒ် မရတော့ဘူး” ဟု ဆိုလျှင် ဤ နေရာများမှ စစ်ပါ။

**OTP ကျန် ကြိုးစားခွင့် UI (2026-11-13)** — server က code ထုတ်တိုင်း `otp_attempts_left`/`otp_max_attempts` (၃/၃)
ပြန်ပေးသည်။ Login က code ကွက် အောက်တွင် `🔑 ကျန် ကြိုးစားခွင့်: n/3` ပြ · မှား ၁ ကြိမ် ကျန်လျှင် အနီ · ၀ ဖြစ်လျှင်
“ကုဒ် ပျက်သွားပြီ — ကုဒ် အသစ် တောင်းပါ” + အတည်ပြု ခလုတ် ပိတ် (ကုဒ် ပြန်ပို့လျှင် ၃/၃ ပြန်ပြည့်)။ Authenticator (TOTP)
တွင် per-code limit မ ရှိသဖြင့် ဤ စာသား မ ပြပါ။

**Dark/Light ခလုတ် contrast တိုင်းတာ (2026-11-13)** — မြေပုံ popup · admin modal · form · ဇယား ခလုတ်များကို
`getComputedStyle` ဖြင့် တကယ် တိုင်း၍ WCAG AA (စာသား 4.5:1 · ကြီး 3:1) စစ်သည်။ ⚠️ တိုင်းတာရာတွင် transition ကို
ပိတ်ရမည် — မြင်ကွင်း မလှုပ်ရှားသည့် tab တွင် transition သည် ရပ်နေသဖြင့် တန်ဖိုး အဟောင်း ဖတ်မိတတ်သည်။
ပြင်ခဲ့သည့် ၂ ခု — popup ✕ (3.89 → 5.25) · attribution လင့် (4.49 → 6.26)။

**Layer အမည် ပြောင်းခြင်း (2026-11-13)** — QGIS မှ ပါလာသည့် layer အမည် (`DagonSeikkan_2` ကဲ့သို့) ကို
Admin → QGIS သွင်းရန် → “တင်ထားသည့် QGIS layer များ” ဇယားတွင် **ချိန်ညှိရန်** နှိပ်၍ ဖောင် ထိပ်ရှိ
**Layer အမည်** ကွက်တွင် ပြောင်းနိုင်သည် (`PATCH /api/plots/:id/style` ၏ `label`)။ အမည် သာ ပြောင်း —
`set_id` · geojson · အကွက် ဒေတာ လုံးဝ မ ထိ။ ၈၀ စာလုံး အထိ · ဗလာ မ ရ (400)။ ပြောင်းပြီးလျှင် မြေပုံ legend ·
layer စာရင်း · ရှာဖွေမှု အားလုံးတွင် အမည် အသစ် ပေါ်သည် (မြေပုံ ဖွင့်ထားသူများ ၁ မိနစ်အတွင်း အလိုအလျောက်)

**Import မှတ်တမ်း တစ်ခုချင်း ဖျက်ခြင်း (2026-11-12)** — admin ၏ “Import မှတ်တမ်း” ဇယားတွင် မှတ်တမ်း တစ်ခုချင်း
“🗑 ဖျက်” နိုင်သည် (`DELETE /api/plots/import-log/:id`)။ ဖျက်လျှင် ထို snapshot ၏ backup rows ပါ ပျက်သွားသဖြင့်
ထို အချိန်သို့ rollback လုပ်၍ မရတော့ပါ — မြေပုံပေါ်ရှိ layer (`plot_layers`) ကို မူ မ ထိပါ။

**မှတ်တိုင် အနီး အိမ်ခြံမြေ (2026-11-12)** — မြေပုံတွင် ထိုးထားသည့် မှတ်တိုင် (📍) popup က “အနီးအနား ရှာမည်”
ဖြင့် ထို နေရာ **၃ km** အတွင်း ရှိ အိမ်ခြံမြေ (ကိုဩဒိနိတ် ပါသူများ) ကို အနီးဆုံး အစဉ်အတိုင်း ပြသည်။
တွက်ချက်မှုသည် client-side (`lib/nearby.js` · Haversine) ဖြစ်သဖြင့် server/API မ လို — မြေပုံပေါ် တင်ပြီးသား
စာရင်းကိုသာ သုံးသည် (ကိုဩဒိနိတ် မ ပါသည့် ကြော်ငြာများ မ ပါဝင်ပါ)။

**မှတ်တိုင် အနီး အိမ်ခြံမြေ (2026-11-12)** — မြေပုံတွင် ထိုးထားသည့် မှတ်တိုင် (📍) popup က “အနီးအနား ရှာမည်”
ဖြင့် ထို နေရာ **၃ km** အတွင်း ရှိ အိမ်ခြံမြေ (ကိုဩဒိနိတ် ပါသူများ) ကို အနီးဆုံး အစဉ်အတိုင်း (အများဆုံး ၈ ခု) ပြသည်။
တွက်ချက်မှုသည် client-side (`client/src/lib/nearby.js` · Haversine) ဖြစ်သဖြင့် server/API မ လိုပါ။

**📊 Index trend စာမျက်နှာ — admin panel (2026-11-12)** — `စနစ် ▸ Index အသုံးပြုမှု` (`/app/index-usage`, perm `settings.manage`).
ဆာဗာပေါ်တွင် `db:index-watch` မ ပြေးဘဲ လက်ရှိ `pg_stat_user_indexes` ကို **တိုက်ရိုက်** ဖတ်၍ cron က သိမ်းထားသည့်
snapshot နှင့် နှိုင်းယှဉ်ပြသည် — scan တိုးမှု အများဆုံး index များ · **row တိုးလာသော်လည်း scan 0** (သတိပေး) ·
[dup] · `row ≥ 1000 တွင် မ သုံးရသေး` · ဇယား အလိုက် index အားလုံး၏ scan/row/အရွယ်။ API — `GET /api/admin/index-usage?minGrowth=100`
(ဖတ်ရုံ · `no-store`)။ history ဖိုင်ကို app (re-app user) က ဖတ်နိုင်ရန် `/var/lib/umtk/index-usage-history.jsonl`
(root:re-app 664 · dir 775) တွင် သိမ်းသည် — `deploy/install-index-cron.sh` က လွှဲပေးသည်။

**📊 index အပတ်စဉ် စစ်ဆေးမှု (cron · 2026-11-12)** — ဆာဗာပေါ်တွင် `/etc/cron.d/realestate-index-usage` က
တနင်္လာ **03:20** တွင် `index-usage.mjs --save --alert` (= `npm run db:index-watch -- --alert`) ကို root အဖြစ် ပြေးသည်။
ရလဒ် — `/var/log/realestate-index-usage.log` · snapshot မှတ်တမ်း — `/root/.local/state/umtk/index-usage-history.jsonl`
(4 ခု သိမ်းထား) · သတိပေးချက် မှတ်တမ်း — `/root/.local/state/umtk/index-usage-alerts.log`။
စစ်ဆေးမှု တိုင်း `[ALERT] at=… dup=… growing-unused=… keys=…` လိုင်း ရေးသဖြင့် **row တိုးလာသော်လည်း scan 0** ဖြစ်နေသည့် index များကို
`grep '[ALERT]' /var/log/realestate-index-usage.log` ဖြင့် ရှာနိုင်သည် (`keys=` တွင် `idx(row +N)` ပါ)။
တပ်ဆင်ရန်/ပြန်တပ်ရန် — `bash deploy/install-index-cron.sh` (idempotent)။

**QGIS import — export နှစ်ခု အရောင် နှိုင်းယှဉ်ချက် (2026-11-12)** — အကြိုပြ (သွင်းမည့် export) နှင့် လက်ရှိ
တင်ထားသည့် export တို့ကို layer id အလိုက် တွဲ၍ အရောင် သတိမှတ်ချက် (အဖြည့် အရောင် · ဖျော့မှု · ပုံစံ · ဘောင် အရောင်/အထူ ·
စာသား အရောင်) ကို နှိုင်းယှဉ်ပြသည် — ``client/src/lib/exportDiff.js`` (pure · `exportDiff.test.js`) နှင့် အကြိုပြ ကဒ် အတွင်း
ဇယား (ပြောင်းလဲ/အသစ်/မပါတော့ + အနှစ်ချုပ်)။ သွင်းမီ “ဘာ ပြောင်းလဲမည်” ကို ကြိုတင် စစ်နိုင်သည်။

**QGIS အကြိုပြ — ရွေးချယ်မှု ပြောင်းတိုင်း ဇယား ပြန်တွက် (2026-11-12)** — အကြိုပြ ဇယား ပေါ်ရှိ “APP/QGIS အရောင်”
နှင့် “zoom” ခလုတ် နှိပ်တိုင်း ဖိုင် ပြန်မတင်ဘဲ session ၏ dry preview ကို ပြန်ခေါ်၍ အရောင်/zoom ကို ချက်ချင်း
ပြန်တွက်ပြသည် (`previewKeyRef` ဖြင့် ထပ်တူ ရွေးချယ်မှုကို ကျော်)။ session သက်တမ်းကုန်လျှင် ဖိုင် ပြန်တင် လမ်းသို့ ကျသည်။

**QGIS ဖိုဒါ ရွေးချယ်မှု popup (2026-11-12)** — Admin ▸ မြေပုံ ▸ QGIS တင်သွင်းရန် တွင်
"📂 ဖိုဒါ ရွေးရန်" နှိပ်လျှင် (မူလက browser ၏ File System Access ခွင့်ပြုချက် dialog ချက်ချင်း ပေါ်သည်)
ယခု **အက်ပ်၏ ကိုယ်ပိုင် popup** (`QgisFolderModal.jsx`) ပွင့်သည် — ဆွဲထည့်ရန် နေရာ (browser ခွင့်ပြုချက်
လုံးဝ မလို) ကို အဓိက ထား၍၊ OS picker/zip လမ်းများကို အရန်အဖြစ် ထားသည်။
**2026-11-12 ပြင်ဆင်ချက်** — popup ထဲက “OS ဖိုဒါ ရွေးချယ်မှု” သည် ယခင် `showDirectoryPicker` (File System
Access API) ကို ခေါ်သဖြင့် ဖိုဒါ ရွေးပြီးသည်နှင့် **“Allow this site to view and copy files?”** ခွင့်ပြုချက် dialog
ပေါ်သည်။ ယခု ထို API ကို လုံးဝ မသုံးတော့ဘဲ hidden `<input webkitdirectory>` ကို ဖွင့်သဖြင့် ထို permission
dialog မ ပေါ်တော့ပါ (ဖိုင် တင်ခြင်း = form upload)။

**မြေပုံ မှတ်တိုင် ထိုးခြင်း (2026-11-11)** — `/properties` မြေပုံတွင် အသုံးပြုသူက ကိုယ်တိုင် pin ထိုးနိုင်သည်။
ဒေတာကို **browser ထဲသာ** (`localStorage` key `umtk:map-pins`, အများဆုံး ၅၀) သိမ်းသည် — ဆာဗာ/အကောင့် မ လို၊
`client/src/lib/mapPins.js` (pure · `mapPins.test.js` ဖြင့် စမ်း) နှင့် `client/src/components/MapPinTool.jsx`
(leaflet layer + popup) တို့ ဖြစ်သည်။ ဖောက်သည်ကို ပြသသည့် စာသား အားလုံး `t()` ဖြင့် ဖြစ်သဖြင့်
`lang-en.js`/`lang-zh.js`/`EN_SITE`/`ZH_SITE` တွင် ဘာသာပြန် ထည့်ထားသည်။

**schema.sql ↔ migration chain (2026-11-11)** — `schema.sql` သို့ index အသစ် ထည့်တိုင်း
`server/src/migrations/NNN_<name>/up.sql` ထဲကိုပါ ထည့်ရမည် (မထည့်လျှင် migration path ဖြင့် တည်ဆောက်သော DB တွင်
index ပျောက်မည်)။ `node --test server/test/schema-sync.test.js` က ဖမ်းပေးသည်။ ဥပမာ — `039_properties_query_indexes`။

**index ဖျက်ခြင်း စည်းမျဉ်း (2026-11-11)** — `pg_stat_user_indexes.idx_scan = 0` ဆိုတာ
"မလို" ဟု တိုက်ရိုက် မ ဆိုနိုင်ပါ (row နည်းလျှင် seq scan က အမြဲ ပိုမြန်)။ ဖျက်ခင် ၂ ချက် စစ်ပါ —
(က) index ကို အခြား index တစ်ခု၏ **ရှေ့ဆုံး ကော်လံများ** က ဖုံးထားသလား (ဥပမာ `(is_active)` ⊂ `(is_active, status, created_at)`)
(ခ) ကုဒ်ထဲ **filter/ORDER BY** တွင် တကယ် သုံးသလား (`grep "ORDER BY p.updated_at"` စသည်)။
ဖျက်ရန် — `DROP INDEX CONCURRENTLY <name>;` ပြီးလျှင် `schema.sql` ထဲက လိုင်းကိုပါ ဖျက်ပါ (မဖျက်လျှင် deploy တွင် ပြန်ပေါ်မည်)။

**2026-11-11 index စစ်ဆေးမှု ရလဒ် (ဇယား ၄ ခု)** — `inquiries` ၆ ခု · `property_media` ၃ ခု · `activity_logs` ၂ ခု ·
`clients` ၂ ခု ကျန်သည်။ ဖျက်ခဲ့သည်က `idx_clients_active` တစ်ခုသာ (boolean · 16 kB)။
`inquiries` index များသည် **မထပ်ပါ** — `routed_to`, `assigned_to`, `status`, `user_id`, `created_at` ဆိုသည့်
ရှေ့ဆုံးကော်လံ မတူညီသောကြောင့် လမ်းကြောင်း တစ်ခုစီအတွက် သီးခြား အသုံးဝင်သည်။

**listing query ကို featured/ကျန် ခွဲထားသည် (2026-11-11)** — `public.js` ၏ `pageRows()`
helper သည် featured (`featured_until > now()`) နှင့် ကျန် အုပ်စုကို query ၂ ခု ပြိုင်ဆွဲပြီး
`[...featured, ...rest].slice(offset, offset+limit)` ဖြင့် ပေါင်းသည် — **ရလဒ် အစဉ် လုံးဝ မ ပြောင်း**။
ထို့ကြောင့် `idx_properties_list` ကို `Incremental Sort · Presorted Key: created_at` ဖြင့်
သုံးနိုင်ပြီး row များလာလျှင် sort မလိုတော့ပါ။ `featured=1` / `exclude_featured=1` တောင်းလျှင်
အုပ်စု တစ်ခုတည်း ဖြစ်သဖြင့် query တစ်ခုတည်း ပြန်သုံးသည်။

**index အသစ် ထည့်နည်း (production)**
```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS <name> ON <table> (<cols>);   -- lock မ ဖြစ်
```
ပြီးလျှင် `server/src/schema.sql` ထဲ အလားတူ လိုင်း ထည့်ပါ (deploy တွင် ပြန်တည်ဆောက်ရန်)။
`pg_stat_statements` မ ရနိုင်သဖြင့် (superuser လို) တိုင်းတာရန် `EXPLAIN (ANALYZE, BUFFERS)` ကို
ဇယား အတုဖြင့် run ပါ — ပြီးလျှင် `DROP SCHEMA bench CASCADE` ဖြင့် ရှင်းပါ။

---

## ၆။ နေ့စဉ် အလုပ်လုပ်ပုံ — Feature တစ်ခု ထည့်သည့် အဆင့်

### ၆.၁ API endpoint အသစ်
1. `server/src/routes/<name>.js` တွင် route ရေးပါ (`requireAuth` + `requirePerm('…')`)
2. `server/src/index.js` တွင် `app.use('/api/<name>', …)` **mount လုပ်ရမည်** — မလုပ်လျှင် `wiring-sync` test က fail ဖြစ်သည်
3. client ဘက်က ခေါ်မည့် path သည် server route နှင့် ကိုက်ရမည် — `api-sync` test က စစ်သည်
4. schema ပြင်လျှင် → `schema.sql` + `migrations/NNN_…/up.sql` နှစ်ခုလုံး (schema-sync guard)
5. permission အသစ် → `shared/permissions-catalog.js` (permissions-sync guard)

### ၆.၂ Page အသစ် (client)
1. `client/src/pages/{public,admin,portal}/X.jsx`
2. `App.jsx` တွင် lazy import + `<Route>` (admin ဖြစ်လျှင် `RequirePerm` ဖြင့် ကာ) — `lib/routeCoverage.test.js` က route/ဖိုင် လွတ်မှုကို စစ်သည်
3. ဘာသာပြန် လိုလျှင် `lang-en.js` (နှင့်/သို့ `lang-zh.js`) ထဲ **တစ်ကြိမ်သာ** ထည့်ပါ (site စာသားဖြစ်လျှင် `LangContext.EN_SITE`/`ZH_SITE` မှာပါ ထည့် — langKeys guard က parity စစ်သည်)
3.၁. **လမ်းညွှန် (Help) အပိုင်း** ထည့်လျှင် နှစ်နေရာ လိုသည် — ① `shared/help-chapters.js` ၏ `CHAPTERS` (**steps/tips/warnings/intro — တစ်ခုတည်း အရင်းအမြစ်**; client HelpPage နှင့် server PDF/api နှစ်ခုလုံး ဤဖိုင်ကို ဖတ်သည်) ② `pages/admin/HelpPage.jsx` ၏ `HELP_SECTIONS` (label/icon/desc/အစီအစဉ် — စာမျက်နှာ ပေါ်ရန်) — **key များ တူရမည်**; `lib/helpCoverage.test.js` က key နှစ်ဖက်လုံး ကိုက်/မကိုက် + key တိုင်း steps ရှိ/မရှိ + admin လမ်းကြောင်း တိုင်း Help အပိုင်း ချိတ်ထား/မထား (`helpKeyForPath`) စစ်သည်

### ၆.၃ ပြီးသည့်အခါ အမြဲ run
```bash
cd client && npm test            # 292
cd ../server && npm run test:guards   # ၃ ဖိုင် — အမြန် (DB မလို)
cd ../server && npm test         # 938 — worker တိုင်း သီးသန့် realestate_test_<pid> DB (production မထိ · ~၅ မိနစ်)
cd ../client && npm run build    # build ကျိုးမကျိုး
```

### ၆.၄ Commit & push
```bash
git checkout master                # branch တစ်ခုတည်း
git add <ဖိုင်များ>                 # git add -A မလုပ်ပါနှင့်
git commit -m "…"
git push origin master
```
> Commit/PR ကို ပိုင်ရှင် တောင်းဆိုမှသာ လုပ်ပါ။ `deploy/update.sh` က `refs/heads/master` ကို ရှာသည် — branch အသစ် မဖွင့်ပါနှင့်။

---

## ၇။ Test & Quality Gate

| Layer | Command | အတိုးအရှယ် | အကာအကွယ် |
|---|---|---|---|
| Server (အားလုံး) | `cd server && npm test` | **938 tests · ~၅ မိနစ်** (worker ၃ ခု တစ်ပြိုင်နက် `--test-concurrency=3` · postgres လိုသည် — ၂၀၂၆-၁၀-၁၉ တိုင်း) | DB · API · guard အားလုံး — Auth · Permission · CRUD · Upload magic-byte · CSRF · Excel · Backup · Views · Knowledge · env-override · broadcast |
| Client unit/UI | `cd client && npm test` | **903 tests / 94 ဖိုင်** (၂၀၂၆-၁၀-၀၈ တိုင်း) | component + CSS placement + parity + guard (`constantsSync` — client↔server ကိန်း · `deployFreshness` — build output ထဲ fix ရောက်မှု · `swAssets` — SW bucket) |
| CSS/UI regression (၃ မျိုး တစ်နေရာတည်း) | `cd client && npm run test:ui` | **121 tests / 11 ဖိုင် · ~၁၁ စက္ကန့်** | ① မြေပုံ zoom (အကွက် ချဲ့လာစဉ် မပျောက်ရ · ထောင့် ခလုတ် မထပ်ရ · zoom ဂဏန်း မပြန်) ② icon အရွယ် (`--ic-*` token ↔ JS parity · PNG မူရင်းထက် မကြီးရ) ③ စာသား အကွက်ကျော် (flex ထဲ `min-width: 0` + `overflow-wrap`) — စုစည်းထားသည့် `src/lib/uiRegression.test.js` + အသေးစိတ် guard ၁၀ ဖိုင် (`lib/cssAudit.js` shared parser · `lib/iconCssAudit.js` shared စည်းမျဉ်း) |
| Server guards (အမြန်) | `cd server && npm run test:guards` | 411 tests · ~၂.၄ မိနစ် (worker ၃ ခု တစ်ပြိုင်နက် — DB လိုသော guard များလည်း worker တိုင်း ကိုယ်ပိုင် DB သုံး) | `wiring-sync` (dead module/mount) · `api-sync` (404 drift) · `logo-resolve` · `import-money` · `property-price-repair` · `static-cache-policy` (immutable/no-cache/SW) · `area` (ဧရိယာ formula) · `qgis-plots` (QGIS → polygon) · `qgis-export` (qgis2web parser — OL + Leaflet) · `csp-geocoder` (CSP ↔ ရှာဖွေရေး **fetch** host — `<a href>` navigation မပါ; `connect-src` က navigation ကို မထိန်းချုပ်) |
| Help coverage | `cd client && npx vitest run src/lib/helpCoverage.test.js` | 9 tests | admin လမ်းကြောင်း တိုင်း Help အပိုင်း ရှိရမည် · client `HELP_SECTIONS` ↔ `shared/help-chapters.js` key တူရမည် · key တိုင်း steps ရှိရမည် |
| Browser a11y | `cd server && npm run test:a11y` | Playwright | public page accessibility |
| Lighthouse | `npm run lh:mobile` / `lh:desktop` / `lh:ci` | — | perf/SEO — `lh:ci` သည် **public + admin (`/app/**`) · desktop + mobile** ကို စစ်သည် |
| Lighthouse budget | `cd server && npx node --test test/lh-budget.test.js` | 11 tests | အုပ်စု (public/admin) အလိုက် threshold + audit plan — `server/src/lib/lhBudget.js` |
| CI | `.github/workflows/ci.yml` | job ၄ | client tests + build · server guards · npm audit (+allowlist) · audit PDF freshness |
| Lighthouse CI | `.github/workflows/lighthouse.yml` | — | **အနိမ့်ဆုံး ရမှတ် အောက်ရောက်လျှင် job ကျ** — public (perf 0.90) · admin `LH_PERF_MIN_ADMIN=0.60` · mobile preset |

**အရေးကြီး** — Server test များသည် **worker (test ဖိုင်) တစ်ခုစီ ကိုယ်ပိုင် `realestate_test_<pid>`** DB တွင် run သည် (`test/helpers.js`) — production `realestate` ကို **ဘယ်တော့မှ မထိ**။ `node --test` သည် ဖိုင် တစ်ဖိုင်လျှင် process တစ်ခု ဖွင့်သဖြင့် pid ဖြင့် ခွဲထားခြင်း ဖြစ်သည် — ထို့ကြောင့် ဖိုင် ၃ ဖိုင် တစ်ပြိုင်နက် run နိုင်၍ `npm test` သည် ၁၄ မိနစ်မှ **~၅ မိနစ်** သို့ ကျသည် (938 test · 0 fail)။ ကွက်ကျန်ခဲ့သော DB များကို run မစမီ `test/sweep-test-dbs.mjs` က ရှင်းသည် (worker တိုင်း မရှင်းပါ — တစ်ပြိုင်နက် run နေသည့် အခြား worker ကို မထိရ)။

**CI တွင် မပါသေး** — `api.test.js` အပြည့် (Postgres service မရှိလို့ `test:guards` သာ run) နှင့် a11y/lighthouse — ဒါကို ထည့်ချင်လျှင် job အသစ် + `services: postgres` လိုသည်။

---

## ၈။ Deploy (Step by Step)

### ၈.၁ VPS အသစ် (တစ်ကြိမ်သာ)
```bash
sudo bash deploy/setup.sh --domain yourdomain.com --with-ssl
```
> ⚠️ လက်ရှိ `deploy/setup.sh` ၏ clone URL (`heinzawkounibiz-bit/realestatenewapp`) သည် မရောက်နိုင်ပါ — `heinzawkoservice/umtknewapp` သို့ ပြင်ရန် လိုသည် (အဆင့် ၁၂ က "သိရှိထားသည့် အားနည်းချက်" ကို ကြည့်)

### ၈.၂ Update (ကိုယ်ပိုင် script — z.com)
```bash
python deploy/deploy-zcom.py      # commit → bundle → server သို့ တင် → migrate → restart
python deploy/update-zcom.py      # server ပေါ်တွင် update
bash deploy/update.sh app-update.bundle   # manual bundle ဖြင့်
```

### ၈.၃ Production `.env` (မဖြစ်မနေ)
| key | တန်ဖိုး |
|---|---|
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `true` (nginx နောက်ကွယ် — rate limit IP မှန်ရန်) |
| `SITE_URL` / `SITE_URLS` | `https://yourdomain.com` (+ `www`) — CORS whitelist |
| `DB_SSL` | cloud DB ဖြစ်လျှင် `true` |
| `MAX_UPLOAD_MB` | `200` (global ceiling) |
| `MAX_DOC_MB` | **`200`** — ⚠️ သင့် `.env` တွင် `50` ကျန်ခဲ့လျှင် PDF ကြီးများ **"ကန့်သတ်ချက် (50MB) ကျော်လွန်နေပါသည်"** ဆိုတဲ့ error ဆက်တက်နေမည် (ကုဒ် အသစ် ဖြစ်နေလည် — env က လွှမ်းသည်) |
| `MAX_PHOTO_MB` / `MAX_VIDEO_MB` | optional (`15` / `200`) — မထားလျှင် ကုဒ် default |

### ၈.၄ Deploy ပြီးတိုင်း စစ်ရန်
```bash
curl -s https://yourdomain.com/api/health
cd /opt/realestate/server && npm run migrate:status    # pending မကျန်ရ
pm2 status                                             # restart ဖြစ်ပြီးလား
# 📦 upload limit တကယ် အတည်ဖြစ်နေလား (ကုဒ် default: photo 15MB · video 200MB · document 200MB)
grep -E "^MAX_(UPLOAD|PHOTO|VIDEO|DOC)_MB=" server/.env   # MAX_DOC_MB=50 ကျန်နေလျှင် ဖျက်/ပြင်ပါ
nginx -T 2>/dev/null | grep client_max_body_size            # 200M မဟုတ်လျှင် nginx reload ထပ်လုပ်ပါ
cd server && node -e "import('./src/middleware/upload.js').then(m=>console.log(Object.fromEntries(Object.entries(m.UPLOAD_CAPS).map(([k,v])=>[k,v/1048576+'MB']))))"
```
- Browser တွင် **hard reload** (sw.js v5 က navigation ကို cache မလုပ်တော့သော်လည်း page အဟောင်း ကျန်နိုင်သည်)
- Deploy runbook: `docs/deploy-zcom.md` · `docs/Deploy-Runbook.md` · `DEPLOYMENT.md`

### ၈.၅ `.bat` run ပေမယ့် Site မပြောင်း — ဘယ်အဆင့်မှာ ရပ်လဲ ရှာနည်း

`deploy/update-zcom.bat` က `deploy/update-zcom.py` ကို ခေါ်ရုံသာ။ python က အဆင့် ၇ ဆင့်ဖြင့် run သည် — **ပထမ ကျသည့် အဆင့်တွင် ရပ်ပြီး
server ကို လုံးဝ မထိ** (fail-closed)။ ဒါကြောင့် "bat run လိုက်တယ်၊ site မပြောင်း" ဆိုလျှင် အောက်က အစဉ်အတိုင်း စစ်ပါ။

| အဆင့် | ဘာလုပ်သလဲ | ရပ်လျှင် လက္ခဏာ | ကိုယ်တိုင် စစ်နည်း |
|---|---|---|---|
| `[1/7]` | uncommitted changes စစ် (`.bat` က `--commit` ပေးထား) | `[STOP] Uncommitted changes exist` | `git status --porcelain` |
| `[2/7]` | client tests (`npm test` — ≈၃ မိနစ်) | `[STOP] Client tests failed` | `cd client && npm test` |
| `[3/7]`–`[4/7]` | HEAD မှတ် + `app-update.bundle` ဆောက် | repo root တွင် `app-update.bundle` အသစ် မပေါ် | `git bundle list-heads app-update.bundle` (HEAD နှင့် ကိုက်ရမည်) |
| `[5/7]` | SFTP upload (bundle + server scripts) | `[FAIL] upload failed` (password/network) | root password မှန်/မမှန် · internet |
| `[6/7]` | server တွင် `bash /root/update.sh` | update log တွင် `❌` တစ်ကြောင်း | အောက်က ဇယား |
| `[7/7]` | server HEAD = local HEAD + `/api/health` | `Deployed commit does NOT match local` | `ssh root@<IP> 'git -C /opt/realestate log -1 --oneline'` |

**`[FAIL] SSH authentication failed … check the root password` ဆိုလျှင် password ကို အပြစ်မတင်ပါနှင့် (၂၀၂၆-၁၁-၀၉ မှစ)** — server က root အတွက် password login ကို **ပိတ်ထားခဲ့သည်** (`sshd` → `PermitRootLogin prohibit-password`; `ssh -v` တွင် `allowed types: ['publickey']` ပြခဲ့သည်) — **၂၀၂၆-၁၁-၀၉ မှစ၍ ပြန်ဖွင့်ပြီး** (`/etc/ssh/sshd_config.d/00-umtk-root-password.conf` ⇒ `sshd -T` တွင် `permitrootlogin yes`; key login လည်း ဆက်ရ)။ ထို့ကြောင့် password မှန်လျှင်လဲ paramiko က “Authentication failed” ပြန်သည်။ ယခု script က **SSH key/agent ကို အရင်စမ်း**ပြီး မ ရမှ password ကို သုံးသည် — `.bat` ၏ password prompt တွင် **Enter နှိပ်လိုက်ရုံ**ဖြင့် key ဖြင့် deploy လုပ်သည် (`--key-auth`)။
* **port 22 တစ်ခုလုံး timeout ဖြစ်နေလျှင် (443/80 က ပွင့်နေ)** — network မဟုတ်၊ server firewall (fail2ban) က သင့် IP ကို ပိတ်ထားတာ ဖြစ်သည် (password မှားကြိမ်ဖန်များလျှင် ဖြစ်တတ်သည် · default ban ၁၀ မိနစ်–၁ နာရီ)။ provider console (VNC) မှ `fail2ban-client status sshd` → `fail2ban-client set sshd unbanip <your-ip>` ဖြင့် ပြန်ဖွင့်ပါ။

**`update.sh` ကိုယ်တိုင်၏ အဆင့် ၇ ဆင့်** — ① pre-deploy backup (DB dump မရလျှင် **ရပ်** — fail-closed) ② git fetch/reset (HEAD = bundle commit မဟုတ်လျှင် ရပ်)
③ `npm install` (root · server · client) ④ `npm run setup` (ဇယား မရှိသေးလျှင် အခြေခံ schema) ⑤ `npm run build` (client)
⑥ **`npm run migrate`** (2026-11-13 မှ — pending migration အားလုံး · ကျလျှင် restart မ လုပ်) ⑦ restart (`systemctl restart re-app`၊ unit မရှိလျှင် pm2) + health စစ်။

> ⚠️ `npm run setup` သည် schema.sql ကို **DB ဗလာချိန်**သာ အသုံးချသည် — လက်ရှိ DB သို့ column အသစ်
> (ဥပမာ `users.otp_attempts`) ရောက်ရန် **migration** လိုသည်။ ထို့ကြောင့် ⑥ ကို ထည့်ထားသည် (မဟုတ်လျှင် OTP ပို့ချိန် 500)။

* **Backup ကြောင့် ရပ်** — disk ပြည့်/`pg_dump` ကျ → `❌ restore point မယူနိုင်ပါ`။ ကုဒ် မ ပြောင်းရသေး (ဒါက ကောင်းသည်)။ နေရာ ရှင်းပြီး ပြန် run ·
  ရှားရှားသာ `SKIP_PRE_DEPLOY_BACKUP=1` (rollback လုပ်ရင် DB ပြန်တင် မရနိုင်)
* **schema ကြောင့် ရပ်** — `npm run setup` ကျ → အခြေခံ schema မတင်ရသေး။ `cd /opt/realestate/server && npm run setup` ဖြင့် ပြန် run
* **migration ကြောင့် ရပ်** — `==> 6/7 database migrations` တွင် ကျ → ကုဒ်အသစ် **restart မ လုပ်ရသေး** (site က ကုဒ်ဟောင်းအတိုင်း ဆက် အလုပ်လုပ်)။
  အကြောင်းရင်း: SQL အမှား · DB ချိတ်ဆက်မှု · lock။ စစ်ရန် `cd /opt/realestate/server && npm run migrate:status` · ပြင်ပြီး `deploy/deploy-zcom.bat` ပြန် run
* **build ကြောင့် ရပ်** — `npm run build` ကျ → `tail -30` ထဲက error အမှန်ကို ဖတ် (အဟောင်း client build ဆက်အလုပ်လုပ်နေသဖြင့် site က ဟောင်းပုံစံ ပြနေမည်)

**"site က ဟောင်းကုဒ် လား အသစ်ကုဒ် လား" ကို အပြင်ကနေ ချက်ချင်း စစ်နည်း** — ရှိပြီးသား route နှင့် အသစ် route ကို နှိုင်းယှဉ်ပါ (401 = route ရှိ · 404 = route မရောက်သေး):
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://yourdomain.com/api/properties            # 401 → ကုဒ်ဟောင်း/အသစ် နှစ်ခုလုံး ရှိ
curl -s -o /dev/null -w "%{http_code}\n" https://yourdomain.com/api/live-chat/unread-count # 401 = အသစ် ✔ · 404 = ဟောင်း
```

---

## ၉။ Troubleshooting

| လက္ခဏာ | အကြောင်းရင်း / ဖြေရှင်းချက် |
|---|---|
| API request အားလုံး 500 / proxy မကိုက် | `server/.env` ၏ `PORT` ≠ 3001 (shell တွင် `PORT=0` ကျန်နေတတ်သည် — boot log ၏ `🟡 [env] …` warning ကို ကြည့်ပါ) |
| Port နေရာယူထား | `netstat -ano \| grep :3001` → process ပိတ် သို့မဟုတ် `.env` တွင် PORT ပြောင်း (Vite proxy ကိုပါ ပြောင်းရမည်) |
| `❌ JWT_SECRET …` ဖြင့် server ရပ် | `server/.env` တွင် ၃၂ လုံးအထက် random ထည့်ပါ |
| CORS error | `SITE_URL`/`SITE_URLS` ထဲ ကိုယ့် origin ထည့်ပါ (production တွင် localhost မပါ) |
| ဖိုင် မတင် ဖြစ်ပြီး စာသားသာ ဝင်ခြင်း ("ဖိုင် ၀/၄ တင်သွင်းပြီး") | ① server ၏ document cap — `.env` တွင် `MAX_DOC_MB=50` ကျန်နေလျှင် 100MB+ PDF မရ (§၈.၃ ကြည့်) ② 100MB အထက် စာရွက်သည် **admin/manager/staff သာ** (Portal/Customer 100MB အတွင်း) ③ ကွန်နက်ရှင် နှေးလျှင် — upload timeout သည် ဖိုင် အရွယ်အစား အလိုက် အလိုအလျောက် တိုးသည် (`api.js` — `uploadTimeoutMs`) · progress ရှိနေသရွေ့ မဖြတ် |
| POST အားလုံး 403 | CSRF — `re_csrf` cookie နှင့် `X-CSRF-Token` မကိုက် (client `api.js` က အလိုအလျောက် ထည့်သည်; script ဖြင့် ခေါ်လျှင် Bearer သုံးပါ) |
| Login `များလွန်းသည်` (lock) | rate limit — ၁ မိနစ် → ၅ → ၁၅ → ၁ နာရီ → ၁ ရက် အထိ တိုးသည်; nginx ရှိလျှင် `TRUST_PROXY` စစ်ပါ |
| `npm install` တွင် engines warning | Node ≥ 22.22 သုံးပါ (`.nvmrc`) |
| PDF export မရ / Chrome error | `npx puppeteer browsers install chrome` |
| `:3001` တွင် app အဟောင်း ပေါ် | `client/dist` အဟောင်း — `cd client && npm run build` |
| Deploy ပြီး JS ဟောင်း ပေါ် | sw.js bucket cache — hard reload သို့မဟုတ် DevTools → Application → Clear storage |
| Migration mismatch / schema drift | `npm run migrate:status` → `npm run migrate`; schema-sync test ကို run ကြည့်ပါ |
| Sharp install ကျိုး (Windows) | Node version ကို 22.22+ သို့ တင်ပြီး `npm install` ပြန် run |

---

## ၁၀။ လုံခြုံရေး — ထည့်သွင်းပြီးသား အလွှာများ (ဖျက်လို့ မရ)

- **CSP** (helmet) · `frame-ancestors 'self'` · `Referrer-Policy` (OSM tile လိုအပ်)
- **Upload** — magic-byte စစ် · `.svg`/`.html` inline မဖွင့် (`attachment`) · nosniff · per-kind size cap
- **ဖိုင် အရွယ်အစား မူဝါဒ** — photo 15MB · video 200MB · **စာရွက်စာတမ်း (PDF/DOCX…) 200MB** · ဒါပေမယ့် **100MB အထက် စာရွက် = staff/admin သာ** — Portal (agent) အကောင့် 100MB အတွင်းသာ · 100MB+ ကို admin UI က confirm dialog ဖြင့် အတည်ပြုပြီးမှ တင်သည် (`lib/largeFileConfirm.js` · server — `verifyUploadSize` role စစ်သည်) · env ချိန် — `MAX_PHOTO_MB`/`MAX_VIDEO_MB`/`MAX_DOC_MB`/`MAX_UPLOAD_MB`
- **Auth** — httpOnly cookie (localStorage မသုံး) · CSRF double-submit · rate limit · session idle timeout · 2FA
- **Secrets** — settings ထဲ secret များ AES-256-GCM (`SETTINGS_ENCRYPTION_KEY`) · `.env` gitignore · boot တွင် weak secret ဖြင့် မတက်
- **Audit** — `activity_logs` (ဘယ်သူ ဘာပြင်လဲ) · History page · login fail/brute-force/CSRF reject မှတ်တမ်း
- **🛡️ ဆူပါ အက်ဒမင် (Super Admin · 2026-10-17)** — role အသစ် `superadmin` (`shared/roles.js`) သည် admin ၏ ခွင့်ပြုချက်အားလုံး ရပြီး **Security အပိုင်း သီးသန့်** — Admin → စနစ် စီမံခန့်ခွဲမှု → 🛡️ Security tab (သို့) `/app/security` တွင် **IP Ban** (`ip_bans` ဇယား · CIDR · သက်တမ်း · မိမိ IP ကို မပိတ်နိုင်) နှင့် **Security alert (API/Email)** — alert ဖွင့်/ပိတ် · အပို အီးမေးလ် လိပ်စာများ · window/cooldown/threshold · စမ်းသပ် အီးမေးလ်။ Ban ဖြစ်နေသော IP ကို `ipBanGuard` က `/api/health` နှင့် `/api/security/*` (recovery လမ်း) မှလွဲ၍ အားလုံးတွင် `403 ip_banned` ပြန်သည်။ ပထမဆုံး ဆူပါ အက်ဒမင် ခန့်ရန် — `cd server && npm run superadmin -- grant <username>` (role ပြောင်းလျှင် ၄င်း၏ session အားလုံး ဖြတ်သည်) · API — `/api/security` (`requireAuth` + `requireSuperAdmin`)
- **Backup** — local + cloud (MEGA) · restore (admin only)
- **Dependency** — `npm audit` CI job + `docs/AUDIT-ALLOWLIST.md` (waiver များ ၉၀ ရက်အတွင်း expire)

---

## ၁၁။ Command Cheat Sheet

| လုပ်ရမည့်အရာ | Command |
|---|---|
| API dev | `cd server && npm run dev` |
| Website dev | `cd client && npm run dev` |
| API test | `cd server && npm test` (`test:guards` = အမြန် ၃ ဖိုင်) |
| Client test | `cd client && npm test` (တစ်ဖိုင်: `npx vitest run src/lib/langKeys.test.js`) |
| i18n စစ်ဆေး (UI) | `cd client && npm run i18n:audit` (ဖတ်ရုံ) · `npm run i18n:baseline` (ratchet ချုံ့) |
| i18n စစ်ဆေး (ဒေတာ) | `cd server && npm run i18n:data` (read-only · DB လိုသည်) |
| i18n ဖြည့် (ဒေတာ) | `cd server && npm run i18n:fill` (dry-run) → `-- --apply` (တကယ် ရေး · backup ဖိုင် ရေးသည်) |
| မိတ္တူ (duplicate) ကုဒ် စစ် | `cd client && npm run dup:audit` (drift ရှိလျှင် exit 1 · registry: `client/src/lib/dupRegistry.js`) |
| အလွှာ (layer) ဖြတ် import စစ် | `node scripts/check-import-boundaries.mjs` (lib→UI · component→page · client↔server · shared · စည်းမျဉ်း ၆ ခု · `--list` / `--json` / `--self-test` · CI job `import-boundary-guard` · စာတမ်း: `AGENTS.md` §1④) |
| ဈေးနှုန်း ပြန် တွက် (ဒေတာ) | `cd server && npm run props:repair` (dry-run) → `-- --apply` (backup ဖိုင် သိမ်း) · `-- --restore=data/<file>.json` |
| မြေပုံဧရိယာ ပြန် တွက် | `cd server && npm run polygon:areas` (dry-run) → `-- --apply` |
| QGIS အကွက် → မြေပုံပေါ် | `cd client && npm run plots:import` → `npm run build` (QGIS export အသစ်ဆုံးကို အလိုအလျောက် ရှာ) |
| QGIS အကွက် → DB (property တွဲ) | `cd server && npm run qgis:plots` → `-- match` → `-- apply --apply` |
| AI ဘာသာပြန် | Admin → Website → **ဘာသာပြန်** → ✨ AI ခလုတ် (Gemini key လိုသည် — Admin → ဆက်တင်) |
| Build | `cd client && npm run build` |
| DB setup/seed | `cd server && npm run setup && npm run seed` |
| Migration | `npm run migrate` · `migrate:status` · `migrate:rollback` · `migrate:stamp` |
| OTP toggles | `npm run otp:status` · `otp:on` · `otp:off` |
| PDF/report | `npm run pdf:audit` · `pdf:smoke` · `test:pdf` |
| Perf/a11y | `npm run lh:mobile` · `lh:desktop` · `test:a11y` |
| Deploy | `python deploy/deploy-zcom.py` · `bash deploy/update.sh <bundle>` |

---

## ၁၂။ ဖတ်ရန် အခြား စာတမ်းများ + လက်ရှိ သိရှိထားသည့် အားနည်းချက်

**စာတမ်းများ**

| ဖိုင် | ဘာအတွက် |
|---|---|
| `README.md` | setup အနှစ်ချုပ် · features · env table |
| `DEPLOYMENT.md` · `docs/deploy-zcom.md` · `docs/Deploy-Runbook.md` | deploy အသေးစိတ် |
| `docs/TESTING-GUIDE.md` | test အားလုံး run ပုံ |
| `docs/MAINTENANCE-AUDIT.md` · `docs/UPGRADE-ROADMAP.md` | ထိန်းသိမ်းရေး/တိုးချဲ့ အစီအစဉ် |
| `docs/App-Blueprint.html` | စနစ် အပြည့်အစုံ blueprint |
| `docs/PHONE-OTP-PLAN.md` | SMS OTP စီမံကိန်း |
| `docs/ADMIN-COMPARE-SWAP-UX.md` | Admin compare slot swap ဒီဇိုင်း |
| `docs/AUDIT-ALLOWLIST.md` | npm audit waiver စည်းမျဉ်း |
| `docs/CODE-CHANGELOG.md` | **ကုဒ်/ဒေတာ ပြင်ဆင်မှုမှတ်တမ်း** — ပြင်တိုင်း entry ထည့်ရန် + မိတ္တူ (duplicate) မြေပုံ · de-dup checklist |
| `AGENTS.md` (root) | **AI/Agent စည်းမျဉ်း** — ပြင်တိုင်း မှတ်တမ်းထည့်ရန် · duplicate/de-dup လုံခြုံရေး · စစ်ဆေးရမည့် command (CI က စစ်သည်) · `CLAUDE.md` က ဤဖိုင်သို့ ညွှန်းသည် |
| `client/src/lib/dupRegistry.js` | မိတ္တူ ကုဒ် registry (mirror/divergence/external) — `dupRegistry.test.js` က drift ဖမ်းသည် |

**လက်ရှိ သိရှိထားပြီး မဖြေရှင်းရသေးသည့် အချက် (2026-09-21)**

1. `deploy/setup.sh` ၏ clone URL မှား — VPS အသစ်တွင် install မရ
2. ESLint/Prettier မရှိ (129 + 84 ဖိုင်) — style/ dead code ကို စက်မစစ်ပါ
3. CI တွင် `api.test.js` (အကြီးဆုံး suite) မပါ — Postgres service မရှိလို့
4. `AdminPanel.jsx` (2,458 line · component ၁၃ ခု) နှင့် `routes/properties.js` (1,434) — ဖိုင်ခွဲရန် လိုသည်
5. HTML escape / `fmtYmd` / ငွေပြ format များ server-client နှစ်ဘက် ထပ်နေသည် — `shared/format.js` သို့ စုရန် လိုသည် (စုမလုပ်မီ `client/src/lib/dupRegistry.js` ထဲက `money-format` · `lakh-constant` entry များ ဖတ်ပါ — `docs/CODE-CHANGELOG.md` §5 de-dup checklist)
6. Test coverage — client ဖိုင် ၁၂၉ ခုအနက် ၃၈ ဖိုင်သာ test ရှိ
