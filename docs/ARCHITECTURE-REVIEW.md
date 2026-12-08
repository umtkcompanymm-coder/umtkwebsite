# 🏗️ Architecture & Scalability Review — UMTK Real Estate

> **ဘာအတွက်လဲ** — ① coupling/cohesion ② 2×/3× တိုးလာလျှင် ခံနိုင်မလား + bottleneck ③ ပြင်ရ/ထည့်ရ လွယ်မလား
> (modifiability) ④ single point of failure (SPOF) — လေးချက်ကို **တိုင်းတာချက် ရှိသလောက်** ဖြင့် တစ်နေရာတည်း စုစည်းရန်။
>
> **နည်းလမ်း** — ကုဒ် **မ ပြင်ဘဲ** ဖတ်စစ်သည် (routes ၃၄ ဖိုင် ၁၆,၄၁၆ line · lib ၁၂,၂၉၈ line ·
> migrations ၄၃ · tests · deploy/nginx/systemd config) နှင့် ရှိပြီးသား တိုင်းတာချက် စာတမ်းများကို
> ပြန်သုံးသည်။ **ခန့်မှန်းချက် (projection) ကို တိုင်းတာချက်နှင့် ရောထွေး မ ရေးပါ** — ဘယ်ဟာ တိုင်းပြီး
> ဘယ်ဟာ ခန့်မှန်းချက်လဲ စာသားထဲ တိုက်ရိုက် မှတ်ထားသည်။
>
> **ရက်စွဲ** 2026-11-20 (မူလ စစ်ဆေးချက်) · **ပြန်တိုင်း/ပြင်ဆင်ချက်** 2026-11-25 · **အခြေခံ** local HEAD `2285536` ↔
> production `umtkrealestate.com` (Node 20.20.2 · VPS 118.27.151.191 · 2 vCPU · 3.9 GB) ·
> **အပလီကေးရှင်း ကုဒ်/DB မ ထိ** — ဤစာတမ်း အသစ် + ၂၀၂၆-၁၁-၂၅ တွင် ထည့်သည့် စောင့်ကြည့်ရေး/deploy script
> (`deploy/umtk-watchdog.sh` · `umtk-alert.mjs` · `umtk-nginx-collect.sh` + systemd units) သာ အသစ်။

---

## ၀။ အကျဉ်းချုပ် (တစ်မိနစ် ဖတ်ရန်)

| # | မေးခွန်း | အဆင့် | တစ်ကြောင်း အဖြေ |
|---|---|---|---|
| ① | Coupling / cohesion | **B−** | အလွှာ ဦးတည်ချက် မှန် (`routes → lib → db`) · **import edge ၁,၃၂၁ · circular dependency 0** · single-source ၄ ခု (`permissions-catalog` · `schemas` · `themeShades` · translatable-field list) နှင့် guard test များ ရှိ။ သို့သော် **route ဖိုင် ကြီး ၃ ခု** (AdminPanel 2,398 · `properties.js` 1,589 · `public.js` 1,418 line) နှင့် **i18n နှစ်ဘာသာ စာအုပ်** က အပြောင်းအလဲ တစ်ခုကို နေရာ များစွာ ထိစေသည်။ |
| ② | 2× / 3× scalability | **C+** | **အတိတ် traffic ကို မ တိုင်းနိုင်ခဲ့** — nginx access log က 2026-03-16 ကတည်းက 0 byte (ပိတ်ထား)၊ 2026-11-20 10:38 UTC တွင် ဖွင့်ပြီး **sample ၁၂ မိနစ် ၄၀ စက္ကန့် (760 s · 361 req)** သာ တိုင်းရသလောက် **0.47 rps = ceiling ၏ 0.22%** (peak **10 rps** = 4.7%) — **ထို sample တွင် ၂၄ နာရီ မ ပြည့်** (တစ်ရက် ပမာဏ — **§၂.၁.၃** တွင် ၄၄၄ req ဟု တိုင်းပြီ)။ ထို့ကြောင့် "လက်ရှိ peak ၏ ၂ ဆ" ဟု တိတိ မ ဆိုနိုင်ပါ — ceiling အချိုးအစား (rps) ဖြင့်သာ ခန့်မှန်းသည်။ တိုင်းထားသည့် ceiling: listing **~215 rps** (cache ပါ ~290) · `/` SSR **85 rps** ⇒ **၂ ဆ ဖြစ်လာလျှင် (~580 rps လိုမည်) 2 vCPU မ လုံ** — **vCPU 2 → 4 တိုးမှ ရ** (ကုဒ် မ ပြင်ဘဲ)။ **၃ ဆ traffic မှာ horizontal scale လိုပြီး ယခု ပိတ်ထားသည်** (in-process scheduler ၆ ခု · per-process cache · local disk — ၂၀၂၆-၁၁-၂၈ တွင် ပထမ ၂ ခု ✅ ကျပြီ · ကျန် local disk = B5 — ကုဒ် ပြီး · shared volume ရွှေ့ရုံ)။ ၃ ဆ **ဒေတာ** (property ~240) မှာ ပြဿနာ မ ရှိ (DB 20 MB · query အားလုံး <1 ms)။ |
| ③ | Modifiability | **B−** | ထည့်ရန် နေရာ (extension point) ရှင်းသည် — feature အသစ် တစ်ခုလျှင် ထိ ရမည့် နေရာ ၆–၈ ခု ကို ဇယား ဆွဲထားသည်။ ဒဏ်ပေးသည့် အချက် = route ဖိုင် အရွယ် · SQL က route ထဲ တိုက်ရိုက် · i18n ၂ စာအုပ် · SSR byte-exact mirror။ |
| ④ | SPOF | **D+** | **VPS ၁ လုံး ပေါ်တွင် nginx + Node + PostgreSQL + Redis အားလုံး** · replica မရှိ · restore drill မ လုပ်ရသေး · **ပြည်တွင်း** watchdog/alert ရှိပြီး **ပြင်ပ** uptime monitor မ ရှိ။ RPO သည် backup interval ပေါ် မူတည် (setting · default 24h)။ |

**အနှစ်ချုပ် တစ်ကြောင်း** — ကုဒ် အရည်အသွေး (coupling/cohesion) က ဒီ အရွယ်အစားအတွက် **သင့်တင့်** သည်။
အားနည်းချက် အကြီးဆုံးက **ကုဒ် မဟုတ်** — **infrastructure** ဖြစ်သည် (single host + restore/monitoring မ ရှိ)။
ထို့နောက် **scale-out ကို တားထားသည့် ကုဒ် ဒီဇိုင်း ၂ ခု** (in-process scheduler ✅ · per-process cache ✅ — ၂ ခုလုံး ပြီးပြီ) ဖြစ်သည်။

---

## ၁။ Coupling & Cohesion

### ၁.၁ အလွှာ မြေပုံ (ဦးတည်ချက်)

```
client/src/pages/**  →  components/**  →  lib/** (pure)  →  api.js
                                                              │  HTTP
server/src/routes/**  →  lib/**  →  db.js  →  PostgreSQL
        │                  ↑
        └── middleware/** ─┘        shared/** (schemas · permissions-catalog · themeShades)
```

- ဦးတည်ချက် **တစ်လမ်းသွား** ဖြစ်သည် — `lib → routes` မ ရ၊ `client → server` မ ရ၊ `shared → ဘက်တစ်ဘက်` မ ရ။
  ဤစည်းမျဉ်း ၆ ခုကို `scripts/check-import-boundaries.mjs` က စက်ဖြင့် ကာထားသည် (CI job `import-boundary-guard`)။
- **အလွှာ တစ်ခုလျှင် လုပ်ငန်း တစ်မျိုး** — route = HTTP/validation/permission · lib = တွက်ချက်မှု/IO ·
  db = pool/type parser။ ချိုးဖောက်မှု ရှိပြီးသား အချက်များကို **specifier-level ချွင်းချက်** ၂ စာရင်း
  (`LIB_UI_EXCEPTIONS` ၄ ဖိုင် · `SERVER_LIB_IMPORTS` ၄ specifier · အကြောင်းရင်း ပါ) ဖြင့် ရှင်းထားသည် —
  အသစ် ထည့်လျှင် အကြောင်းရင်း မဖြစ်မနေ လိုသည်။
- **ကောင်းသည့် အချက် (single source of truth)** — ဤ ၄ ခုက မိတ္တူ ကွဲခြင်းကို ဖွဲ့စည်းပုံအရ ဖျက်ထားသည်:

| အရာ | ရင်းမြစ် တစ်ခုတည်း | ကာသည့် guard |
|---|---|---|
| Permission (အုပ်စု **၇** · perm **၃၄**) | `shared/permissions-catalog.js` (client + server import) | `permissions-sync.test.js` |
| Form validation | `shared/schemas.js` (Zod — inquiries/wanted/alerts/testimonials/report) | server + client test |
| အရောင် လှေကား (`--brand-*`) | `shared/themeShades.js` | `themeVars.test.js` |
| DB schema | `server/src/schema.sql` ↔ `migrations/**` | `schema-sync.test.js` |
| ဘာသာပြန် ထည့်ရမည့် ကော်လံ | translatable-field list တစ်ခုတည်း | admin translations test |

### ၁.၂ ကျိုးလွယ်သည့် ချိတ်ဆက်မှု (fragile coupling) — အားနည်းချက်မှ အားသာချက်သို့

| # | ချိတ်ဆက်မှု | ဘာကြောင့် ကျိုးလွယ်သလဲ | အဆင့် | လက်ရှိ ကာကွယ်မှု |
|---|---|---|---|---|
| C1 | `Home.jsx`/`SiteLayout.jsx` ↔ `server/src/home-shell-parts.js` | markup **byte-exact** တူရမည် — မဟုတ်လျှင် hydration mismatch (စာမျက်နှာ တစ်ဝက် ပျက်) | 🔴 မြင့် | `homeShellParity.test.js` + `ssrParity.test.js` |
| C2 | `AdminPanel.jsx` ↔ `SettingsContext.jsx` (`isFullSettings`) | settings load/merge အစီအစဉ် ကွဲလျှင် တန်ဖိုး တစ်ဝက် ပြ (silent) | 🟠 လတ် | dupRegistry `settings-full-flag` (divergence — သတိထား) |
| C3 | Settings key allow-list (server ↔ admin UI) | key အသစ် ထည့်ပြီး တစ်ဖက် မ ထည့်လျှင် UI တွင် မ ပေါ်/သိမ်း မ ရ — **အရင် ဖြစ်ခဲ့ဖူးသည်** | 🟠 လတ် | `MAINTENANCE-AUDIT.md` မှတ်တမ်း (guard မ ရှိ) |
| C4 | i18n `t('မြန်မာ…')` ↔ `lang-en.js` + `lang-zh.js` | label တစ်ခု = ဖိုင် ၃ ခု ထိ · မ ဖြည့်လျှင် EN/ZH တွင် မြန်မာ ကျန် | 🟠 လတ် | `i18n:audit` + baseline ratchet (strict pages) |
| C5 | `shared/format.js` မ ရှိ — `fmtMoney`/`html escape`/`fmtYmd` client+server နှစ်ဘက် | တစ်ဖက် ပြင်လျှင် PDF/CSV/UI မကိုက် | 🟠 လတ် | dupRegistry `money-format` (divergence — de-dup မလုပ်ရသေး) |
| C6 | `client/public/sw.js` inline ↔ `lib/swAssets.js` | asset bucket logic နှစ်မိတ္တူ | 🟡 နည်း | `swAssets.test.js` |
| C7 | `.plot-label` CSS ↔ `plotLabelDom.js` | translate ၂ ခု ပေါင်းမှ ဗဟိုကျ — တစ်ဖက် ပြင်လျှင် label လွဲ | 🟡 နည်း | `plotLabelCss.test.js` |
| C8 | auth အလွှာ ၃ မျိုး — cookie JWT + `user_sessions` · Bearer · `optionalAuth` | route တစ်ခုက မှား ရွေးလျှင် လုံခြုံရေး တိတ်ဆိတ် ကျော်/ပိတ် (auth အလွှာ မှတ်တမ်း မ ရှိ) | 🟠 လတ် | per-route file-level guard (audit A01 ✔) · ဤစာတမ်းတွင် မှတ်တမ်းတင်ပြီး |

> **တွေ့ရှိချက်** — C1/C6/C7 ကဲ့သို့ **စက်ဖမ်းနိုင်သည့်** ချိတ်ဆက်မှုများကို guard ဖြင့် ကာထားပြီးဖြစ်သည် (ကောင်း)။
> ကျန်သည်က **C3 (settings allow-list) နှင့် C5 (format မိတ္တူ)** — ဤ ၂ ခုသာ လက်ဖြင့် လိုက်နေရသည်။

### ၁.၃ Cohesion — ဖိုင် တစ်ခုတည်း လုပ်ငန်း များလွန်းခြင်း

| ဖိုင် | line | အတွင်း ရှိ | အန္တရာယ် |
|---|---|---|---|
| `client/src/pages/admin/AdminPanel.jsx` | **93** | admin shell + nav + settings sections ၁၃ ခု | တစ်ခု ပြင်လျှင် တစ်ခုလုံး re-render/conflict — merge conflict အများဆုံး ဖိုင် |
| `server/src/routes/properties.js` | **10** | CRUD + media + import + export + history | တစ်ဖိုင် ပြင်လျှင် route တစ်ဒါဇင် ထိ |
| `server/src/routes/public.js` | **9** | listing + detail + inquiry + chat + report + alert | public traffic အားလုံး တစ်ဖိုင် |
| `server/src/routes/admin.js` | **9** | users/groups/settings/activity | permission အနီး — မှားလျှင် လုံခြုံရေး ထိ |
| `client/src/context/lang-en.js` | **1,832** (key 1,721) | English dictionary — ၁ ဖိုင် | key တစ်ခု = ဖိုင် ၃ ခု (i18n coupling C4) · ဖိုင် တစ်ခုတည်း အကြီးဆုံး |
| `client/src/lib/plots.js` | 812 | မြေပုံ တွက်ချက်မှု (pure) | ✅ test ၁,၀၀၄ line ဖြင့် ကာထားသည် (စံပြ) |

- **SQL က route ထဲ တိုက်ရိုက်** ရှိသည် (service/repository အလွှာ မ ရှိ) ⇒ လုပ်ငန်း စည်းမျဉ်း တစ်ခုကို
  HTTP မလိုဘဲ စမ်းလို့ မ ရ · route နှစ်ခု တူညီသည့် query ကို မိတ္တူ ရေးနိုင်သည်။ ဤအချက်က **cohesion အနိမ့်ဆုံး** နေရာ။
- အပြုသဘော — pure logic ကို `lib/` သို့ ခွဲထားသည့် နေရာများ (plots · importMoney · chartMath) တွင်
  test ဖုံးလွှမ်းမှု ကောင်းသည်။ **ခွဲထားသလောက် စမ်းလို့ ရသည်** ဆိုသည့် ပုံစံ ကို ဆက်လိုက်ရန် လိုသည်။

### ၁.၄ ချိန်တာချက် — dependency graph (static import scan · 2026-11-20)

**နည်းလမ်း** — `server/src` (125 ဖိုင်) နှင့် `client/src` (198 ဖိုင်) ထဲက `.js/.jsx` (test မပါ) တို့၏
**relative import** ကို ဖတ်၍ edge တွက်သည်။ dynamic `import()` နှင့် repo-root `shared/` မ ပါ။

| | server/src | client/src |
|---|---|---|
| ဖိုင် | 177 | 210 |
| import edge (`from '…'` static · dedupe) | **613** | **931** |
| ↳ side-effect `import '…'` ပါ ရေတွက်လျှင် (client) | 469 | 938 |
| **circular dependency** | **0** | **0** |

**Fan-in အများဆုံး (module တစ်ခုကို ဘယ်နှစ်ဖိုင် မှီသလဲ)**

| server | ဖိုင် | client | ဖိုင် |
|---|---|---|---|
| 83 (50%) | `db.js` | **127 (59%)** | `context/LangContext.jsx` |
| 37 | `middleware/auth.js` | 99 | `api.js` |
| 37 | `lib/audit.js` | 60 | `components/Toast.jsx` |
| 39 | `lib/permissions.js` | 52 | `components/Icons.jsx` |
| 16 | `lib/mail.js` · `middleware/upload.js` | 41 | `components/Labels.jsx` |
| 13 · 11 · 10 | `tempArtifacts` · `secretCrypto` · `publicCache` | 36 · 28 | `AuthContext` · `SettingsContext` |

**Fan-out အများဆုံး (ဖိုင် တစ်ခုက ဘယ်နှစ်ခုကို မှီသလဲ)** — `index.js` **62** (composition root — မှန်ကန်သည်) ·
`routes/properties.js` 2 · `routes/auth.js` 1 · `routes/settings.js` 20 · `routes/public.js` 2 ·
client: `PropertyDetail` 26 · `AdminPanel` 12 · `SitePropertyDetail` 22 · `PropertyForm` 21။

**အနက်ဖွင့်**
- **cycle 0 သည် အကြီးမားဆုံး အားသာချက်** — module တစ်ခု ရွှေ့/ဖျက်လို့ ရသည် (circular ref ကြောင့်
  "ဘယ်ကနေ စပြီး ဖျက်ရမလဲ" ဆိုသည့် အခက်အခဲ မ ရှိ)။ ထို အခြေအနေကို ဖိုင် ခွဲချိန် ထိန်းထားရမည်။
- `db.js` fan-in 64 သည် ပုံမှန် (pool တစ်ခုတည်း) — ဆိုလိုသည်မှာ **SQL အားလုံး route ထဲ** ရှိ၍
  `db.js` က ပါးလွှာသည် (ဒေတာ အလွှာ မ ရှိ)။
- **`LangContext` 59%** — client ဖိုင် ၂ ခု အနက် ၁ ခုကျော်က မှီသည်။ ဘာသာစကား ပြောင်းလျှင်
  သက်ဆိုင်ခြင်း မ ရှိသည့် စာမျက်နှာများ ပါ re-render ဖြစ်နိုင် (runtime တိုင်းတာချက် မ ရှိ)။
- **`api.js` 92** — network surface တစ်ဖိုင်တည်း ⇒ API contract ပြောင်းလျှင် ထိ ရမည့် ဖိုင် ၉၂ ခု။
  Centralize ဖြစ်ခြင်း ကိုယ်၌ ကောင်း (URL တစ်နေရာ) — သို့သော် blast radius ကို သိထားရမည်။

### ၁.၄.၁ ဒေတာ coupling — table တစ်ခုကို route ဘယ်နှစ်ခု ထိသလဲ (SQL scan · 2026-11-20)

**နည်းလမ်း** — `schema.sql` ထဲက table **၅၂** ခုကို ယူ၍ `routes/**` (၃၄ ဖိုင်) ထဲက
(⚠️ DB တွင် table **၅၃** — `schema_migrations` ကို migration runner က ဖန်တီး၍ `schema.sql` ထဲ မ ပါ)
`FROM / JOIN / INTO / UPDATE <table>` ကို static scan (dynamic SQL အားလုံး မ ပါ)။

| table | ထိ သည့် route ဖိုင် | အနက်ဖွင့် |
|---|---|---|
| **settings** | **11 / 33** | ⚠️ အကြီးဆုံး data coupling — settings key တစ်ခု ပြောင်းလျှင် လမ်းကြောင်း ၁၁ ခု စစ်ရ (C3 နှင့် တွဲ) |
| **properties** | **12** | core entity — ကော်လံ တစ်ခု ပြောင်းလျှင် route ၁၂ ဖိုင် |
| **users** | 9 | auth · permission · activity |
| **transactions** | 6 | ငွေရေးကြေးရေး |
| **inquiries** · **clients** · **property_media** | 8 တစ်ခုစီ | |
| **agents** · **locations** | 5 တစ်ခုစီ | |
| **property_history** · **ads** | 4 တစ်ခုစီ | |
| table တစ်ခုတည်းကို route တစ်ခုတည်း ထိ | **22 / 51** | 🟢 ဤအလုံးများက cohesion ကောင်း (ထိ ရမည့် နေရာ တစ်ခု) |

**ဖိုင် တစ်ခုလျှင် ထိ သည့် table အရေ** — `public.js` **0** · `properties.js` 15 · `admin.js` 14 ·
`reports.js` 11 · `clients.js` 10။ ⇒ `public.js` သည် ဖြန့်ခွဲပြီးနောက် barrel (route mount သာ) — တကယ့် SQL က `routes/public/*` ထဲ ရှိသည်; ထို့ကြောင့် 0 ဖြစ်သည်။

**ဖြေရှင်းရန် အလွယ်ဆုံး နေရာ** — `settings` ကို `lib/settings.js` (repository) ဖြင့် စုပါက
route ၁၆ ခုက "key ဘယ်လို ဖတ်သည်" ကို မ သိရတော့ (key အသစ် ထည့်ချိန် ထိ ရမည့် နေရာ ကျဉ်း)။

### ၁.၄.၂ `shared/` အသုံးချမှု (fan-in)

| ဘက် | shared/ ကို import လုပ်သည့် ဖိုင် | အသုံးအများဆုံး module |
|---|---|---|
| client | **10 / 198 (5%)** | `schemas.js` 5 · `themeShades.js` 2 · `permissions-catalog` 1 · `roles` 1 · `myanmarText` 1 |
| server | **14 / 127 (10%)** | `roles.js` 7 · `security-settings.js` 3 · `schemas.js` 2 · `themeShades` 1 · `permissions-catalog` 1 · `myanmarText` 1 |

**အနက်ဖွင့်** — single-source မူဝါဒ ရှိပြီး guard လည်း ရှိသည်၊ သို့သော် **အသုံးချမှု နည်း**။
`money-format` · `lakh-constant` · `html escape` ကဲ့သို့ client+server နှစ်ဘက် မိတ္တူများ
`shared/` သို့ မ ရောက်သေးသဖြင့် နှစ်နေရာ လက်ဖြင့် လိုက်နေရသည် (dupRegistry တွင် မှတ်ထား)။

### ၁.၄.၃ Runtime coupling (static) — Context provider identity

| Provider | value ကို memoize လုပ်? | consumer (fan-in) | အန္တရာယ် |
|---|---|---|---|
| `SettingsContext` | ✅ `useMemo` (မပြင်မီကတည်းက) | 28 | provider re-render ဖြစ်လျှင် value တူ ⇒ consumer မ re-render |
| `AuthContext` | ✅ `useMemo` + fn ၄ ခု `useCallback` (မပြင်မီ ❌ object literal) | 36 | မပြင်မီ `refreshUser()` တိုင်း object အသစ် ⇒ consumer ၃၃ ခု ပြန် render ဖြစ်ခဲ့ |
| `FavoritesContext` | ✅ `useMemo` (မပြင်မီ ❌) | 1 | မပြင်မီ toggle တိုင်း consumer အားလုံး ပြန် render ဖြစ်ခဲ့ |
| `LangContext` | ✅ `useMemo` (`t` က ယခင်ကတည်းက `useCallback`) | **116 (59%)** | မပြင်မီ provider state ပြောင်းတိုင်း client ဖိုင် ၂ ခု အနက် ၁ ခု ကျော် ပြန် render ဖြစ်ခဲ့ |

**✅ ပြင်ပြီး (2026-11-20)** — Context ၃ ခုလုံးတွင် provider value ကို `useMemo` ဖြင့် ချုပ်ထားသည်
(`AuthContext` ၏ function ၄ ခုကို `useCallback` ဖြင့် တည်ငြိမ်စေပြီး) ⇒ state မပြောင်းလျှင် value object အသစ် မ ဖြစ်၊
consumer များ မလိုအပ်ဘဲ ပြန် render မ ဖြစ်။ `SettingsContext` သည် ယခင်ကတည်းက memoized ဖြစ်သည်။

**အနက်ဖွင့်** — `t` function နှင့် `lang` သည် များသောအားဖြင့် တည်ငြိမ်သည်၊ သို့သော် **object identity အသစ်**
ဖြစ်တိုင်း React က consumer အားလုံးကို ပြန် render စေသည်။ ထို့ကြောင့် “coupling က ဖိုင်အရေအတွက် ၁၁၆ ခုအထိ
ကျယ်သည်” ဆိုသည်မှာ **ကုဒ် import အရ** ဖြစ်သည် (runtime တွင် မည်မျှ ကျယ်သည်ကို အောက်တွင် တိုင်းထား)။

**တိုင်းတာချက် (2026-11-25 · React Profiler · dev build)** — DevTools hook ဖြင့် commit တိုင်း၏
`PerformedWork` fiber (= ထို commit တွင် တကယ် render ဖြစ်သည့် component instance) ကို ရေတွက်သည်:

| လုပ်ဆောင်ချက် | commit | component render | peak commit (unique type) |
|---|---|---|---|
| ဘာသာစကား ပြောင်း — homepage (`EN → MY` နှင့် `MY → EN`) | **၆** | **၂၄၉** (၂ ကြိမ်တိုင်း တူ) | **၁၃၇** (၄၃) |
| ဘာသာစကား ပြောင်း — `/properties` | **၅** | **၂၅၁** | **၁၅၇** (၄၁) |
| **control** — LangSwitch dropdown ဖွင့်/ပိတ် | ၁ | **၁** (`LangSwitch` သာ) | ၁ (၁) |

**အနက်ဖွင့်** — memoization က မှန် — dropdown ဖွင့်လျှင် `LangSwitch` တစ်ခုသာ render ဖြစ်သည်။
သို့သော် ဘာသာစကား ပြောင်းချိန် ကြီးမားသည့် အကြောင်းရင်းမှာ context consumer ၁၁၆ ခု မဟုတ်၊
`main.jsx` ထဲက **`<App key={lang} />`** ဖြစ်သည် — lang ပြောင်းတိုင်း route tree တစ်ခုလုံး **remount**
ဖြစ်သဖြင့် လက်ရှိ စာမျက်နှာ၏ mounted component အားလုံး အသစ် render ဖြစ်သည် (ထို့နောက်
skeleton/data refetch commit များ လိုက်လာသည်)။ ၎င်းကို ဖျက်လိုလျှင် DB ဘာသာပြန် ပြန်ဆွဲရေး
နည်းလမ်း (`api.js` ၏ `?lang=` cache key) ကို remount မ လိုဘဲ လုပ်ရမည် — §၅ တွင် မှတ်ထား။

### ၁.၅ Guard မ ဖမ်းသေးသည့် ချိုးဖောက်မှုများ (တိကျသည့် နေရာ)

| ချိုးဖောက်မှု | အရေအတွက် | တိကျသည့် နေရာ | ဘာကြောင့် ဆိုးသလဲ |
|---|---|---|---|
| **route → route** | **4** | `agent.js → properties.js` · `properties.js → ads.js` · `settings.js → backup.js` · `socialImport.js → properties.js` | route ဖိုင် တစ်ခု import လုပ်လိုက်လျှင် အခြား route ၏ top-level side-effect ပါ ပါလာ · route တစ်ခုကို သီးသန့် စမ်းရ ခက် |
| **lib → middleware** | **4** | `images.js` · `propertyDeletion.js` · `sampleMedia.js` → `middleware/upload.js` · `signedUrls.js` → `middleware/auth.js` | lib က HTTP အလွှာကို မှီ ⇒ pure test မ ရ (ချွင်းချက် စာရင်းထဲ ရှိပြီး · အကြောင်းရင်း မှတ်ထား) |
| **page → page** (client) | **6** | `AdminPanel→SuperAdminSecurity` · `PortalAccounts→AdminPanel` · `SettingsPage→AdminPanel` (wrapper) · `AdminSocialImport`/`PortalSocialImport→PropertyForm` · `AgentDetail→Clients` | page တစ်ခု ဖျက်/ရွှေ့လျှင် တစ်ခု ကျ · ပြန်သုံးလိုသည့် အရာက `components/` သို့ မ ရောက်သေး |

> ⚠️ `check-import-boundaries.mjs` ၏ စည်းမျဉ်း ၆ ခုထဲတွင် **route → route** နှင့် **page → page** မ ပါ။
> စည်းမျဉ်း အသစ် ထည့်မည်ဆိုလျှင် **အရင်** ဤ ၄ + ၆ ခုကို ရှင်းရမည် — မဟုတ်လျှင် guard က အလွတ် pass ဖြစ်သွားမည်
> (`--self-test` က ထို အခြေအနေကို ဖမ်းသည်)။

### ၁.၆ အကဲဖြတ်ချက် (verdict) — ဘယ်အထိ ပြီးသလဲ

| အကဲဖြတ်သည့် အတိုင်းအတာ | အခြေအနေ | အဆင့် |
|---|---|---|
| အလွှာ coupling (routes/lib/db/middleware) | တိုင်းပြီး — ဦးတည်ချက် မှန် · cycle 0 | 🟢 ကောင်း |
| Module coupling (fan-in/fan-out) | တိုင်းပြီး — context 59% · api.js 92 · `db.js` 50% (§၁.၄) | 🟠 လတ် |
| Cohesion (ဖိုင် တစ်ခု၏ တာဝန်) | ဖိုင် အရွယ် + SQL အနေအထား ဖြင့် အကဲဖြတ် | 🟠 လတ် |
| Coupling အမျိုးအစား ခွဲခြမ်း (content/common/control/data) | ဖွဲ့စည်းပုံ အရ ဖတ်ပြီး · တိုင်းတာချက် မ ရ | 🟡 အကဲဖြတ်ချက် |
| Runtime coupling (provider identity) | **တိုင်းပြီး (2026-11-25 · React Profiler)** — provider ၄ ခုလုံး value memoized · **dropdown ဖွင့်/ပိတ် = component ၁ ခု** သာ ⇒ memo အလုပ် ✔ · သို့သော် **ဘာသာစကား ပြောင်း = component ၂၄၉–၂၅၁ ခု / commit ၅–၆ ခု** (peak ၁၃၇–၁၅၇) — အကြောင်းရင်း `App key={lang}` **remount** | 🟠 လတ် |
| DB table ↔ route coupling | **တိုင်းပြီး** — `settings` · `properties` 16/33 route တစ်ခုစီ · `public.js` က table 19 ခု ကိုင်ထား (§၁.၄.၁) | 🟠 လတ် |
| `shared/` fan-in | တိုင်းပြီး — client 10/198 (5%) · server 13/127 (10%) (§၁.၄.၂) | 🟡 နည်း |

**ဤ အပိုင်း၏ အဖြေ** — «coupling/cohesion က ဒီ အရွယ်အစားအတွက် လက်ခံနိုင်သည်၊ သို့သော် ဖိုင် ကြီး ၃ ခုနှင့်
context/api ကျယ်ချဲ့မှုက နောက်တိုးလာလျှင် ထိန်းရ ခက်လာမည်»။ ပြင်ရန် ဦးစားပေးရာ — §၅ P2 (ဖိုင် ခွဲခြင်း)။

### ၁.၇ အထောက်အထား ပြည့်စုံမှု — coupling/cohesion (၁၀၀% စာရင်း)

| ရင်းမြစ် | ထည့်ထားသည့် အချက် | ဘယ်ပိုင်း |
|---|---|---|
| `docs/audit/2026-09-29-full-project-audit.md` §H | layering clean (`routes → lib → db`) · debt = ဖိုင် အရွယ် + i18n စာအုပ် ၂ ခု | ၁.၁ · ၁.၃ |
| `docs/Audit-Report-2026-09-28.md` §H · F-18 | AdminPanel **2,467** (ယခု 2,398) · `public.js` 1,202 (ယခု **1,418**) · `properties.js` 1,522 (ယခု **1,589**) · `lang-en.js` **1,824 line / 1,713 key** (စာတမ်းပါ 3,429 သည် မှား — ပြန်တိုင်းပြီး 2026-11-25) · `lang-zh.js` 1,996 line / 1,928 key · `PropertyForm` 1,293 (ယခု 1,316) · `HelpPage` 1,193 (ယခု 1,263) · **auth အလွှာ မှတ်တမ်း မ ရှိ** · `permissions-catalog` ကို အားသာချက် အဖြစ် သတ်မှတ် | ၁.၂ C8 · ၁.၃ |
| `docs/Audit-Report-2026-09-09.md` §H | schema ရင်းမြစ် ၂ ခု → **ဖြေပြီး** (`schema.sql` canonical + `schema-sync` guard) · monorepo `workspaces: []` အလွတ် + lockfile ၃ ခု (dedupe မ ရ) · legacy migrations 005–007 dead | ၁.၁ · ၁.၇ အောက်ခြေ |
| `docs/MAINTENANCE-AUDIT.md` | permission list client↔server drift → **ဖြေပြီး** (`shared/permissions-catalog`) · `isFullSettings` မိတ္တူ (C2) · settings allow-list drift (C3 — **guard မ ရှိ၊ အရင် ဖြစ်ခဲ့ဖူး**) | ၁.၂ |
| `client/src/lib/dupRegistry.js` | မိတ္တူ ၁၆ အုပ်စု — mirror · divergence · external | ၁.၂ |
| static scan (ဤစစ်ဆေးချက်) | edge **1,544** (469 + 852) · cycle 0 · fan-in/out · table↔route · `shared/` fan-in · ချိုးဖောက်မှု ၅၆ | ၁.၄ · ၁.၄.၁ · ၁.၄.၂ · ၁.၅ |
| **ပြန်တိုင်း စစ်ဆေးချက် (2026-11-25)** | section ၁ ၏ ကိန်းဂဏန်း **၅၄** ခုကို static scan ဖြင့် အသစ် ပြန်တွက် — **54/54 ကိုက်** · ပြင်ခဲ့သည့် ကိန်း ၉ ခု (edge · fan-out · lang lines · ctx status · perms · DB table 51/52) | ၁.၁ – ၁.၇ |

> 🔁 **guard (2026-11-25 ထပ်တိုး)** — ဤ ၅၄ ကိန်းကို repo ထဲက `scripts/check-arch-review-numbers.mjs` က
> ကုဒ်မှ အမြဲ ပြန်တွက်၍ ဤစာတမ်းနှင့် တိုက်စစ်သည် (`node scripts/check-arch-review-numbers.mjs` ·
> CI job `arch-review-numbers`)။ ကုဒ် ပြောင်းပြီး ကိန်း မ ပြင်လျှင် CI ကျပြီး ဘယ် ကိန်း ဘယ်လောက်
> ကွာသည်ကို အတိအကျ ပြသည်။ 2026-11-30 မှစ၍ git track မလုပ်ရသေးသည့် ဖိုင် (WIP) ကို **ပါ ရေတွက်သည်** (working-tree)။

> 🧾 **working-tree မူဝါဒ — §၁/§၂.၁.၃ ကိန်း ဘယ်အချိန် ပြန်တွက်ရမည် (2026-11-30 ပြင်)** — 2026-11-25 မှစ၍ tracked ဖိုင် သာ
> ရေတွက်ခဲ့သည်။ ထို မူဝါဒက `client/src/pages/admin/panel/*` ကဲ့သို့ **commit မဖြစ်သေးသည့် WIP ဖိုင် ၂၀** ကို ချန်သဖြင့်
> local run တွင် ဖိုင် · edge · fan-in/out · test ကိန်း ၉ ခု ကွဲနေခဲ့သည် (ဇယား ကိန်းတွေက untracked ဖိုင်ကို ဖတ်သည့်
> test/route scanner နှင့် မ ညီ)။ ယခု **tracked ရော untracked source ပါ** (fs working-tree) ရေတွက်သည်။
> CI သည် clean checkout ဖြစ်၍ untracked ဖိုင် မ ရှိသဖြင့် ကိန်း တူညီရန် ထို ဖိုင်များကို ဤစာတမ်း ကိန်းနှင့် **အတူ commit** ရမည်။
> ⇒ **ပြန်တွက်ရမည့် အချိန်** — ① source ဖိုင် အသစ် ထည့်သည့် commit တိုင်း (untracked ဖြစ်နေလျှင်ပင် ကိန်း ထဲ ပါပြီး)
> ② ကုဒ် ပြင်သည့် commit တိုင်း ③ schema/migration ပြောင်းလျှင် (table ကိန်း)။
> နည်း — `node scripts/check-arch-review-numbers.mjs --diff` → `--update` → default run 74/74 → `--self-test` → ထို commit ထဲ ထည့်။
> untracked source ရှိလျှင် guard က run တိုင်း ⚠️ ဖြင့် ဖိုင် စာရင်း ပြသည် (commit မတိုင်မီ CI ကွဲနိုင်ကြောင်း သတိပေး)။

> 🔧 **ကိန်း ညှိ — `--diff` / `--update` (2026-11-25 ထပ်တိုး)** — `--diff` က ပြင်မည့် diff ကို ပြပြီး ဖိုင် မ ပြင် ·
> `--update` က ကုဒ်ဘက် ကိန်းဖြင့် §၁/§၂.၁.៳ ကိန်းကို တိုက်ရိုက် ရေးသည် (ကော်မာ · ဒသမ · မြန်မာ ဂဏန်း ပုံစံ ထိန်း၍ တန်ဖိုး သာ လဲ)။
> `--traffic=<hourly.tsv>` နှင့် တွဲ၍ §၂.၁.៳ ④ ၏ ၁၄ ခုကိုပါ ရေးနိုင်သည် — **2026-11-27 synthetic 24-row TSV ဖြင့် တကယ် စမ်းပြီး**
> (တမင် မှား ၉ နေရာ → 13 ခု ညှိ): ကော်မာ `1,111 → 1,234` · ဒသမ `0.009 → 0.014` · `11.1 → 62.2` · မြန်မာ ဂဏန်း `၉၉ → ၂၄` · ပြီးနောက် **68/68 ✔**
> (ဒသမ ကို `summarizeTraffic()` က `.toFixed(3)` / `Math.round(…*10)/10` ဖြင့် သတ်မှတ်သဖြင့် 0.005 · 62.2 ကဲ့သို့ ပုံစံ အတိုင်း ပြန်ရသည် — စိတ်ကြိုက် မ ဟုတ်)။
> **ထို စမ်းသပ်မှုကို `--self-test` ထဲ ထည့်ပြီး** — `formatLikeDocNumber()` round trip ၁၀ ခု (ကော်မာ ထိန်/မ ထည့် · ဒသမ ၃ နေရာ/၁ နေရာ · မြန်မာ ဂဏန်း · မြန်မာ+ကော်မာ + num() ဖြင့် ပြန် ဖတ်ခြင်း) ⇒ လက်ဖြင့် synthetic TSV မ လိုတော့ဘဲ `node scripts/check-arch-review-numbers.mjs --self-test` က ၁၇၁ ခု ဖြင့် ကာကွယ်သည်။
> anchor ambiguous/missing ရှိလျှင် (သို့) ကိန်း နေရာ မ ရှာနိုင်လျှင် **တစ်ခုမှ မ ပြင်**ဘဲ exit 1 ဖြင့် ငြင်းသည် —
> ထို အခြေအနေတွင် anchor/regex ကို အရင် ညှိပါ။ ကိန်း လက်ဖြင့် ပြင်ရ မ လိုတော့သဖြင့် မှားသည့် နေရာ ပြင်မိခြင်း ·
> ဇယားလိုင်း ကျိုးခြင်း ဖယ်ရှားသည်။

> 🔮 **`--pending`** — untracked source ဖိုင် စာရင်းကို ပြသည် (ကိန်း ထဲ ပါပြီးဖြစ်သဖြင့် ကိန်း မ ပြန်တွက်) — commit မတိုင်မီ
> CI (clean checkout) နှင့် ကွဲနိုင်သည့် ဖိုင် သိရန်။ `--pending=<f1>,<f2>` ဖြင့် ဖိုင် subset စစ်နိုင်သည်;
> `--update`/`--diff`/`--json`/`--self-test` နှင့် တွဲ၍ မ ရ။

> **ပြန်တိုင်း တွေ့သည့် မူလ အမှား ၄ မျိုး (ပြင်ပြီး · 2026-11-25)**
> ① import edge 439/842 သည် **နည်း** — static `from '…'` ကို dedupe ဖြင့် ပြန်တွက်လျှင် **469/852** (စုစုပေါင်း 1,321 — §၁.၄ ဇယား)
> ② fan-out ၅ ခု လွဲ (`index.js` 58→**59** · properties 25→**26** · settings 17→**19** · public 16→**17** · AdminPanel 22→**23** · SitePropertyDetail 21→**22**)
> ③ `lang-en.js` **3,429** ဟု ရေးထားသည်မှ **1,824 line / 1,713 key** သာ (`lang-zh` 1,441 → **1,996 / 1,928**)
> ④ Permission “၃၃ အုပ်စု” မှန် မ ဟုတ် — **အုပ်စု ၇ · perm ၃၄** · `schema.sql` table 51 (DB 52 = `schema_migrations` ပါ)

**ကျန်သည့် ဖွဲ့စည်းပုံ ချို့ယွင်းချက် ၂ ခု (အကဲဖြတ်ပြီး · မ ပြင်ရသေး)**
- **Monorepo workspaces အလွတ် + lockfile ၃ ခု** — dependency dedupe မ ရ · ဗားရှင်း ကွဲနိုင်သည် (build-level coupling)။
- **i18n စာအုပ် ၂ ခု + မြန်မာ key** — label တစ်ခုလျှင် ဖိုင် ၃ ခု (M3)၊ `lang-en.js` တစ်ဖိုင်တည်း **1,824 line / 1,713 key** (3,429 သည် မှား — 2026-11-25 ပြန်တိုင်း)။

---

## ၂။ Scalability — 2× / 3× တိုးလာလျှင်

### ၂.၁ အခြေခံ တိုင်းတာချက် (production · 2026-11-18/19 · ပြန်သုံး)

| Endpoint | RPS ceiling | p95 | အဓိက အကြောင်း |
|---|---|---|---|
| `/api/health` (DB မ ထိ) | **~994** | 9.1 ms | nginx + Node overhead |
| `/api/public/properties?limit=12` (c=5) | **215** | 33 ms | CPU (serialize + query) |
| ထို endpoint (c=20) | **205** | 131 ms | **RPS မ တိုး၊ p50 4× တက် ⇒ CPU-bound ceiling** |
| ထို endpoint · ၃၀ မိနစ် soak (cache ပါ) | **274–295** | 23.5 ms | error 0 · memory trend ~0 |
| `/` (Node SSR home shell) | **85** | 85.7 ms | **အနိမ့်ဆုံး ceiling** · DB မှ dynamic HTML |
| PDF export ၁ ခု | — | 0.6–1.0 s | `renderPdfHtml()` main thread ~1.4 s (5 PDF = 5.9 s) |
| xlsx export (worker warm) | — | 21–49 ms | CPU worker ✅ |

ဒေတာ: DB **20 MB** · `schema.sql` table **၅၂** · index **၉၃** (migration-only **၀** = live ၉၃ · `pg_indexes` **၁၅၆**) · property **82** · EXPLAIN **အားလုံး < 1 ms** ·
Node RSS 188–327 MB · cgroup 572–577 MiB (soak) · `MemoryHigh 1100M` / `MemoryMax 1250M`
(`docs/MEASUREMENTS-2026-11-18.md` §1–§4, §11, §14, §16).

> ⚠️ **ယခင် ကိန်း “52 tables · 148 indexes” ကို 2026-11-27 တွင် ပြန်တိုင်းသည်** — table ၅၂ သည် **live DB** ဖြစ်ပြီး `schema_migrations` (migration runner က ဖန်တီး · `schema.sql` ထဲ မ ပါ) အပါ ဖြစ်သည် ⇒ `schema.sql` ကိန်း = **၅၁**။
> “148 indexes” သည် `pg_indexes` ဟောင်း ဖြစ်ပြီး PK/unique အတွက် အလိုအလျောက် ဖြစ်သည့် index များ ပါဝင်သည် (ယခု live `pg_indexes` **၁၅၆** · ၎င်းထဲက pkey/`_key` **၆၃** ⇒ ကျန် **၉၃** = `schema.sql` ၉၃ + drift ၀)။
>
> ✅ **schema drift ၀** (2026-11-27 ဖြေပြီး) — ယခင် migration ထဲတွင်သာ ရှိ၍ `schema.sql` တွင် မပါသော index **၁၀** ကို `schema.sql` အောက်ဆုံး “migration parity indexes” block တွင် ထည့်ပြီး — boot လုပ်သည့် DB နှင့် migration-path DB နှစ်ခု index စာရင်း **တူညီ** ပြီ။
> ⚠️ ထို ၈ ခုတွင် ဖုံးထားသည့် index ရှိပြီးသားဖြစ် (အပေါ်က 2026-11-11 မှတ်ချက်) ⇒ **အပို** ဖြစ်သည်။ ဤ **ပြန်လမ်း** (migration → `schema.sql`) ကို `test/schema-sync.test.js` M-4b က ယခု စစ်ပြီး (index · ဇယား · column)၊ စာတမ်း ကိန်း (index **၀**) ကို `check-arch-review-numbers` က စစ်သည်။

### ၂.၁.၁ sample window သာ — တစ်ရက်စာ (သို့) တကယ့် traffic အခြေခံ **မ ဟုတ်**

> 🔴 **သတိပေးချက်** — §၂.၁.၂ ဇယား၏ ကိန်းဂဏန်းများသည် **sample window အတွင်းသာ** ဖြစ်သည်။
> ထို window သည် တစ်ရက်စာ မ ဟုတ်၊ ၂၄ နာရီလည်း မ ပြည့်သေးသဖြင့် ၎င်း rps ကို
> **"တစ်ရက် ပျမ်းမျှ" · "တကယ့် peak" · "လစဉ် traffic"** အဖြစ် ဘယ်နေရာတွင်မှ မ ကိုးကားရ။
> ထို sample က ပြနိုင်သည်က **"ထို အချိန်တို အတွင်း ဘာ ဖြစ်နေသည်"** (admin polling သာ ဖြစ်ကြောင်း) သာ ဖြစ်သည်။
>
> **ကိန်း အားလုံး တစ်နေရာတည်း** — window အလျား · request အရေအတွက် · rps · peak · ရာခိုင်နှုန်း ·
> ၂၄ နာရီ ပြည့်ချိန် စသည့် **အရေအတွက် အားလုံးကို §၂.၁.၂ တွင်သာ** ထားသည်။
> ဤအပိုင်းတွင် ထပ် မ ရေးရ — ကိန်း နှစ်နေရာ ကွဲ၍ တစ်နေရာ ဟောင်းသွားခြင်း (ယခင် ပြဿနာ) ကို ရှောင်ရန်။
> **၂၄ နာရီ / ၇ ရက် / ၉၀ ရက်** စုစည်းမှုကို **§၂.၁.၃** တွင် ရသည်။

**ဘာကြောင့် sample တိုသနည်း** — nginx access log သည် ကြာရှည် ပိတ်ထားခဲ့သဖြင့် အတိတ်
တစ်ရက်/တစ်လ traffic ကို ပြန် တိုင်းလို့ မ ရနိုင်ပါ။ log ကို ပြန်ဖွင့်ပြီးနောက် ရရှိသည့် ပထမ sample ကို
§၂.၁.၂ တွင် တိုင်းထားသည် (log ပြန်ဖွင့်သည့် config/backup အသေးစိတ်လည်း ထို §၂.၁.၂ တွင်)။

> ⚠️ ထို့ကြောင့် §၂.၂ ၏ "၂ ဆ" သည် **လက်ရှိ ceiling (rps) ၏ ၂ ဆ** ဖြစ်သည် —
> "အတိတ် တစ်ရက် တကယ့် demand ၏ ၂ ဆ" မ ဟုတ်ပါ (အတိတ် access log မ ရှိ)။

### ၂.၁.၂ Access log — **sample ၁၂ မိနစ် ၄၀ စက္ကန့်** သာ · ၂၄ နာရီ မ ပြည့် (2026-11-20)

> ⚠️ **ကန့်သတ်ချက်** — ဤဇယားသည် **sample window သာ** ဖြစ်သည် (တစ်ရက်စာ မ ဟုတ် · ၂၄ နာရီ မ ပြည့်)။
> အကြောင်းရင်း/သတိပေးချက်ကို **§၂.၁.၁** တွင် ဖတ်ပါ။ **ကိန်း အားလုံး ဤဇယား တစ်ခုတည်းတွင်** ရှိသည်။

**Provenance** — access log ကို `2026-11-20 10:38:20 UTC` တွင် ပြန်ဖွင့်သည်: server block နှစ်ခုလုံး (80 · 443) ထဲ
`access_log /var/log/nginx/access.log main;` တိုက်ရိုက် ထည့် · backup `realestate.conf.bak-20261120T103820` ·
`nginx -t` ✔ · `systemctl reload nginx` (repo ၏ `deploy/nginx-realestate.conf` လည်း လိုက်ပြင်ပြီး)။
ယခင် log သည် **0 byte** (mtime `2026-03-16`) ဖြစ်ပြီး rotated ဖိုင် မ ရှိသဖြင့် အတိတ် traffic ကို ပြန် မ တိုင်းနိုင်ပါ။

| အချက် | တန်ဖိုး — **sample ၁၂ မိနစ် ၄၀ စက္ကန့် သာ** (10:38:22 → 10:51:02 UTC) |
|---|---|
| **sample အတိုင်းအတာ** | **၇၆၀ s = ၀.၈၈%** တစ်ရက်၏ · **၂၄ နာရီ မ ပြည့်** (ပြည့်ချိန် `2026-11-21 10:38 UTC`) |
| request စုစုပေါင်း | **361** (loopback probe ၃ ခု အပါ · ဤ sample အတွင်းသာ) |
| ပျမ်းမျှ | **0.47 rps** · ~28 req/min *(sample အတွင်းသာ — တစ်ရက် ပျမ်းမျှ မ ဟုတ်)* |
| **peak rps (၁ စက္ကန့်)** | **10 rps** (10:42:50) — ceiling 215 rps ၏ **4.7%** |
| peak req/min | **36** (10:43) · ပုံမှန် 28–31 *(sample အတွင်း · တစ်ရက် peak hour မ ဟုတ်)* |
| status | 200 = **361 (100%)** — 4xx/5xx မ ရှိ |
| method | GET 345 · POST 22 |
| distinct endpoint | **10** |
| unique IP | 2 (admin session + ကျွန်ုပ်၏ probe) |
| အကြီးဆုံး endpoint | `live-chat/alerts` **120** · `clients/follow-ups/due` 48 · `api/system` 45 · `live-chat/unread-count` 24 · `wanted/new-count` 24 · `inquiries` 24 ×၃ · `live-chat/presence` 22 |
| ခန့်မှန်း (တိုင်းတာချက် မ ဟုတ်) | admin tab ၁ ခု ဆက်ဖွင့်ထားလျှင် ~1,700 req/hour ⇒ ၂၄ နာရီ ~41,000 req — **sample ၁၂.၆၇ မိနစ် (760 s) မှ ဆွဲထုတ်သည့် ခန့်မှန်း သာ၊ ၂၄ နာရီ တိုင်းတာချက် မ ဟုတ်** |
| admin polling / probe | admin browser session polling **358** · ကျွန်ုပ်၏ probe (curl) **3** |
| public traffic | window အတွင်း **≈0** · `property_view_log` စုစုပေါင်း view **11** (2026-10-21 မှစ) |
| ceiling အသုံးချမှု | **0.47 ÷ 215 rps ≈ 0.22%** · **peak 10 rps = 4.7%** *(sample အတွင်း — တစ်ရက် ပျမ်းမျှ မ ဟုတ်)* |
| admin tab တစ်ခု | **~0.47 rps** (358 req ÷ 760 s polling) ⇒ admin ၁၀ ဦး ≈ **4.7 rps** (ceiling ၏ 2.2%) |

**ဘာကို ပြသလဲ**
- လက်ရှိ traffic အားလုံးနီးပါးသည် **admin SPA ၏ polling** ဖြစ်သည် (endpoint ၁၀ ခုသာ · public page ≈ 0)။
- **peak rps 10** သည် ceiling 215 ၏ ၄.၇% သာ ⇒ လက်ရှိ တကယ့် ဝန်သည် ၂ ဆ/၃ ဆ ခန့်မှန်းချက်ကို ceiling အခြေခံဖြင့် သာ တွက်ရသည့် အကြောင်းရင်း။

**၁၄ ရက် / manual စစ်ရန်** (၂၄ နာရီ အတွက် collector ကို §၂.၁.၃ တွင် တပ်ပြီး — အောက်က command များသည်
ရက်ရှည် / လက်ဖြင့် စစ်ရန် ဖြစ်သည်)

```bash
# ၁) တစ်ရက်လျှင် request ပမာဏ (rotated .gz ပါ)
zcat -f /var/log/nginx/access.log* \
  | awk -F'[][]' '{split($2,t,":"); print t[1]}' | sort | uniq -c

# ၂) စက္ကန့်အလိုက် peak (တစ်ရက် အတွင်း)
zcat -f /var/log/nginx/access.log* \
  | awk -F'[][]' '{print substr($2,1,20)}' | sort | uniq -c | sort -rn | head -5

# ၃) endpoint အလိုက် (query string ဖြတ်)
zcat -f /var/log/nginx/access.log* \
  | awk -F'"' '{split($2,a," "); print a[2]}' | sed 's/?.*//' | sort | uniq -c | sort -rn | head -20
```

### ၂.၁.၃ **၂၄ နာရီ တိုင်းတာချက်** — hourly collector (တပ်ပြီး · 2026-11-25)

> ✅ **ဤအပိုင်းက §၂.၁.၁/၂.၁.၂ ၏ "sample သာ" ကန့်သတ်ချက်ကို ဖြေသည်။** log ကို တစ်နာရီတစ်ခါ
> စုစည်းသိမ်းသည့် collector ကို server ပေါ် တပ်ပြီး (2026-11-25 02:58 UTC)၊ 11-20 မှစ ရှိသည့် log
> **၁၁၂ နာရီ** ကို backfill လုပ်ထားသည် (**2026-11-25 05:33 UTC** တွင် status ဖတ်ပုံ bug ပြင်ပြီး ပြန်
> backfill — ④⑤ ၏ status ကိန်း များ ပြင်ထားသည်)။ ထို့ကြောင့် **၂၄ နာရီ / ၇ ရက် / ၉၀ ရက်** ကိန်းဂဏန်းကို
> နောက်ပိုင်း ချက်ချင်း ပြန်ထုတ်နိုင်သည်။

**① collector (server)**

| အချက် | တန်ဖိုး |
|---|---|
| Script (repo) | `deploy/umtk-nginx-collect.sh` |
| Script (server) | `/usr/local/sbin/umtk-nginx-collect` (root:root 0755) |
| Cron | `/etc/cron.d/umtk-traffic-collect` — `5 * * * * root …` (နာရီတိုင်း minute 5 တွင် **ယခင် နာရီ** ကို စုစည်း) |
| ထွက်ရှိသည့် ဖိုင် | `/var/log/umtk-traffic/hourly.tsv` · `endpoints.tsv` · `collector.log` (dir 0750 · ဖိုင် 0640) |
| ထိန်းသိမ်းချိန် | စုစည်းမှု **၉၀ ရက်** (log ကိုယ်တိုင် logrotate ၁၄ ရက်) |
| လုံခြုံရေး | log ကို **ဖတ်ရုံ** သာ · nginx config မ ထိ · `flock` ဖြင့် တစ်ချိန်တည်း run နှစ်ခု ကာကွယ် |
| စစ်ဆေးချက် | ✅ cron က **2026-11-25 03:05:01 UTC** တွင် ပထမဆုံး run ပြီ (`syslog`: `CRON … umtk-nginx-collect`) · 02:00 နာရီတွင် request မ ရှိသဖြင့် ဘာမှ မ ရေး (မှန်ကန်သည့် အပြုအမူ) · backfill ၁၁၂ နာရီ (2026-11-25 05:33 UTC ပြန် backfill) ✔ · လိုင်း ၁၁၂/၁၁၂ တွင် `s2xx+…+s5xx = requests` ✔ · တူညီ နာရီ ပြန် run လျှင် လိုင်း မ တိုး ✔ |

**② ဖိုင် ဖော်မတ် (ဤသည်က §၂.၁.၃ ဇယားများ ဖြည့်ရန် စံ)**

`hourly.tsv` — ၁ လိုင်း = ၁ နာရီ (UTC) · TSV · `#` မှတ်ချက် + column header ၂ လိုင်း:

| ကော်လံ | အဓိပ္ပာယ် |
|---|---|
| `hour_utc` | `YYYY-MM-DDTHH` — log ၏ `$time_local` (+0000 · server TZ = UTC) မှ |
| `requests` | ထို နာရီ အတွင်း request စုစုပေါင်း |
| `rps` | `requests ÷ 3600` (နာရီ တစ်ခုလုံး ပျမ်းမျှ) |
| `peak_rps` | အမြင့်ဆုံး **၁ စက္ကန့်** အတွင်း request အရေအတွက် |
| `peak_min` | အမြင့်ဆုံး **၁ မိနစ်** အတွင်း request အရေအတွက် |
| `s2xx` … `s5xx` | HTTP status class အလိုက် အရေအတွက် |
| `get` · `post` | method အလိုက် |
| `probe` | scan/bot probe — `wp-admin` · `*.php` · `.env` · `.git/` · `xmlrpc` · `cgi-bin` |
| `unique_ip` | ထို နာရီ အတွင်း မတူ IP အရေအတွက် |

`endpoints.tsv` — ၁ လိုင်း = (နာရီ, endpoint, count) · query string ဖြတ်ထားသည် (PII မ ပါ):

```
hour_utc	endpoint	count
2026-11-24T05	/wp-admin/install.php	246
```

**③ အသုံးပြုပုံ (ဒေတာ အသစ် ထုတ်ရန်)**

```bash
# rolling ၂၄ နာရီ → doc ထဲ တိုက်ရိုက် ကူးနိုင်သည့် markdown
essh root@118.27.151.191 '/usr/local/sbin/umtk-nginx-collect --summary --hours 24 --md'

# ၇ ရက် / ၉၀ ရက် · ရွေးထားသော နာရီ တစ်ခု · backfill
/usr/local/sbin/umtk-nginx-collect --summary --hours 168 --md
/usr/local/sbin/umtk-nginx-collect --hour 2026-11-24T05
/usr/local/sbin/umtk-nginx-collect --backfill
```

**doc ဖြည့်ရန် အဆင့်** — ① အထက်က `--summary --hours 24 --md` ကို run ② ထွက်လာသည့်
"**ကာလ**" လိုင်းနှင့် ဇယား ၂ ခုကို အောက်က "④ တိုင်းတာချက်" နေရာတွင် အစားထိုး
③ ရက်စွဲ/အချိန် (UTC) ကို အတူ ပြောင်း ④ `docs/CODE-CHANGELOG.md` entry ထည့်။

**④ တိုင်းတာချက် (2026-11-25 02:58 UTC တွင် run · rolling ၂၄ နာရီ)**

**ကာလ** — `2026-11-24T01` → `2026-11-25T01` UTC · **24 နာရီ** (ဤ window အတွင်း log ရှိသည့် နာရီ)

| အချက် | တန်ဖိုး |
|---|---|
| request စုစုပေါင်း | **444** |
| ပျမ်းမျှ | **0.005 rps** · ~0.3 req/min |
| peak rps (၁ စက္ကန့်) | **5 rps** |
| peak req/min | **177** (`2026-11-24T05` နာရီ) |
| status | 2xx **387** · 3xx **38** · 4xx **19** · 5xx **0** |
| method | GET **435** · POST **8** |
| probe/scan | **276 (62.2%)** |
| unique IP (အများဆုံး နာရီ) | **8** (`2026-11-24T06`) |

| # | endpoint | count |
|---|---|---|
| 1 | `/` | 57 |
| 2 | `/wp-admin/install.php` | 26 |
| 3 | `/robots.txt` | 13 |
| 4 | `/favicon.ico` | 6 |
| 5 | `/api/session/properties` | 6 |
| 6 | `/api/public/properties` | 4 |
| 7 | `/icons/apple-touch-icon.png` | 4 |
| 8 | `/api/auth/me` | 3 |
| 9 | `/api/public/announcements` | 3 |
| 10 | `/api/public/chatbot-faqs` | 3 |

**⑤ အနက်ဖွင့်**
- **တစ်ရက် ၄၄၄ request = 0.005 rps** — ceiling 215 rps ၏ **0.0023%**။ ထို့ကြောင့် ၂ ဆ/၃ ဆ ဆိုသည်မှာ
  လက်ရှိ တကယ့် **လူ ဝန်** (444 − 276 scan ≈ **၁၆၈ req/day ≈ 0.002 rps**) ၏ ၂/၃ ဆ မ ဟုတ်ဘဲ
  **ceiling အခြေခံ** ခန့်မှန်း ဖြစ်ကြောင်း ထပ် တစ်ချက် အတည်ဖြစ်သည်။
- **peak req/min 177 သည် scan burst** (`2026-11-24T05`: 283 request / 246 probe) — အသုံးပြုသူ peak မ ဟုတ်။
  ထို့ကြောင့် capacity ဇယား (§၂.၂) တွင် ဤ peak ကို အခြေခံ အဖြစ် မ သုံးရ။
- **5xx 0 / ၂၄ နာရီ (0.0%)** — 2026-11-25 05:33 UTC တွင် ပြန်စစ်ပြီး မှန်သည့် ကိန်း။ ယခင် ဤဇယားက
  **5xx ၄ (0.9%)** ဟု ပြခဲ့သည် — collector ၏ status ဖတ်ပုံ bug (**request ၏ ပိတ် quote မတိုင်မီ**
  path/query ထဲက ဂဏန်း ၃ လုံးကို status ဟု ယူခြင်း) ကြောင့် `/…/999` · `/…/123` ကဲ့သို့ path ရှိ
  request များ 5xx/4xx အဖြစ် မှား ရေတွက်ခံခဲ့သည်။ raw log ကို တိုက်ရိုက် (`$9`) ရေတွက်ချက်နှင့်
  collector ကိန်း နှစ်ခု လုံး **444 · 387/38/19/0** ဖြစ်၍ ကိုက်ညီသည် · log တစ်ခုလုံးတွင် တကယ့် 5xx
  လိုင်း **0** ခု။ status parse ကို ပြင်ပြီး (`deploy/umtk-nginx-collect.sh` — request quote ပြီးမှ
  status ယူ) **၁၁၀ နာရီ** ပြန် backfill လုပ်ထားသည် — လိုင်း ၁၁၂/၁၁၂ တွင် `s2xx+…+s5xx = requests` ✔။
  ပြန် backfill window (၁၁၀ နာရီ · `2026-11-20T12` → `2026-11-25T05`) — request **5,074** · 2xx **4,021** ·
  3xx **865** · 4xx **188** · **5xx 0**။
- **scan 62%** — public site သို့ WordPress probe များ ပုံမှန် ဝင်နေသည် (404/301 အများစု)။

**⑥ ကန့်သတ်ချက် (သိထားရန်)**
- `--hours 24` သည် **rolling** ဖြစ်သည် — ဤဇယားပါ တန်ဖိုးသည် 2026-11-25 02:58 UTC အခြေအနေ။ နောက်နေ့ ပြန် run လျှင် ကိန်း ပြောင်းမည်။
- collector သည် cron ဖြင့် နာရီတိုင်း run သည်; **၁၄ ရက် ကျော် ရပ်နေလျှင်** ထို ကာလ၏ log က logrotate ဖြင့်
  ပျောက်သဖြင့် ပြန်ဖြည့်၍ မ ရတော့ပါ (စုစည်းမှု ဖိုင် ကိုယ်တိုင် ၉၀ ရက် ထိန်းသည်)။
- `probe` သည် heuristic ဖြစ်သည် (WP/php/.env စသည်) — အခြား bot (Googlebot စသည်) ကို မ ခွဲပါ။
- local fixture တွင် path ထဲ ဂဏန်း ပါသည့် request (`/api/properties/123` → 200 · `/missing/999` → 301)
  ထည့်၍ status မှန် ကြောင်း စမ်းပြီး (2026-11-25 — bug ပြန် မ ဖြစ်စေရ · peak/probe/idempotent merge ✔)၊
  server တွင် ၁၁၂ နာရီ backfill ✔ · လိုင်း ၁၁၂/၁၁၂ ကိုက် ✔။

> 🧮 **guard (2026-11-25 ထပ်တိုး)** — §၂.၁.၃ ④ ၏ ကိန်း **၁၄ ခု** (requests · avg rps · peak rps · peak/min ·
> 2xx/3xx/4xx/5xx · GET/POST · probe ကိန်း/% · unique IP · backfill နာရီ) ကို collector `hourly.tsv` မှ
> `scripts/check-arch-review-numbers.mjs` က ပြန်တွက်၍ ဤဇယားနှင့် တိုက်စစ်သည် —
> `node scripts/check-arch-review-numbers.mjs --traffic=<hourly.tsv>` (သို့ env `ARCH_REVIEW_TRAFFIC_TSV` ·
> default `docs/umtk-traffic-hourly.tsv`)။ စာတမ်းပါ `**ကာလ** — … → … UTC` ကို ဖတ်၍ ထို window အတွင်းသာ
> ရေတွက်သဖြင့် window ပြောင်းလျှင် ကိန်း အတူ ပြောင်းရမည်။
> TSV မ ပါလျှင် ထို ၁၄ ခုကို **“မ စစ်နိုင်”** ဟု ရှင်းရှင်း ပြ (exit 0 · ကျန် ၅၄ ခု စစ်ဆေးချက် မ ထိ)။
> **TSV မှ မ တွက်နိုင်သည့် ကိန်း** (ဤစာတမ်းတွင် ရှိသော်လည်း guard မ ဖမ်း) — RPS ceiling
> (215/205/274–295/85) · p50/p95 · PDF 0.6–1.0 s · DB 20 MB · property 82→240 · 2×/3× ခန့်မှန်းချက် —
> ထို ကိန်းများသည် load test / DB / staging တိုင်းတာချက် ဖြစ်သဖြင့် collector TSV သည် ရင်းမြစ် မ ဟုတ်။

### ၂.၂ ၂ ဆ traffic — ဘာဖြစ်မလဲ

> **ဤဇယား၏ "၂ ဆ" သည် "လက်ရှိ တိုင်းထားသည့် throughput (rps) ၏ ၂ ဆ" ဖြစ်သည်** — (ထို rps ကိုယ်တိုင် **sample ၁၂.၆၇ မိနစ် (760 s) မှ** ရသည် · ၂၄ နာရီ မ ပြည့်) —
> တစ်ရက်စာ ကို sample မှ မ တိုင်းခဲ့သဖြင့် "အသုံးပြုသူ peak ၏ ၂ ဆ" ဟု မ ဆိုနိုင်ပါ (ယခု ၂၄ နာရီ တိုင်းတာချက် — **§၂.၁.၃: ၄၄၄ req/day**)။

| အပိုင်း | ခန့်မှန်း (တိုင်းတာချက် မှ ဆွဲ) | အဆင့် |
|---|---|---|
| Listing API (cache ဖြင့် ~290 rps) | ၂ ဆ ဖြစ်လျှင် ~580 rps လို ⇒ **2 vCPU မလုံ** (≈110 rps/vCPU) | 🔴 ပြည့် |
| Home SSR 85 rps | viral/post share တစ်ခုတည်းဖြင့် ပြည့်နိုင် — queue ဖြင့် ခံ (error မ ရ) သို့သော် p95 ထောင်တက် | 🔴 ပြည့် |
| PDF/xlsx export | CPU worker ကာထားသဖြင့် API မ ကျ ✅ (တိုင်းပြီး — baseline 227 → 234 rps) | 🟢 ကောင်း |
| DB | query အားလုံး <1 ms · pool 20 · `max_connections 100` | 🟢 ကောင်း |
| Memory | peak 674 MB (export ပါ) / 1,250 MB cap — ၂ ဆ traffic အတွက် လုံလောက် | 🟢 ကောင်း |
| Backup / disk | ZIP အရွယ် ဒေတာနှင့် အတူ တက် — ၂ ဆတွင် ပြဿနာ မ ရှိ | 🟡 လတ် |

**ကောက်ချက်** — ၂ ဆ traffic ကို **vCPU တိုးခြင်း (2 → 4) ဖြင့် ဖြေရှင်းနိုင်သည်**၊ ကုဒ် မ ပြင်ဘဲ။
သို့သော် **failover headroom မ ရှိ** — deploy/restart/PDF burst တစ်ခုခုက အသုံးပြုသူ မြင်ရသည့် အထိ ကျစေမည်။

### ၂.၃ ၃ ဆ ဒေတာ (property 82 → ~240 · ၃ နှစ် စုပုံချိန်)

| အပိုင်း | လက်ရှိ | ၃ ဆ | အန္တရာယ် |
|---|---|---|---|
| DB အရွယ် | 20 MB | ~45–60 MB | 🟢 မ ပြဿနာ (shared_buffers 512 MB ထဲ ဝင်) |
| `properties` query | index scan / seq scan (82 row) | ~240 row — **seq scan ဆက် optimal** | 🟢 |
| `property_media` (bytea) | 6.4 MB / 35 row | ~20 MB | 🟡 DB ထဲ ပုံ သိမ်း — backup/restore အရွယ် တက် |
| `activity_logs` | 1,217 row (416 kB) | ~4,000 row | 🟡 retention (view-log cleanup ရှိ · activity_logs မရှိ) |
| PDF export (300 row report) | 0.6–1.0 s | ~1.5–2.5 s (ခန့်မှန်း · linear) | 🟠 main thread ကို ကြာကြာ ကိုင် |
| Backup ZIP | ဒေတာ+ပုံ | ~၃ ဆ | 🟠 restore အချိန် တက် · drill မ လုပ်ရသေး |

**ကောက်ချက်** — ၃ ဆ **ဒေတာ** က ဒီ စနစ်အတွက် ပြဿနာ မ ဟုတ်ပါ (PostgreSQL က အလွယ်တကူ ကိုင်နိုင်)။
ပြဿနာ ဖြစ်မည်က **backup/restore အချိန်** နှင့် **PDF export** သာ။

### ၂.၄ Bottleneck အစီအစဉ် (၃ ဆ traffic ဖြစ်လျှင် ဘယ်ဟာ အရင် ကျမလဲ)

| # | Bottleneck | သက်သေ | ဘာကြောင့် အရင် ကျ |
|---|---|---|---|
| **B1** | **Node process ၁ ခု / 2 vCPU** | listing 215 rps · `/` 85 rps · c=20 တွင် RPS မ တိုး | CPU-bound — core တိုးမှ တိုးသည် |
| **B2** | **`renderPdfHtml()` main thread** | PDF ၁ ခု ~1.4 s · ၅ ခု = 5.9 s serialized · `cpu.limits.pdf = 1` | event loop ကို တိုက်ရိုက် ပိတ် (health ပါ နှေး) |
| **B3** | **in-process scheduler ၆ ခု** — ✅ **leader-lock ချိတ်ပြီး (2026-11-28)** | `index.js` ထဲက timer ၆ ခု — alerts `setInterval` 10min (960) · follow-up 1h (964) · plan-expiry 1h (969) · `startCloudAutoBackup()` (settings `hours` · default 24h · ပထမ run ၅ မိနစ်) · `startTempSweeper()` 3h · `startViewLogCleanup()` 6h (ပထမ run ၅ မိနစ်) — အားလုံး `lib/schedulerGate.js` → `lib/schedulerLock.js` မှတဆင့် | ✅ instance ၂ ခု ဖွင့်လျှင် **email ၁ ကြိမ်သာ** (lock `SET NX PX`) · `SINGLE_INSTANCE=1` rollback · ⚠️ staging တွင် တကယ် မ တိုင်းရသေး · ကျန် တားသည့် အရာ = **B4/B5** |
| **B4** | **per-process cache** — ✅ **Redis cache ချိတ်ပြီး (2026-11-28)** | ~~listing ၃၀ စက္ကန့် memory cache · ipBans ၂၀ စက္ကန့်~~ → `lib/sharedCache.js` (Redis `SET … PX` · memory fallback) | instance အားလုံး တူညီသော cache ကို မြင်; admin invalidate ⇒ Redis `SCAN`+`UNLINK` ⇒ အားလုံး ရှင်း · ⚠️ staging တွင် တကယ် မ တိုင်းရသေး · ကျန် တားသည့် အရာ = **B5** |
| **B5** | **local disk** (`uploads/` · `umtk-tmp`) + media bytea — ⚙️ **ကုဒ် ပြီး (2026-11-28)** | ~~single host~~ → `UPLOAD_DIR` · `TEMP_DIR` ကို `lib/paths.js` တစ်နေရာတည်းမှ ဆုံးဖြတ် (ယခင် ဖိုင် ၃ ခုတွင် hardcode) | ကုဒ်က shared volume/NFS ကို ထောက်ပံ့ပြီး; ⚠️ **ဖိုင် ရွှေ့ခြင်း + env ထားခြင်းကို server ပေါ်တွင် မ လုပ်ရသေး** (runbook §၁၃) ⇒ instance ၂ ခု မတင်မီ လိုသည် |
| **B6** | PG `max_connections 100` | pool 20/instance | instance ၅ ခုတွင် ပြည့် (20×5 = 100) |
| **B7** | i18n စာအုပ် ၂ ခု client bundle | `lang-en` + `lang-zh` | bundle အရွယ် တက် → mobile first-load နှေး |

**အရေးကြီး** — B2 ကြောင့် **PDF ၁ ခု လုပ်နေစဉ် API တစ်ခုလုံး (health ပါ) ရပ်သည်**။
`CPU_PDF_PARALLEL = 2` ကို စမ်းပြီး **အကျိုး မ ရှိ** ဟု တိုင်းပြီးသား (`docs/MEASUREMENTS-2026-11-18.md` §14) —
အကြောင်းရင်းမှာ render က main thread ဖြစ်နေခြင်း။

### ၂.၅ Scale-out ကို တားထားသည့် ၃ ချက် (နှင့် ဖြေရှင်းနည်း)

| တားဆီးချက် | ဖြေရှင်းနည်း (အလွယ် → ခက်) | လုပ်ငန်း |
|---|---|---|
| scheduler ၆ ခု instance တိုင်း run | ① Redis `SET NX PX` leader-lock ဖြင့် တစ်ခုတည်း ကို run ② (သို့) `SERVICE_ROLE=scheduler` env ဖြင့် instance တစ်ခုတွင်သာ ဖွင့် | ~half day |
| per-process cache | ✅ **ရွှေ့ပြီး (2026-11-28)** — `lib/sharedCache.js` (Redis `SET … PX` · memory fallback) | ပြီး |
| local disk | ① shared volume (NFS/object storage) ② media ကို S3/R2 သို့ ရွှေ့ | 2–5 day |

> 📊 **route SQL စစ်ချက်** — `server/src/routes/**` တွင် `WHERE` မ ပါဘဲ `LIMIT` လည်း မ ပါသော `SELECT` statement **၀** ခု (အနက် multi-row — aggregate/id `=$n` မ ဟုတ်သည့် — **၀** ခု) ရှိသည်။ ထို query များသည် row အားလုံး ပြန်နိုင်သဖြင့် ဒေတာ တိုးလာလျှင် နှေးလာမည်။ `check-arch-review-numbers` က ဤ ကိန်း ၂ ခုကို static စစ်သည် — **ကိန်း တိုးလျှင် FAIL** ⇒ query အသစ်တွင် `WHERE`/`LIMIT` ထည့်ပါ (သို့) စာတမ်း ကိန်း ညှိမည့် အကြောင်းရင်း ရှင်းပါ။
>
> ✅ **၂၀၂၆-၁၁-၂၈ — ၄၄ → ၀ ပြီး**: route အားလုံးတွင် `LIMIT` ထည့်ပြီး (users 5,000 · sessions 2,000 · backups 200 · plot layers 1,000 · facets 5,000 …)၊ **backup dump / restore / sequence** ကဲ့သို့ “အားလုံး လိုသည်”ဟု တမင် မှတ်ထားသော query များကို `/* arch:full-scan */` marker ဖြင့် ခွဲထားသည် (guard က ထို marker ပါ statement ကို မ ရေတွက်)။

> ✅ **ကြိုပြင် ပြီးသား** — rate-limit ကို Redis ပေါ် ရွှေ့ပြီး (`docs/RATE-LIMIT-REDIS.md`) · session က DB ထဲ (stateless auth) ·
> `deploy/nginx-realestate.conf` တွင် `proxy_pass http://127.0.0.1:3001` တစ်ခုတည်း ⇒ **upstream block ထည့်ရုံဖြင့် ၂ instance ချိတ်နိုင်**။

### ၂.၆ ဖြေရှင်းနည်း အဆင့်လိုက် (ငွေ/အချိန် အနည်းဆုံး အရင်)

1. **vCPU 2 → 4** (ဒေါ်လာ အနည်းငယ်) — ၂ ဆ traffic အတွက် ကုဒ် မ ပြင်ဘဲ ရ။
2. **B2 ကို ဖြေ** — `renderPdfHtml()` ကို worker thread ထဲ ရွှေ့ (သို့) string build ကို မြန်အောင် ပြင် ⇒ PDF လုပ်နေစဉ် API မ ရပ်။
3. **B3 leader-lock** — ✅ **ပြီး (2026-11-28)** — `schedulerGate` + ၆ job · `test/scheduler-gate.test.js` 12/12 · staging တွင် instance ၂ ခု ဖြင့် တိုင်းရန် ကျန်။
4. **nginx upstream ၂ ခု + Redis cache** — ၃ ဆ traffic။
5. **PostgreSQL read replica + PgBouncer** — DB ကို နောက်ဆုံးမှ (ယခု လုံးဝ မ လို)။

### ၂.၇ အထောက်အထား ပြည့်စုံမှု — 2×/3× + bottleneck (၁၀၀% စာရင်း)

| ရင်းမြစ် | ထည့်ထားသည့် အချက် | ဘယ်ပိုင်း |
|---|---|---|
| `docs/MEASUREMENTS-2026-11-18.md` §1–§6 · §11 · §14 · §16 | listing **200–215 rps** · c=5→20 တွင် p50 22→92 ms ⇒ **2 vCPU CPU-bound ceiling** · `/` 85 rps · EXPLAIN <1 ms · DB 20 MB · soak 511,683 req / 0 error · PDF `TYPE_LIMIT` A/B (limit 2 အကျိုး မ ရှိ) · memory peak | ၂.၁ · ၂.၄ · ၂.၅ |
| `docs/LOADTEST-RESULTS.md` | local autocannon — health **2,355–2,778 rps** · properties **840–972 rps** (local ≠ production · disk/CPU ကွာ) | ၂.၁ (သတိထား ဖတ်ရန်) |
| `docs/CPU-OFFLOAD.md` | ExcelJS ၂၀,ဝဝဝ row: event loop ရပ်ချိန် **1,203 → 15 ms (≈၈၀ ဆ)** · PDF ကို worker သို့ ရွှေ့ပြီး · Chrome ၁ ခုသာ (`TYPE_LIMIT`) · worker idle retire | ၂.၄ B2 |
| `docs/EXPORT-LATENCY-PROD.md` | unauth export → **401** ✔ · `download-photo` p50 **735 ms** / 203 KB · local harness: reports PDF 814 ms (306 KB) · xlsx 18–37 ms | ၂.၁ · ၂.၄ |
| `docs/SOAK-2026-11-19.jsonl` · `SOAK-2026-11-20.jsonl` | ၃၀ မိနစ် sustained — rps 274–295 · p95 23.5 ms · memory trend ~0 | ၂.၁ |
| `docs/CODE-CHANGELOG.md` (PDF bottleneck entry) | PDF ၏ အချိန် အများစုက **`renderPdfHtml()` main thread** (~1.4 s/ခု) ဖြစ်ကြောင်း ရှာတွေ့ချက် | ၂.၄ B2 |
| production `nginx access.log` | sample 12m40s (760 s) · 361 req · 0.47 rps · peak 10 rps (၂.၁.၁/၂.၁.၂) · **24h collector: 444 req/day · 0.005 rps · probe 62%** (၂.၁.၃) | ၂.၁.၁ · ၂.၁.၂ · ၂.၁.၃ |

**၂ ဆ / ၃ ဆ အတွက် အခြေခံ တွက်ချက်မှု (အားလုံး ဤ အထောက်အထားမှ)**

| ခန့်မှန်းချက် | အခြေခံ (တိုင်းပြီး) | ရလဒ် |
|---|---|---|
| ၂ ဆ traffic | listing cache-warm **290 rps** × 2 = 580 rps · 2 vCPU က ~110 rps/vCPU | **2 vCPU မ လုံ → 4 vCPU** |
| ၃ ဆ traffic | 870 rps ⇒ instance ၃ ခု (290 rps/instance) | **horizontal scale လို · B3/B4 ကျပြီ (2026-11-28)၊ B5 ကုဒ် ပြီး (shared volume ရွှေ့ရုံ)** |
| ၃ ဆ ဒေတာ | DB 20 MB × 3 ≈ 60 MB · property 82 → 246 · EXPLAIN seq scan <1 ms | **ပြဿနာ မ ရှိ** (backup/PDF သာ linear တက်) |
| လက်ရှိ အသုံးချမှု | peak 10 rps ÷ 215 rps | **4.7%** |

> **ကန့်သတ်ချက် (ပြန်လည်)** — ၂ ဆ/၃ ဆ ကို **တကယ် load test ဖြင့် မ စမ်းရသေး**; ဤဇယားသည်
> တိုင်းပြီး ceiling မှ **တွက်ချက်ချက် (projection)** ဖြစ်သည်။ ၃ ဆ ဒေတာ ဖြင့် PDF/backup အချိန်သည်
> **linear ခန့်မှန်း** သာ (တိုင်းတာချက် မ ဟုတ်)။

---

## ၃။ Modifiability — ပြင်ရ/ထည့်ရ လွယ်မလား

### ၃.၁ ပုံမှန် အလုပ် ၅ မျိုး အတွက် ထိ ရမည့် နေရာ (extension points)

| အလုပ် | ထိ ရမည့် နေရာ | အရေအတွက် | ခန့်မှန်း အချိန် |
|---|---|---|---|
| **Admin page အသစ်** တစ်ခု | ① `server/src/routes/<x>.js` ② `index.js` mount ③ `client/src/pages/admin/<X>.jsx` ④ `App.jsx` route ⑤ `AdminPanel.jsx` nav ⑥ `shared/permissions-catalog.js` ⑦ i18n ၂ ဖိုင် ⑧ changelog | ၈ | ~half day |
| **DB field အသစ်** | ① `schema.sql` ② `migrations/<N>/up.sql`+`down.sql` ③ `schema-sync` test pass ④ route (SELECT/INSERT) ⑤ client form ⑥ admin display ⑦ i18n ⑧ changelog §4 | ၈ | ~half day |
| **Public page ပြင်ခြင်း** (DOM) | ① page ② `SiteLayout.jsx` ③ `server/src/home-shell-parts.js` **byte-exact** ④ `homeShellParity` test ⑤ i18n | ၅ | ၁–၂ နာရီ (mirror ကြောင့် ၂ ဆ) |
| **Label ဘာသာပြန် ထည့်ခြင်း** | `t('မြန်မာ…')` + `lang-en.js` + `lang-zh.js` (+ i18n baseline) | ၃ | မိနစ် |
| **Report/export အသစ်** | ① `routes/reports.js` ② `lib/pdf-html.js` (tab) ③ client Reports tab ④ label tables (divergence — ၃ နေရာ) ⑤ `test:pdf` | ၅ | ၁ day |

**ကောင်းသည့် အချက်** — ဤ ပုံစံက **ခန့်မှန်းနိုင်သည်** (predictable)။ ထည့်ရန် နေရာ ပျောက်နေခြင်း မ ရှိ —
feature အသစ် ထည့်လျှင် guard တစ်ခုခု က မ လွတ်စေရ ဖမ်းသည် (`wiring-sync` — dead module/dangling import ရှိလျှင် FAIL)။

### ၃.၂ ဒဏ်ပေးသည့် အချက် (friction) — အဆင့်လိုက်

| # | Friction | ဘယ်လို ထိ | ဖြေရှင်းရန် |
|---|---|---|---|
| **M1** | `AdminPanel.jsx` 2,398 line | settings section တစ်ခု ပြင်လျှင် ဖိုင်တစ်ခုလုံး ဖတ်ရ · merge conflict အများဆုံး | section တစ်ခုချင်း component ခွဲ (`SettingsSection/…`) |
| **M2** | `routes/properties.js` 1,589 · `public.js` 1,418 | route အသစ် ထည့်ရန် ဖိုင် ကြီးထဲ ထည့်ရ — တစ်ခု ပြင်လျှင် တစ်ခု ကျိုးနိုင် | `routes/properties/` (crud · media · import · export) ခွဲ |
| **M3** | i18n စာအုပ် ၂ ခု (EN+ZH) + မြန်မာ key | label တိုင်း ဖိုင် ၃ ခု · `lang-zh` နောက်ကျ (baseline debt) | ရှိပြီးသား ပုံစံ ဆက်လိုက်ရန် — ဤသည် လက်ရှိ စံ; အသစ် မ ထွင်ရ |
| **M4** | SQL က route ထဲ တိုက်ရိုက် (service အလွှာ မ ရှိ) | လုပ်ငန်း စည်းမျဉ်း တစ်ခုကို HTTP မလိုဘဲ စမ်းလို့ မ ရ · query မိတ္တူ ဖြစ်နိုင် | လိုအပ်သည့် report/dashboard query များကို `lib/` သို့ ရွှေ့ (အားလုံး မ လိုပါ) |
| **M5** | SSR byte-exact mirror | public DOM ပြင်တိုင်း နှစ်နေရာ — မ လိုက်လျှင် hydration ကျ | guard ရှိပြီး (FAIL မြန်) ⇒ လက်ခံနိုင် |
| **M6** | settings key allow-list (C3) | key အသစ် ထည့်ရန် နေရာ ၂ ခု — guard မ ရှိ | `settings-keys.test.js` ထည့်ရန် (သေး) |
| **M7** | ESLint/Prettier မ ရှိ (129+84 ဖိုင်) | dead code/style ကို စက်မ စစ် — review အချိန် ကုန် | roadmap တွင် ရှိပြီး · ဦးစားပေး မဟုတ် |

### ၃.၃ Modifiability ကို ထောက်ထားသည့် စနစ် (safety net)

| ကာကွယ်မှု | ဘာကို ဖမ်းသည် | အားသာချက် |
|---|---|---|
| `test/schema-sync.test.js` | schema.sql ↔ migrations မကိုက် | DB drift ကို merge မတိုင်မီ ဖမ်း |
| `import-boundaries` | အလွှာ ဖြတ် import | မမြင်ဘဲ ကျိုးခြင်းကို ဖမ်း |
| `dupRegistry` + `dup:audit` | မိတ္တူ ၁၆ အုပ်စု drift | တစ်ဖက် ပြင်လျှင် FAIL (ဘယ်တုံး ကွဲသည်အထိ) |
| `wiring-sync` | dead module · dangling import | feature ဖျက်ချိန် ကျန် ကုဒ် မ ကျန် |
| `homeShellParity` · `ssrParity` | SSR ↔ client markup | hydration bug (အများဆုံး ဖြစ်တတ်) |
| `permissions-sync` | client ↔ server permission | UI ပြ/API ငြင်း မဖြစ် |
| client **1,132** test (**132** ဖိုင် · static ကြေညာ) + server **1,314** test (**96** ဖိုင် · static ကြေညာ) | behavior | refactor လုပ်ရဲသည် |

**ကောက်ချက်** — ဤ repo တွင် **"ပြင်ရဲသည်"** ဖြစ်စေသည့် အကြောင်းရင်းက test/guard ဖြစ်သည်၊ ကုဒ် ဖွဲ့စည်းပုံ မဟုတ်။
ထို့ကြောင့် ဖိုင် ခွဲခြင်း (M1/M2) ကို **ခွဲပြီး test အတူ တွဲခွဲ** လုပ်ရမည် — မဟုတ်လျှင် အားသာချက် ပျောက်မည်။

### ၃.၄ အထောက်အထား ပြည့်စုံမှု — modifiability (၁၀၀% စာရင်း) · row **၉**

| ရင်းမြစ် | ထည့်ထားသည့် အချက် | ဘယ်ပိုင်း |
|---|---|---|
| `docs/audit/2026-09-29-full-project-audit.md` §H · §L-4 | ဖိုင် အရွယ်အစား (AdminPanel **2,398** · `properties.js` **1,589** · `public.js` **1,418** · `admin.js` **1,344** · `lang-en.js` **1,824 line / 1,713 key**) · i18n စာအုပ် ၂ ခု | ၃.၁ · ၃.၂ M1/M2/M3 |
| `docs/Audit-Report-2026-09-28.md` §H · F-18 | ဖိုင် အရွယ် ပြောင်းလဲမှု (AdminPanel 2,467→**2,398** · `PropertyForm` 1,293→**1,316** · `HelpPage` 1,193→**1,263**) ⇒ အရွယ် မ လျော့သေး | ၃.၂ |
| `docs/MAINTENANCE-AUDIT.md` | settings allow-list drift (**C3**) — key အသစ် ထည့်ရန် နေရာ ၂ ခု · guard မ ရှိ (M6) | ၃.၂ M6 |
| `client/src/lib/dupRegistry.js` + `npm run dup:audit` | မိတ္တူ **၁၆** အုပ်စု — တစ်ဖက် ပြင်လျှင် FAIL · de-dup မလုပ်မီ `dedup` မှတ်ချက် ဖတ်ရ | ၃.၃ |
| `scripts/check-import-boundaries.mjs` | စည်းမျဉ်း **၆** ခု · ချွင်းချက် **၄ + ၄** (specifier-level · အကြောင်းရင်း ပါ) · `--self-test` ဖြင့် အလွတ် pass ကာကွယ် | ၃.၃ |
| guard test စာရင်း (`schema-sync` · `permissions-sync` · `homeShellParity` · `ssrParity` · `wiring-sync` · `i18n:audit` baseline) | feature ထည့်/ဖျက်ချိန် ကျိုးခြင်းကို ဖမ်းသည့် safety net **၇** မျိုး | ၃.၃ |
| test ကိန်း — client **1,128** (132 ဖိုင် · **static ကြေညာ**) · server **1,193** (84 ဖိုင် · **static ကြေညာ** · schema-sync M-4b +၄ · alert watermark guard +၂) ⇒ **၂ ဖက်လုံး ရင်းမြစ် တူ** (`test(`/`it(` ကို static ရေတွက် · guard က ထို တစ်ခုတည်း စစ်သည်) · client **run** ကိန်း **1,220** (2026-11-27 vitest · `.each` ချဲ့ချက် ပါ ⇒ run ≠ static ၉၂) — run ကိန်းကို guard မ စစ် | refactor လုပ်ရဲသည့် အခြေခံ — အပြုသဘော အထောက်အထား | ၃.၃ |
| static scan (ဤစစ်ဆေးချက်) | ESLint/Prettier **မ ရှိ** (client ၁၂၉ + server ၈၄ ဖိုင် ကို စက်မ စစ်) · extension-point ဇယား **၅** မျိုး (ဖိုင်ဖတ်စစ်) | ၃.၁ · ၃.၂ M7 |
| `docs/CODE-CHANGELOG.md` (2026-11-25 settings repository · 2026-11-17 aria-label) | တကယ် ပြင်ပြီး တိုင်းတာချက် — settings SQL နေရာ **၁၆ route ဖိုင် → ၁** (`lib/settings.js`) · **ယခု route ထဲ raw settings SQL ၀** (ကုဒ်မှ တွက်) ⇒ key အသစ် ထည့်ရန် နေရာ လျော့ · icon-only ခလုတ် **၅၄** ခု (ကုဒ်မှ တွက် · test ဖိုင် ထဲ စာသား ကို မ ရေတွက်) · `aria-label` မ ပါ **၀** · စာသား လုံးဝ မပါဘဲ `aria-label`/`title` မရှိ ခလုတ် **၀** (emoji-only ဖမ်းသည့် static စစ်ချက် · self-test ပါ) · ထို commit ချိန် **၅၃** ခုအနက် ၄၄ ခုတွင် `aria-label` ဖြည့်ရန် **၁၈** ဖိုင် ထိ (ဖိုင် တစ်ခုတည်း မ ဟုတ်) — **သမိုင်း ကိန်း** — ၄၄ · ၁၈ (ကုဒ်မှ မ တွက်နိုင်) | ၃.၁ · ၃.၂ M4 |

> ⚠️ **မ စစ်နိုင်သေး / အာမခံ မ ရသေး** — ① **ESLint/Prettier မ ရှိ** ⇒ dead code · unused import · style ကို စက် မ ဖမ်း (M7 · roadmap တွင် ရှိပြီး ဦးစားပေး မဟုတ်) ② **M1/M2 ဖိုင် ခွဲခြင်း မ လုပ်ရသေး** ⇒ ခွဲပြီးနောက် extension-point ကိန်း လျော့မလား **တိုင်းမ ရ** ③ **C3/M6 `settings-keys` guard မ ရှိ** ⇒ settings key တစ်ဖက် မ ထည့်လျှင် မိမည့် အာမခံ မ ရှိ ④ extension-point အရေအတွက် (၈/၈/၅/၃/၅) ကို guard မ လုပ်ထား — ကုဒ် ပြောင်းလျှင် လက်ဖြင့် ပြန်ရေတွက်ရမည် ⑤ "feature အသစ် ထည့်ရ ကြာချိန်" (half day / 1 day) သည် **ခန့်မှန်းချက် သာ** — တိုင်းတာချက် မ ဟုတ်။

---

## ၄။ Single Point of Failure (SPOF) + RTO / RPO

### ၄.၁ SPOF ဇယား

| # | အရာ | တစ်ခုတည်း ဖြစ်နေပုံ | ကျလျှင် ဘာဖြစ်မလဲ | လက်ရှိ ကာကွယ်မှု | RTO | RPO |
|---|---|---|---|---|---|---|
| **S1** | **VPS တစ်လုံး** (118.27.151.191) | nginx + Node + PostgreSQL + Redis အားလုံး တူ host | **site တစ်ခုလုံး ရပ်** (public + admin + portal) | deploy/provision script ရှိ (`deploy/*.py` · `setup.sh`) · cloud backup | ~၄၅–၉၀ မိနစ် (ခန့်မှန်း · **drill မ လုပ်ရ**) | backup interval (↓) |
| **S2** | Node process (`re-app.service`) | instance **၁** | site ရပ် | systemd `Restart=always` · `MemoryMax=1250M` | **၁၅.၇ စက္ကန့် — တိုင်းပြီ (2026-11-30 SIGKILL · NRestarts=1)** | 0 |
| **S3** | PostgreSQL | replica မ ရှိ · တူ host | ဒေတာ ဆုံးရှုံးနိုင် (disk corruption) | ZIP backup (ဒေတာ+ပုံ · encrypted) → Telegram/MEGA | **DB restore 1.75 s + app boot 24.2 s = 25.97 s — တိုင်းပြီ (2026-11-30 · port 3101 smoke 200 · 0 error · 52/52 table ကိုက်)** · host-level ၃၀–၆၀ မိနစ် (ခန့်မှန်း) | **`cloud_auto_hours=24` — စစ်ပြီ (2026-11-30)** · နောက်ဆုံး cloud backup အောင် (2026-11-29) |
| **S4** | Redis | တူ host · app က fail-open | rate-limit က memory သို့ ကျ · bot protection အားနည်း (site မ ရပ်) | `rateLimitStore` fail-open | 0 (degrade) | 0 |
| **S5** | Backup destination (Telegram/MEGA) | cloud only (local copy မ ရှိ) | ထို နေ့ backup မ ရ · S1/S3 နှင့် တွဲလျှင် ဒေတာ ဆုံးရှုံး | manual backup ခလုတ် | — | ၂၄ နာရီ (အများဆုံး) |
| **S6** | Scheduler (in-process) | process နှင့် တွဲ | alert/follow-up/plan-expiry မ ပို့ (site မ ရပ်) | boot ချိန် catch-up (alerts ၂၄ နာရီ window) | restart နှင့် အတူ | အလုပ် အမျိုးအစား အလိုက် |
| **S7** | PDF/Chrome worker | pinned worker ၁ ခု · Chrome ၁ ခု | export မ ရ (site မ ရပ်) | worker crash → respawn · idle retire | စက္ကန့် | 0 |
| **S8** | Monitoring / alert | **ပြည်တွင်း self-watchdog ရှိပြီး ပြင်ပ monitor မ ရှိ** — `deploy/umtk-watchdog.sh` + Telegram alert + systemd timer (၁၀ မိနစ်) ကို **2026-11-25 တွင် server ပေါ် တင်ပြီး** | **host တစ်ခုလုံး သေ/ကွန်ရက် ပြတ်** လျှင် watchdog ကိုယ်တိုင် မ ပို့နိုင် ⇒ ထို အခြေအနက်တွင် အသုံးပြုသူ က အရင် သိ (ပြင်ပ UptimeRobot မ ရှိသေး) | watchdog စစ်ချက် (health · disk · mem · service · log · collector · backup · OOM) · ၆ နာရီ dedupe + recovery alert · `HEARTBEAT_URL` (UptimeRobot Push) ပံ့ပိုး · alert ကို DB ထဲက bot ဖြင့် (app ကျနေလည်း ပို့နိုင်) · traffic alert ၂ ခု ကို `TRAFFIC_ALERTS=0` ဖြင့် ယာယီ ပိတ်ထား | မိနစ် ၁၀ (စစ်ချိန်) | — |

### ၄.၂ ကျပုံ အခြေအနေ ၄ ခု (ဘယ်လို ပြုမူမလဲ)

| အခြေအနေ | ဖြစ်ပျက်ပုံ | ယခု အပြုအမူ |
|---|---|---|
| Node crash / OOM | memory spike · worker throw | systemd ပြန်ထ · `Restart=always` · Chrome leak fix ပြီး (§12) |
| Deploy မှားခြင်း | build/restart ကျ | `deploy/update.sh` restore point (`20261109T025445Z_…` ပုံစံ) + rollback script |
| VPS reboot | kernel/power | unit enabled ⇒ အလိုအလျောက် တက် · boot ချိန် scheduler catch-up |
| Disk ပြည့် | backup ZIP + temp + `uploads/` | upload/PDF/backup ကျ · **အလိုအလျောက် သတိပေးချက် မ ရှိ** ⇒ S8 နှင့် တွဲ |

### ၄.၃ Backup / Restore — ရိုးသားစွာ

- **ရှိသည်** — full ZIP (DB + media) · encrypted · admin-only · cloud (Telegram/MEGA) · auto interval setting (`cloud_auto_enabled` / `cloud_auto_hours` · default 24h) · restore UI (1 GB limit · diskStorage ⇒ RAM မ တင်) · retention policy။
- **မ ရှိသေး** — ① **restore drill** (တကယ် ပြန် ဖျက်ကြည့်ခြင်း — audit က `restore drill` မ လုပ်ရသေးဟု ဆိုသည်) ② off-site DB-only dump (ZIP ပျက်လျှင် ဘာ မ ရ) ③ backup မ အောင် ခြင်းကို alert လုပ်ခြင်း (S8) ④ replica / PITR (WAL archive)။
- **ဆိုလိုသည်မှာ** — ယခု RPO ကို **အာမခံလို့ မ ရ**။ backup ရှိသည်ဆိုခြင်းက restore ရသည်ဟု မ ဆိုနိုင်ပါ။

### ၄.၄ အထောက်အထား ပြည့်စုံမှု — SPOF / RTO / RPO (၁၀၀% စာရင်း) · row **၁၀**

| ရင်းမြစ် | ထည့်ထားသည့် အချက် | ဘယ်ပိုင်း |
|---|---|---|
| `deploy/nginx-realestate.conf` (production မှ တိုက်ရိုက် ဖတ်) | upstream **၁** ခုသာ (Node instance ၁) · 443 block ကို certbot ထပ်ထည့်ထား (repo template နှင့် မတူ) | ၄.၁ S1/S2 |
| `deploy/re-app-limits.conf` | `MemoryHigh` / `MemoryMax` (systemd cgroup) — Node ကို host တစ်ခုတည်းတွင် ချုပ် | ၄.၁ S2 |
| `server/src/index.js` | in-process scheduler **၆** ခု (process နှင့် တွဲ) — ✅ 2026-11-28 တွင် `schedulerGate`/`schedulerLock` ဖြင့် ချိတ်ပြီး ⇒ instance ၂ ခု ဖွင့်လျှင်လည်း အလုပ် တစ်ကြိမ် (`SINGLE_INSTANCE=1` = rollback) · ⚠️ staging အထောက်အထား မ ရှိသေး | ၄.၁ S6 |
| `deploy/*.py` · `deploy/setup.sh` · `deploy/update.sh` | provision/restore-point (`20261109T025445Z_…`) · rollback — S1 အတွက် ပြန်တည်ဆောက်နိုင်သည့် လမ်း | ၄.၁ S1 · ၄.၂ |
| `server/src/lib/cloudBackup.js` (code default) | ZIP (DB+media) · encrypted · cloud (Telegram/MEGA) · `cloud_auto_hours` **default 24h** · retention | ၄.၁ S3/S5 · ၄.၃ |
| `docs/RUNBOOK-P0.md` §၁–§၃ | restore drill အဆင့် ၀–၇ (`drill_restore` DB · port 3101 smoke) · uptime monitor · `cloud_auto_*` စစ်နည်း | ၄.၂ · ၄.၃ |
| `docs/CODE-CHANGELOG.md` 2026-11-20 (reboot စမ်း) | boot → serving **≈38 s** (systemd→ready **16 s**) · `re-app` enabled/active · failed units **0** · swap fstab မှ ပြန်တက် ⇒ **S2 ၏ RTO ကို တကယ် တိုင်းပြီ** | ၄.၁ S2 · ၄.၂ |
| `deploy/umtk-watchdog.{sh,service,timer}` · `umtk-alert.mjs` (2026-11-25) | self-watchdog ၁၀ မိနစ် (health · disk · mem · service · log · collector · backup · OOM) + Telegram alert · dedupe/recovery ⇒ **S8 တစ်ဝက်** (ပြည်တွင်း သာ) | ၄.၁ S8 |
| production `/api/health` | `rateLimit:"redis"` — Redis ရှိ/မ ရှိ ကို runtime မှ သိ (fail-open ဖြစ်ကြောင်း ကုဒ်ဖတ်) | ၄.၁ S4 |
| `docs/Audit-Report-2026-09-28.md` (line 251 · 283 · 341) · `docs/audit/2026-09-29-full-project-audit.md` (line 295) | backup **schedule · offsite · retention · encryption** ကို production တွင် မ စစ်ရ · **restore drill မ လုပ်ရ** ⇒ "RTO/RPO unknown" — backup ရှိခြင်းကို restore ရခြင်း အဖြစ် မ ယူရ (၄.၃ ၏ ကောက်ချက်နှင့် တူညီ) | ၄.၁ S3/S5 · ၄.၃ |

> ⚠️ **မ စစ်နိုင်သေး / အာမခံ မ ရသေး** — ① **RTO/RPO drill မ ရ** ⇒ S1/S3 ၏ ၄၅–၉၀ မိနစ် / ၃၀–၆၀ မိနစ် သည် **ခန့်မှန်းချက်** သာ (runbook ရှိ · တစ်ကြိမ်မှ မ run) ② **`re-app.service` ကို server ပေါ် တိုက်ရိုက် မ ဖတ်ရ** ⇒ `Restart=always` · `MemoryMax=1250M` ကို repo config/`/api/health` မှ သာ သိ ③ **backup အလိုအလျောက် မ အောင်** လျှင် သတိပေးချက် မ ရှိ (watchdog က ဖိုင် ဟောင်းခြင်းကို စစ်သည် — backup job ကိုယ်တိုင် မ run ခြင်းကို ၂၆ နာရီ ကြာမှ သိ) ④ **ပြင်ပ uptime monitor မ ရှိ** (watchdog ကိုယ်တိုင် host သေ/ကွန်ရက် ပြတ်လျှင် မ ပို့နိုင် · UptimeRobot အကောင့် မ ဖွင့်ရသေး) ⑤ **`cloud_auto_enabled` / `cloud_auto_hours` production တန်ဖိုး မ ဖတ်ရ** ⇒ RPO အမှန်တကယ် ကိန်း မ သိ ⑥ **`systemctl stop re-app` ဖြင့် တကယ့် outage စမ်း မ ရ** ⇒ alert လမ်းကြောင်း တစ်ခုလုံး end-to-end မ သက်သေရ ⑦ replica · PITR/WAL · off-site DB-only dump **မ ရှိ** ⇒ S3 ကို ကုဒ်/ဖွဲ့စည်းပုံဖြင့် မ ကာကွယ်နိုင် ⑧ traffic alert ၂ ခု ကို `TRAFFIC_ALERTS=0` ဖြင့် ယာယီ ပိတ်ထား ⇒ 5xx/request သုည ကို ယခု မ သတိပေး။

> 🧮 **guard (2026-11-27 ထပ်တိုး)** — ဤ ဇယား ၂ ခု ၏ ကိန်း **၅** ခုကို `scripts/check-arch-review-numbers.mjs` က ကုဒ်/စာတမ်းမှ တိုက်ရိုက် စစ်သည် — ① route ထဲ raw settings SQL **၀** (§၃.၄ · `server/src/routes` scan) ② icon-only ခလုတ် **၅၄** + `aria-label` လွတ် **၀** (`client/src` scan) ③ §၃.၄ ဇယား row **၉** ④ §၄.၄ ဇယား row **၁၀**။ စစ်ချက် စုစုပေါင်း **၇၃** (၅၉ + §၂.၁.၃ ၁၄) · `--self-test` **၁၇၁** (format round trip ၁၀ ခု အပါ — ကော်မာ/ဒသမ/မြန်မာ ဂဏန်း)။
> **မ စစ်နိုင် — output တွင် ℹ️ ဖြင့် ရှင်းရှင်း ပြ** (`--json` တွင် `notChecked`): settings SQL နေရာ **၁၆** (refactor မတိုင်မီ ကုဒ် မ ရှိတော့) · aria-label **၄၄ / ၅၃** (ထို commit ချိန် · ယခု ခလုတ် ကိန်းကိုသာ စစ်) · ပြင်သည့် ဖိုင် **၁၈** (ထို commit ၏ ဖိုင် စာရင်း) — ကုဒ် ထဲ မ ကျန် **သမိုင်း ကိန်း** များ။

---

## ၅။ ဦးစားပေး လုပ်ငန်းစဉ် (အကျိုး ÷ အားထုတ်မှု)

| အဆင့် | လုပ်ငန်း | ဖြေသည့် ပြဿနာ | အားထုတ်မှု |
|---|---|---|---|
| **P0** | ✅ **Restore drill — ပြီး (2026-11-30)** — `db-20261130-023001.dump.gz` (4.7 MB) → local PG17 · **၁ စက္ကန့်** · error 0 · table 52/index 148 · **52/52 table row တိတိ ကိုက်** · settings key decrypt ✅ · **runbook — `docs/RUNBOOK-P0.md` §၁** | S3 · RPO အာမခံ မ ရ | ၂–၃ နာရီ |
| **P0** | ✅ **ပြည်တွင်း self-watchdog + Telegram alert — ပြီး (2026-11-25)** — `deploy/umtk-watchdog.sh` (စစ်ချက် ၈ မျိုး: health 200+`"ok":true` · disk 85/92% · MemAvailable · `re-app`/`nginx`/`postgresql` · access log · collector · backup ၂၆ နာရီ · OOM) · `umtk-alert.mjs` (DB ထဲက bot · app ကျနေလည်း ပို့) · `umtk-watchdog.{service,timer}` ၁၀ မိနစ် · ၆ နာရီ dedupe + recovery · `HEARTBEAT_URL` · **runbook — §၂.၁/§၂.၃** | S8 (ပြည်တွင်း) | ပြီး |
| **P0** | ⬜ **ပြင်ပ uptime monitor** (UptimeRobot/Better Stack) — watchdog ကိုယ်တိုင် host သေ/ကွန်ရက် ပြတ်လျှင် မ ပို့နိုင်သဖြင့် **ပြင်ပ လွှာ လို** · **runbook — §၂.၂** | S8 (ပြင်ပ) | ၁–၂ နာရီ |
| **P0** | ✅ **outage စမ်း — ပြီး (2026-11-30)** — `SIGKILL` → systemd ပြန်ထ · **15.7 စက္ကန့်** · NRestarts=1 · health 200 | S2/S8 | ၃၀ မိနစ် |
| **P0** | ✅ **traffic alert ပြန်ဖွင့် — ပြီး (2026-11-30)** — `/etc/umtk-alert.env` တွင် `TRAFFIC_ALERTS=1` · watchdog `traffic_alerts=on` | S8 · collector | ၁ နာရီ |
| **P0** | ✅ **`cloud_auto_*` စစ် — ပြီး (2026-11-30)** — `enabled=1` · `hours=24` · နောက်ဆုံး Telegram backup **အောင်** (773 MB · 16 parts) · **runbook — §၃** | S5 | ၁ နာရီ |
| **P1** | `renderPdfHtml()` → worker thread (B2) | PDF လုပ်နေစဉ် API ရပ် | ၁–၂ ရက် |
| **P1** | scheduler leader-lock (Redis `SET NX`) | instance ၂ ခု ဖွင့်နိုင် | half day |
| **P1** | vCPU 2 → 4 | ၂ ဆ traffic | မိနစ် (ငွေ) |
| **P2** | ~~Redis cache (listing 30s)~~ ✅ (2026-11-28) + nginx upstream ၂ ခု (B5 ပြီးမှ) | ၃ ဆ traffic | ၁–၂ ရက် |
| **P2** | `AdminPanel.jsx` / `properties.js` / `public.js` ခွဲ | M1/M2 | ၃–၅ ရက် |
| **P3** | PostgreSQL replica + PgBouncer · media → object storage | S3 / B5 | ၁ ပတ် |

> **လက်ရှိ အခြေအနေ** — **P0-2 ၏ ပြည်တွင်း အပိုင်း (self-watchdog · Telegram alert · systemd timer) ကို ပြီးပါပြီ** (2026-11-25 ·
> server ပေါ် တင် · `--json`/`--test`/timer စစ်ပြီး)။ ထို P0-2 တွင် **ကျန်သည်က ၃ ခုသာ** — ⬜ ပြင်ပ UptimeRobot ·
> ⬜ `systemctl stop re-app` ဖြင့် တကယ့် outage စမ်း · ⬜ `TRAFFIC_ALERTS=1` ပြန်ဖွင့်ရန် collector status စစ်ဆေးချက်။
> **2026-11-30 တွင် P0-1 (restore drill) · P0-3 (`cloud_auto_*`) · P0-4 (outage/crash) · P0-5 (traffic alert) ကို လုပ်ပြီး** —
> ကျန်သည်က **P0-2 ၏ ပြင်ပ UptimeRobot တစ်ခုတည်း** (အကောင့် လို)။ **P1/P2/P3 ကို မ စရသေး** — အစီအစဉ် အတိုင်း ဆက်ရှိသည်။

---

## ၆။ ဤ စစ်ဆေးချက်၏ ကန့်သတ်ချက်

| မ စစ်နိုင်ခဲ့ / မ တိုင်းနိုင်ခဲ့ | အကြောင်း |
|---|---|
| ၂ ဆ/၃ ဆ **traffic** တကယ် ဖြင့် load test | ယခု တိုင်းတာချက်များသည် လက်ရှိ ဒေတာ (property 82 · DB 20 MB) ပေါ်တွင် သာ — data ၃ ဆ အခြေအနေ မ စမ်းရသေး |
| **အတိတ် (၂၀၂၆-၁၁-၂၀ မတိုင်မီ) request ပမာဏ** | nginx access log က **2026-03-16 → 2026-11-20 10:38 UTC အထိ ပိတ်ထား** (0 byte · rotated ဖိုင် မ ရှိ) ⇒ ၈ လစာ ပမာဏ ကို ပြန်မ တိုင်းနိုင်တော့ပါ။ ၂၀၂၆-၁၁-၂၅ တွင် hourly collector တပ်ပြီး **၁၁၂ နာရီ backfill** လုပ်ထားသဖြင့် ၂၄ နာရီ ပမာဏ (**၄၄၄ req · 0.005 rps** · §၂.၁.၃) ကို တိတိ သိပြီ။ သို့သော် ထို ကာလသည် ငြိမ်းချမ်းသည့် အချိန် ဖြစ်သဖြင့် **busy-period baseline မ ရှိ** ⇒ "x2 traffic" ကို ceiling ၏ အချိုးအစား အဖြစ်သာ ဆက်ပြောနိုင်သည် |
| **Failover drill** | VPS ကျခြင်း/restore ကို တကယ် မ စမ်းရ ⇒ S1/S3 ၏ RTO/RPO သည် **ခန့်မှန်းချက်** |
| **Backup တကယ့် schedule** | code default (24h) ကို ဖတ်ပြီး · production setting တန်ဖိုး ကို ဤ စစ်ဆေးချက်တွင် မ ဖတ်ရ |
| **systemd unit** | `re-app.service` ကို server ပေါ်တွင် တိုက်ရိုက် မ ဖတ်ရ (memory cap ကို `/api/health` · cgroup measurement မှ သာ သိ) · nginx vhost ကိုမူ production မှ တိုက်ရိုက် ဖတ်ပြီး (repo template နှင့် မတူ — certbot က 443 block ထပ်ထည့်ထားသည်) |
| **Mixed traffic** | soak သည် public read path တစ်ခုတည်း (cache 30s ရှိ) — authenticated admin/PDF/xlsx ရော အခြေအနေ မ စမ်းရ |

---

## ၇။ အထောက်အထား ရင်းမြစ်များ (ပြန်စစ်ရန်)

| ဖိုင် | ဘာအတွက် (နှင့် ဘယ်ပိုင်း အတွက်) |
|---|---|
| `docs/MEASUREMENTS-2026-11-18.md` | §1 RPS ceiling · §2 EXPLAIN · §3 memory · §4 DB အရွယ် · §11 soak · §14 PDF `TYPE_LIMIT` A/B · §16 peak |
| `docs/LOADTEST-RESULTS.md` · `docs/SOAK-2026-11-19.jsonl` · `docs/SOAK-2026-11-20.jsonl` | load/soak raw |
| `docs/CPU-OFFLOAD.md` | worker pool · ExcelJS · Chrome limit |
| `docs/RATE-LIMIT-REDIS.md` | Redis rate-limit (scale prerequisite ✅) |
| `docs/audit/2026-09-29-full-project-audit.md` | §H Architecture · §L-4 file sizes · Q module audit |
| `docs/Audit-Report-2026-09-28.md` | §H architecture problems ၆ ခု · §F security |
| `docs/MAINTENANCE-AUDIT.md` | fragile coupling စာရင်း (permission list · `isFullSettings` · settings allow-list drift) |
| `docs/UPGRADE-ROADMAP.md` | stack rewrite ပိတ် · in-place phase plan · gap ၆ ခု |
| `docs/PROJECT-GUIDE.md` §၁၂ | သိရှိထားသည့် အားနည်းချက် ၆ ချက် |
| `server/src/index.js` · `deploy/nginx-realestate.conf` · `deploy/re-app-limits.conf` | in-process scheduler ၆ ခု · single upstream · MemoryHigh/Max |
| `client/src/lib/dupRegistry.js` | မိတ္တူ ၁၆ အုပ်စု (mirror/divergence/external) |
| production `nginx access.log` | `2026-11-20 10:38 UTC` မှစ ဖွင့်ထား — §၂.၁.၁/၂.၁.၂ ၏ ၁၂ မိနစ် ၄၀ စက္ကန့် တိုင်းတာချက် (၂၄ နာရီ ပြည့်လျှင် တစ်ရက် ပမာဏ ထပ်တိုးရန်) |
| `docs/RUNBOOK-P0.md` (§၀ · §၁–§၃ · §၀.၄ အချိန်ဇယား) | §၀ — ပတ်ဝန်းကျင် · စည်းမျဉ်း ၇ ခု (**prod DB ကို မ ပြန်တင်** · drill အတွက် သီးသန့် `drill_restore` DB) · §၁ restore drill အဆင့် ၀–၇ (`drill_restore` သို့ ပြန်တင် · port 3101 smoke · FAIL ဖြစ်လျှင် စစ်ချက် ဇယား · ၃/၆ လ အချိန်ဇယား) · §၂ uptime monitor (ပြင်ပ UptimeRobot/Better Stack · ပြည်တွင်း watchdog · alert စမ်းချက် · triage) · §၃ `cloud_auto_*` ဖတ်/ဆုံးဖြတ်/ဖွင့်/ပိတ် ⇒ **§၄.၂ · §၄.၃ · §၅ P0-1/P0-3** ၏ အဆင့်လိုက် လမ်းညွှန် (runbook ရှိ၍ · တစ်ကြိမ်မှ မ run — P0-1 ⬜) |
| `deploy/umtk-watchdog.sh` · `deploy/umtk-watchdog.service` · `deploy/umtk-watchdog.timer` (2026-11-25) | စစ်ချက် **၈** မျိုး (health 200 + `"ok":true` · disk 85/92% · MemAvailable · `re-app`/`nginx`/`postgresql` · access log · collector · backup ၂၆ နာရီ · OOM) · timer **၁၀ မိနစ်** · ၆ နာရီ dedupe + recovery · `HEARTBEAT_URL` (UptimeRobot Push) · `TRAFFIC_ALERTS` (default `0` ⇒ traffic alert ၂ ခု ပိတ်) ⇒ **§၄.၁ S8 ၏ ပြည်တွင်း တစ်ဝက်** (ပြင်ပ မ ပါ) · **§၅ P0-2 ✅** · `systemd` unit ကို server ပေါ် တိုက်ရိုက် မ ဖတ်ရ |
| `deploy/umtk-alert.mjs` (2026-11-25) | ပို့သူ — `cloudConfig()` ဖြင့် **DB (settings) ထဲက** encrypted bot token/chat ဖတ် ⇒ **secret ဖိုင် ဒုတိယ မိတ္တူ မ လို · app ကို မ ဖြတ်ဘဲ** (app ကျနေလည်း ပို့နိုင်) · Telegram **၃,၉၀၀** လုံးတွင် ဖြတ် · exit code ၂ (settings မ ရ) / ၃ (Telegram မ သတ်မှတ်) / ၄ (ပို့ မ အောင်) ⇒ **§၄.၁ S8** · **§၅ P0-2** (outage မ စမ်းရ ⇒ end-to-end မ သက်သေရ) |
| `docs/CODE-CHANGELOG.md` (2026-11-20 reboot · 2026-11-25 watchdog/collector entries) | reboot စမ်းချက် — boot → serving **≈38 s** (systemd→ready **16 s**) · `re-app` enabled/active · failed units **0** · swap fstab မှ ပြန်တက် ⇒ **§၄.၁ S2 ၏ RTO တကယ် တိုင်းပြီ** · **§၄.၂** reboot row · **§၃.၄** (settings SQL ၁၆→၁ · aria-label ၁၈ ဖိုင်) ၏ တိုင်းတာချက် ရင်းမြစ် |
| `deploy/umtk-nginx-collect.sh` | §၂.၁.၃ ①–⑤ ၏ **ကိန်း ၁၄ ခု ရင်းမြစ်** — TSV ကော်လံ **၁၃** (hour_utc · requests · rps · peak_rps · peak_min · s2xx…s5xx · get · post · probe · unique_ip) · `--summary --md` က ဤစာတမ်း၏ ဇယား ပုံစံ တိတိ ထုတ် · စုစည်းမှု ၉၀ ရက် ထိန်း · status parse fix (request quote ပြီးမှ status ယူ — 5xx ၄ → 0) — **ဘယ်ပိုင်း** — ၂.၁.၃ ④ · §၇ အောက်ခြေ (guard) |
| `deploy/update.sh` · `deploy/setup.sh` · `deploy/*.py` (`provision-zcom` · `update-zcom` · `rollback-zcom` · `deploy-zcom`) | restore point (`20261109T025445Z_…`) · rollback · provision ⇒ S1 ကို ပြန်တည်ဆောက်နိုင်သည့် လမ်း — **ဘယ်ပိုင်း** — ၄.၁ S1 · ၄.၂ |
| `server/src/lib/cloudBackup.js` · `server/src/routes/{admin,properties,public}.js` · `client/src/pages/admin/AdminPanel.jsx` | backup ZIP/encrypt/`cloud_auto_hours` **default 24h** (S3/S5 · RPO ရင်းမြစ်) · ဖိုင် အရွယ် **1,344 / 1,589 / 1,418** · **2,398** (§၁.၂ M1/M2) — **ဘယ်ပိုင်း** — ၄.၁ S3/S5 · ၁.၂ · ၃.၂ |
| `server/src/schema.sql` (canonical · table **၅၁**) + `server/src/migrations/**` + `server/test/schema-sync.test.js` | table ကိန်း · table↔route ဆက်စပ်မှု · migration drift ကို ဖမ်းသည့် guard — DB ၅၂ နှင့် ကွာသည်က `schema_migrations` ကြောင့် (§၁.၇ ④) — **ဘယ်ပိုင်း** — ၁.၁ · ၁.၂ · ၁.၇ |
| `server/src/home-shell-parts.js` · `client/src/pages/public/{Home,SiteLayout}.jsx` · `client/public/sw.js` ↔ `client/src/lib/swAssets.js` | markup **byte-exact** mirror (C1) · service-worker asset bucket (C6) — နှစ်နေရာ တစ်ပြိုင်နက် ပြင်ရသည့် အတွဲ; `homeShellParity`/`ssrParity`/`swAssets` test က ဖမ်းသည် — **ဘယ်ပိုင်း** — ၁.၂ C1/C6 · ၃.၂ M5 |
| `shared/{permissions-catalog.js,schemas.js,themeShades.js,format.js}` | single-source **၄** ခု — client/server နှစ်ဘက်မှ import ⇒ fan-in ကိန်း (§၁.၄.၂) နှင့် permission အုပ်စု ၇/perm ၃၄ — **ဘယ်ပိုင်း** — ၁.၁ · ၁.၂ C8 · ၁.၄.၂ |
| `scripts/check-arch-review-numbers.mjs` · `scripts/check-import-boundaries.mjs` · `scripts/check-code-changelog.mjs` | ဤစာတမ်းကို ကာကွယ်သည့် guard များ — စစ်ချက် **72** (58 + §၂.၁.၃ 14) · လွှာ စည်းမျဉ်း **၆** + `--self-test` · changelog entry — **ဘယ်ပိုင်း** — ၁.၇ · ၂.၁.၃ · ၃.၃ · ၃.၄ |
| `docs/EXPORT-LATENCY-PROD.md` | unauth export **401** ✔ · `download-photo` p50 **735 ms** / 203 KB · local harness — reports PDF **814 ms** (306 KB) · xlsx 18–37 ms — **ဘယ်ပိုင်း** — ၂.၁ · ၂.၄ |
| `docs/Audit-Report-2026-09-09.md` §H | schema ရင်းမြစ် ၂ ခု (⇒ `schema.sql` canonical + `schema-sync` guard ဖြင့် ဖြေပြီး) · monorepo `workspaces: []` အလွတ် + lockfile ၃ ခု · legacy migrations 005–007 dead — **ဘယ်ပိုင်း** — ၁.၁ · ၁.၇ အောက်ခြေ |
| `client/src` (၁၂၉ ဖိုင်) · `client/src/context/lang-en.js` (**1,824 line / 1,713 key**) · `lang-zh.js` (**1,996 / 1,928**) · `client/src/lib/plots.js` (812 line · test **1,004** line) | static scan ၏ ဖိုင်/အရွယ် · i18n key · “pure module + test” စံပြ (ESLint မ ရှိခြင်း §၃.၂ M7 နှင့် တွဲ) — **ဘယ်ပိုင်း** — ၁.၃ · ၁.၄.၁ · ၃.၂ M3/M7 · ၃.၃ |
| `docs/umtk-traffic-hourly.tsv` — **repo ထဲ မ ပါ** (server `/var/log/umtk-traffic/hourly.tsv`) | guard ၏ default `--traffic` လမ်းကြောင်း; ဖိုင် မ ရှိလျှင် §၂.၁.၃ ကိန်း ၁၄ ခု **skipped** (FAIL မ ဟုတ်) ⇒ ဤ desktop မှ တကယ့်ဒေတာဖြင့် 68/68 မ စစ်နိုင် (synthetic TSV ဖြင့်သာ သက်သေ) — **ဘယ်ပိုင်း** — ၂.၁.၃ · ၆ · ၇ |

> 📎 **စစ်ဆေးချက် — စာတမ်း တစ်လျှောက် ကိုးကားသည့် ရင်းမြစ် §၇ တွင် ပါ/မ ပါ (2026-11-27 · script ဖြင့် ရေတွက်)**
> လမ်းကြောင်း (path ပုံစံ) စုစုပေါင်း **66** ခု ကို ရှာ၍ §၇ ဇယားနှင့် တိုက်စစ်သည် ⇒ **49** ခု တိုက်ရိုက် ပါသည်။
> ကျန် **17** ခုမှာ — ① braced အုပ်စု အတွင်း ပါပြီးသား (`shared/{…}` · `server/src/routes/{…}` · `deploy/umtk-watchdog.{…}`)
> ② directory (`server/src` · `server/src/routes/` · `client/src/pages/admin/`) ③ WIP untracked (`lib/agentMail.js` · `routes/agentMail.js`)
> ④ စာသား အပိုင်းအစ (`deploy/provision` · `deploy/restart/PDF` · `deploy/nginx/systemd`) — ထို ၁၇ ခုကို row အသစ် မ ဖွင့်ဘဲ
> အထက် row များတွင် ဖုံးထားသည်။ `<x>.js`/`<X>.jsx` placeholder နှင့် `**` glob များကို ရင်းမြစ် အဖြစ် မ ရေတွက်ပါ။
> ⇒ **ဇယားတွင် မ ပါသေးသည့် ရင်းမြစ် ၀** (စစ်သည့် ရက်စွဲနှင့် တန်ဖိုး ကို ဤ နေရာတွင် မှတ်ထား — နောက် တိုးလျှင် ထပ် စစ်ပါ)။

---

> **နောက် အဆင့်** — P0 (restore drill · monitoring · backup setting စစ်) ကို လုပ်ရန် သီးသန့် လုပ်ငန်း တစ်ခု အဖြစ်
> ခွဲနိုင်သည်။ P1/P2 (PDF worker · leader-lock · ၂ instance) မှ **ကုဒ် ပြင်ဆင်ချက်** ဖြစ်သဖြင့်
> သက်ဆိုင်ရာ test (`server npm test` · `client npm test` · `test:pdf`) နှင့် `docs/CODE-CHANGELOG.md` entry လိုမည်။

