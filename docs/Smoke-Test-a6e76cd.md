# 🧪 Production Smoke Test Checklist — Deploy `a6e76cd` ပြီးနောက်

> URL အားလုံး — `https://umtkrealestate.com` · ခန့်မှန်းအချိန် ~၁၅ မိနစ် ·
> ✅ = မျှော်မှန်ရလဒ် · ❌ ဖြစ်နေလျှင် `pm2 logs re-app --lines 100` · rollback — `DEPLOYMENT.md` "Rollback" section

## ⚡ အဆင့် ၀ — Deploy verify (browser မဖွင့်မီ — command ၂ ကြောင်း)

| # | စစ်ဆေးချက် | Command | ✅ မျှော်မှန်ရလဒ် |
|---|---|---|---|
| 0.1 | API live | `curl -sk https://umtkrealestate.com/api/health` | `{"ok":true,...}` |
| 0.2 | **OSM fix deploy ရောက်ကြောင်း** | `curl -skI https://umtkrealestate.com/api/health \| grep -i referrer` | `Referrer-Policy: strict-origin-when-cross-origin` (`no-referrer` ဆိုလျှင် deploy မရောက်သေး) |

---

## 🔐 အဆင့် ၁ — Login flow

| # | အဆင့် | ✅ မျှော်မှန်ရလဒ် |
|---|---|---|
| 1.1 | `/login` ဖွင့် — စကားဝှက် field ညာဘက် **👁 eye toggle** နှိပ် | စကားဝှက် ↔ plain text ပြောင်း |
| 1.2 | Admin credential ဖြင့် ဝင် | **`/app` dashboard** ရောက် (TDZ crash မရှိ) |
| 1.3 | Logout → `/login` → **အကောင့်အသစ်** tab → 🏪 ကုမ္ပဏီ/အကျိုးဆောင် ရွေး | Agent ၂-ဆင့် wizard (ဖုန်း → OTP) — **မပျက်ရ** |
| 1.4 | ဝင်ပြီး agent — `/portal` ရောက် · PropertyForm (`/app/properties/new`) ဖွင့် | Form fields အားလုံး ပေါ် (ward optional ဖြစ်နေကြောင်း မြင်ရ) |

## 👤 အဆင့် ၂ — Register (Customer · စနစ်သစ်)

| # | အဆင့် | ✅ မျှော်မှန်ရလဒ် |
|---|---|---|
| 2.1 | `/login` → **အကောင့်အသစ်** tab | **🏪 ကုမ္ပဏီ/အကျိုးဆောင်** (default ✓ · ရှေ့) + 👤 ဝယ်သူ/ငှားသူ — ကတ် ၂ ခု |
| 2.2 | 👤 ဝယ်သူ/ငှားသူ ရွေး | Field **၃ ခုသာ** (အမည် · Email · စကားဝှက်) — ဖုန်း/ကုမ္ပဏီ မပေါ် |
| 2.3 | Email အသစ်ဖြင့် submit | ✅ အောင်မြင် → **auto-login → `/account`** ရောက် (bell + username ပေါ်) |
| 2.4 | Turnstile CAPTCHA ဖွင့်ထားပါက | Register form အောက် widget ပေါ် · ပိတ်ထားလျှင် ကျော် |

## 🔔 အဆင့် ၃ — Bell + Saved-search alert (end-to-end)

| # | အဆင့် | ✅ မျှော်မှန်ရလဒ် |
|---|---|---|
| 3.1 | Customer session ဖြင့် `/properties` → filter တစ်ခုခု (ဥပမာ မြို့နယ်) → **💾 ရှာဖွေမှု သိမ်းမည်** pill → အမည်ပေး သိမ်း | ✅ saved |
| 3.2 | Admin tab/window မှ ကိုက်ညီသော စာရင်း **အသစ်** တင် (filter ကိုက်အောင်) | — |
| 3.3 | Customer tab — bell ကို စောင့် (60s polling · tab refocus လုပ်) | 🔔 **badge ပေါ်** |
| 3.4 | Bell နှိပ် | Panel — စာရင်းအသစ် title + "အသစ်" badge · **နှိပ်လျှင် `/properties` ရောက်** |
| 3.5 | "အားလုံး ဖတ်ပြီး" နှိပ် | Badge ပျောက် |

## 🗺️ အဆင့် ၄ — Map (OSM fix အတည်ပြုချက် — အရေးကြီးဆုံး)

| # | အဆင့် | ✅ မျှော်မှန်ရလဒ် |
|---|---|---|
| 4.1 | `/properties` ဖွင့် — map ပါ section ကြည့် | **Street tiles ပုံမှန် ပြ** — "Access blocked" banner **မရှိ** |
| 4.2 | Listing map ပေါ် စာရင်း markers | Markers + purpose colors ပေါ် |
| 4.3 | **MapSearchBox** — "မန္တလေး" ရိုက်ရွေး | Map ချုံ့/ရွှေ့သွား · error မထွက် |
| 4.4 | DevTools Network → `tile.openstreetmap.org` request | **200** (403 မဟုတ်) |
| 4.5 | စာရင်း detail page ဖွင့် → **MapDrawer** (မြေပုံ) ဖွင့် | Tiles ပုံမှန် · marker မှန်နေရာ |

> ⚠️ Tiles ဆက် block ဖြစ်နေသေးလျှင် — OSM block က auto-expire ဖြစ်သည် (၃၀ မိနစ်-၂၄ နာရီ) · header fix က အနာဂတ် block ကာကွယ်ပြီးသား · CARTO failover လည်း ရှိ

## 🤖 အဆင့် ၅ — Chatbot + အခြား အမြန်စစ် (bonus)

| # | အဆင့် | ✅ မျှော်မှန်ရလဒ် |
|---|---|---|
| 5.1 | Public site AI chat widget — "မြေအခွန်နှုန်း ဘယ်လောက်လဲ" မေး | Bot ဖြေ (FAQ မကိုက်လျှင် "မဖြေနိုင်" log ကျန်) |
| 5.2 | Admin `/app/chatbot` — "မဖြေနိုင်သော မေးခွန်းများ" panel | မေးခွန်း ပေါ် · **＋ FAQ အဖြစ် ထည့်** အလုပ်လုပ် |
| 5.3 | `/calculators` — tabs ၃ ခု (ချေးငွေ · အခွန် · ယူနစ်) | ၃ လုံး switch ရ · တွက်ချက်မှု ရ |
| 5.4 | `/compare?ids=<id1>,<id2>` (ရှိသော စာရင်း id ၂ ခု) | နှိုင်းယှဉ်ဇယား ပေါ် |
| 5.5 | Header — 🌙/☀️ theme toggle · mobile width (375px) | Layout မပျက် · pills ၂ လုံး တစ်တန်း |

## 🧹 အဆင့် ၆ — Test data ရှင်းလင်း

| # | အဆင့် |
|---|---|
| 6.1 | Smoke test မှာ ဖန်တီးသော test customer + saved search + test listing ကို ဖျက်ပါ (admin `/app` မှ) — production သန့်ရှင်းရေး |

---

## 🛠️ Troubleshooting — ဖြစ်တတ်သော ပြဿနာများ

### 🌐 အထွေထွေ (site/site-wide)

| လက္ခဏာ | အကြောင်းရင်း | ဖြေရှင်းနည်း |
|---|---|---|
| Site 502 / ဘာမှ မလာ | `re-app` errored ဖြစ်နေ | `pm2 status` → `pm2 logs re-app --lines 100 --nostream` → `.env` (DB/JWT_SECRET) စစ် → `pm2 restart re-app` |
| ပြင်ပြီးရင်တိုင်း အဟောင်း UI ပြ | Browser cache ကပ်နေ | Hard refresh (`Ctrl+Shift+R`) · assets hashed ဖြစ်သဖြင့် ပုံမှန် refresh လည်း ရတတ် |
| API 200 သော်လည်း page ဗလာ/crash | Client build ပျက် / chunk missing | `ls /opt/realestate/client/dist` (build ရှိ?) → update.sh ဆင့် 4/5 ပြန်ပြေး — `cd /opt/realestate/client && npm run build` |
| Login ပြီး session ချက်ချင်း ပျက် | Cookie secure/domain မကိုက် · server clock | `TRUST_PROXY=true` ရှိ/မရှိ စစ် · `pm2 restart re-app` ပြန် |

### 🔐 Login / Register

| လက္ခဏာ | အကြောင်းရင်း | ဖြေရှင်းနည်း |
|---|---|---|
| Register → `400 captcha_failed` | Turnstile ဖွင့်ထားသော်လည်း widget မပေါ် | `curl -sk https://umtkrealestate.com/api/auth/captcha-config` → `on:true` လျှင် client build ထဲ `VITE_TURNSTILE_SITE_KEY` ပါ/မပါ စစ် (client build အသစ် လို) |
| Register → `409 duplicate` | Email/phone ထပ်နေ | အခြား email ဖြင့် စမ်း (test အတွက် `+suffix` trick — `you+test1@example.com`) |
| OTP မရောက် (email) | SMTP settings မဖွင့်/key မှား | Admin `/app` → အီးမေးလ်ဆက်တင် စစ် → **Test ပို့** ခလုတ်ဖြင့် အတည်ပြု |
| OTP မရောက် (SMS) | SMS provider config မရှိ | OTP method ကို Email သို့ ပြောင်း (`alt_methods`) · SMS provider settings စစ် |
| Admin login → `/app` ဗလာ/crash | Old JS cache သို့ migration မရောက် | Hard refresh · migration verify (အောက်မှာ) ပြန်စစ် |
| ဝင်ပြီး `/portal` ဗလာ | Agent account suspended/plan ကုန် | Admin `/app` → Portal Accounts တွင် account active/plan စစ် |

### 🔔 Bell / Saved-search alert

| လက္ခဏာ | အကြောင်းရင်း | ဖြေရှင်းနည်း |
|---|---|---|
| ကိုက်ညီသော စာရင်း တင်ပြီးလျှင် badge မပေါ် | Notification က **API insert မှသာ** trigger — DB direct insert က hook မဖြစ် · polling 60s | Tab refocus လုပ် (instant fetch) · ၁ မိနစ် စောင့် · listing ကို admin UI/API မှ တင်ကြောင်း အတည်ပြု |
| Bell လုံးဝ မပေါ် (ဝင်ပြီး) | Customer session မဟုတ် · component error | DevTools Console error ကြည့် · `/api/auth/me` → `role:'customer'` ပြန်/မပြန် စစ် |
| Badge ပေါ်သော်လည်း panel ဗလာ | Notification read ဖြစ်နေပြီး | "အားလုံး ဖြေရှင်းပြီး" နှိပ်ထားမှtu ရှိနိုင် — saved search အသစ် သိမ်းပြီး ပြန်စမ်း |
| နှိပ်လျှင် `/properties` မသွား | payload ပျက် (search ဖျက်ပြီးသား) | Console error စစ် · ယခင် test notification ဖြစ်နိုင် — read-all နှိပ်ပြီး အသစ် စမ်း |

### 🗺️ Map

| လက္ခဏာ | အကြောင်းရင်း | ဖြေရှင်းနည်း |
|---|---|---|
| "Access blocked" banner ဆက်ရှိ | OSM block **မကုန်သေး** (၃၀ မိနစ်-၂၄ နာရီ) · header fix က အနာဂတ်အတွက်သာ | ခဏစောင့်ပြန်စမ်း · ဒါမှမဟုတ် layer toggle ဖြင့် **CARTO Voyager** သို့ ကူး (failover) · ရက်ကြာလျှင် osm.wiki/Blocked form |
| `tile.openstreetmap.org` → 403 ဆက်ဖြစ် | Referrer header fix မရောက်သေး | အဆင့် ၀.၂ command ပြန်ပြေး — `no-referrer` ဆိုလျှင် deploy မရောက်သေး → `bash /root/update.sh` ပြန် |
| Tiles မပြောင်း (layer toggle) | CARTO quota ပြည့်နိုင် | Network tab မှာ CARTO 403/429 စစ် · ခဏနေ ပြန်စမ်း |
| MapSearchBox ရှားမတွေ့ | Nominatim rate-limit | ၁ စက္ကန့် စောင့်ပြန်ရိုက် · အကြိမ်များမလိုဘဲ စမ်း |
| Map ခြောက်နေ (gray) | JS error · ad-blocker က tile ပိတ် | Console error ကြည့် · ad-blocker ပိတ်ပြီး စမ်း |

### 🗄️ Migration (ဇယား မတွေ့ errors)

| လက္ခဏာ | အကြောင်းရင်း | ဖြေရှင်းနည်း |
|---|---|---|
| Logs ထဲ `relation "customer_notifications" does not exist` | Migration မ apply ဖြစ် | `cd /opt/realestate/server && npm run migrate` ပြေး → `pm2 restart re-app` |
| `relation "chatbot_logs" does not exist` | အထက်မှာ အတူ | အထက်အတိုင်း |
| `column "project_status" does not exist` | migration 016 မရောက် | အထက်အတိုင်း · verify — `sudo -u postgres psql -d realestate_db -c "\\d properties" \| grep project` |

### 🤖 Chatbot / Calculators / Compare

| လက္ခဏာ | အကြောင်းရင်း | ဖြေရှင်းနည်း |
|---|---|---|
| Bot လုံးဝ မဖြေ | `/api/public/ai/search` error | DevTools Network → response ကြည့် · server logs စစ် |
| Learning panel မပေါ် (admin) | migration 017 မရောက် / admin role မဟုတ် | Migration verify · admin ဖြင့် ဝင်ကြောင်း အတည်ပြု |
| `/compare?ids=…` ဗလာ | ids မှား/စာရင်း ဖျက်ပြီး | `/properties` မှ ရှိသော id နှစ်ခု ယူပြန်စမ်း (URL ထဲ id ကို code မှ မဟုတ် client မှ ယူ) |
| Calculators တွက်မရ | JS error | Console ကြည့် · hard refresh |

### ↩️ အားလုံး ပျက်နေလျှင် — Rollback

```bash
cd /opt/realestate
git log --oneline -5              # ဟောင်း commit ရှာ
git checkout b95b23e              # ဥပမာ — deploy မပြုလုပ်မီ commit
cd server && npm install && cd ../client && npm install && npm run build
cd ../server && pm2 restart re-app
```

> Rollback က **code သာ** ပြန်သည် — migration ဇယားများ DB ထဲ ကျန်နေမည် (data loss မရှိ · ဘာမှ မပျက်)။

---

## 📋 အချုပ် — ၅ မိနစ် အမြန်ဗားရှင်း (အချိန်မရှိလျှင် ဒီ ၅ ချက်သာ)

1. **Health + referrer** — အဆင့် ၀ (command ၂ ကြောင်း) → both ✅
2. **Login** — admin ဝင်နိုင် → `/app` ရောက်
3. **Register** — customer အသစ် ဖွင့်နိုင် → `/account` ရောက်
4. **Map** — `/properties` tiles ပြ · "Access blocked" မရှိ
5. **Bell** — customer ဝင် → bell icon ပေါ်

---

*Checklist — deploy `a6e76cd` (2026-09-15) · deploy steps — `docs/Deploy-a6e76cd-Runbook.md` · audit checklist — `docs/Deploy-Runbook.md`*
