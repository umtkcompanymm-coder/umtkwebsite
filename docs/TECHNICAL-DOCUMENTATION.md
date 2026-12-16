# UMTK Real Estate — Technical Documentation (စနစ်၏ အတွင်းပိုင်း တည်ဆောက်ပုံ)

> **ရည်ရွယ်ချက်** — လက်ရှိ run နေသော Web App ၏ Internal Architecture (အတွင်းပိုင်း
> တည်ဆောက်ပုံ) နှင့် System Workflow (အလုပ်လုပ်ပုံ) ကို beginner နားလည်လွယ်အောင်
> တစ်ဆင့်ချင်း ရှင်းပြရန်။
>
> **စစ်ဆေးရင်းမြစ် (source of truth)** — ဤစာတမ်းသည် အောက်ပါ လက်ရှိ code နှင့် setting
> ဖိုင်များကို တိုက်ရိုက် စစ်ဆေး၍ ရေးထားသည်။ ခန့်မှန်း မပါပါ။
>
> - `client/package.json` · `server/package.json` · root `package.json` · `.nvmrc`
> - `client/src/App.jsx` · `client/src/main.jsx` · `client/src/api.js` · `client/src/context/*`
> - `client/vite.config.js`
> - `server/src/index.js` · `server/src/db.js` · `server/src/middleware/{auth,csrf,upload}.js`
> - `server/src/routes/**` (mount စာရင်းနှင့် router များ)
> - `server/src/schema.sql` (CREATE TABLE ၅၂ ဇယား) · `server/src/migrations/001…046`
> - `server/.env.example` · `server/ecosystem.config.cjs` · `deploy/nginx-realestate.conf` · `deploy/re-app@.service`
> - `shared/{roles,permissions-catalog,schemas,themeShades,…}.js`
> - `README.md` · `docs/PROJECT-GUIDE.md`
>
> **မပြင်ထားသော အချက်** — ဤစာတမ်း ဖန်တီးရာတွင် လက်ရှိ code / DB / setting ကို
> မည်သို့မျှ မပြင်ခဲ့ပါ။ ဖိုင်အသစ် `docs/TECHNICAL-DOCUMENTATION.md` နှင့်
> `docs/CODE-CHANGELOG.md` မှတ်တမ်း entry သာဖြစ်သည် (§1.① အရ)။

---

## 0. Beginner အတွက် အကျဉ်းချုပ် (30 seconds)

ဤ Web App သည် **"တစ်ခု ပြု · တစ်ခုလုံး အလုပ်လုပ်"** ပုံစံ Monolithic Web App
(SPA + REST API) ဖြစ်သည်။

- **မျက်နှာပြင် (Frontend)** က React ဖြင့် ရေးထားသော Single-Page Application (SPA)
  ဖြစ်သည်။ Page တစ်ခု ဖွင့်တိုင်း browser က အပြင် HTML ကို ပြန်မဆွဲဘဲ JavaScript
  တစ်ခုတည်းကို run ပြီး မျက်နှာပြင် ပြောင်းသည်။
- **ဦးနှောက် (Backend)** က Node.js + Express API server ဖြစ်သည်။ မျက်နှာပြင်က
  တောင်းဆိုမှု (Request) ပို့လိုက်လျှင် database နှင့် စကားပြော၍ အဖြေ (Response) ပြန်ပေးသည်။
- **မှတ်ဉာဏ် (Database)** က PostgreSQL ဖြစ်သည်။ အိမ်ခြံမြေ၊ user၊ client၊ transaction
  စသည့် အချက်အလက်အားလုံးကို ဇယား (table) များဖြင့် သိမ်းသည်။
- **Production တွင်** server တစ်ခုတည်းက API ရော၊ built frontend (`client/dist`) ရော
  ကျွေးသည်။ Nginx က အပြင်ဘက်မှ HTTPS နှင့် reverse proxy လုပ်ပေးသည်။

```text
Browser (React SPA)
   │  fetch('/api/...', credentials → cookies ပါ)
   ▼
Express API (Node.js :3001)  ── server/src/index.js
   │  middleware: helmet → cors → csrf → ipBan → requireAuth → requirePerm
   ▼
routes/*.js (business logic) ──► lib/*.js (pure/helper logic)
   │
   ▼
PostgreSQL (pg Pool, server/src/db.js)
   ▲
uploads/ (ဓာတ်ပုံ/ဗီဒီယို/စာရွက် ဖိုင်များ — disk ပေါ်တွင်)
shared/ (client + server နှစ်ဖက် သုံးသော တူညီသော ကုဒ်)
```

---

## 1. Overall Architecture (စနစ်၏ အကြီးတည်ဆောက်ပုံ)

### 1.1 ဘယ် Architecture နည်း (Architecture Pattern)

တရားဝင်အားဖြင့် ဤပုံစံသည် —

| အရာ | အမည် (English) | ဤ project တွင် အမှန်တကယ် ရှိသည် |
|---|---|---|
| Frontend အမျိုးအစား | Single-Page Application (SPA) | ✅ React + React Router DOM — URL ပြောင်းတိုင်း page ပြန်မတင်ပါ |
| Frontend ↔ Backend ဆက်သွယ်ပုံ | REST API (JSON over HTTP) | ✅ `client/src/api.js` က `fetch` ဖြင့် `/api/...` ခေါ်သည် |
| Backend အမျိုးအစား | Monolithic API server (Express) | ✅ `server/src/index.js` ဖိုင်တစ်ခုတည်းက app ဝင်ပေါက် |
| Database | Relational DB (PostgreSQL) | ✅ `pg` Pool + raw SQL (`query` / `q1`) |
| Code စီစဉ်ပုံ | Monorepo (သို့သော် npm workspaces မဟုတ်) | ⚠️ root `package.json` တွင် `"workspaces": []` — `client/` · `server/` · `shared/` သည် သီးခြား folder ၃ ခု; root တွင် `zod` သာ တပ်ထားသည် |
| Rendering | CSR + Home shell prerender (hybrid) | ✅ အခြား page = client-side render; Home (`/`) မှာ server က static shell ကို HTML ထဲ ထည့်ကျွေး၍ React က `hydrateRoot` လုပ်သည် (`main.jsx`) |

> **Next.js မဟုတ်ပါ။ Vue မဟုတ်ပါ။** Server-side rendering framework မသုံးပါ။
> Server က HTML shell ကို ကျွေးပြီး ကျန်တာကို browser ၏ React က ဆက်လုပ်သည် (CSR)။
> Home page shell သာ server-side injection ရှိသည် (`server/src/home-shell-parts.js` +
> `home-preloads.js` — brand name, theme color, preload tag များ)။

### 1.2 Frontend ↔ Backend ↔ Database ချိတ်ဆက်ပုံ

```text
┌──────────────────────────────────────────────────────────────┐
│  BROWSER                                                      │
│  React SPA (client/src/main.jsx → App.jsx)                    │
│  · Routes · Context (Auth/Lang/Settings/Favorites)            │
│  · api.js (fetch wrapper, CSRF header, timeout, ?lang=)       │
└───────────────┬──────────────────────────────────────────────┘
                │  HTTP JSON + Cookie (re_session, re_csrf)
                │  Dev: Vite proxy :5173 → :3001
                │  Prod: same-origin (server က dist ကိုပါ ကျွေး)
                ▼
┌──────────────────────────────────────────────────────────────┐
│  EXPRESS SERVER  server/src/index.js  (:3001)                 │
│  helmet → CORS whitelist → JSON parser → compression          │
│  → csrfProtect → ipBanGuard → /api/* (no-store cache header)  │
│  → requireAuth → requirePerm → route handler                  │
│  → lib/*.js helper → db.js query()/q1()                       │
└───────────────┬───────────────────────────┬──────────────────┘
                │ SQL ($1,$2 parameter)      │ ဖိုင် ဖတ်/ရေး
                ▼                            ▼
      ┌───────────────────┐        ┌──────────────────────┐
      │ PostgreSQL        │        │ server/uploads/      │
      │ settings/users/   │        │ photo/video/document │
      │ properties/...    │        │ brand/               │
      └───────────────────┘        └──────────────────────┘
                ▲
                │ shared/ ကို server ရော client ရော import လုပ်သည်
      ┌───────────────────┐
      │ shared/ modules   │  roles · permissions-catalog ·
      │ (zod schemas etc) │  schemas · themeShades · security-settings
      └───────────────────┘
```

### 1.3 Data Flow Diagram (အချက်အလက် စီးဆင်းပုံ)

#### (a) ပုံမှန် ဖတ်ခြင်း — စာရင်းကြည့်ရန် (READ)

```mermaid
sequenceDiagram
    participant U as User (browser)
    participant F as React Page
    participant A as api.js
    participant S as Express route
    participant D as PostgreSQL
    U->>F: စာမျက်နှာ ဖွင့် / filter ပြောင်း
    F->>A: api.get('/api/properties?...')
    A->>S: GET + Cookie: re_session + re_csrf
    S->>S: helmet/cors/csrf → requireAuth → requirePerm
    S->>D: SELECT ... WHERE is_active ($1,$2)
    D-->>S: rows (JSON အဖြစ်)
    S-->>A: 200 { rows / data }
    A-->>F: Promise resolve
    F->>F: setState → React re-render (မျက်နှာပြင် ပြောင်း)
```

#### (b) ပြင်ဆင်ခြင်း — စာရင်းသိမ်းရန် (WRITE)

```mermaid
sequenceDiagram
    participant U as User
    participant F as React Form
    participant A as api.js
    participant S as Express route
    participant D as PostgreSQL
    U->>F: ဖြည့် → "သိမ်း" နှိပ်
    F->>F: client validation (မပြည့်လျှင် မပို့)
    F->>A: api.post('/api/properties', {...})
    A->>A: ensureCsrf() + X-CSRF-Token header တပ်
    A->>S: POST + JSON body
    S->>S: csrfProtect → requireAuth → requirePerm('properties.create')
    S->>D: INSERT ... RETURNING *
    S->>S: history / activity log မှတ် (ရှိလျှင်)
    S-->>A: 201 Created
    A-->>F: အောင်မြင်
    F->>F: toast ပြပြီး detail/list သို့ သွား
```

#### (c) ဖိုင်တင်ခြင်း (UPLOAD)

```text
MediaUploader (client component)
  → api.js XHR upload (progress % ပြ)
  → POST /api/media/... (multer middleware)
  → magic-byte စစ် (ပုံအစစ် ဟုတ်/မဟုတ်) → sharp ဖြင့် WebP thumb ထုတ်
  → disk: server/uploads/photo|video|document/
  → DB: property_media / client_media / transaction_media row ထည့်
```

---

## 2. Technology Stack (နည်းပညာ စာရင်း + Version)

> အောက်ပါ version အားလုံးသည် လက်ရှိ `package.json` ဖိုင်များမှ တိုက်ရိုက် ကောက်ထားသည်။
> `^` ဆိုသည်မှာ "ထိုအထက်ပိုင်း patch/minor လက်ခံသည်" ဟု npm က သတ်မှတ်သည်။

### 2.1 Runtime

| အရာ | Version | ရင်းမြစ် |
|---|---|---|
| Node.js | `>=22.22.0` (`.nvmrc` = `24`) | client/server `engines` · root `.nvmrc` |
| npm workspaces | မသုံးပါ (`"workspaces": []`) | root `package.json` |

### 2.2 Frontend (`client/package.json`)

| နည်းပညာ | Version | ဘာလုပ်သလဲ |
|---|---|---|
| **React** | `^18.3.1` (+ `react-dom`) | UI တည်ဆောက်ရန် |
| **React Router DOM** | `^7.18.7` | URL → Page routing (§3) |
| **Vite** | `^7.3.8` (@vitejs/plugin-react `^4.3.1`) | Dev server (:5173) + Production build |
| **Leaflet** | `^1.9.4` + `leaflet-draw ^1.0.4` | မြေပုံ + polygon ဆွဲခြင်း |
| **Recharts** | `^2.12.7` | Admin dashboard/chart များ |
| **@turf/area, helpers, point-on-feature** | `^6.5.0` | ဧရိယာ တွက်ချက်ခြင်း |
| **Zod** | `^4.6.7` | shared schema validation (`shared/schemas.js`) |
| Vitest `^4.1.12` · jsdom `^30` · Testing Library · MSW | dev only | Unit/UI test |

- **ဘာသာစကား:** JavaScript (`.js` / `.jsx`) သာ — **TypeScript မသုံးပါ။**
  Typing အတွက် `api.js` ထိပ်တွင် JSDoc `@typedef` များသာ ရေးထားသည်။
- **CSS Framework မသုံးပါ:** Tailwind CSS လည်း မရှိ၊ Bootstrap လည်း မရှိ။
  Custom CSS ၅ ဖိုင် (`base.css` 2066 lines · `site.css` 2904 · `admin.css` 2868 ·
  `map.css` 1700 · `premium.css` 249) — အားလုံး `client/src/styles/` တွင်။

### 2.3 Backend (`server/package.json`)

| နည်းပညာ | Version | ဘာလုပ်သလဲ |
|---|---|---|
| **Express** | `^4.22.3` (+ `express-async-errors`) | HTTP server / routing |
| **pg** | `^8.12.0` | PostgreSQL driver (`db.js` Pool) |
| **jsonwebtoken** | `^9.0.2` | JWT sign/verify (7 ရက်) |
| **bcryptjs** | `^2.4.3` | Password hash (§6) |
| **multer** | `^1.4.5-lts.1` | File upload (`middleware/upload.js`) |
| **helmet ^8.3.0 · cors ^2.8.5 · compression ^1.8.1** | — | Security header / CORS / gzip |
| **exceljs ^4.4.0** | — | Excel import/export |
| **puppeteer ^25.5.0** | — | Headless Chrome ဖြင့် PDF ထုတ် |
| **pdf-lib ^1.17.1 · pdfkit ^0.19.1** | — | PDF helper |
| **sharp ^0.35.4** | — | ပုံ resize/WebP/watermark |
| **nodemailer ^10.3.0** | — | SMTP email (OTP, reset) |
| **ioredis ^6.0.0** | optional | Redis ရှိလျှင် rate-limit/cache ကို multi-instance သုံး |
| **dotenv ^16.4.5** | — | `.env` load (သို့သော် `lib/loadEnv.js` က override logic ထပ်ထားသည်) |
| **megajs ^1.3.10** | — | MEGA cloud backup |
| **qrcode ^1.5.4** | — | TOTP QR ထုတ် |
| **zod ^4.6.7** | — | shared/ schema |

### 2.4 အခြား

| အရာ | အသေးစိတ် |
|---|---|
| PWA | `client/public/sw.js` service worker + manifest — ဖုန်းတွင် App လိုတပ်နိုင်သည် |
| Fonts | Pyidaungsu (Myanmar) — latin+myanmar WOFF2 subset + TTF fallback; PDF အတွက် `server/assets/fonts/` |
| Maps tiles | OpenStreetMap / Esri (Leaflet) — API key မလို |
| Test | Server: `node --test` (938 tests ခန့်) · Client: Vitest (292 tests ခန့်) · Browser: Playwright |
| CI | `.github/workflows/ci.yml` · `lighthouse.yml` |

---

## 3. Frontend Structure (မျက်နှာပြင် တည်ဆောက်ပုံ)

### 3.1 ဝင်ပေါက် (Entry Point)

```text
client/index.html
  └→ client/src/main.jsx        ← အလုပ်စသည် (bootBrand → font load → render)
       └→ <BrowserRouter>
            └→ LangProvider → SettingsProvider → AuthProvider
                 → FavoritesProvider → ConfirmProvider → App
                 └→ client/src/App.jsx   ← Route အားလုံး သတ်မှတ်ရာ
```

`main.jsx` ၏ အလုပ်များ: (၁) server ထည့်ပေးသော `<meta name="re-brand">` သို့မဟုတ်
localStorage cache မှ brand/theme ကို React မတင်မီ apply လုပ်ခြင်း (flash ကာကွယ်ရန်),
(၂) Pyidaungsu font ကို `document.fonts.load()` ဖြင့် ကြိုစောင့်ခြင်း (CLS 0 ရန်),
(၃) service worker register, (၄) Home shell ရှိလျှင် `hydrateRoot`, မရှိလျှင် `createRoot`။

### 3.2 Routing System (URL → Page)

Routing ကို `react-router-dom` ဖြင့် `App.jsx` ဖိုင်တစ်ခုတည်းတွင် သတ်မှတ်ထားသည်။
Page အများစုမှာ `lazy()` code-splitting ဖြစ်သည် — စာမျက်နှာ ဖွင့်မှ chunk ကို ဆွဲသည်။

**Route အုပ်စု ၄ ခု:**

| အုပ်စု | လမ်းကြောင်း (path) | Layout | Guard |
|---|---|---|---|
| Public website | `/` အောက် — Home, `/properties`, `/properties/:id`, `/favorites`, `/account`, `/about`, `/privacy`, `/wanted`, `/knowledge`, `/loan-calculator`, `/compare`, `/agents`, `/agent/:id`, `/ad/:placement` | `SiteLayout` (header/footer) | မလို (public) |
| Login | `/login` · `/reset-password` · `/portal/login` → `/login` redirect | မရှိ | မလို |
| Admin webapp | `/app` အောက် — dashboard, properties(+new/:id/edit), map, transactions, agents, clients, reports, ai, sales-stats, admin, security, chat, inquiries, settings, backup, knowledge, chatbot, announcements, testimonials, translations, broadcasts… | `AdminLayout` (sidebar) | `RequireAuth` + route တိုင်းတွင် `RequirePerm 'xxx.yyy'` |
| Agent Portal | `/portal` အောက် — dashboard, properties(+new/:id/edit), import, inquiries, settings, help | `PortalLayout` | `RequireAgent` (role = `agent` သာ) |

Guard component ၃ မျိုးရှိသည် (`App.jsx`):
`RequireAuth` (login မဝင်ရသေးလျှင် `/login`) ·
`RequireAgent` (agent မဟုတ်လျှင် `/app`) ·
`RequirePerm` (permission မရှိလျှင် `/app` dashboard)။
မှတ်ချက် — Frontend guard သည် **အပြင်အဆင်သက်သက်** ဖြစ်သည်; server က
`requireAuth`/`requirePerm` ဖြင့် ထပ်စစ်သည် (§4, §6)။ Guard ကို ကျော်လွန်မရပါ။

### 3.3 Page တစ်ခုချင်းစီ (Folder အလိုက်)

| Folder | Page အရေအတွက်* | အဓိက Page များ | ဘယ်သူသုံးသလဲ |
|---|---|---|---|
| `pages/public/` | ၁၅ | Home, Listing, SitePropertyDetail, AgentsDirectory, AgentProfile, SiteKnowledge, SiteAbout, SitePrivacy, SiteWanted, LoanCalculator, ComparePage, FavoritesPage, AccountPage, PlacementPage, SiteLayout | အများပြည်သူ (customer) |
| `pages/admin/` (+ `admin/panel/`) | ၃၇ + ၁၁ (`panel/`) | Dashboard, Properties, PropertyForm, PropertyDetail, MapPage, Transactions, Clients, Agents, Reports, SalesStats, MarketWatch, Knowledge, InquiriesPage, ChatInbox, AiPage, SettingsPage, AdminPanel, BackupPage, Announcements, Testimonials, Translations, SuperAdminSecurity… | ဝန်ထမ်း/Admin (role + permission လို) |
| `pages/portal/` | ၇ | PortalDashboard, PortalListings, PortalInquiries, PortalSettings, PortalSocialImport, PortalHelpPage, PortalLayout | ပြင်ပ Agent (role=`agent`) |
| `(root)` | ၂ | Login, ResetPassword | အားလုံး |

\* test `.test.jsx` များ မပါသော `.jsx` ဖိုင် အရေအတွက်။ စုစုပေါင်း page `.jsx` **၇၂ ဖိုင်** (public ၁၅ + admin ၄၈ + portal ၇ + root ၂; `admin/panel/` ၁၁ ဖိုင်ပါ ပါ) — 2026-12-15 တွင် source မှ တိုက်ရိုက် ရေတွက်ထားသည်။

### 3.4 Component တစ်ခုချင်းစီ၏ လုပ်ဆောင်ချက် (အကျဉ်းချုပ်)

`client/src/components/` တွင် reusable component **၇၆ ဖိုင်** (top-level ၇၅ + `portal/` အောက် ၁ ခု — `PortalCharts.jsx`; test မပါသော `.jsx`) ရှိသည် (2026-12-15 တိုက်ရိုက်ရေတွက်)။
အရေးကြီးသော အုပ်စုများ:

| အုပ်စု | Component များ | အလုပ် |
|---|---|---|
| Layout | `AdminLayout` · (SiteLayout က pages ထဲတွင်) | Sidebar/header/footer အခွံ |
| Map | `SiteMap` · `MapDrawer` · `MapSearchBox` · `MapLayerToggle` · `PlotsLayer` · `ParcelDrawEditor` · `MapBoundaryToggle` | Leaflet မြေပုံ, polygon ဆွဲ, ကွက်အလွှာ ပြရန် |
| Property | `PropCard` · `AdCard` · `MediaUploader` · `CoverPosModal` · `Lightbox` · `PropertySocialLinks` | စာရင်းကတ်, ပုံတင်, cover ရွေး |
| Form/Dialog | `Modal` · `ConfirmDialog` · `PasswordConfirm` · `MoneyInput` · `SearchableSelect` · `ListEditor` | ဖောင်/အတည်ပြုရန် UI |
| Feedback | `Toast` · `ErrorBoundary` · `EmptyState` · `Skeleton` · `AuthLimitNotice` | အောင်မြင်/အမှား ပြရန် |
| Notification/Chat | `NotificationsBell` · `CustomerBell` · `ChatAlerts` · `LiveChatPanel` · `AIChatWidget` | ခေါင်းလောင်းနှင့် live chat |
| Misc | `Pagination` · `Icons`/`IconImg` · `LangSwitch` · `ThemeBar` · `ImgFallback` · `TurnstileBox` (CAPTCHA) | အသုံး အထောက်အပံ့ |

ထင်ရှားသော ဥပမာ — `Charts.jsx` (Admin, recharts) နှင့် `SiteLineChart.jsx`
(Public, dependency-free SVG) သည် homepage payload သေးစေရန် ရည်ရွယ်ချက်ရှိရှိ
ကွဲထားသည် (`docs/CODE-CHANGELOG.md` §1 `chart-line-math` divergence)。

### 3.5 State Management (အခြေအနေကို ဘယ်လို သိမ်းသလဲ)

**Redux / Zustand မသုံးပါ။** React **Context API + useState/useEffect** သာဖြစ်သည်။
Context ၄ ခုရှိသည် (`client/src/context/`):

| Context | ဖိုင် | သိမ်းသည့်အရာ | ရင်းမြစ် |
|---|---|---|---|
| AuthContext | `AuthContext.jsx` | login ဝင်ထားသူ (`user`), loading | `/api/auth/me` |
| LangContext | `LangContext.jsx` | ဘာသာစကား (MM/EN/ZH), `t('...')` | localStorage + `lang-*.js` |
| SettingsContext | `SettingsContext.jsx` | ကုမ္ပဏီအမည်/logo/theme/contact | `/api/settings` (30s cache) |
| FavoritesContext | `FavoritesContext.jsx` | customer ၏ အကြိုက်စာရင်း | server DB (`customer_favorites`) |

Page အတွင်း အခြေအနေများ (ဥပမာ properties list, filter) က `useState`/`useEffect`
ဖြင့် page တစ်ခုချင်းတွင် သိမ်းသည် — global store မရှိပါ။
Server မှ ဒေတာဆွဲခြင်းကို `client/src/api.js` (fetch wrapper) ကသာ လုပ်သည်:
timeout 40s (upload 90s–20min အလိုက်) · CSRF header · `?lang=` တပ်ခြင်း ·
401 ဖြစ်လျှင် `reauth` event ထုတ်၍ login ပြန်ပြစေခြင်း။

### 3.6 UI Design နှင့် Responsive Design

- **CSS:** custom CSS only (Tailwind/Bootstrap မရှိ) — `base.css` (shared) ·
  `site.css` (public) · `admin.css` (admin, lazy load) · `map.css` (Leaflet, lazy) ·
  `premium.css` (နောက်ဆုံး override layer)။
- **Dark Mode:** `<html class="dark-mode">` class ပြောင်းခြင်းဖြင့်။
- **Theme:** DB settings (`settings` table) မှ brand/accent အရောင်ကို CSS variable
  (`--brand`, `--accent`, `--brand-50…800`) အဖြစ် `shared/themeShades.js` က ထုတ်ပေးသည်။
- **Responsive:** `@media (max-width: …)` breakpoint များဖြင့် mobile/tablet/desktop
  ချိန်ညှိသည် (ဥပမာ `admin.css` တွင် 1024px / 860px / 640px / 560px / 520px)။
  `vite.config.js` တွင် build chunk ခွဲထားသည်: `react` · `router` · `leaflet` · `charts` · `vendor`။

---

## 4. Backend Structure (Server တည်ဆောက်ပုံ)

### 4.1 Server-Side Logic နေရာ

| ဖိုင်က ဘယ် | အလုပ်သဘော |
|---|---|
| `server/src/index.js` (1045 lines) | **App ဝင်ပေါက်** — Express app တည်ဆောက်, middleware စုစည်း, route အားလုံး mount, static file ကျွေးခြင်း, background job (`setInterval`) များ အားလုံး || `server/src/db.js` | PostgreSQL Pool + `query()`/`q1()` helper + read replica router |
| `server/src/middleware/auth.js` | JWT verify + DB session စစ် (`requireAuth`, `optionalUser`, `requireRole`, `requireAgent`, `signToken`) |
| `server/src/middleware/csrf.js` | Double-submit CSRF |
| `server/src/middleware/upload.js` | Multer config + content/magic-byte စစ် |
| `server/src/lib/*.js` (~၈၀ ဖိုင်) | Pure/helper logic — `permissions`, `mail`, `otpChannels`, `totp`, `pdf`, `excel`, `cloudBackup`, `rateLimit`, `publicCache`, `area`, `views`, `audit`, `retention`… |
| `server/src/workers/cpuWorker.js` | Worker thread (PDF/Excel/ပုံ ကြီးများ CPU pool) |

Layer စည်းမျဉ်း (enforced by `scripts/check-import-boundaries.mjs`):
`server/src/lib` → routes/middleware/index သို့ import မရ။ `lib/` သည် pure helper
အလွှာဖြစ်ပြီး UI/route နှင့် မချိတ်ရ။

### 4.2 API Endpoints (mount စာရင်း — `server/src/index.js` မှ တိုက်ရိုက်)

Mount စုစုပေါင်း **၄၀ ခု** (2026-12-15 တွင် `index.js` မှ တိုက်ရိုက် ရေတွက်ထားသည်): `/api/agentmail/webhook` raw-body ၁ + `/api/...` router ၃၇ + `/plots` serve router ၁ + `/plots` static ၁။ ထို့ပြင် route မဟုတ်သော `GET /api/health` (`index.js:522`) တစ်ခု ရှိသည်။

REST pattern: **GET** စာရင်း/အသေးစိတ် · **POST** အသစ်ဖန်တီး · **PUT/PATCH** ပြင် ·
**DELETE** ဖျက်။ အောက်တွင် mount prefix နှင့် အဓိက sub-route များကို ဖော်ပြသည်။
Sub-route အသေးစိတ်အားလုံးကို သက်ဆိုင်ရာ route ဖိုင် (ဥပမာ
`server/src/routes/properties/crud.js`) တွင် `router.get/post(...)` ဖြင့်
တိုက်ရိုက် ဖတ်နိုင်သည်။

| Prefix (`/api/...`) | Route ဖိုင် | အဓိက Sub-route များ (စစ်ဆေးတွေ့ရှိပြီး) |
|---|---|---|
| `/auth` | `routes/auth/{login,password,profile,totp,telegram,otp,session,index}.js` | `POST /login` · `POST /verify-otp` · `POST /resend-otp` · `POST /register` · `GET /captcha-config` · `POST /forgot-password` · `POST /reset-password` · `POST /verify-password` · `POST /change-password` · `POST /logout` · `GET /me` · `GET /csrf` · `PUT /profile` · `POST/DELETE /avatar` · `POST /totp/setup|confirm|method|disable` · `GET /telegram/link` · `POST /telegram/webhook|unlink` |
| `/properties` | `routes/properties/{index,list,crud,importExport,reports,shared}.js` | `GET /` (စာရင်း+filter) · `GET /:id` · `POST /` · `PUT /:id` · `DELETE /:id` · `GET /locations` · `GET /search-terms` · `POST /similar` · `GET /compare` · `GET/POST... /import` · `/export` · `/export/pdf` · `GET /reports` |
| `/public` | `routes/public/{index,listings,site,forms,agents,ai,media,shared}.js` | `GET /properties` · `GET /properties/:id` · `POST /properties/:id/report` · `GET /settings` · `GET /announcements` · `GET /knowledge` · `POST /knowledge/:id/view` · `GET /agents` · `GET /agents/:id` · `POST /inquiries` · `POST /wanted` · `POST /testimonials` · `POST /alerts` · `GET /stats` · `GET /regions` · `GET /region-trend` · `POST /ai/search` |
| `/clients` | `routes/clients.js` | CRM CRUD · `/follow-ups/...` · `/notes/...` · media |
| `/transactions` | `routes/transactions.js` | CRUD · media |
| `/admin` | `routes/admin/{index,users,groups,plans,inquiries,activity,alerts,system,wanted}.js` | `GET/POST/PUT/DELETE /users` · `/groups` · `/plans` · `GET /inquiries` · `PATCH /inquiries/:id/assign` · `POST /inquiries/:id/reply` · `GET /activity` · `GET /property-history` · `GET /db-health` |
| `/settings` | `routes/settings.js` | `GET /` (public 45 fields / admin full) · `PUT /` |
| `/agent/social-import` · `/admin/social-import` | `routes/socialImport.js` | Social import (agent portal / admin) မိတ္တူ |
| `/agents` · `/agent` | `routes/agents.js` · `routes/agent.js` | Agent directory CRUD · Portal (`/me`, own listings, inquiries) |
| `/media` | `routes/media.js` | Upload/list/delete media |
| `/ads` · `/announcements` · `/knowledge` · `/chatbot-faqs` · `/testimonials` | သက်ဆိုင်ရာ route ဖိုင် | CRUD |
| `/reports` · `/sales-stats` | `routes/reports.js` · `routes/salesstats.js` | Report aggregates · Excel import/export |
| `/backup` | `routes/backup.js` | Local/cloud (MEGA) backup & restore |
| `/locations` · `/maps` · `/boundaries` · `/plots` | … | နေရာ/မြေပုံ/နယ်နိမိတ်နှင့် QGIS plot layers |
| `/ai` | `routes/ai/*.js` | AI price estimate / content (§7 တွင် — external provider လိုသည်) |
| `/security` · `/system` · `/sessions` | … | IP ban (superadmin only) · system info/health · device sessions |
| `/favorites` · `/saved-searches` · `/customer` | customer account | အကြိုက်/သိမ်းထားရှာ/အသိပေး |
| `/help` · `/translations` · `/live-chat` · `/public/chat` | … | Help content · data i18n · website live chat (polling) |
| `/agentmail` + `/agentmail/webhook` | `routes/agentMail.js` | Agent email inbox (Svix webhook) |
| (non-API) `/robots.txt` · `/sitemap.xml` · `/api/health` | `index.js` | SEO + health check (`{ok, db, rateLimit, cpu}`) |

> မှတ်ချက် — `routes/properties.js` · `routes/auth.js` · `routes/public.js` စသည့်
> ၃ လိုင်းဖိုင်များသည် re-export သာ ဖြစ်သည်; အစစ်က subfolder ထဲတွင်ရှိသည်။

### 4.3 Request နှင့် Response ပုံစံ

```http
GET /api/properties?purpose=sale&township=ဗဟန်း&page=1
Cookie: re_session=<JWT>; re_csrf=<token>
Accept: application/json

→ 200 OK
{
  "rows": [ { "id": 123, "code": "…", "title": "…", "price": 1500, … } ],
  "total": 42, "page": 1
}
```

- Request body: JSON (`express.json({ limit: '20mb' })`) — `Content-Type: application/json`။
- State-changing request (POST/PUT/PATCH/DELETE) တိုင်းတွင် header
  `X-CSRF-Token: <re_csrf cookie တန်ဖိုး>` ပါရမည် (§6)။
- Response: JSON · header `Cache-Control: no-store` (`/api/*` အားလုံး)။
- Pagination: server က ကန့်သတ်ထားသည် (properties ≤500/page စသည်) — အကုန်ဆွဲမရှိပါ။

### 4.4 Business Logic နေရာ

Route ဖိုင်များက HTTP ကို ကိုင်တယ် (`req/res/next`)၊ `lib/*.js` က စစ်မှန်သော
တွက်ချက်မှု/စည်းမျဉ်းကို ကိုင်သည် — ဥပမာ:
`lib/area.js` (ဧရိယာ ပြောင်းလဲခြင်း) · `lib/permissions.js` (ခွင့်ပြုချက် ပေါင်းစပ်) ·
`lib/rateLimit.js` (login lock) · `lib/views.js` (unique visitor — bot/IP/day စစ်) ·
`lib/history.js` (ပြောင်းလဲမှု မှတ်) · `lib/publicCache.js` (public API 30s–5min cache) ·
`lib/pdf.js` + `pdf-html.js` (Chromium PDF) · `lib/excel.js` · `lib/mail.js` ·
`lib/cloudBackup.js` (MEGA) · `lib/readReplica.js` (SELECT ကို replica သို့)။

### 4.5 Error Handling (အမှား ကိုင်တွယ်ပုံ)

1. **Async error** — `express-async-errors` က route rejection အားလုံးကို central
   error handler သို့ ပို့ပေးသည် (connection မပျက်စေရန်)။
2. **Central handler** (`index.js` အောက်ဆုံး) — `LIMIT_FILE_SIZE` → 400 ·
   4xx (client အမှား) → ထို status + message အတိုင်း · 5xx → generic
   `{error: "Server error"}` ပြန်ပြီး အသေးစိတ်ကို **server log သာရေး**သည်
   (SQL detail/path ကို client သို့ မပြန် — H-4 fix)။
3. **Auth error** — 401 (session မရှိ/သက်တမ်းကုန် — cookie ရှင်း) · 403 (permission မရှိ/CSRF မကိုက်)။
4. **Unknown API path** — JSON 404 (`{error:'Not found'}`) — SPA HTML ပြန်မကျွေးပါ။
5. **Process safety net** — `unhandledRejection` ကို log သာလုပ်ပြီး ဆက်လည်ပတ်သည်;
   `uncaughtException` မှာ exit(1) လုပ်၍ process manager က ပြန်စောင့်သည်။

---

## 5. Database Structure (PostgreSQL)

### 5.1 Database အမျိုးအစား + ချိတ်ဆက်ပုံ

- **PostgreSQL ≥ 13** (README). Driver `pg` Pool (`server/src/db.js`):
  `max: 20` (env `PG_POOL_MAX`) · idle 30s · connection timeout 10s။
- Query ပုံစံ: parameterized SQL (`$1, $2 …`) — `query(text, params)` / `q1()` (first row)။
  ORM မသုံးပါ — raw SQL ဖြစ်သည်။
- Optional: `DATABASE_REPLICA_URL` ထားလျှင် SELECT များကို read replica သို့ router လုပ်သည်
  (`readQuery`/`readQ1`); မထားလျှင် primary သာဖြစ်သည်။
- **Schema canonical** = `server/src/schema.sql` (CREATE TABLE ၅၂ ဇယား)။
  Migration ဖိုင် `001_initial_schema … 046_free_plan_unlimited` (folder ၄၆ ခု၊ `007` မရှိ)
  နှင့် ညီရမည် — `test/schema-sync.test.js` က guard လုပ်သည်။
  TABLE တည်ဆောက်ခြင်းကို `npm run setup` (`src/setup.js`) က idempotent လုပ်သည်။

### 5.2 Tables အားလုံး (၅၂ ဇယား — `CREATE TABLE` စာရင်း)

| အုပ်စု | Tables | အဓိက Field များ |
|---|---|---|
| Setting | `settings` | `key` (PK, TEXT) · `value` (TEXT) — brand/theme/SMTP key အားလုံး key-value |
| Auth/User | `users` · `user_groups` · `user_sessions` · `device_tokens` · `plans` · `plan_expiry_notifications` | `users`: id(PK), username(UNIQUE), password_hash, role, group_id→user_groups, permissions(TEXT[]), plan_id→plans, totp_*, otp_* |
| Audit/Security | `activity_logs` · `security_alerts_sent` · `ip_bans` | user_id→users · ip/action |
| **Property (အဓိက)** | `properties` · `property_media` · `property_history` · `property_view_log` · `property_reports` · `property_alerts` · `property_alert_sends` | properties: id, code(UNIQUE), title, type, status, purpose, price, area_*, township/region, latitude/longitude, polygon(JSONB), owner_user_id→users, created_by/updated_by→users |
| Customer | `customer_favorites` · `customer_saved_searches` · `customer_notifications` · `customer_broadcasts` | PK(user_id, property_id) · payload(JSONB) |
| CRM | `clients` · `client_notes` · `client_media` · `follow_ups` | clients: id, name, phone, status, budget_*, assigned_to→users |
| Transaction | `transactions` · `transaction_media` | property_id→properties · client_id→clients · kind(sale/rent) · commission |
| Inquiry | `inquiries` · `inquiry_replies` · `lead_unlocks` | property_id · client_id · assigned_to/assigned_by→users |
| Content | `announcements` · `knowledge` · `knowledge_files` · `knowledge_view_log` · `testimonials` · `wanted_listings` · `help_overrides` · `help_section_views` | public website အကြောင်းအရာ |
| Agent/Ad | `agents` · `ads` | agent directory · စာရင်းကြော်ငြာ (FB စသည်) |
| Stats | `sales_stats` · `backups` | မြို့နယ်×နှစ် ဈေးစာရင်း · backup မှတ်တမ်း |
| Plot/QGIS | `plot_layers` · `plot_layers_backup` · `plot_import_log` | GeoJSON ကွက်အလွှာ (style/bbox/feature_count) |
| Chat | `chat_threads` · `chat_messages` · `chat_presence` · `chat_thread_events` · `chatbot_faqs` · `chatbot_logs` | Live chat + AI FAQ |

> `properties`, `users`, `clients` စသည့် အဓိက ဇယားများတွင် column ၃၀–၆၀ ကျော်
> ပါဝင်သည်။ အပြည့်အစုံကို `server/src/schema.sql` တွင် တိုက်ရိုက် ဖတ်ပါ။

### 5.3 ER Diagram (အဓိက ဆက်နွယ်မှုများ — FK)

```mermaid
erDiagram
    user_groups ||--o{ users : "id = group_id"
    plans ||--o{ users : "id = plan_id"
    users ||--o{ user_sessions : "device/session"
    users ||--o{ properties : "created_by / owner_user_id"
    users ||--o{ clients : "assigned_to"
    properties ||--o{ property_media : "property_id CASCADE"
    properties ||--o{ property_history : "property_id CASCADE"
    properties ||--o{ transactions : "property_id CASCADE"
    properties ||--o{ inquiries : "property_id SET NULL"
    properties ||--o{ customer_favorites : "property_id CASCADE"
    clients ||--o{ client_notes : "client_id CASCADE"
    clients ||--o{ client_media : "client_id CASCADE"
    clients ||--o{ follow_ups : "client_id CASCADE"
    clients ||--o{ transactions : "client_id SET NULL"
    transactions ||--o{ transaction_media : "transaction_id CASCADE"
    inquiries ||--o{ inquiry_replies : "inquiry_id CASCADE"
    users }o--o{ properties : "customer_favorites (PK user+property)"
    knowledge ||--o{ knowledge_files : "knowledge_id CASCADE"
```

**Primary Key (PK):** ဇယားအများစုတွင် `id SERIAL PRIMARY KEY` (auto-increment)။
Composite PK: `customer_favorites(user_id, property_id)`, `property_alert_sends(alert_id, property_id)`။
`settings` တွင် `key` (TEXT) က PK ဖြစ်သည်။

**Foreign Key (FK):** `REFERENCES … ON DELETE CASCADE|SET NULL` —
ဥပမာ property ဖျက်လျှင် `property_media`/`property_history`/`transactions` ပါ လိုက်ဖျက်သည်
(CASCADE); user ဖျက်လျှင် `created_by` ကို `SET NULL` ပြန်ချသည် (စာရင်း မပျက်စေရန်)။

### 5.4 သိမ်းဆည်းခြင်း / ပြန်ထုတ်ခြင်း လုပ်ငန်းစဉ်

```text
ရေး (INSERT/UPDATE):
  route handler → zod/shared schema စစ် (ရှိလျှင်) → SQL query($1..)
  → success: history.js က property_history row ထည့် + audit.js က activity_log ထည့်
  → publicCache.invalidatePublic() (public စာရင်း cache clear)

ဖတ် (SELECT):
  route handler → query()/readQuery() → rows ပြန်
  → public read-only endpoint များတွင် in-memory/Redis cache (30s–5min TTL)
  → admin login ဝင်ထားလျှင် cache မသုံး (secrets မပေါက်စေရန်)

ဖိုင် (media):
  disk uploads/ + DB row (metadata) နှစ်ခုလုံး
  photo အချို့တွင် base64 data column ကိုပါ သိမ်းထားပြီး disk ပျောက်လျှင်
  /uploads/photo/:file က DB fallback ဖြင့် ကျွေးသည် (index.js serveDbPhoto)
```

---

## 6. Authentication & Security (လုံခြုံရေး)

### 6.1 Login / Register စနစ်

- **Login:** `POST /api/auth/login` — username/password → bcrypt compare
  (`bcrypt.hash(password, 10)` ဖြင့် သိမ်းသည်; plain text လုံးဝ မသိမ်းပါ)။
  အောင်မြင်လျှင် JWT ထုတ်၍ **httpOnly cookie `re_session`** ဖြင့် ပြန်ပေးသည်။
  JWT payload: `{id, username, role, full_name, jti}` · သက်တမ်း **၇ ရက်** ·
  `jti` တစ်ခုစီကို `user_sessions` table တွင် မှတ်သည် (device/session စာရင်း)။
- **2FA (နှစ်ဆင့် အတည်ပြု):** Email OTP / SMS OTP / Telegram OTP / Authenticator (TOTP) —
  login အောင်ပြီးနောက် `otp_required` ပြန်ပြီး `POST /verify-otp` ဖြင့် အတည်ပြုမှ session ရသည်။
  OTP မှား ၃ ကြိမ်ပြည့်လျှင် code ပျက်သည် (`otp_attempts`)။ "Remember device" token
  (`device_tokens`, hash သိမ်း, ၃၀ ရက်) ရှိလျှင် trusted device တွင် OTP ကျော်နိုင်သည်။
- **Register:** `POST /api/auth/register` (rate-limited + CAPTCHA Turnstile optional)
  → agent/customer အကောင့် ဖန်တီး။ Admin က users ကို `/api/admin/users` မှ စီမံသည်။
- **Password reset:** `POST /forgot-password` (email link/token) → `POST /reset-password` ·
  login ဝင်ပြီးနောက် ပြောင်းရန် `POST /change-password` (ယခု session ကို keep လုပ်၍
  ကျန် session အားလုံးကို revoke လုပ်သည် — `revokeUserSessions` M-1 fix)။
- **Logout:** `POST /api/auth/logout` — server က session row ဖျက် + cookie clear
  (client JS က httpOnly cookie ကို ဖျက်၍ မရပါ — `AuthContext.jsx`)։
- **Idle timeout:** ၁၂ နာရီ လှုပ်ရှားမှုမရှိလျှင် session ပျက်သည် (sliding, `last_seen`)။

### 6.2 Session သို့မဟုတ် JWT

နှစ်မျိုးလုံး ပေါင်းထားသည် (hybrid):

| အပိုင်း | အသေးစိတ် |
|---|---|
| Token | JWT (HS256, `JWT_SECRET` env — အနည်းဆုံး ၃၂ လုံး မဟုတ်လျှင် server မတက်ပါ, fail-fast) |
| သိမ်းပုံ | httpOnly cookie `re_session` (XSS ဖြင့် JS က ဖတ်၍မရ — localStorage **မသိမ်း**) |
| Fallback | `Authorization: Bearer <token>` header ကိုလည်း လက်ခံသည် (script/test အတွက်) |
| Server စစ် | `requireAuth` — JWT verify + DB မှ user active + session row (`jti`) ရှိ/မရှိ + idle စစ် |
| Revoke | password ပြောင်း/reset, logout, device revoke တိုင်းတွင် DB session row ဖျက်လိုက်လျှင် token သေသည် |

### 6.3 User Roles နှင့် Permissions

**Role ၇ ခု** (`shared/roles.js` · `users.role` CHECK constraint နှင့် တူ):

```text
superadmin > admin > manager > staff > viewer · agent (Portal) · customer (Public)
```

**Permission (ခွင့်ပြုချက်) ၃၄ ခု** (`shared/permissions-catalog.js` — စာရင်းတစ်ခုတည်း; `ALL_PERMS.length = 34` ကို 2026-12-15 တွင် node ဖြင့် တိုက်ရိုက် အတည်ပြု):

```text
dashboard · properties.view/create/edit/delete(import admin only)/import/export · map.view
transactions.view/create/edit/delete · clients.view/create/edit/delete/export
reports.view/manage · history.view · activity.view
users.manage · groups.manage · locations.manage · agents.manage · settings.manage
announcements.manage · knowledge.manage · testimonials.manage · inquiries.manage
wanted.manage · chatbot.manage · chat.manage · backup.manage
```

- ထိရောက်သော permission = **group permission ∪ per-user permission** (`lib/permissions.js`)။
- `admin`/`superadmin` role ရရှိလျှင် အားလုံး ရသည်။ `*.delete` ခွင့်ပြုချက်များမှာ
  **admin-only** — user/group တွင် ပေးထားသည်တိုင် server က ငြင်းပယ်သည်။
- `superadmin` သာ Security page (IP ban, alert email) ကို စီမံနိုင်သည် (`requireSuperAdmin`)။
- Server middleware: `requireAuth` → `requirePerm('properties.view')` စစ်ဆင့်များ။
  Frontend `RequirePerm` သည် လှည့်စားရန် သက်သက်သာ ဖြစ်သည် — server စစ်ချက်က အမှန်။

### 6.4 API Security နှင့် Environment Variables

| ကာကွယ်မှု | ဘယ်မှာ | အလုပ် |
|---|---|---|
| **CSRF double-submit** | `middleware/csrf.js` | Server က `re_csrf` cookie ထုတ် → client က `X-CSRF-Token` header ဖြင့် ပြန်ပို့ → မကိုက်လျှင် 403 (Bearer client ကို ကင်းလွတ်) |
| **Helmet/CSP** | `index.js` | `script-src 'self'` စသည့် header; inline script ပိတ် |
| **CORS whitelist** | `index.js` | `SITE_URL`/`SITE_URLS` env မှ origin သာ (dev :5173 ကို non-production သာ) |
| **Rate limit** | `lib/rateLimit.js` (+ Redis optional) | login fail lock (၃ ကြိမ်မှား→၁ မိနစ် ကစလို့ တိုးတက်ပိတ်), register/IP limit |
| **IP ban** | `lib/ipBans.js` + `middleware` (`index.js`) | superadmin ပိတ်ထားသော IP/CIDR ကို တားဆီး |
| **Upload စစ်** | `middleware/upload.js` + `index.js` | multer file filter + magic-byte (HTML-as-PNG ငြင်း) + size limit (`MAX_UPLOAD_MB`, default 200) + nosniff + document guard (auth လို) |
| **Secrets encryption** | `lib/secretCrypto.js` | SMTP/Telegram/MEGA key များကို settings table တွင် AES-256-GCM ဖြင့် သိမ်း; key မရှိလျှင် fail-closed |
| **Captcha** | `lib/captcha.js` | Cloudflare Turnstile (register) |
| **Public PII guard** | public routes | customer inquiry မှ ဖုန်းနံပါတ် စသည်ကို public API တွင် မပြန် |

**Environment Variables** — အဓိက (`server/.env.example` + `server/src/lib/loadEnv.js`):

| Variable | အဓိပ္ပာယ် | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | **မဖြစ်မနေ** |
| `PORT` | API port | `3001` |
| `JWT_SECRET` | Token လျှို့ဝှက်သော့ (≥32 လုံး) | **မဖြစ်မနေ (prod)** |
| `MAX_UPLOAD_MB` | Upload အများဆုံး | `200` |
| `SITE_URL` / `SITE_URLS` | CORS whitelist origin | — |
| `TRUST_PROXY` | Nginx နောက်ကွယ်၌ real IP ရန် | (မထားလျှင် မယုံ) |
| `REDIS_URL` | (ရွေးချယ်နိုင်) multi-instance cache/rate-limit | memory fallback |
| `DATABASE_REPLICA_URL` | (ရွေးချယ်နိုင်) read replica | မရှိ → primary သာ |
| `DB_SSL` | Cloud DB (Neon/Supabase) | — |
| `SETTINGS_ENCRYPTION_KEY` | settings secrets ကုဒ်သော့ | dev တွင် auto-generate |
| `AGENTMAIL_API_KEY` / `AGENTMAIL_WEBHOOK_SECRET` | AgentMail inbox | မရှိလျှင် ပိတ် |

Client ဘက်တွင် `.env` မလိုသလောက် ဖြစ်သည် — `VITE_API_URL` optional
(relative path သုံးသောကြောင့် same-origin ဖြင့် အလုပ်လုပ်သည်)။
⚠️ **Secret များကို repo/log/chat ထဲ မရေးပါ** — `.env` နှင့် DB settings (encrypted) သာဖြစ်သည်။
`server/.env` သည် gitignore ဖြစ်သည်။

---

## 7. Complete System Workflow (အစမှ အဆုံး အလုပ်လုပ်ပုံ)

### 7.1 User တစ်ယောက် ဝင်ရောက်လာပုံ (Anonymous visitor — public website)

```text
1. Browser → GET /                                    (index.js)
2. Server → client/dist/index.html + Home shell prerender
            (brand name/theme/meta ကို HTML ထဲ ထည့်ပြီး ကျွေးသည်, brotli/gzip ချုံ့)
3. Browser → JS/CSS chunk များ ဆွဲ → React hydrateRoot (shell node ကို adopt)
4. React → GET /api/settings (brand/contact) + GET /api/public/… (စာရင်း/stats)
5. Screen ပေါ် → Home (hero, property grid, news, chart) ပြသည်
```

### 7.2 Login လုပ်ပုံ (Staff/Admin)

```text
1. User → /login တွင် username + password ဖြည့် → "ဝင်" နှိပ်
2. Frontend (AuthContext.login) → POST /api/auth/login
3. Server → rate limit စစ် → bcrypt.compare (password_hash)
   · မှားလျှင် fail tracker (lock တိုးတက်သွား) + 401/generic error
   · မှန်လျှင် 2FA ဖွင့်ထားလျှင် OTP ပို့ပြီး {otp_required:true} ပြန်
4. OTP အတည်ပြု (POST /verify-otp) → JWT ထုတ် (7d, jti အသစ်)
   → user_sessions row ထည့် → httpOnly cookie re_session + re_csrf rotate
5. Frontend → setUser → /app (AdminLayout) သို့ Navigate
6. နောက်ထပ် request တိုင်းတွင် cookie ပါသွားပြီး server က requireAuth စစ်သည်
```

### 7.3 အိမ်ခြံမြေစာရင်း အသစ်ထည့်ပုံ (Property Create — အပြည့်စုံ ဥပမာ)

```text
User Click: Admin → အိမ်ခြံမြေ → "+ အသစ်"
  → Frontend: PropertyForm render (PropertyForm.jsx)
  → User ဖြည့်: ခေါင်းစဉ် / အမျိုးအစား / ဈေးနှုန်း / မြို့နယ် / မြေပုံ polygon / ပုံများ
  → Frontend validation (checkRequiredFields) → မပြည့်လျှင် Toast ပြပြီး မပို့
  → "သိမ်း" နှိပ် → (password-confirm setting on လျှင် password ပြန်မေးသည်)
  → api.js: POST /api/properties  {title, type, price, township, polygon, …}
       headers: Cookie + X-CSRF-Token
  → Express: csrfProtect ✓ → requireAuth ✓ → requirePerm('properties.create') ✓
  → route: properties/crud.js → lib/propertyInsert.js
       → INSERT INTO properties … RETURNING *
       → code (ဥပမာ UM-…) ထုတ် (lib/codegen.js) → history မှတ်
  → Server: 201 {id, code, …} ပြန်
  → Frontend: toast "သိမ်းပြီးပါပြီ" → /app/properties/:id detail သို့ သွား
  → Public website: is_active + status='available' ဖြစ်လျှင် /api/public/properties တွင် ပေါ်လာသည်
```

ပုံတင်ခြင်းသည် သီးခြား step ဖြစ်သည်: `MediaUploader` → `/api/media` →
disk `uploads/photo/` + `property_media` row → card တွင် WebP thumb ပြသည်။

### 7.4 Customer မေးမြန်းချက် (Inquiry) စီးဆင်းပုံ

```text
Public user → Property detail တွင် InquiryForm ဖြည့် (အမည်/ဖုန်း/စာသား)
  → POST /api/public/inquiries
  → Server: inquiries row ထည့် (+ client_id ချိတ်/auto-create)
            routed_to ဆုံးဖြတ် (company / agent — ပိုင်ရှင် plan အလိုက်)
  → Admin: /app/inquiries ခေါင်းလောင်းပေါ် (inquiries.manage permission ရှိသူ)
  → Staff assign → reply (email/SMS via inquiry_replies) → status=new→contacted→closed
```

### 7.5 Agent Portal (ပြင်ပ အကျိုးဆောင်)

```text
Agent → /login (role=agent) → /portal (RequireAgent)
  → PortalListings: ကိုယ်ပိုင် စာရင်းသာ ကြည့်နိုင် (owner_user_id = me)
  → အသစ်ထည့်/ပြင် → POST /api/agent/... (requireAgent + own-check)
  → Plan quota (listing_limit / featured_limit — plans table + per-account override)
  → Direct contact ခွင့်ရှိလျှင် customer က agent ဖုန်းကို တိုက်ရိုက် မြင်ရသည်
```

### 7.6 Background Jobs (Scheduler — `index.js` start block)

Server boot လျှင် `setInterval` job များ အလိုအလျောက် စတင်သည်
(instance ၂ ခု ဖွင့်လျှင် scheduler leader-lock က job တစ်ခုတည်းသာ run စေသည်):

| Job | ကြိမ်နှုန်း | အလုပ် |
|---|---|---|
| Property alerts | ၁၀ မိနစ် | စာရင်းအသစ် ကိုက်ညီသူ subscriber များကို email/Telegram ပို့ |
| Follow-up reminders | ၁ နာရီ | ရက်ကျော်နေသော follow-up သတိပေး |
| Plan expiry reminders | ၁ နာရီ | plan ကုန်မည့် 30/7/1 ရက်ကျန် email |
| View log cleanup | ၆ နာရီ | `property_view_log` အဟောင်း ရှင်း |
| Audit log cleanup | ၂၄ နာရီ | `activity_logs` retention (default 365 ရက်) |
| Cloud auto backup | setting အလိုက် | MEGA သို့ backup (`startCloudAutoBackup`) |

---

## 8. Project Folder & File Structure

### 8.1 အမြင့်ပိုင်း မြေပုံ (Top-level)

```text
umtknewapp/                          ← repo root (Node >=22.22, .nvmrc=24)
├── client/                          ← Frontend (React + Vite SPA)
├── server/                          ← Backend (Express API + PostgreSQL)
├── shared/                          ← client+server နှစ်ဖက် သုံးသော module
├── docs/                            ← စာတမ်းများ (ဤဖိုင်လည်း ဤနေရာတွင်)
├── deploy/                          ← VPS/Nginx/systemd/backup script များ
├── scripts/                         ← Repo-level guard script များ
├── .github/workflows/               ← CI (ci.yml, lighthouse.yml)
├── AGENTS.md / CLAUDE.md            ← AI/developer စည်းမျဉ်း (မဖြစ်မနေ)
└── README.md                        ← setup + feature ခြုံငုံချက်
```

### 8.2 Folder တစ်ခုချင်းစီ၏ ရည်ရွယ်ချက်

| Folder | ရည်ရွယ်ချက် |
|---|---|
| `client/src/pages/public/` | Customer website စာမျက်နှာများ (login မလို) |
| `client/src/pages/admin/` (+ `panel/`) | Admin webapp စာမျက်နှာများ (sidebar tabs ၁၁ ခုရှိသော AdminPanel ကိုပါ ခွဲထား) |
| `client/src/pages/portal/` | ပြင်ပ Agent portal |
| `client/src/components/` | ပြန်သုံးနိုင်သော UI အစိတ်အပိုင်း (76 ခု) |
| `client/src/context/` | Global state — Auth, Lang, Settings, Favorites |
| `client/src/lib/` | Pure helper (test လွယ်) — `plots.js`, `permissions.js`, `i18nRuntime.js`, `dupRegistry.js`… UI import မရ (layer rule) |
| `client/src/styles/` | CSS ၅ ဖိုင် (base/site/admin/map/premium) |
| `client/public/` | `sw.js` (PWA), manifest, icons, `plots/` bundle |
| `server/src/routes/` | API route module အားလုံး (DOS ~၃၀ mount, subfolder များ) |
| `server/src/lib/` | Backend helper logic (DB/UI မှီခိုမှုမရှိ) |
| `server/src/middleware/` | `auth.js` · `csrf.js` · `upload.js` |
| `server/src/migrations/` | `001…046/{up,down}.sql` + `cli.js`/`runner.js` |
| `server/src/workers/` | CPU worker thread |
| `server/test/` | `node:test` API/security test (~၉၄၀) |
| `server/tests/` | Playwright browser/a11y test |
| `server/uploads/` | Media ဖိုင် (disk) — **gitignore**, DB backup နှင့် တွဲ backup လုပ်ရမည် |
| `server/scripts/` · `server/assets/` | PDF-audit/lighthouse script များ · Pyidaungsu font |
| `shared/` | `schemas.js` (zod) · `roles.js` · `permissions-catalog.js` · `themeShades.js` · `security-settings.js` · `help-chapters/perms.js` |
| `deploy/` | `setup.sh` (z.com VPS one-command) · `nginx-realestate.conf` · `re-app@.service` · PITR/watchdog/offsite backup script များ |
| `scripts/` (root) | `check-code-changelog.mjs` · `check-import-boundaries.mjs` · `check-settings-keys.mjs` · `jwt-rotate.mjs` |

### 8.3 အရေးကြီးဆုံး Code File များ + ချိတ်ဆက်ပုံ

```text
client/src/main.jsx
  → client/src/App.jsx ──(lazy import)──► pages/public/*, pages/admin/*, pages/portal/*
       │                                      │
       │                                      └→ components/* (UI အစိတ်အပိုင်း)
       └→ context/{Auth,Lang,Settings,Favorites}Context.jsx ──► shared/{roles,permissions-catalog,themes}
                                                    │
client/src/api.js ─────────────── HTTP ────────────►│
                                                    ▼
server/src/index.js ── mount ──► routes/auth/index.js → routes/auth/*.js
       │                      └─► routes/properties/index.js → {list,crud,importExport,reports}.js
       │                      └─► routes/public/index.js → {listings,site,forms,agents,ai,media}.js
       │                      └─► routes/{clients,transactions,settings,reports,…}.js
       ├─► middleware/{auth,csrf,upload}.js
       ├─► lib/{permissions,mail,otpChannels,pdf,excel,rateLimit,publicCache,…}.js
       └─► db.js ──► PostgreSQL (schema.sql ↔ migrations ↔ schema-sync.test.js)
shared/schemas.js ──► client ရော server ရော import (zod validate တူညီစေရန်)
server/src/home-shell-parts.js ──► Home.jsx + SiteLayout.jsx နှင့် byte-exact (guard test ရှိသည်, dupRegistry `ssr-home-shell`)
client/public/sw.js ──► lib/swAssets.js နှင့် inline မိတ္တူ (guard test ရှိသည်)
```

မှတ်သားရန် — အချို့ folder များတွင် **မိတ္တူကုဒ် (duplicate)** များရှိပြီး
`client/src/lib/dupRegistry.js` + `docs/CODE-CHANGELOG.md` §1 တွင်
`mirror` (တူရမည်) / `divergence` (ရည်ရွယ်ချက်ရှိ ကွဲ) / `external` (အခြား guard test ဖြင့်
ကာထားသည်) အဖြစ် မှတ်တမ်းတင်ထားသည်။ De-dup လုပ်မည်ဆိုလျှင် ထိုစာရင်းကို အရင်ဖတ်ပါ။

---

## 9. Deployment & Hosting (ဘယ်လို Run ထားသလဲ)

### 9.1 Development Environment (Local)

```text
cd server && npm start        → Express :3001  (API + DB)
cd client && npm run dev      → Vite :5173     (Frontend)
Browser → http://localhost:5173
  Vite proxy (/api, /uploads, /plots) → :3001 သို့ forward လုပ်သည် (vite.config.js)
```

### 9.2 Production Environment

```text
Browser (https://www.yourdomain.com)
   → Nginx :80/:443 (deploy/nginx-realestate.conf, Let's Encrypt SSL)
        ├→ /assets/*          → client/dist static (nginx တိုက်ရိုက်, immutable ၁ နှစ်)
        └→ / (ကျန်)           → reverse proxy → 127.0.0.1:3001 (upstream re_app)
                                   └→ Express: /api/* + client/dist static + SPA fallback
                                        └→ PostgreSQL (local/VPS) + disk uploads/
```

- **Process manager:** systemd unit `deploy/re-app@.service`
  (`systemctl enable --now re-app@3001`, instance ၂ ခုဆို `@3002`) —
  သို့မဟုတ် PM2 (`server/ecosystem.config.cjs`) ဖြင့်လည်း ရသည်။
- **z.com Cloud VPS အတွက်** one-command: `sudo bash deploy/setup.sh --domain yourdomain.com --with-ssl`
- **Server ၂ ခု (optional scaling):** Nginx upstream တွင် 3001+3002 — သို့သော်
  scheduler leader-lock · shared `UPLOAD_DIR` (volume) · Redis cache/rate-limit
  သုံးခုကို အရင် ပြင်ဆင်ပြီးမှ ဖွင့်ရမည် (comment တွင် မှတ်ထားသည်)။
- **Database pool:** `PG_POOL_MAX=20` · read replica optional · PgBouncer သုံးနိုင်သည် (`deploy/pgbouncer.ini`)။
- **Backup:** local backup (DB+uploads) + MEGA cloud + offsite dump/PITR script များ (`deploy/offsite-*.sh`, `pitr-*.sh`)။
- **Health/monitoring:** `GET /api/health` · watchdog script (`deploy/umtk-watchdog.sh`) · `umtk-alert.mjs`။

### 9.3 Build Process (တည်ဆောက်ပုံ)

```bash
cd client && npm run build     # → client/dist/ (index.html + hashed JS/CSS chunks)
                               #   chunk: react/router/leaflet/charts/vendor manualChunks
cd server && npm run setup     # DB မရှိလျှင် ဖန်တီး + schema + admin seed (idempotent)
cd server && npm run migrate   # migration တင်ရန်
cd server && npm start         # prod: dist ရှိလျှင် Express က တိုက်ရိုက် ကျွေးသည်
```

Dev နှင့် Prod ကွာခြားချက်: Dev တွင် Vite dev server (:5173) + proxy;
Prod တွင် build လုပ်ထားသော `client/dist` ကို Express (သို့မဟုတ် Nginx static) က ကျွေးသည်။
`server/.env` တွင် `NODE_ENV=production` ထားလျှင် localhost:5173 CORS whitelist မှ ဖယ်သည်
(`index.js` M-7 fix)။

---

## 10. အမြန် စစ်ဆေးနည်းများ (ဤစာတမ်းကို ဘယ်လို အတည်ပြုမလဲ)

| အချက် | Command | ထွက်ရမည့်အရာ |
|---|---|---|
| Client test | `cd client && npm test` | vitest pass (လက်ရှိ ~၂၉၂ tests) |
| Server test | `cd server && npm test` | node:test pass (လက်ရှိ ~၉၃၈ tests) |
| Schema sync | `cd server && npm run migrate:status` | migration 001–046 အခြေအနေ |
| Dub audit | `cd client && npm run dup:audit` | mirror/divergence registry အခြေအနေ |
| Import boundary | `node scripts/check-import-boundaries.mjs` | layer rule ချိုးဖောက်မှု မရှိ |
| Changelog guard | `node scripts/check-code-changelog.mjs --worktree` | မှတ်တမ်း entry ရှိမရှိ |

> ဤစာတမ်းသည် လက်ရှိ code ကို မပြင်ဘဲ ရေးထားသော **documentation သာဖြစ်သည်**။
> မည်သည့် feature ကိုမျှ အသစ်ထည့်/မပြောင်းပါ။ အနာဂတ်တွင် code ပြောင်းလျှင်
> `docs/CODE-CHANGELOG.md` §2 တွင် entry ထည့်ပြီး ဤစာတမ်းပါ လိုက်ညှိပါ။
