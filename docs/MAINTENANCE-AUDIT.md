# Maintenance Audit — UMTK Real Estate

> Purpose: so future fixes can be made quickly and safely. Each item lists **where**, **why it's fragile**, and **how to fix**.
> Generated: 2026-08-21 · Audit scope: `client/` (React + Vite) and `server/` (Express).

---

## 🔴 High risk — fix these carefully, they break silently

### 1. Permission list is duplicated client ↔ server
- **Where:** `client/src/lib/permissions.js` and `server/src/lib/permissions.js` (both start with a comment "တူညီရမည်" / must match).
- **Why fragile:** A new permission (or label change) must be added in **both files by hand**. If they drift, the UI shows a permission the server rejects (or vice-versa). There is no test that compares them.
- **How to fix later:** When adding a permission, edit both files in the same commit, and run a quick sync check:
  `node -e "const a=require('./client/src/lib/permissions.js')"` won't work directly (ESM), so compare keys with a grep: `diff <(grep -o "key: '[a-z.]*'" client/src/lib/permissions.js | sort) <(grep -o "key: '[a-z.]*'" server/src/lib/permissions.js | sort)`.
  Best long-term: generate the server list from a single shared source at build time.

### 2. `isFullSettings` defined twice, slightly differently
- **Where:** `client/src/context/SettingsContext.jsx:102` and `client/src/pages/admin/AdminPanel.jsx:30`.
- **Why fragile:** Both check `'smtp_enabled' in s || 'notify_email' in s` today, but they are separate copies. If one is tightened (e.g., add another admin-only key), the admin form and the context may disagree about when settings are "full", causing blank SMTP fields or premature form population.
- **Status 2026-09-22:** နှစ်ခုလုံး လက်ရှိ **တူညီနေသည်** (စာလုံးအလိုက် တိုက်စစ်ပြီး — drift မရှိ)။ ဒါပေမယ့် ကော်ပီ ၂ ခု တည်ရှိနေဆဲ။
- **How to fix later:** Export it once from a shared lib (e.g. `client/src/lib/settings.js`) and import in both places.

### 3. `AdminPanel.jsx` is a 2,461-line monolith
- **Status 2026-09-22:** အတိုင်းအတာ **၂,၄၆၁ လိုင်း** (ဤစာရင်း ရေးချိန် ၁,၇၅၉ လိုင်း — နောက်ပိုင်း tab အသစ်များ တိုးလာသည်)။ ခွဲခြင်း မလုပ်ရသေးပါ။
- **Where:** `client/src/pages/admin/AdminPanel.jsx` — contains ~10 tab components (Users, Groups, Email, Units, Locations, Testimonials, BrandTab, ThemeTab, SettingsTab, …) plus shared hooks (`useBrandForm`).
- **Why fragile:** One edit risks unrelated tabs; a syntax slip breaks the whole admin settings area. `useBrandForm` is shared by BrandTab/ThemeTab/SettingsTab, so a change there affects all three.
- **How to fix later (when touching it):**
  - Keep `useBrandForm` intact — it holds the save/guard logic used everywhere.
  - Split tab components into `client/src/pages/admin/tabs/*.jsx` one file per tab, passing the shared hook down as props.
  - Do it incrementally: move one tab at a time, build + preview after each.

### 4. Notification panel lives inside `.admin-topbar` (CSS scope leak)
- **Where:** `client/src/components/NotificationsBell.jsx` renders its panel inside `<header class="admin-topbar">` (AdminLayout.jsx).
- **Why fragile:** Any topbar-scoped CSS (e.g. the mobile rule `.admin-topbar .btn-outline { width:34px; padding:0 }`) silently catches panel buttons. **This already bit us once** (the "ဖောက်သည်" button got crushed to a 34×34 clipped square at ≤860px) — fixed by scoping to `.admin-topbar > .btn-outline`.
- **How to fix later:** If a new topbar rule misbehaves on panel content, check whether the selector needs a `>` (direct child) or an `:not(...)` guard. Robust long-term fix: render the panel through a React portal into `document.body` so it can never inherit topbar styles.

### 5. Settings key allow-lists must be kept in sync
- **Where:** `server/src/routes/settings.js` — `PUBLIC_SETTINGS` (line ~139), `SMTP_PRIVATE_KEYS` နှင့် `CREDENTIAL_KEYS` (line ~178); also `SettingsContext.jsx` has its own `SETTINGS_CACHE_STRIP` list and a `cachedBrand` key allow-list.
- **Why fragile:** A new public-facing setting (e.g., a future "show agent phone" flag) silently stays admin-only on the website unless it's added to `PUBLIC_SETTINGS`; a new secret (e.g., an API key) is served to everyone unless added to `SMTP_PRIVATE_KEYS` / `SETTINGS_CACHE_STRIP`.
- **⚠️ drift တကယ် ဖြစ်ခဲ့ပြီး (2026-09-22 တွေ့):** server မှ `CREDENTIAL_KEYS` (`tg_token` · `mega_password` · `gemini_api_key` · `google_maps_api_key`) ထည့်ချိန် client ၏ `SETTINGS_CACHE_STRIP` ကို မ ဖြည့်ခဲ့ပါ ⇒ admin session cookie ပါသော request တွင် ထို secrets များ **localStorage ထဲ plaintext** ရောက်ခဲ့သည် (SettingsContext ၏ comment က "secrets က memory ထဲသာ" ဟု ဆိုသည်နှင့် လွဲနေသည်)။ ဖြည့်ပြီး — guard: `client/src/context/SettingsContext.test.jsx` ("secrets ကို localStorage ထဲ မ သိမ်းရ")။
- **How to fix later:** Whenever a setting is added, check all three lists in the same commit. Never put secrets in settings without adding them to both private lists (server `CREDENTIAL_KEYS`/`SMTP_PRIVATE_KEYS` **နှင့်** client `SETTINGS_CACHE_STRIP`).

---

## 🟡 Medium — polish/maintainability debt

### 6. Hardcoded hex colors won't follow the theme
- **Where:** `base.css` (~168 hex literals), `admin.css` (~86), `map.css` (~57), `site.css` (~32). Many are deliberate fallbacks (color-mix, rgba glazes) but several are real colors (e.g., specific blues/greens in leaflet controls, badges, shadows).
- **Why fragile:** When the admin changes the brand color in Theme settings, elements using raw hex stay the old color → "theme doesn't apply everywhere" complaints.
- **How to fix later:** Replace fixed brand-ish colors with `var(--brand*)`/`var(--accent*)` tokens. For the map, colors are intentionally theme-independent (tiles/OSM) — keep those.

### 7. `!important` usage is high in two files
- **Where:** `map.css` (25 — mostly leaflet overrides), `base.css` (26 — mostly dark-mode variable overrides), `admin.css` (4), `site.css` (3).
- **Why fragile:** A new `!important` rule is hard to override later; the only way to beat it is another `!important` or a higher-specificity `!important`.
- **How to fix later:** When styling leaflet, prefer `!important` only for things leaflet's own stylesheet forces. For dark-mode variables, the `!important` on CSS custom properties is intentional (inline `--brand-*` from `applyThemeVars`) — don't remove those.

### 8. ~29 AdminPanel strings have no English translation
- **Status 2026-09-22:** **ဖြည့်ပြီး** — ဘာသာပြန် coverage သည် English လွတ် **0** (`npm run i18n:audit` ① · ratchet က CI တွင် ကာ)။
  ⚠️ ဒါပေမယ့် ဆန့်ကျင်ဘက် အမျိုးအစား တစ်ခု ကျန်သည် — **key ကိုယ်တိုင် အင်္ဂလိပ်** ဖြစ်နေသည့် UI စာသား ၉၉ ခု
  (မြန်မာ mode တွင် အင်္ဂလိပ် ပြသည် — sidebar ၈ ခု အပါအဝင်)။ audit ၏ **④ အပိုင်း** က ပြသည် — `docs/PROJECT-GUIDE.md` §၅.၁။
- **Where:** `client/src/pages/admin/AdminPanel.jsx` strings not present in `client/src/context/lang-en.js`. The `t()` fallback returns the Myanmar text, so English UI shows mixed Myanmar/English.
- **Why fragile:** Not a bug, but the English mode is incomplete; new strings (like the recent Theme-tab ones) are added Myanmar-only.
- **How to fix later:** For any user-visible string you add, also add the English entry in `lang-en.js` (keys are the exact Myanmar strings). To find missing ones: parse `t('…')` calls and diff against lang-en.js keys (see script in item 1 style).

### 9. Duplicated small helpers across files
- **Where:** `mergeDropdowns` (Labels.jsx) used by ~6 files; `FONT_STACKS` defined in SettingsContext.jsx; `can()` re-implemented conceptually client+server.
- **Why fragile:** Minor drift risk; acceptable today.
- **How to fix later:** Only consolidate if touching the files anyway — low priority.

### 9.၁ Duplicate/dead code audit — ရလဒ် (2026-09-22)

ယခင် duplicate-consolidation အလုပ်များ (§J: `shared/myanmarText.js` · `shared/permissions-catalog.js` · `ReportsPage` → `PropertyReportsPage` · `docs/` sync · one-off scripts) မှ
**error / broken reference မကျန်** — စစ်ဆေးပြီး: relative import ၃၁၆ ဖိုင် လုံး resolve ✓ · `myanmarText` shim ၃ ခု (client · server · shared) output တူညီ ✓ · `permissions-sync` guard ✓ · client ၃၀၂ + server ၃၃၉ test ✓ · build ✓။

**ကျန်နေသည့် duplicate/dead leftovers (error မဟုတ် — သန့်ရှင်းရေး):**
| အမျိုးအစား | တည်နေရာ | မှတ်ချက် |
|---|---|---|
| ထပ်တူ function ၂ ခု | `server/src/routes/ai.js:313` `excerpt` ≈ `server/src/routes/public.js:263` `excerptText` | body တူ — default `n` သာ ကွဲ (90 / 140) · `server/src/lib/text.js` တစ်နေရာတည်း ရွှေ့သင့် |
| ထပ်တူ logic | `server/src/routes/auth.js:37` `normalizeIdentifier` ≈ `server/src/lib/sms.js:18` `normalizeMyanmarPhone` | ဖုန်း normalize (digits · 959→0 · len≥9) နေရာ ၂ ခု — body ကွဲသေး၍ drift မဖြစ်သေး |
| dead const | `server/src/routes/admin.js:18` `PLAN_FEATURE_KEYS` | plan feature keys ကို `lib/monetization.js` (`parsePlanFeatures`/`normalizePlanFeatures`) က ကိုင်ပြီး — ဤက const သည် အဟောင်း |
| dead const/function | `server/src/routes/ai.js:463` `STORY_TYPES` · `:465` `toneName` | validation က `SCRIPT_TYPES` (line 444) သုံးသည် · `toneName` ၏ မှတ်ချက်ပါ မှားနေသည် (`topicTitle` ၏ ဖော်ပြချက်) — refactor အကြွင်း |
| dead state | `client/src/pages/portal/PortalLayout.jsx:17` `[open, setOpen]` | mobile menu က `openMobile` သုံးသည် |
| legacy (ရည်ရွယ်ချက်ရှိရှိ ချန်ထား) | `client/src/pages/public/AccountPage.jsx:60-66, 119-145` | register flow ကို `/login` သို့ ရွှေ့ပြီး — `mode === 'register'` branch က link သာ ပြ · `regName…` + `onRegister` ကတော့ အသုံးမဝင်တော့ |
| dead helper | `server/scripts/e2e-sw.mjs:16` `getCaches` | dev e2e script |
| icon library | `client/src/components/Icons.jsx` (IconFilter · IconStar · IconGlass · IconReset · IconBot) | သုံးမည့်အခါ အတွက် ရည်ရွယ်ထားသည် — ထားလို့ ရသည် |

**⚠️ အတွေ့အကြုံ သင်ခန်းစာ (2026-09-22):** ခလုတ်/flow တစ်ခုရှိ function ကို error မတင်ဘဲ ပြောင်းလိုက်ခြင်းသည် **တိတ်တဆိတ် ပျက်စေ** သည် —
Dropdown "➕ အသစ်ထည့်မည်" ကို parent က argument လိုသည့် handler သို့ ချိတ်လိုက်ရာမှ ခလုတ်သည် ဘာမှ မလုပ်တော့ဘဲ ကျန်ခဲ့သည် (component test မရှိသော လမ်း)။
ထို့ကြောင့် — interactive flow တစ်ခု ပြင်တိုင်း ၎င်း၏ test ကို တစ်ခါ run ပါ (`PropertyForm.test.jsx` · `SearchableSelect.test.jsx` ကဲ့သို့)။

### 10. Admin စာမျက်နှာများ၏ perf budget — floor သာ ရှိသေး (2026-09-23)

`lh:ci` သည် ယခု **public + admin (`/app/**`) · desktop + mobile** ကို စစ်ပြီး အောက်ရောက်လျှင် CI ကျသည်။
budget ကို `server/src/lib/lhBudget.js` တစ်နေရာတည်းတွင် ထားပြီး `test/lh-budget.test.js` (11 tests) က ကာသည်။

| အုပ်စု | perf | seo | တိုင်းတာချက် (2026-09-23) |
|---|---|---|---|
| public | 0.90 | 0.95 | mobile home **0.82–0.89** (အားလျော့ချိန် median 0.96) → floor **0.70** (`LH_PERF_MIN_MOBILE`) |
| admin | 0.60 | 0.60 | `/app` **0.99 desktop · 0.77–0.88 mobile** · `/app/properties` 0.99 · SEO 0.66 |

- **Where:** `client/src/pages/admin/**` — lazy route များ၏ JS/CSS bundle · `/app` တွင် meta description မရှိသဖြင့် SEO 0.66 မြဲနေသည်။
- **Why fragile:** threshold သည် အောက်ခြေ (floor) သာ — admin bundle ကြီးလာလျှင် ရမှတ် အလိုအလျောက် ကျသည်။
  ထို့ကြောင့် bundle အရွယ် ကြီးလာလျှင် `LH_PERF_MIN_ADMIN` ကို လျှော့ရမည် (သို့) bundle ကို ဖြတ်ရမည်။
- **အရင် 57–58 ဟု မှတ်ထားသည့် ကိန်း** — `lighthouse/report-admin-desktop.report.json` (2026-08-17) ထဲ
  `configSettings.screenEmulation.mobile = true (412×823)` ဖြစ်နေသည် — ဆိုလိုသည်မှာ **mobile emulation ဖြင့် တိုင်းထားသည်**
  (ထိုအချိန်က `lh-ci` ၏ `preset` flag bug · README ၌ မှတ်ထားပြီး)။ ယခု တိုက်ရိုက် တိုင်းတာချက်က 0.99/0.87 ဖြစ်သည်။
- **How to fix later:** `/app` route အတွက် meta description + admin bundle ခွဲခြင်း (tab/page အလိုက် lazy import ပိုသေး) —— ပြီးလျှင် floor ကို 0.75/0.85 သို့ တင်ပါ။

---

## 🟢 Already good — keep these patterns

- **No TODO/FIXME/HACK/XXX leftovers** in `client/src` and `server/src`.
- **No stray `console.log` in client code** — all server logs are legitimate startup/backfill messages.
- **Server-side permission enforcement is solid**: admin role bypasses with `ALL_PERMS`, and `adminOnly` permissions are re-checked server-side (`ADMIN_ONLY_PERMS`), so UI hiding is not the only gate.
- **Theming is token-based**: colors flow through CSS vars (`--brand`, `--accent`, shades from `applyThemeVars`) and personal theme overrides are scoped per-user in `localStorage` — safe to extend.
- **Settings writes are batched** (single `INSERT … ON CONFLICT` upsert) and guarded (`skipGuard` only for appearance changes; password required for company/contact) — don't regress this.

---

## Known traps — quick reference for when you hit them

| Symptom | Likely cause | Fix |
|---|---|---|
| A button in the notification panel is a tiny square at narrow widths | `.admin-topbar .btn-outline` mobile rule leaks into the panel | Scope with `>` / portal the panel (item 4) |
| A map element (loupe, legend) renders 6px / collapsed | `.map-box .leaflet-container { width:100%; height:100% }` out-specifies the element class | Raise specificity of the element rule (`.draw-loupe-circle` → `.map-box .draw-loupe-circle`) |
| Admin settings form shows blank SMTP/email after login | `isFullSettings` mismatch or stale public cache used in admin context | Refresh via `refresh()`; ensure full payload; keep both `isFullSettings` copies identical (item 2) |
| Theme color changes but some element stays old color | Hardcoded hex instead of `var(--brand*)` (item 6) | Swap to token |
| Website can't see a new setting | Missing from server `PUBLIC_SETTINGS` (item 5) | Add key to allow-list |

---

## ✅ Recommended Action Plan (ဦးစားပေး အကြံပြုချက်များ)

> Observation မဟုတ်ဘဲ — **ဘာကို အရင် လုပ်ရမယ်၊ ဘယ်လောက် လုပ်အားလိုမယ်** ဆိုတဲ့ concrete plan။

| # | Priority | Task | Effort | Risk | When to do it |
|---|---|---|---|---|---|
| 1 | **P1 — ချက်ချင်း** | Notification panel ကို React portal (document.body) သို့ ရွှေ့ပြီး `.admin-topbar` CSS scope leak ကို အမြစ်ပြတ် ဖြေရှင်း | S (တစ်နာရီအတွင်း) | Low | နောက်ထပ် topbar CSS ထည့်ဖို့ ရှိတဲ့အခါ မဖြစ်မနေ |
| 2 | **P1** | Permission list ကို client/server တစ်နေရာတည်းက ထုတ်သုံးအောင် ပြောင်း + sync test ထည့် (အနည်းဆုံး diff-check script) | M | Medium — နှစ်ဖက်လုံး သတိထားပြီး ပြောင်းရမယ် | ခွင့်ပြုချက်အသစ် ထပ်ထည့်တော့မယ့် အချိန် |
| 3 | **P2** | `isFullSettings` ကို shared lib တစ်ခုထဲ ပေါင်းပြီး နှစ်နေရာလုံးက သုံး | XS (၁၅ မိနစ်) | Low | နောက်တစ်ခါ Settings/SMTP ပြင်တုန်း |
| 4 | **P2** | AdminPanel.jsx tab components များကို `tabs/` ဖိုင်တွေခွဲ (tab တစ်ခုချင်း၊ build + preview စစ်ပြီး) | L (တစ်ရက်ခန့်) | Medium | အားရှိသည့်အခါ — မဖြစ်မနေ မဟုတ်သေးဘူး |
| 5 | **P2** | AdminPanel ထဲက English ဘာသာပြန် မရှိတဲ့ ၂၉ string ဖြည့် (lang-en.js) | S | Low | UI ကို English မှာ သုံးစေချင်ရင် |
| 6 | **P3** | Hardcoded hex အရောင်များကို `var(--brand*)`/`var(--accent*)` token ပြောင်း (theme လိုက်စေရန်) | M | Low | theme ပြောင်းတိုင်း "မလိုက်တဲ့အရောင်" မြင်ရမှ ဦးစားပေး |
| 7 | **P3** | settings key အသစ် ထည့်တိုင်း `PUBLIC_SETTINGS`/`SMTP_PRIVATE_KEYS`/`SETTINGS_CACHE_STRIP` စစ်ရန် checklist ကို CONTRIBUTING နဲ့ ချိတ် | XS | Low | နောက် feature ထည့်တုန်း |

### ဘာကြောင့် ဒီအစဉ်လဲ
- **P1** တွေက နောက်ပိုင်း ပြုပြင်တိုင်း ထိခိုက်စေနိုင်တဲ့ **ဖွဲ့စည်းပုံဆိုင်ရာ** အချက်တွေ — စောစောဖြေရှင်းရင် နောက် edit တိုင်း ပိုလုံခြုံ။
- **P2** တွေက သေးငယ်တဲ့ ပေါင်းစည်းမှု + ဘာသာပြန် အပြည့် — လုပ်ရလွယ်ပြီး ချက်ချင်း အကျိုးရှိ။
- **P3** တွေက သက်တောင့်သက်သာ လုပ်လို့ရတဲ့ သန့်ရှင်းရေး — ရောဂါလက္ခဏာ မြင်မှ လုပ်ရုံ။

---

## Suggested verification after any edit

```bash
# Client typecheck/build
cd client && npx vite build

# Server syntax
cd ../server && node --check src/index.js && node --check src/routes/settings.js

# Permission sync check (if you touched permissions)
diff <(grep -o "key: '[a-z.]*'" ../client/src/lib/permissions.js | sort) \
     <(grep -o "key: '[a-z.]*'" src/lib/permissions.js | sort)
```
