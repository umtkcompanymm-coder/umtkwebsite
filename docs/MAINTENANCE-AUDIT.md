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
- **Where:** `client/src/context/SettingsContext.jsx:75` and `client/src/pages/admin/AdminPanel.jsx:27`.
- **Why fragile:** Both check `'smtp_enabled' in s || 'notify_email' in s` today, but they are separate copies. If one is tightened (e.g., add another admin-only key), the admin form and the context may disagree about when settings are "full", causing blank SMTP fields or premature form population.
- **How to fix later:** Export it once from a shared lib (e.g. `client/src/lib/settings.js`) and import in both places.

### 3. `AdminPanel.jsx` is a 1,759-line monolith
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
- **Where:** `server/src/routes/settings.js` — `PUBLIC_SETTINGS` (line ~116) and `SMTP_PRIVATE_KEYS`; also `SettingsContext.jsx` has its own `SETTINGS_CACHE_STRIP` list and a `cachedBrand` key allow-list.
- **Why fragile:** A new public-facing setting (e.g., a future "show agent phone" flag) silently stays admin-only on the website unless it's added to `PUBLIC_SETTINGS`; a new secret (e.g., an API key) is served to everyone unless added to `SMTP_PRIVATE_KEYS` / `SETTINGS_CACHE_STRIP`.
- **How to fix later:** Whenever a setting is added, check all three lists in the same commit. Never put secrets in settings without adding them to both private lists.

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
- **Where:** `client/src/pages/admin/AdminPanel.jsx` strings not present in `client/src/context/lang-en.js`. The `t()` fallback returns the Myanmar text, so English UI shows mixed Myanmar/English.
- **Why fragile:** Not a bug, but the English mode is incomplete; new strings (like the recent Theme-tab ones) are added Myanmar-only.
- **How to fix later:** For any user-visible string you add, also add the English entry in `lang-en.js` (keys are the exact Myanmar strings). To find missing ones: parse `t('…')` calls and diff against lang-en.js keys (see script in item 1 style).

### 9. Duplicated small helpers across files
- **Where:** `mergeDropdowns` (Labels.jsx) used by ~6 files; `FONT_STACKS` defined in SettingsContext.jsx; `can()` re-implemented conceptually client+server.
- **Why fragile:** Minor drift risk; acceptable today.
- **How to fix later:** Only consolidate if touching the files anyway — low priority.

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
