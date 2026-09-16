# Session Log — 2026-09-03 (merge-main · UMTK Real Estate)

ဒီနေ့ session တစ်ခုလုံးမှာ လုပ်ခဲ့တဲ့ ပေါင်းစည်းမှု (merge)၊ ပြုပြင်ချက် (fix)၊
လုံခြုံရေး မြှင့်တင်မှုတွေရဲ့ မှတ်တမ်း။ ကုဒ်ကိုးကားချက် — git commit hash
(`master` @ `0f997a1` + commit မလုပ်ရသေးတဲ့ အလုပ် ၁ ခု)။

---

## 1. Commit စာရင်း (နောက်ဆုံးကနေ)

| Commit | အချိန် | အကြောင်းအရာ |
|---|---|---|
| `0f997a1` | 16:48 | `server/freebuff-dev.cjs` (local dev bootstrap) ကို gitignore — repo မသန့်ရှင်းအောင် |
| `3b58302` | 16:45 | `docs/MERGE-GAP-ANALYSIS.md` — newapp-master vs merge-main ကျန် gap စာရင်း |
| `2f9ef5a` | 16:29 | CI workflow တွေ Node 20 → **24** (vitest/jsdom crash) + map "လမ်းကြောင်းပြ" ခလုတ် contrast fix |
| `9cb0312` | 16:19 | **Login lockout UI** (ကျန်အကြိမ် + countdown) · banner gradient တစ်ပြေးညီ · logo white chip → transparent |
| `54ff7b5` | 16:18 | **GitHub Actions fix**: client lockfile ကို npm 10 နဲ့ ပြန်ထုတ် (Linux `npm ci` esbuild error) + Lighthouse အတွက် `AUTO_SETUP` boot hook ပြန်ထည့် |
| `9a26ffd` | 15:47 | Gap 3 — Admin user list: agent **plan badge + 💳 Plan editor** (`plan_tier`/`plan_until`) |
| `d268d7f` | 15:45 | Gap 2 — **Exchange-rate စနစ်**: setting default + DB seed + AdminPanel editor + currency-aware price alerts |
| `ad41d37` | 15:43 | Gap 1 — **Public wanted form** (/contact) → server endpoint → Client CRM lead |
| `ae5c178` | 15:36 | 🚩 Report-ခလုတ် — PropertyDetail မှာ scam/မှားယွင်းမှု သတင်းပို့ → admin reports နဲ့ ချိတ် |
| `471caf9` | 15:30 | newapp-master မှ wanted/report workflows + watermark & icon polish + tests/migrations ပေါင်းစည်း |

## 2. လုပ်ဆောင်ချက် အကြောင်းအရာအလိုက်

### A. Project နှစ်ခု ပေါင်းစည်းမှု (newapp-master → merge-main)
- ကျန် gap ၃ ခုကို တစ်ခုစီ test → commit → push နဲ့ အပြီးသတ်။
  1. **🛒 Wanted form** (`ad41d37`) — website /contact မှာ form → `POST /api/public/wanted` → admin `/app/wanted` + **Client CRM ထဲ lead အလိုအလျောက်** (live E2E အတည်ပြု)။
  2. **💱 Exchange rates** (`d268d7f`) — USD 2900 / THB 85 / CNY 400 / SGD 2200 / EUR 3200 / JPY 20 default; Admin → စနစ်ဆက်တင်ထဲ editor; `propertyAlerts.js` က USD/THB စာရင်းတွေကို kyat ပြောင်း ယှဉ် (functional test: USD 100 → 111,100 ကျပ် ✓)။
  3. **👤 Plan editor** (`9a26ffd`) — Admin user list: Paid/Free badge + tier/expiry dialog; server users API က plan fields return/validate; `isEffectivelyPaid()` monetization gating နဲ့ ချိတ်။

### B. GitHub Actions — fail ၂ ခု အမြစ်ရှာပြီး ပြင် (နှစ်ခုလုံး green)
1. `npm ci` fail → `client/package-lock.json` ထဲ Linux esbuild platform packages မပါ → **npm 10 (CI ဗားရှင်း) နဲ့ ပြန်ထုတ်** — npm 10/11 နှစ်ခုလုံး validate အောင် အတည်ပြု။
2. Lighthouse fresh-DB server fail → merge လုပ်တုန်း ပျောက်သွားခဲ့တဲ့ **`AUTO_SETUP` boot hook** ကို index.js ပြန်ထည့် (local scratch DB နဲ့ full CI path အတည်ပြု)။
3. Vitest crash (Node 20 + jsdom 30/undici 8) → workflow Node 24။
4. axe a11y fail → fresh-install theme (sky blue `#0284c7`) မှာ white text 4.09:1 → ခလုတ်ကို dark-navy tint ရော (≥4.5:1) — seeded blue-theme DB မှာ axe 6/6 PASS။

### C. UI / Visual polish
- **Banner gradient တစ်ပြေးညီ** — Home `.site-hero` ကို Knowledge နဲ့ တူအောင်:
  `linear-gradient(135deg, var(--brand) → var(--brand-600) 55% → var(--brand-800))` — အဆုံး stop ကို
  `brand-700` မသုံးရခြင်း အကြောင်း: dark mode မှာ `--brand-700` က စာသားအဖြူဖျော့ (#e2e8f0) ပြောင်းလို့။
  (နောက် စမ်းသပ်ချက်တွေကို မကြိုက်လို့ revert — commit state မှာ ရှိနေတဲ့ gradient အတိုင်း ထားသည်။)
- **Logo background** — DB setting `logo_bg = #ffffff` (site တစ်ခုလုံး white chip) → `transparent`
  (header/admin sidebar စစ်ပြီး) + CSS fallback `#fff` → `transparent` (VPS မှာ deploy ပြီး
  Admin → Brand → Logo Background ကို transparent/ဗလာ ထားရန် လို)။
- **Photo download strip** — font/size/opacity တွေကို Admin pdf/photo watermark sliders နဲ့ ချိတ်
  (ထောင့် logo opacity ကို sharp composite `opacity` option မလေးလို့ alpha channel ထဲ bake)။

### D. Security / Auth
- **Login attempt/lockout UI** — server က 401/429 မှာ `attempts_left` + `retry_after_seconds`
  (+ HTTP `Retry-After`) ပြန်; client မှာ `AuthLimitNotice.jsx` (countdown ပါ) ကို Staff `Login.jsx` ရော
  Agent `AgentLogin.jsx` ရော ထည့် — browser E2E (dev :5173 + prod :3001) နဲ့ 2→1→lock-60s sequence အတည်ပြု။
  Policy: username+IP မှားလေလေ progressive lock (မိနစ်မှ ရက်အထိ)။
- **Idle timeout ၁၂ နာရီ** (NEW — commit မလုပ်ရသေး, `server/src/middleware/auth.js`):
  browser session `last_seen` မှ လှုပ်ရှားမှုမရှိတာ ၁၂ နာရီကျော် → session ဖျက် + 401 `SESSION_IDLE`
  → client က login ပြန်ပြ။ Active နေသရွေ့ `last_seen` ကို ၅ မိနစ်တစ်ခါ (throttle) update။
  env: `SESSION_IDLE_MS` / `SESSION_TOUCH_MS`။ Integration test **8/8 အောင်** (real DB)။
- **Admin password reset** — DB ထဲ bcrypt hash ဖြစ်လို့ ပြန်ကြည့်မရ → အကောင့် `admin` ကို
  အသစ် reset ပေး (chat ထဲမှာ ပေးထား — လုံခြုံရေး: ဒီမှတ်တမ်းမှာ မရေး)။

### E. Docs / hygiene
- `docs/MERGE-GAP-ANALYSIS.md` — newapp-only ဖိုင် မကျန်; ကျန်တာ "shared ဖိုင်ထဲ feature" ၃ ခု (အကုန် ပေါင်းပြီး) ဆိုတဲ့ ရလဒ် မှတ်တမ်း။
- `server/freebuff-dev.cjs` (PORT=3001 hardcode dev helper) ကို gitignore — local မှာ ဆက်သုံးလို့ရ။

## 3. အဓိက ဆုံးဖြတ်ချက်များ
- Gap တွေကို "တစ်ခုပြီးတိုင်း commit & push" — master ကို fast-forward ဆက်ထား။
- Gradient stop: dark mode ကွဲမှုရှောင်ဖို့ `--brand-800` (theme နှစ်မျိုးလုံး စိမ်းရင့် မှန်နေ)။
- Logo chip: CSS default ကိုပါ transparent ပြောင်း — DB reset ဖြစ်ရင်လဲ ဖြူဖြူကြီး ပြန်မလာ။
- Idle timeout: ၇ ရက် absolute expiry ကို ထားပြီး sliding ၁၂ နာရီ idle နဲ့ အပိုကာကွယ်။
- CI Node 24 (project က jsdom 30/undici 8 လိုအပ်ချက်နဲ့ ကိုက်)။

## 4. လက်ရှိ အခြေအနေ
- `master` = `origin/master` @ `0f997a1` — GitHub checks (CI + Lighthouse) **နှစ်ခုလုံး green** ✓
- Working tree: `server/src/middleware/auth.js` (idle timeout) **commit မလုပ်ရသေး** — နောက်ထပ် commit လုပ်ရန်။

## 5. နောက်ဆက်လုပ်စရာ / မှတ်ချက်
- [ ] Idle timeout ကို commit & push (သို့) Admin setting UI အဖြစ် ချဲ့။
- [ ] VPS (live site): Admin → Brand → **Logo Background = transparent** ထားရန်; idle timeout ကို env/နဲ့ deploy လုပ်ရန်။
- [ ] Reset ထားတဲ့ admin password ကို ဝင်ပြီး ကိုယ်ပိုင်အသစ် ပြောင်းထားရန် (chat ထဲ ရောက်နေလို့)။
