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
| Login | `/login` · `/reset-password` | — | `client/src/pages/Login.jsx` |

### ၀.၃ နည်းပညာ (တကယ့် version — `package.json` မှ)

- **Frontend:** React 18.3 · Vite 7.3 · React Router 7.18 · Leaflet 1.9 (မြေပုံ) · Recharts 2.12 · Turf.js 6 (ဧရိယာတွက်) · Zod 3
- **Backend:** Node ≥ 22.22 (CI/`.nvmrc` = 24) · Express 4.19 · PostgreSQL (pg 8) · JWT · bcryptjs · multer · nodemailer · Puppeteer (မြန်မာစာ PDF) · exceljs · sharp · pdf-lib/pdfkit · megajs · ioredis (optional)
- **ဘာသာစကား ၃ မျိုး:** default = မြန်မာ · English (`context/lang-en.js` 3,140 key) · 中文 (`context/lang-zh.js` 1,174 key) — နှစ်ခုလုံး lazy · first paint အတွက် `EN_SITE`/`ZH_SITE` (161 key) · **Data (DB) လည်း ဘာသာပြန်နိုင်** — အပိုင်း ၅.၁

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
5. **2FA/OTP** — Email/SMS/Telegram/Authenticator · OTP လမ်းမရှိလျှင် မမေးဘဲ ဝင်ခွင့် (log တွင် `login_otp_skipped`) · `npm run otp:on|off|otp:status` ဖြင့် ထိန်း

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
Switcher ၃ ခု (mobile menu · footer segmented · admin topbar) အားလုံး `LANGS` မှ ဆွဲသည် —
ဘာသာစကား အသစ် ထပ်ထည့်လျှင် ထို array တစ်နေရာတည်း ပြင်ရုံပင်။

* fallback အစီအစဉ်: `lang-zh.js` → `lang-en.js` → မြန်မာမူရင်း (中文 မရှိသေးလျှင် English — မြန်မာ ပြန်မပြ)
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
3.၁. **လမ်းညွှန် (Help) အပိုင်း** ထည့်လျှင် နှစ်နေရာ လိုသည် — ① `pages/admin/HelpPage.jsx` ၏ `HELP_SECTIONS` (label/icon/steps — စာမျက်နှာ ပေါ်ရန်) ② `server/src/routes/help.js` ၏ `CHAPTERS` (PDF လက်စွဲ + တည်းဖြတ်နိုင်သည့် အပိုင်း) — **key များ တူရမည်**; `lib/helpCoverage.test.js` က ② သည် ① တွင် ရှိ/မရှိ + admin လမ်းကြောင်း တိုင်း Help အပိုင်း ချိတ်ထား/မထား (`helpKeyForPath`) စစ်သည်

### ၆.၃ ပြီးသည့်အခါ အမြဲ run
```bash
cd client && npm test            # 292
cd ../server && npm run test:guards   # ၃ ဖိုင် — အမြန် (DB မလို)
cd ../server && npm test         # 308 — realestate_test DB (production မထိ)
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
| Client unit/UI | `cd client && npm test` | **292 tests / 44 ဖိုင်** | component + CSS placement + parity + guard |
| Server API/security | `cd server && npm test` | **308 tests / ၅၄ suite** | Auth · Permission · CRUD · Upload magic-byte · CSRF · Excel · Backup · Views · Knowledge · env-override · broadcast |
| Server guards (အမြန်) | `cd server && npm run test:guards` | 13 tests | `wiring-sync` (dead module/mount) · `api-sync` (404 drift) · `logo-resolve` |
| Help coverage | `cd client && npx vitest run src/lib/helpCoverage.test.js` | 7 tests | admin လမ်းကြောင်း တိုင်း Help အပိုင်း ရှိရမည် · client `HELP_SECTIONS` ↔ server `CHAPTERS` key တူရမည် |
| Browser a11y | `cd server && npm run test:a11y` | Playwright | public page accessibility |
| Lighthouse | `npm run lh:mobile` / `lh:desktop` / `lh:ci` | — | perf/SEO — `lh:ci` သည် **public + admin (`/app/**`) · desktop + mobile** ကို စစ်သည် |
| Lighthouse budget | `cd server && npx node --test test/lh-budget.test.js` | 11 tests | အုပ်စု (public/admin) အလိုက် threshold + audit plan — `server/src/lib/lhBudget.js` |
| CI | `.github/workflows/ci.yml` | job ၄ | client tests + build · server guards · npm audit (+allowlist) · audit PDF freshness |
| Lighthouse CI | `.github/workflows/lighthouse.yml` | — | **အနိမ့်ဆုံး ရမှတ် အောက်ရောက်လျှင် job ကျ** — public (perf 0.90) · admin `LH_PERF_MIN_ADMIN=0.60` · mobile preset |

**အရေးကြီး** — Server test များသည် **`realestate_test`** DB တွင် run သည် (`test/helpers.js`) — production `realestate` ကို **ဘယ်တော့မှ မထိ**။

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

### ၈.၄ Deploy ပြီးတိုင်း စစ်ရန်
```bash
curl -s https://yourdomain.com/api/health
cd /opt/realestate/server && npm run migrate:status    # pending မကျန်ရ
pm2 status                                             # restart ဖြစ်ပြီးလား
```
- Browser တွင် **hard reload** (sw.js v5 က navigation ကို cache မလုပ်တော့သော်လည်း page အဟောင်း ကျန်နိုင်သည်)
- Deploy runbook: `docs/deploy-zcom.md` · `docs/Deploy-Runbook.md` · `DEPLOYMENT.md`

---

## ၉။ Troubleshooting

| လက္ခဏာ | အကြောင်းရင်း / ဖြေရှင်းချက် |
|---|---|
| API request အားလုံး 500 / proxy မကိုက် | `server/.env` ၏ `PORT` ≠ 3001 (shell တွင် `PORT=0` ကျန်နေတတ်သည် — boot log ၏ `🟡 [env] …` warning ကို ကြည့်ပါ) |
| Port နေရာယူထား | `netstat -ano \| grep :3001` → process ပိတ် သို့မဟုတ် `.env` တွင် PORT ပြောင်း (Vite proxy ကိုပါ ပြောင်းရမည်) |
| `❌ JWT_SECRET …` ဖြင့် server ရပ် | `server/.env` တွင် ၃၂ လုံးအထက် random ထည့်ပါ |
| CORS error | `SITE_URL`/`SITE_URLS` ထဲ ကိုယ့် origin ထည့်ပါ (production တွင် localhost မပါ) |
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
| `docs/App-Blueprint.html` (`· .pdf`) | စနစ် အပြည့်အစုံ blueprint |
| `docs/PHONE-OTP-PLAN.md` | SMS OTP စီမံကိန်း |
| `docs/ADMIN-COMPARE-SWAP-UX.md` | Admin compare slot swap ဒီဇိုင်း |
| `docs/AUDIT-ALLOWLIST.md` | npm audit waiver စည်းမျဉ်း |

**လက်ရှိ သိရှိထားပြီး မဖြေရှင်းရသေးသည့် အချက် (2026-09-21)**

1. `deploy/setup.sh` ၏ clone URL မှား — VPS အသစ်တွင် install မရ
2. ESLint/Prettier မရှိ (129 + 84 ဖိုင်) — style/ dead code ကို စက်မစစ်ပါ
3. CI တွင် `api.test.js` (အကြီးဆုံး suite) မပါ — Postgres service မရှိလို့
4. `AdminPanel.jsx` (2,458 line · component ၁၃ ခု) နှင့် `routes/properties.js` (1,434) — ဖိုင်ခွဲရန် လိုသည်
5. HTML escape / `fmtYmd` / ငွေပြ format များ server-client နှစ်ဘက် ထပ်နေသည် — `shared/format.js` သို့ စုရန် လိုသည်
6. Test coverage — client ဖိုင် ၁၂၉ ခုအနက် ၃၈ ဖိုင်သာ test ရှိ
