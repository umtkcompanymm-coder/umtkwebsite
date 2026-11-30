# 🏠 UMTK Real Estate Management System

အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင် လုပ်ငန်းများအတွက် အပြည့်အစုံ Web App — Admin (Webapp) နှင့် Customer Website နှစ်ခုလုံး ပါဝင်သည်။

> 📘 **စတင် run ရန် · feature ထည့်ရန် · test/deploy လုပ်ရန် — အဆင့်လိုက် လမ်းညွှန်: [`docs/PROJECT-GUIDE.md`](docs/PROJECT-GUIDE.md)**

> 🤖 **AI/Agent (သို့) ကုဒ် ပြင်မည့်သူ အားလုံး — အရင် ဖတ်ရန်: [`AGENTS.md`](AGENTS.md)** ။
> ပြင်တိုင်း [`docs/CODE-CHANGELOG.md`](docs/CODE-CHANGELOG.md) တွင် မှတ်တမ်း ထည့်ရမည် ·
> duplicate မရှင်းမီ `npm run dup:audit` (registry: `client/src/lib/dupRegistry.js`) ဖတ်ရမည် —
> နှစ်ခုလုံးကို CI က စစ်သည် (`change-record-guard` · `client/src/lib/dupRegistry.test.js`)။

---

## ✨ အဓိက လုပ်ဆောင်ချက်များ

| အမျိုးအစား | လုပ်ဆောင်ချက် |
|---|---|
| 🗺️ **မြေပုံ** | Custom polygon ဆွဲခြင်း (ဧက/စတုရန်းပေ အလိုအလျောက် တွက်ပေး) · Google Map location ရွေးချိတ် · Satellite View · ရောင်း/ငှား အရောင်ခွဲ marker + Legend · ခြံကွက် အလယ် ဧရိယာ label (နှိပ်၍ ပတ်လည်/ထောင့်/ဈေးနှုန်း အသေးစိတ် popup) · polygon ရှိလျှင် pin ဖျောက်ပြီး ရှင်းလင်းပြ |
| 📚 **အသိပညာ (Knowledge Hub)** | ဆောင်းပါး CRUD · မျက်နှာဖုံး emoji + အရောင် ရွေးချယ် · ကဏ္ဍ (ဝယ်ယူ/ငှားရမ်း/အခွန်…) · Photo/Video/မည်သည့်ဖိုင်မဆို တင် + Download · ကြည့်ရှုမှု counter (တစ်နေ့ unique visitor) · လူကြိုက်များသော ဆောင်းပါး ရှေ့ဆုံးစီခြင်း · Star/Pin · `?category=` API filter · ဖတ်ရန် ကြာချိန် · EN/MM |
| 📊 **ဇယားများ** | Dashboard chart · မြို့နယ်×နှစ် heatmap · Line chart (ဒေသအလိုက် ယှဉ်ကြည့်ရန်) · Website မှာလည်း ပြနိုင် |
| 📈 **Market Watch / Sales Stats** | ဒေသယှဉ်ပြ ဈေးနှုန်း/စာရင်းဇယား · Sales Stats Excel import/export (column mapping ဖြင့် · re-import = upsert) · သင်ခန်းစာ ရည်ညွှန်းဒေတာ |
| 🏠 **အိမ်ခြံမြေ** | စာရင်းထည့်/ပြင်/ဖျက် · ဓာတ်ပုံ/ဗီဒီယို/စာရွက် media · ရောင်း/ငှား toggle · Key Search · Compare · Excel import/export · PDF ထုတ် |
| 🌟 **Brand Hero** | Website ရှေ့ဆုံးတွင် logo + ကုမ္ပဏီအမည် + tagline ကို ထင်ရှားစွာ ပြရန် toggle (Admin → ဆက်တင် → အမှတ်တံဆိပ်) · server-side prerender + hydration (homepage — fresh visitor တွင် byte-exact · CLS 0) |
| 📝 **ရောင်း/ငှားမှတ်တမ်း** | တစ်အိမ်တည်းကို အကြိမ်များစွာ မှတ်တမ်းတင် · transaction media · ကော်မရှင် |
| 👥 **Client CRM** | Client စာရင်း · Follow-up အသိပေးချက် · မေးမြန်းချက်များ |
| 🔐 **လုံခြုံရေး** | Login rate-limit · 2FA (Email OTP / Authenticator TOTP) · User Permission / Group · Password-on-save · Activity log · ပြောင်းလဲမှုမှတ်တမ်း (History) |
| 🌐 **Website (Customer View)** | အိမ်ခြံမြေစာရင်း ရှာဖွေ/စစ်ထုတ် · မြေပုံ · ကြော်ငြာ/သတင်း · ဆက်သွယ်ရန် (WhatsApp/Viber/Telegram/Gmail) · EN/MM ဘာသာပြန် · Dark Mode · PWA (ဖုန်းမှာ App လိုထည့်လို့ရ) |
| 🤖 **AI လက်ထောက် / Chatbot** | Admin AI page (FAQ / ဈေးခန့်မှန်း) · Website chatbot — မေးလေ့ရှိမေးခွန်း (FAQ) CRUD · EN/MM အဖြေ · enable/disable · enabled FAQ များကို အရင်ဆုံး သုံး၍ ဖြေသည် |
| ⚙️ **Administration** | Company Logo/အမည် · Theme အရောင် · Font (Pyidaungsu) · Website အကျယ် · Unit စာရင်းများ · မြို့နယ်/ရပ်ကွက်စာရင်း · အကျိုးဆောင်များ · Backup & Restore |
| 🧪 **Automated Test** | `server/test` — node:test API/security tests (လက်ရှိ 332 tests — Auth / Permission / Properties CRUD / Upload Security / CSRF / Excel / Backup / Cloud / Views / Knowledge / env-override) |

---

## 🛠️ Tech Stack

- **Frontend:** React 18 · Vite 7 · React Router 7 · Leaflet (မြေပုံ) · Recharts (ဇယား) · Turf.js (ဧရိယာတွက်)
- **Backend:** Node.js · Express 4 · PostgreSQL (pg) · JWT (jsonwebtoken) · bcryptjs · multer (file upload) · nodemailer (SMTP) · Puppeteer/Chromium (PDF — မြန်မာစာ မှန်ကန်စွာ ပုံဖော်ရန်) · exceljs (Excel import/export) · sharp (image/watermark/favicon) · pdf-lib/pdfkit (PDF) · megajs (MEGA cloud backup) · ioredis (optional — multi-instance rate limit)
- **Telegram OTP:** Bot token သိမ်းချိန်တွင် Telegram `getMe` ဖြင့် `@username` အလိုအလျောက်ဖြည့်ပြီး bot အသစ်အတွက် webhook မှတ်ပုံတင်သည်။ User တစ်ဦးချင်းစီသည် Telegram ထဲတွင် bot ကိုဖွင့်၍ `/start` နှိပ်ပြီးမှ account link ချိတ်နိုင်သည်။
- **2FA:** node:crypto TOTP (RFC 6238) — ပြင်ပ package မလို

---

## 📁 Folder Structure

```
.
├── client/                 # Frontend (React + Vite)
│   ├── src/
│   │   ├── pages/admin/    # Admin Webapp စာမျက်နှာများ
│   │   ├── pages/public/   # Customer Website စာမျက်နှာများ
│   │   ├── pages/portal/   # Agent Portal
│   │   ├── components/     # ပြန်သုံးနိုင်သော component များ
│   │   ├── context/        # Auth / Settings / Lang state
│   │   └── styles/         # CSS (base / admin / site / map)
│   └── public/             # icons, manifest, sw.js (PWA)
├── server/                 # Backend (Node + Express)
│   ├── src/
│   │   ├── index.js        # Express app ဝင်ပေါက်
│   │   ├── setup.js        # DB ဖန်တီး + schema + admin seed
│   │   ├── seed.js         # Sample data
│   │   ├── schema.sql      # PostgreSQL schema (canonical — single schema source · drift guard: test/schema-sync.test.js)
│   │   ├── migrations/     # versioned schema migrations (npm run migrate)
│   │   ├── routes/         # API route modules (28 ခု)
│   │   ├── lib/            # totp / mail / rateLimit / permissions / pdf / cloudBackup / publicCache / brotli-static
│   │   └── middleware/
│   ├── test/               # node:test API tests (npm test)
│   ├── tests/              # Playwright browser/a11y checks (npm run test:a11y)
│   ├── scripts/            # lh-median / export-boundaries / gen-test-report စသည်
│   ├── assets/             # PDF fonts (Pyidaungsu) စသည်
│   ├── uploads/            # Media files (photo/video/document) — gitignore
│   └── .env                # Server config — gitignore (secret!)
├── shared/                 # server + client နှစ်ဖက်လုံး သုံးသည့် Zod schema · permission catalog
├── docs/                   # စာတမ်းများ — step by step လမ်းညွှန်: docs/PROJECT-GUIDE.md
└── deploy/                 # VPS setup · update bundle · nginx config
```

---

## 🚀 Local Setup (ကွန်ပျူတာမှာ စမ်းရန်)

### အရင်ဆုံး လိုအပ်ချက်များ

- **Node.js** ≥ 22.22 (Node 24 LTS အကြံပြု — CI နှင့် `.nvmrc` က 24) —
  အနိမ့်ဆုံး အဆင့်ကို dependency များက ဆုံးဖြတ်သည်: client `jsdom 30` ≥ 22.22 · server `puppeteer 25` ≥ 22.12 · `vite 7` ≥ 20.19/22.12
  (Node 18/20 ဖြင့် `npm test` run လျှင် vitest worker crash ဖြစ်သည်)။ server/client `package.json` တွင် `engines` ဖြင့် သတ်မှတ်ထားပြီး npm install ကိုယ်တိုင် စစ်ပေးသည် — nvm သုံးလျှင် repo root တွင် `nvm use` ဖြင့် `.nvmrc` အတိုင်း ရွေးပါ
- **PostgreSQL** ≥ 13 — [postgresql.org](https://www.postgresql.org/download/) မှ ဒေါင်းလုဒ်ဆွဲပြီး install လုပ်ပါ (password မှတ်ထားပါ)

### အဆင့် ၁ — Repository ကို ရယူပါ

```bash
git clone https://github.com/heinzawkoservice/umtknewapp.git
cd umtknewapp
```

### အဆင့် ၂ — Repo-root + Server setup

```bash
npm install          # repo-root ရှိ shared/ (Zod schemas) အတွက် zod — မဖြစ်မနေ (client/server tests + build လိုအပ်)
cd server
cp .env.example .env
# .env ဖိုင် ဖွင့်ပြီး သင့် PostgreSQL password ထည့်ပါ:
#   DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/realestate

npm install
npx puppeteer browsers install chrome   # PDF export အတွက် headless Chromium (တစ်ခါသာ)
npm run setup      # database + schema + admin user ဖန်တီးမည်
npm run seed       # (optional) sample data ထည့်မည်
npm start          # API on http://localhost:3001
```

> `npm run setup` သည် database မရှိလျှင် အလိုအလျောက် ဖန်တီးပြီး ဇယားအားလုံး + admin user ထည့်ပေးသည်။ ထပ်ခါထပ်ခါ run လည်း ဘေးမရှိ (idempotent)။
>
> ⚠️ **PDF export** သည် headless Chromium (puppeteer) ဖြင့် ထုတ်သည် — မြန်မာစာကို HarfBuzz ဖြင့် မှန်ကန်စွာ ပုံဖော်နိုင်ရန်။ `npm install` ပြီးနောက် ပထမဆုံး PDF မထုတ်မီ `npx puppeteer browsers install chrome` ကို တစ်ကြိမ် run ထားပါ (npm install က browser ကို ကိုယ်တိုင် မဒေါင်းလုဒ်လုပ်လျှင်)။

### အဆင့် ၃ — Client setup

```bash
cd ../client
npm install
npm run dev        # Website on http://localhost:5173 (API ကို proxy လုပ်ပေးထား)
```

### ပထမဆုံး ဝင်ရောက်ခြင်း

- **Admin Webapp:** http://localhost:5173/app → **username:** `admin` · **password:** `admin123`
- **Website:** http://localhost:5173/ (Customer View)

> ⚠️ ပထမဆုံး login ပြီးနောက် **password ကို ချက်ချင်း ပြောင်းပါ။** Admin → ဆက်တင်တွင် ကုမ္ပဏီအမည်/Logo/Theme စသည် ချိန်နိုင်သည်။

---

## 🧪 Automated Tests

```bash
cd server
npm test        # API tests (လက်ရှိ 938) — test ဖိုင် (worker) တိုင်း သီးခြား test DB (realestate_test_<pid>) · production မထိ
cd ../client
npm test        # UI/unit tests (လက်ရှိ 292)
```

| Suite | စမ်းသပ်မှု |
|---|---|
| Auth | login အောင်/မှား · token စစ် · `/me` |
| Permission | view/create/edit ခွင့် · admin-only delete |
| Properties CRUD | create → code → search → update → history → toggle → delete · agent auto-create · website မှ inactive ပျောက် |
| Security — Magic-Byte | Upload route ၁၃ ခုလုံး — HTML-as-PNG/OLE2 .xls ငြင်း · real PNG/WebP လက်ခံ |
| Security — CSRF | Double-submit — header မပါ/wrong → 403 · Bearer bypass · token လှည့် |
| Security — Multer | FileFilter reject (.html/.txt/.svg) → 400 · LIMIT_FILE_SIZE → 400 |
| Excel / Sales-Stats | Export/Import round-trip · upsert · mapping JSON · lakh→kyat conversion |
| Backup & Restore | local restore round-trip · activity_logs ပါဝင်မှု · cloud (test) route |
| Views | unique visitor — bot UA မရေတွက် · IP ၂၄ နာရီ ၁ ကြိမ် · admin detail GET မတိုး · daily view-history |
| Knowledge API | `?category=` filter — buy/rent သီးခြားစီ ပြန် · မသိသော ကဏ္ဍ → empty list (200) · cache က ကဏ္ဍအလိုက် သီးခြား key |

> 📋 **စနစ်အပြည့်အစုံ စမ်းသပ်မှု အစီရင်ခံစာ** (Pyidaungsu font ဖြင့် — မည်သည့်စက်တွင်မဆို မြန်မာစာ မှန်ကန်စွာ ပြ): [`docs/Test-Report.html`](docs/Test-Report.html)

---

## ☁️ Deployment (Production)

### z.com Cloud VPS (Cloud Panel) ⭐

z.com **Cloud VPS** (private hosting shared မဟုတ်ပါ) တွင် — **command တစ်ကြောင်း install** အတွက်:

```bash
sudo bash deploy/setup.sh --domain yourdomain.com --with-ssl
```

အပြည့်အစုံ: [`docs/deploy-zcom.md`](docs/deploy-zcom.md) · Nginx config: [`deploy/nginx-realestate.conf`](deploy/nginx-realestate.conf)

---

### VPS / ကိုယ်ပိုင် Server (Ubuntu)

```bash
# 1) PostgreSQL install
sudo apt update && sudo apt install -y postgresql nginx
sudo -u postgres createuser --pwprompt reuser
sudo -u postgres createdb -O reuser realestate

# 2) App ထည့်
git clone https://github.com/heinzawkoservice/umtknewapp.git /opt/realestate
cd /opt/realestate/server && cp .env.example .env   # အထက်ပါအတိုင်း ပြင်ပါ
npm install && npm run setup && npm run seed

# 3) Client build
cd ../client && npm install && npm run build   # dist/ ထွက်မည်

# 4) PM2 ဖြင့် ဖွင့်ထားရန်
sudo npm i -g pm2
cd ../server && pm2 start src/index.js --name re-app
pm2 save && pm2 startup

# 4b) server/.env တွင် nginx နောက်ကွယ်အတွက် ထည့်ပါ:
#   TRUST_PROXY=true   (rate limit များ IP အလိုက် မှန်မှန် အလုပ်လုပ်ရန် — မထည့်လျှင် user အားလုံး 127.0.0.1 မှ လာသကဲ့သို့ ရေတွက်ပြီး login ပိတ်သွားနိုင်သည်)

# 5) Nginx reverse proxy (port 80 → 3001)
# /etc/nginx/sites-available/realestate:
#   server {
#     listen 80;
#     server_name yourdomain.com;
#     location / { proxy_pass http://127.0.0.1:3001; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; }
#   }
```

---

## 🔧 Environment Variables

### `server/.env`

| Variable | ရှင်းလင်းချက် | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | *(မဖြစ်မနေ)* |
| `PORT` | API port | `3001` |
| `JWT_SECRET` | Token လုံခြုံရေး key (random string) | *(မဖြစ်မနေ — production)* |
| `MAX_UPLOAD_MB` | File upload အများဆုံး size | `200` |
| `DB_SSL` | Cloud DB (Neon/Supabase) များအတွက် `true` | *(ထည့်ရန် မလို)* |
| `DOTENV_NO_OVERRIDE` | platform က env ကို ထိန်းချုပ်သော host (Render/Heroku — `PORT` ကို သူတို့ပေးသည်) အတွက် `1` | *(ထည့်ရန် မလို)* |

> 🔧 **`.env` နှင့် process env — ဘယ်ဟာ ဦးစားပေးလဲ:** မူလအားဖြင့် **`server/.env` ထဲက တန်ဖိုး** က ဦးစားပေးသည် (override)။
> ဥပမာ — စက်ပတ်ဝန်းကျင် (shell/IDE/hosting panel) တွင် `PORT=0` ကျန်နေခဲ့လျှင် `.env` ထဲက `PORT=3001` ကိုသာ သုံးမည်။
> (မဟုတ်လျှင် API က random port ပေါ် တက်၍ Vite proxy နှင့် မကိုက်ပဲ browser မှ API request အားလုံး 500 ဖြစ်တတ်သည်။)
> လွှမ်းမိုးမှု တစ်ခုချင်းစီကို boot log တွင် `🟡 [env] PORT: process "0" → .env "3001"` ဖြင့် ဖော်ပြသည် (လျှို့ဝှက်တန်ဖိုးများ ဖုံးထား)။
> Platform env ကို ဦးစားပေးလိုလျှင် `server/.env` တွင် `DOTENV_NO_OVERRIDE=1` ထားပါ (`server/src/lib/loadEnv.js`)။

### `client/.env`

| Variable | ရှင်းလင်းချက် |
|---|---|
| `VITE_API_URL` | Optional — API base URL (client က relative path သုံးသောကြောင့် production တွင် same-origin ဖြင့် အလုပ်လုပ်သည်; မလိုလျှင် မထည့်လဲရ) |

---

## 📧 Email / SMTP (ရွေးချယ်နိုင်)

Admin → ဆက်တင်တွင် ချိန်နိုင်သည် — Gmail App Password နှင့် အလုပ်လုပ်သည်:

1. Google Account → Security → **2-Step Verification** ဖွင့်ပါ
2. **App Passwords** → "Mail" app → password ထုတ်ပါ (16 လုံး)
3. Admin → ဆက်တင် → Email: `smtp.gmail.com` : `587` · username + App Password ထည့်ပါ

အသုံးပြုသည့်နေရာများ: Login OTP email · စကားဝှက်မေ့ပြန်သတ်မှတ်ခြင်း · Customer မေးမြန်းချက် အကြောင်းကြားစာ

---

## 💾 Media Upload ဖိုင်များအကြောင်း (အရေးကြီး)

- ဖိုင်များ (ဓာတ်ပုံ · ဗီဒီယို · document · logo) ကို **`server/uploads/`** တွင် သိမ်းသည် — ဒီဖိုင်တွဲသည် `gitignore` ဖြစ်သောကြောင့် **git ထဲ မဝင်ပါ**။
- **Local / VPS (တိုက်ရိုက် run):** disk က persistent — deploy/restart လုပ်တိုင်း မပျောက်ပါ။

- ⚠️ **Docker ဖြင့် VPS မှာ run လျှင်:** container ပြန်ဆောက်တိုင်း မပျောက်စေရန် **volume mount** လုပ်ရမည် — ဥပမာ `-v /opt/realestate/uploads:/app/server/uploads`။
- **Backup:** `server/uploads` ကိုပါ နေ့စဉ် backup လုပ်ရန် မမေ့ပါနှင့် (DB backup နှင့် အတူ — ဥပမာ rsync cron)။

---

## ⚡ Production Scaling (User 500+) အတွက် အကြံပြုချက်

App ကိုယ်တိုင် (code/DB) သည် 500+ user အတွက် ဒီဇိုင်းကောင်းပြီးသားဖြစ်သည်:

- **Pagination — စာရင်းအကုန် ပါပြီးသား:** properties (≤500/စာမျက်နှာ) · clients (≤100) · transactions (≤100) · history (≤200) · inquiries (≤200) · public website (12/စာမျက်နှာ) — unbounded query မရှိ။
- **Session — stateless JWT** (httpOnly cookie) — instance များများ တိုးချဲ့လို့ရသည်။
- **Static cache** — hashed assets 7d cache · index.html no-cache (deploy ချက်ချင်း သက်ရောက်ရန်)။
- **Public API cache** — read-only website endpoints (settings 30s · announcements/stats/trend 60s · regions 5min) ကို short-TTL cache ထားသည် (DB round-trip လျှော့ရန်) — `REDIS_URL` ရှိလျှင် **Redis** (instance အားလုံး တူညီ · invalidate က အားလုံးကို ရှင်း)၊ မရှိလျှင် process-memory (`server/src/lib/sharedCache.js`) — admin ဝင်ထားလျှင် cache မသုံး (SMTP secrets မပေါက်စေရန်) · Admin မှ settings/announcements သိမ်းလျှင် ချက်ချင်း ဖျက်သည် (`server/src/lib/publicCache.js` — `invalidatePublic`)။
- **Client settings short-TTL cache** — `/api/settings` ကို page load တိုင်း မခေါ်ဘဲ `localStorage` (`re_settings_cache`, TTL 30s — server cache နှင့် ကိုက်ညီ) မှ ပထမဆုံး render တည်းက အပြည့်အစုံ ပြသည် · cache လတ်ဆတ်နေလျှင် fetch လုံးဝ မလုပ် · Admin webapp (`/app`) တွင်မူ အမြဲ fetch (SMTP ကဲ့သို့ admin-သာ fields ပြည့်စုံရန်) · သိမ်းမှုတွင် SMTP secrets + `logo_data` ကို ဖယ်၍သာ သိမ်းသည် (`client/src/context/SettingsContext.jsx` — `readCachedSettings`/`writeCachedSettings`)။
- **Settings payload trim** — response အကုန်မှ `logo_data`/`logo_mime` (base64 — 47KB+) နှင့် `zip_password` ကို ဖယ်ထား · public (anonymous) `/api/settings` သည် client မလိုအပ်သော admin-သာ fields (public map အတွက် `marker_color_*` ၃ ခုမှလွဲ၍ code_prefix / backup / OTP / SMTP / google-maps key စသည်) ကို ထပ်ဖယ်ကာ **82 fields (3.6KB) → 41 fields (2.2KB)** သာ ပြန်သည် · Admin ဝင်ထားသူအား SMTP secrets ပါသော full response (82 fields) ပေးဆဲ (settings ဖောင် အကုန်လိုသည်) (`server/src/routes/settings.js` — `PUBLIC_SETTINGS`)။
- **Uploads cache** — `/uploads` (ဓာတ်ပုံ/ဗီဒီယို) ကို `max-age=7d` ဖြင့် ကျွေးသည် (immutable မသုံး — watermark backfill ကဲ့သို့ ဖိုင်ကို in-place ပြန်ရေးနိုင်လို့ reload တိုင်း revalidate လုပ်သည်)။
- **Website chart — recharts မပါ** — Homepage ၏ ဒေသယှဉ်ပြ ဇယားကို dependency-free SVG (`client/src/components/SiteLineChart.jsx`) ဖြင့် ဆွဲသည် — recharts (341KB raw / 83KB gzip) ကို homepage bundle ထဲ မပါစေရန် (Admin စာမျက်နှာများကသာ recharts သုံးသည် — `charts` chunk) — homepage cold load ≈ **547KB raw / 211KB gzip** (fonts 74KB ပါ)။
- **Font subsets (Pyidaungsu)** — ဖောင့်တစ်ခုလုံး (185KB TTF) အစား latin + myanmar WOFF2 subsets (14KB + 61KB) ကို `unicode-range` ဖြင့် ခွဲကျွေးသည် — browser က လိုအပ်သော subset သာဒေါင်းသည် (အရင် 97KB gzip TTF → 74KB woff2) · LCP-critical latin subset ကို `index.html` တွင် `preload` လုပ်ထားသည် · full TTF ကို PUA-only `unicode-range` ဖြင့် safety net အဖြစ် ထားသည် (range မသတ်လျှင် emoji ကြောင့် ဖောင့်တစ်ခုလုံး ပြန်ဒေါင်းမိမည်) · PDF export က `server/assets/fonts` မှ မိတ္တူဖြင့် ဆက်အလုပ်လုပ်သည်။
- **CLS 0 (homepage)** — layout shift အရင်းအမြစ်များကို browser-level probe (LayoutShift entries + rects + A/B tests) ဖြင့် ရှာ၍ ဖယ်ထားသည်: (၁) `Home` ကို eager import (lazy လျှင် chunk load ကြားတွင် footer ခုန်၍ CLS ~0.08) (၂) banner 270px + properties grid (9 ကတ်) + news grid (4 ကတ်) တို့ကို skeleton ဖြင့် အတိအကျ နေရာယူ (ကတ် body `min-height` ကိုက်ညီ) (၃) hero popular-pills နေရာ — mobile 2 ကြောင်း (78px) / desktop 1 ကြောင်း (36px) — နှင့် "View all" button ပါ ကြိုနေရာယူ (၄) **server က brand ကို `<meta name="re-brand">` ဖြင့် HTML ထဲ ထည့်ပေးသည်** (CSP-safe — inline script ပိတ်ထားသည်) — client က ပထမဆုံး render တည်းက company name/tagline ရ၍ hero စာသား async settings ရောက်ချိန် ပြန်မဆွဲ (ရလဒ်: CLS 0.64 → **0.000**) (၅) font swap မဖြစ်ရန် `document.fonts.load()` ကို React mount မတိုင်မီ await + preload `fetchpriority=high`။
- **Lighthouse (production build — 2026-08-17 စစ်တမ်း · အသေးစိတ် [`lighthouse/README.md`](lighthouse/README.md))** — Mobile **5-run median**: **Performance 96 · A11y 100 · Best Practices 100 · SEO 100** (LCP **2.44s** sim / **~0.34s** real · TBT **132ms** · CLS **0.000**) · Desktop: **100/100/100/100** (LCP 0.6s · TBT 10ms · CLS 0) · Public pages အကုန် A11y/BP/SEO **100** — `/app` သည် robots ပိတ်ထားလို့ SEO 66 (intentional) — report: `lighthouse/report-mobile.report.html` + `report-desktop.report.html` · run ရန်: `cd server && npm run lh:median` (mobile 5-run median — single run များ ဤစက်၏ background load ကြောင့် ဆူညံသည်) / `npm run lh:desktop`
- **Homepage critical JS လျှော့** — Login/ResetPassword (`App.jsx`) + SiteLineChart (`Home.jsx` lazy + Suspense) တို့ကို route/use-time ခွဲ — homepage critical JS ≈ **119KB gzip** (entry 37.5 + react 50.1 + vendor 26.6 + router 5.0 — brotli q11 ဖြင့် ထပ်ကျစ်သည်) (LCP sim 2.44s / real ~0.34s — အသေးစိတ် lighthouse/README.md)။

Deploy ဘက်တွင် ပြင်သင့်သည်:

| အကြောင်းအရာ | အကြံပြုချက် |
|---|---|
| **gzip/compression** | Server တွင် `compression` middleware ထည့်ထားပြီးသား (API JSON + static JS/CSS — payload 60-80% ကျသည်) · VPS + nginx သုံးလျှင် `gzip on;` ထပ်ထည့်နိုင်သည် (အပိုသက်သာမည်) |

| **Rate limit (multi-instance)** | instance >1 သုံးလျှင် `REDIS_URL` ထည့်ပါ — rate limit counter များ Redis တွင် စုစည်းမည် |
| **Upload storage** | scale လာလျှင် `server/uploads` → S3/Cloudinary ပြောင်းရန် စဉ်းစားပါ (အပေါ်ပါ upload section ကြည့်ပါ) |
| **DB pool** | server/src/db.js `max: 10` — ပုံမှန် လုံလောက်သည် · burst များလျှင် 20 အထိ မြှင့်နိုင်သည် |

---

## 🛠️ Troubleshooting (အဖြစ်များသော ပြဿနာများ)

| ပြဿနာ | ဖြေရှင်းနည်း |
|---|---|
| `password authentication failed for user` | `server/.env` → `DATABASE_URL` ထဲက PostgreSQL password စစ်ပါ (setup မှာ ထားခဲ့တဲ့ password) |
| Server စမတတ်ဘူး / `JWT_SECRET` error | `.env` ထဲက `JWT_SECRET` သည် အနည်းဆုံး 32 လုံး ရှိရမည် (security fail-fast) — `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` ဖြင့် အသစ်ထုတ်ပါ |
| PDF export ထွက်မလာ / စာမျက်နှာဖြူ | Puppeteer Chromium မရှိခြင်း — `cd server && npx puppeteer browsers install chrome` run ပါ |
| Login rate limit ပိတ်သွားသည် ("များလွန်းသည်") | Password ၃ ကြိမ်မှားလျှင် ၁ မိနစ်၊ ထပ်မံမှားယွင်းမှုများတွင် ၅ မိနစ် → ၁၅ မိနစ် → ၁ နာရီ → အများဆုံး ၁ ရက်အထိ lock ဖြစ်နိုင်သည် · nginx နောက်ကွယ်ဆို `TRUST_PROXY=true` ထည့်ထားကြောင်း စစ်ပါ |
| Port 3001/5173 နေရာယူထားသည် | `netstat -ano | grep :3001` ဖြင့် စစ်ပြီး process ကို ပိတ်ပါ၊ သို့မဟုတ် `.env` မှာ `PORT` ပြောင်းပါ |
| Browser မှာ CORS error | `server/.env` → `SITE_URL` / `SITE_URLS` ထဲ ကိုယ့် origin (https://...) ထည့်ပါ |
| Node version error (npm install မှာ engines warning) | Node ≥ 22.22 တင်ပါ (Node 24 LTS အကြံပြု — server/client package.json တွင် `engines` ဖြင့် သတ်မှတ်ထားသည် · `nvm use` က `.nvmrc` ကို ဖတ်သည်) |

---

## 🤝 New Developer / AI Handover (အသစ်ယူသူအတွက် အမြန်စတင်နည်း)

ဒီ project ကို တခြားသူ (Programmer / AI) ယူသွားပြီး ဆက်လုပ်ရန် — ၅ မိနစ်အတွင်း စတင်နိုင်သည်:

1. **Clone + setup:** `git clone <repo> && npm install && cd server && cp .env.example .env` → `.env` ထဲ PostgreSQL password ထည့်ပါ
2. **DB:** `npm install && npx puppeteer browsers install chrome && npm run setup && npm run seed`
3. **Server:** `npm start` (http://localhost:3001) · **Client:** `cd ../client && npm install && npm run dev` (http://localhost:5173)
4. **Login:** `admin` / `admin123` (ပထမဆုံး login ပြီး password ချက်ချင်း ပြောင်းပါ)
5. **Test:** `cd server && npm test` (938 API/security tests · worker ၃ ခု တစ်ပြိုင်နက်) · `cd client && npm test` (292 UI tests) · `cd server && npm run test:a11y` (public browser accessibility checks) — production data မထိ၊ test ဖိုင် တိုင်း ကိုယ်ပိုင် `realestate_test_<pid>` DB တွင် run (စုစုပေါင်း ~၅ မိနစ်)

**အရေးကြီးသော သိထားရမည့်အချက်များ:**

- ဘာသာစကား — code/comments များသည် **မြန်မာ + English** ရောထွေးရေးထားသည် (UI strings ကို `t('...')` ဖြင့် client/src/context/LangContext.jsx တွင် ဘာသာပြန် ပြီး `lang-en.js` / `lang-zh.js` မှ ဆွဲသည်)။
- **Data ဘာသာပြန်** — အိမ်ခြံမြေ/အသိပညာ/ကြေညာချက် စသည့် DB content များကို English/中文 ဖြည့်နိုင်သည် (`i18n` JSONB) — **မြန်မာ မူရင်း ကော်လံများကို လုံးဝ မထိ** (Admin ဖောင်တွင် 🇲🇲/🇬🇧/🇨🇳 tab ဖြင့် · အသေးစိတ် `docs/PROJECT-GUIDE.md` အပိုင်း ၅.၁)။
- ဖိုင်တည်ဆောက်ပုံ — `client/src/pages/admin` (Admin) · `client/src/pages/public` (Website) · `server/src/routes` (API) · `server/src/schema.sql` (DB) · `server/src/lib` (core logic)။
- **CSS:** `client/src/styles/` — base.css (shared) · admin.css (Admin) · site.css (Website) · map.css (Leaflet) — dark mode ကို `dark-mode` class ဖြင့် ထိန်းသည်။
- **PDF/မြန်မာစာ:** PDF အကုန်လုံး headless Chromium + Pyidaungsu font ဖြင့် — `server/uploads` ကို မဖျက်ပါနှင့် (media ဖိုင်များ)။
- **Security:** password-save · permission group · rate limit · CSRF — server middleware မှာ ရှိပြီးသား — ဖြုတ်မလုပ်ပါနှင့်။

---

## 📖 Feature အသုံးပြုနည်းနှင့် စမ်းသပ် Checklist

### Admin Webapp

Admin ဝင်ပြီးနောက် sidebar/tab များကို အောက်ပါအစီအစဉ်ဖြင့် စစ်ဆေးနိုင်သည် — Dashboard (chart/statistics), Properties (စာရင်းထည့်/ပြင်/ဖျက်, media, Excel/PDF, map), Clients (CRM/follow-up/media), Transactions (ရောင်း/ငှားမှတ်တမ်းနှင့် commission), Agents (agent/profile/listings), Inquiries (မေးမြန်းချက်နှင့် detail), Knowledge (article/category/media/EN-MM), Announcements (ကြော်ငြာ/media), Sales Stats/Market Watch (ဒေသနှင့်နှစ်အလိုက် data), Reports (report/PDF), AI (FAQ/price estimate), **Chatbot FAQs (မေးလေ့ရှိသောမေးခွန်း/အဖြေ CRUD, EN-MM, enable/disable နှင့် website chatbot အဖြေများ)**, Map (polygon/marker/layers), Settings (brand/contact/email/Telegram/units/regions), Backup & Restore (local/cloud backup), Administration (users/groups/permissions), Help/About.

### Map (Mobile + Desktop)

**Desktop zoom:**

- scroll-wheel zoom ကို ပိတ်ထားသည် (page scroll နှင့် မရောရန်) — zoom ရန် **Ctrl/Cmd + Scroll** ကို သုံးပါ (cursor နေရာကို ဗဟိုပြု — cursor အောက်ရှိ နေရာ မရွေ့) သို့မဟုတ် +/− ခလုတ် (map ဗဟို) · **Shift+drag** = box zoom · zoom limit: **6–20** (minZoom 6 = မြန်မာတစ်နိုင်ငံလုံး + အိမ်နီးချင်း နယ်စပ်ဝန်းကျင် အနည်းငယ် · maxZoom 20 — tile providers များကို `maxNativeZoom: 19` ထားပြီး z20 တွင် Leaflet က z19 tile ကို ချဲ့ပြသည် — မြန်မာနိုင်ငံအတွက် true z20 tiles ရှိသော key-မလို provider မရှိ၍ (OSM z19 အထိသာ · CARTO/Esri z20 က placeholder/watermark) blank မပြဘဲ ပိုကြီးသော မြင်ကွင်းကို ရသည် · street = OSM (fallback CARTO/OSM-DE) · ဂြိုဟ်တု = Esri World_Imagery · pan ကိုလည်း မြန်မာ `maxBounds` အတွင်းသာ)။
- Ctrl+scroll လုပ်နေစဉ် cursor အောက်က နေရာ ပြောင်းမသွားစေရန် cursor-anchored zoom ကို သုံးထားသည် — တခြားနေရာ ရောက်သွားလျှင် မြေပုံကို refresh လုပ်ကြည့်ပါ။

**Mobile / touch:**

- Polygon အသစ်ဆွဲရာတွင် tap ဖြင့် vertex ထည့်ပြီး **Magnifier မပြပါ**။
- ရှိပြီးသား polygon ကို Edit လုပ်ပြီး vertex ကို drag ချိန်တွင်သာ **Magnifier ပြပါ**။
- Touch လွှတ်လျှင် Magnifier ပျောက်ပြီး pinch gesture သည် map zoom အဖြစ် ဆက်အလုပ်လုပ်သည်။
- Save/Cancel/Delete ပြီးနောက် ဧရိယာ၊ perimeter နှင့် label ပြန်တွက်ကြောင်း စစ်ပါ။

### Cloud Backup Telegram Bot နှင့် OTP Bot

Cloud Backup Telegram token (`tg_token`) သည် OTP Telegram Bot က အသုံးပြုသော token နှင့် တူညီပါသည်။ ထို့ကြောင့် Cloud Backup page နှင့် Settings page နှစ်နေရာတွင် token နှစ်ခု သီးခြားထည့်ရန် မလိုပါ။ Cloud Backup → Telegram တွင် token သိမ်းပြီးနောက် bot username ကို `getMe` ဖြင့် စစ်ပါ။ Token ပြောင်းလဲလျှင် Save လုပ်ပြီး OTP bot username, webhook နှင့် Cloud Backup test message တို့ကို ပြန်စစ်ပါ။ Cloud Backup သို့ ပို့မည့် destination သည် `tg_chat_id` ဖြစ်ပြီး OTP သည် user တစ်ဦးချင်း၏ Telegram chat link ကို အသုံးပြုသည်။

### Chatbot FAQ

Admin → Chatbot FAQs မှ မေးလေ့ရှိသောမေးခွန်းများကို မြန်မာ/English အဖြေများနှင့် ထည့်၊ ပြင်၊ ဖျက်နိုင်သည်။ FAQ တစ်ခုချင်းစီကို enable/disable ပြုလုပ်နိုင်ပြီး website AI chatbot သည် enabled FAQ များကို အရင်ဆုံးအသုံးပြု၍ ပြန်ဖြေသည်။ မေးခွန်းနှင့်အဖြေများကို စမ်းသပ်ရာတွင် အဖြေမှန်ကန်မှု၊ ဘာသာစကားပြောင်းလဲမှု၊ disabled FAQ မပြန်ခြင်းနှင့် empty state ကို စစ်ပါ။

### Telegram OTP

1. Admin → Settings → Telegram notification တွင် bot token ထည့်ပြီး Save လုပ်ပါ။
2. Server က Telegram `getMe` ဖြင့် bot `@username` ကို ဖြည့်ပြီး webhook မှတ်ပုံတင်ရန် ကြိုးစားသည်။
3. Page တွင် webhook အောင်မြင်/မအောင်မြင် status ကို စစ်ပါ။
4. User သည် Telegram တွင် bot ကိုဖွင့်ပြီး `/start` နှိပ်ပြီးမှ account link ချိတ်ရသည်။
5. Token ပြောင်းလျှင် Save ပြီး bot username နှင့် webhook အသစ်ကို ပြန်စစ်ပါ။

### Login Security

Password မှားယွင်းမှုများကို IP + username အလိုက် စောင့်ကြည့်သည် — ၃ ကြိမ်တွင် ၁ မိနစ်၊ ထို့နောက် ၅ မိနစ်၊ ၁၅ မိနစ်၊ ၁ နာရီနှင့် အများဆုံး ၁ ရက်အထိ lock ဖြစ်နိုင်သည်။ Login အောင်မြင်လျှင် failure counter ရှင်းသည်။ Reverse proxy သုံးလျှင် `TRUST_PROXY=true` သတ်မှတ်ပါ။

### Manual release checklist

- [ ] Public home/listings/detail/contact/about/knowledge/favorites pages
- [ ] Admin login, permission, dashboard, CRUD, tabs, search/filter, pagination
- [ ] Chatbot FAQ create/edit/delete, EN-MM answers, enable/disable, website chatbot response
- [ ] Mobile menu, responsive forms, map drawing/editing, Magnifier, satellite/layer controls
- [ ] Upload validation, Excel import/export, PDF export, backup/restore
- [ ] Email OTP/TOTP/password reset and Telegram `/start` flow
- [ ] Dark mode, Myanmar/English translation, PWA install/offline behavior
- [ ] `npm test`, `npm run build`, `npm run test:a11y` pass
- [ ] Production health endpoint, logs, database backup, uploads persistence, HTTPS

## 📝 Notes

- **Backup:** Admin → Backup & Restore တွင် ကိုယ်တိုင် သိမ်းနိုင်သည် (နောက်ဆုံး ၃၀ သာ local ထား)။ **Cloud Backup** — backup ဖန်တီးတိုင်း Telegram bot သို့မဟုတ် MEGA သို့ ဖိုင် အလိုအလျောက် ပို့ပေးသည် (Google Cloud Console မလို — Telegram bot token / MEGA account သာ — Admin → Backup & Restore တွင် ချိန်နိုင်)။
- **Rate limit:** Login 30/15min · forgot-password 5/hr · inquiry 10/10min — spam ကာကွယ်ထား။
- **Permissions:** Admin → Administration တွင် user/group အလိုက် ခွင့်ပြုချက် သတ်မှတ်နိုင်သည် (ဥပမာ ဖျက်ခွင့်ကို admin မှာသာ ထားနိုင်သည်)။
- **မှတ်တမ်း:** ဒေတာပြောင်းလဲမှု (history) + user လုပ်ဆောင်ချက် (activity log) အားလုံး မှတ်တမ်းဝင်သည်။
- **PDF (မြန်မာစာ):** PDF export များ (Report · အိမ်ခြံမြေစာရင်း · ကြော်ငြာမှတ်တမ်း · User Manual) ကို headless Chromium (Puppeteer) + Pyidaungsu font ဖြင့် ထုတ်သည် — သရ/ဗျည်း ဆက်စပ်မှု (complex script shaping) မှန်ကန်သည်။

---

## 📄 License

Private project — © UMTK Real Estate. All rights reserved.
