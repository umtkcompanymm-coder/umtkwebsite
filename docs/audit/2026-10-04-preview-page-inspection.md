# Preview ဖြင့် စာမျက်နှာ/တဘ်/Dropdown/Report အသေးစိတ် စစ်ဆေးမှု — 2026-10-04

စစ်ဆေးသည့် နည်းလမ်း — dev server (`server/src/index.js`, `:3001`, built `client/dist`) ကို run ပြီး Preview browser မှ
admin session ဖြင့် route အားလုံးကို SPA navigation ဖြင့် တစ်ခုချင်း လှည့်ကြည့်သည်။
Page တစ်ခုချင်းစီအတွက် —

- `window.onerror` + `unhandledrejection` + `console.error` hook
- `fetch` wrapper (HTTP status ≠ 2xx / network error မှတ်တမ်း)
- လိုအပ်သလောက် `innerText` snapshot, `.recharts-wrapper` အရေအတွက်, table row အရေအတွက်

တို့ကို မှတ်တမ်းတင်ပြီး စစ်သည်။ Server log (`/tmp/preview3001.log`) ကိုလည်း စစ်သည်။

## စစ်ဆေးပြီးသော အတိုင်းအတာ

| ဧရိယာ | စစ်ဆေးပြီး |
|---|---|
| Admin (`/app/*`) | 26 စာမျက်နှာ + တဘ် 40+ (Dashboard, Properties, Property form 3 tab, Property detail 5 tab, Map, Transactions + modal, Agents 3, Portal accounts, Clients 2 tab, Inquiries 5 tab + detail, Wanted, Reports **8 tab**, SalesStats, Ads, AI 5 tab, History 3 tab, Admin 4 tab, Settings 5 tab, About page, Backup 4 tab, Account, Help, Knowledge, Chatbot, Announcements, Testimonials, Alert subscribers, Translations, Broadcasts, Property reports) |
| Portal (`/portal/*`) | Dashboard (chart ၃ ခု), Properties, New listing 3 tab, Inquiries + Leads unlock, Settings, Import, Help |
| Public | `/`, `/properties` (+ filter ၉ ခု), `/properties/:id`, `/favorites`, `/account`, `/about`, `/wanted`, `/knowledge`, `/loan-calculator` 3 tab, `/compare`, `/agents`, `/agent/:id`, `/ad/:placement`, `/login`, `/reset-password` |
| Dropdown / filter | SearchableSelect ၂၈ ခုခန့် + native select ၂ ခု + tab/period/granularity ခလုတ်များ |
| Report | Reports tab ၈ ခုလုံး + export PDF/Excel (ဖိုင် အစစ် ထွက်ကြောင်း စစ်ပြီး) |
| i18n | မြန်မာ / English / 中文 switch (Dashboard + Reports) |
| လုံခြုံရေး | agent session ဖြင့် admin route ဝင်ကြည့်ခြင်း |

## ရလဒ် — အမှားအယွင်းမရှိသည့် အချက်

- **JavaScript error / warning: 0** — route ၅၀ ခန့် လှည့်လည်စဉ် console error/rejection လုံးဝ မပေါ်။
- **Failed API: 0** (အောက်တွင် ဖျက်ပြထားသည့် ရှင်းလင်းချက် ၂ ခုမှတစ်ပါး)။
- **Server log: HTTP 500 / unhandled rejection မရှိ** — `[cloud-backup] telegram upload failed: Unauthorized` တစ်ခုသာ။
- စာရင်းအတွက် အရေးကြီးသည် — Reports ၏ `လအလိုက် ငွေကြေးဇယား` က ခေါင်းစီး လ/ရောင်းရငွေ/ငှားရငွေ/စုစုပေါင်း/မှတ်တမ်း
  နှင့် tfoot စုစုပေါင်း `18,500 သိန်း · 1` မှန်ကန်စွာ ပြသည်။ Dashboard တွင် ထပ်နေသည့် cash-flow chart မရှိတော့ပါ။
- Map ၏ အသစ်ဆုံး uncommitted ကုဒ် (QGIS import panel, parcel-draw ဧရိယာတွက်စက်) လည်း အတူတူ အလုပ်လုပ်သည်။
- Portal ဇယား ၃ ခု (views vs inquiries grouped bar, status donut, township bar) ပေါ်သည်။

## တွေ့ရှိချက်များ

### 1. Telegram Cloud Backup token မမှန် (အလယ်အလတ်)
`server/tmp` မဟုတ်ဘဲ — cloud auto backup (၁၂ နာရီတစ်ခါ) တိုင်း `Unauthorized` ဖြင့် ကျရှုံးနေသည်။
UI က မှန်ကန်စွာ သတိပေးထားသည် — `Cloud Backup` tab တွင် `⚠️ သိမ်းထားသော token မမှန်ပါ — BotFather မှ အသစ်စစ်ပါ`
နှင့် `❌ Unauthorized · 04 Oct 2026, 12:02`။ MEGA စမ်းသပ်မှုက ✅။
→ လုပ်ရန် — BotFather token/Channel ID အသစ်ထည့်ခြင်း သို့မဟုတ် Cloud Auto Backup ကို ပိတ်ထားခြင်း။

### 2. DealsHBar chart legend ဘာသာပြန် မပြောင်း (အနည်းငယ်)
`client/src/components/Charts.jsx` ၏ `DealsHBar` တွင် series နာမည်များ `'ရောင်း'` / `'ငှား'` ကို hardcode ထားပြီး
`t()` ဖြတ် မပေးထားပါ (ဘေးရှိ `GroupedBarChart` က `t(s.name)` သုံးထားသည်)။
ထို့ကြောင့် English/中文 mode တွင် Reports ၏ `မြို့နယ်အလိုက်` / `တိုင်း-ပြည်နယ်အလိုက် အရောင်း/ငှား အရေအတွက်` ဇယား legend များ မြန်မာလို ကျန်နေသည်။
Dictionary စစ်ချက် — `'ရောင်း': 'Sale'`, `'ငှား': 'Rent'` က `lang-en.js` (608–609) တွင် ရှိပြီး **`lang-zh.js` တွင် မရှိ**။
→ လုပ်ရန် — `DealsHBar` တွင် `useLang()` + `name: t(s.name)`, key ၂ ခုကို zh dictionary တွင် ထည့်, `npm run i18n:baseline`။

### 3. Chinese (中文) ဘာသာပြန် မပြည့်စုံ (အနည်းငယ် — product gap, bug မဟုတ်)
Baseline တွင် missingZh = 1332။ Preview ဖြင့် စစ်သည့်အခါ 中文 ရွေးလျှင် စာမျက်နှာများစွာတွင် Chinese + English ရောနေသည် —
ဥပမာ `仪表盘 Real Estate System Summary 🔔 new inquiries 2 ... 已售 1၊ 已租 0 合计 18,500 十万`။
English က ပြည့်စုံသည် (Dashboard + Reports တွင် ကျန်သည့် မြန်မာစာသည် မြို့နယ်/ပြည်နယ် အမည် data သာ)။
→ လုပ်ရန် — admin `ဘာသာပြန် စီမံခန့်ခွဲမှု` page (`/app/translations`) မှ AI ဖြင့် ဘာသာပြန်ဖြည့်ခြင်း။

### 4. Session ပြောင်းလဲပြီးနောက် client state ဟောင်း (အနည်းငယ် — robustness)
Server ဘက်တွင် session ပြောင်း (ဥပမာ — ဤစစ်ဆေးမှုတွင် portal အကောင့်သို့ ပြောင်းဝင်ခြင်း) ပြီးနောက်
reload မလုပ်သေးသော admin UI က admin layout ကို ဆက်ပြပြီး admin endpoint ၁၃ ခုကို တောင်းကာ **403** ရသည်။
UI က `ခွင့်ပြုထားသော အချက်အလက် မရှိသေးပါ` ဟု ပြသည် — login page သို့ auto redirect မလုပ်ပါ။
→ အကြံပြု — global 401/403 handler တွင် auth state ရှင်း၍ `/login` သို့ ပြောင်း (သို့) reload။

### 5. `/app/portal-accounts` တွင် စာမျက်နှာ ခေါင်းစီး (h1) မရှိ (အနည်းငယ်)
အခြားစာမျက်နှာအားလုံး `<h1>` သုံးသည်; ဤစာမျက်နှာက `<div class="muted text-sm">` ဖြင့် ရေးထားသည်။
→ a11y/စံနှုန်း ညီညွတ်စေရန် `<h1>` အဖြစ် ပြောင်းရန်။

### 6. Public `/agent/:id` — internal agent id က 404 (အခြေအနေမှန်ကန်၊ သတိထားရန်)
`/agent/1` (admin အတွင်းပိုင်း အကျိုးဆောင် id) က public API မှ 404 ပြန်သည်။
Public directory (`/agents`) က portal agents များကိုသာ ချိတ်သည် — `/agent/27`, `/agent/11`, `/agent/30` အားလုံး အလုပ်လုပ်သည်။
404 ဖြစ်လျှင် `😕 Agent not found` friendly page ပြသည် → bug မဟုတ်။

### 7. ဒေတာ သန့်ရှင်းမှု (bug မဟုတ်၊ သတိထားရန်)
- `(unknown)` မြို့နယ်ဖြင့် အိမ်ခြံမြေ ၃ ခုခန့် ရှိ — Dashboard ၏ မြို့နယ်ဇယားတွင် `(unknown)` bar အဖြစ် ပေါ်။
- Demo/test စာရင်း ၃ ခုတွင် location မထည့်ထား → `📍 နေရာ မဖော်ပြရသေး`။
- `/app/ad/home-top` တွင် ကြော်ငြာ မရှိ၊ Wanted/Alert subscribers/Wanted list လည်း ဒေတာ မရှိ (local dev)။

## အလုပ်လုပ်ကြောင်း အတည်ပြုပြီး (အဓိကများ)

- **Reports** — tab ၈ ခုလုံး; ကာလ ခလုတ် ၅ ခု (ဒီလ/၃လ/၆လ/ဒီနှစ်/အားလုံး), granularity လ/နှစ်, ဒေသ + နှစ် select,
  source toggle, အိမ်ခြံမြေ select; ခြုံငုံတွင် chart ၅–၆ ခု + cash flow; Properties tab row ၁၄; Timeline row ၉၃;
  **PDF export = 240 KB PDF ဖိုင် အစစ်**, **Excel = 8.5 KB xlsx** ထွက်။
- **Transactions** — kind/status + နှစ် filter (2025 → အလွတ် မှန်ကန်စွာ ပြ), `မှတ်တမ်းသစ်` modal select ၈ ခု။
- **Properties** — filter ၉ ခုလုံး + empty state; detail tab ၅ ခု (📊 ကြည့်ရှုမှု chart အပါ); form tab ၃ ခု။
- **Inquiries** — tab ၅ ခု + filter ၄ ခု; တာဝန်ခံ assign select (user ၁၆ ခု); detail page တွင် status ခလုတ်များ။
- **Social import** — မြန်မာ post အစစ်ဖြင့် စမ်း — ခေါင်းစီး/ဈေး 15,000 သိန်း/ဧရိယာ 2,400 sqft/40×60/
  တစ်စတုရန်းပေ 6.25 သိန်း/ဖုန်း ကို မှန်ကန်စွာ ဖြည့်ပေး သည်။
- **AI** — tab ၅ ခု; စနစ်ကျန်းမာရေး (DB 1ms · uploads ၆၈၇ ဖိုင်/200.1 MB · backup) ပေါ်။
- **Portal** — သက်တမ်းကုန်သွားသော paid အကောင့် (plan_until 2026-09-14) ကို server က Free limit (၃ ခု) သို့
  မှန်ကန်စွာ ပြောင်းသည် (quota limit 3 · featured 0 · direct_contact false) — ဒါက bug မဟုတ်ဘဲ မှန်သော အပြုအမူ။
  Leads unlock က credit ၀ ဖြင့် gate လုပ်ထားသည်။
- **Authorization** — agent session ဖြင့် `/app/properties`, `/app/admin`, `/app/backup` ဝင်လျှင် redirect + no-permission;
  `/app/users` (မရှိသော route) → public home။
- **/reset-password** (token မမှန်) → ယဉ်ကျေးသော error message။

## နောက်ဆက်တွဲ — Telegram Cloud Backup ပြုပြင်မှု (2026-10-04 ညနေ)

Admin က Bot Token အသစ် + Channel ID ပေးသဖြင့် စမ်းသပ်ရာ —

| အဆင့် | လုပ်ခဲ့သည် | ရလဒ် |
|---|---|---|
| 1 | `SETTINGS_ENCRYPTION_KEY` (hex 64) ကို `server/.env` တွင် ထည့် (runbook §3.2) | ✅ — key warning ပျောက် · `chmod 600` (Windows တွင် ACL ဖြစ်သဖြင့် mode အလိုက် မပြပါ) |
| 2 | `npm run secrets:encrypt` → 4 plaintext (smtp_pass · tg_token · mega_password · gemini_api_key) | ✅ `--apply` ဖြင့် စာဝှက်ပြီး → **plaintext 0** · boot warning မရှိတော့ |
| 3 | Token အသစ်ကို Admin UI (Backup → ☁️ Cloud Backup) မှ သိမ်း | ✅ ယခင် **PUT /api/settings → 409** (H-2 fail-closed — key မရှိ) သည် **→ 200** ဖြစ်သွား · စာဝှက်ပြီး (enc:v1§§) သိမ်း · round-trip တိကျ (46 chars, whitespace မရှိ) |
| 4 | `🔌 Telegram စမ်းမည်` | ❌ **400 Unauthorized** — Telegram ကိုယ်တိုင် ငြင်းသည် |
| 5 | token ကို app မပါဘဲ တိုက်ရိုက် `api.telegram.org/bot<token>/getMe` ဖြင့် စမ်း | ❌ `{"ok":false,"error_code":401,"description":"Unauthorized"}` — token တန်ဖိုး မမှန်ကန် (app ပြဿနာ မဟုတ်) |
| 6 | `🔌 MEGA စမ်းမည်` | ✅ 200 — စာဝှက်လိုက်သော `mega_password` ဖြည်ဖတ်မှု မှန်ကန် (encryption migration ဘေး မထိခိုက်) |

**နိဂုံး** — App ဘက် အသင့်ဖြစ်ပြီ (key + encrypted secret + save 200)။
ကျန်သည်မှာ **BotFather မှ token ကို ပြန်ကူး** ခြင်းသာ — `/mybots` → bot ရွေး → **API Token → Copy**
(လက်ဖြင့် ပြန်ရိုက်လျှင် စာလုံး တစ်ခု လွဲတတ်သည် · `/revoke` ဖြင့် အသစ် ရနိုင်သည်)။
Channel ID `-1004493401172` မှာ ဖောင်ထဲ အသင့် ရှိပြီး channel ဖြစ်လျှင် bot ကို **channel ၏ admin** ထည့်ရန် လိုသည်။
Token မှန်ပြီးပါက `getChat`/`sendMessage` ဖြင့် ချက်ချင်း ပြန်စစ်နိုင်သည်။

## နောက်ဆက်တွဲ ၂ — "Backup ထွက်မလာ / ဖိုင်ပျက်" ပြဿနာ ရှာတွေ့ + ပြုပင် (2026-10-04 ညနေ)

Admin က စမ်းသပ်ရာ channel သို့ "အောင်မြင်ပါပြီ" စာ ရောက်သော်လည်း **download လုပ်လိုက်သော ZIP ဖိုင် မဖွင့်နိုင်** ဖြစ်နေသည်။
Token အသစ်ကို ဖြည့်သွင်းပြီးနောက် အခြေအနေ —

| အဆင့် | လုပ်ခဲ့သည် | ရလဒ် |
|---|---|---|
| 1 | Token အသစ် (`@umtkbackupbot` · "UMTK Backup Data") ကို UI မှ သိမ်း + `getMe` | ✅ bot id 8926748100 · test message channel သို့ ရောက် (ယခင် token = 401 Unauthorized) |
| 2 | `create-download` ဖြင့် ZIP စမ်း (MEGA ဖွင့်) | ❌ File ပျက် — Node client ဖတ်ရာ `first4: 3fc51e3b` (ZIP magic `504b0304` မဟုတ်) |
| 3 | ရောဂါရှာရန် MEGA ပိတ် (`mega_enabled='0'`) → ပြန်စမ်း | ✅ ZIP မှန်သည် — MEGA upload က buffer ကို ဖျက်နေကြောင်း သက်သေ |
| 4 | Debug log (`after build` vs `before send`) | `504b0304` → `069ecd14` — **`pushCloudContent()` အပြီးတွင် caller buffer ပျက်သွားသည်** |

**အမြစ်အကြောင်းရင်း ၂ ချက် (နှစ်ချက်လုံး `server/src/lib/cloudBackup.js`)** —
1. **megajs သည် stream chunk များကို နေရာတွင်တင် (in-place) စာဝှက်သည်။** `uploadMega()` သည် caller ၏ buffer ကို တိုက်ရိုက် pipe လုပ်သဖြင့် ZIP data ပျက်သည်။
   Telegram upload က MEGA အလျင် ဖြစ်သဖြင့် channel က valid ဖိုင် ရသည်; browser သို့ `res.send(buf)` ပြန်ပို့သည့်အခါ MEGA ပြီးစ buffer = ciphertext → download file ပျက်။
   *(file size လည်း တူနီးပါး — 3,958,798 → 3,959,182 B — ဖြစ်သဖြင့် အပြင် ကြည့်၍ မသိနိုင်)*
2. `megaStorage()` timeout timer — connect အောင်မြင်ပြီးလျှင်လည်း timer ဆက်လက်၍ **စက္ကန့် ၃၀ အကြာတွင် `storage.close()`** ခေါ်; cache ထဲ session သေ → နောက် upload အားလုံး `storage is not ready` ဖြင့် ကျ။

**ပြုပင်ချက်** — (က) timer ကို success တွင် `clearTimeout` + cache ပြန်သုံးရန် `storage.status === 'ready'` ဖြစ်မှသာ ခွင့်ပြု;
(ခ) `Readable.from([Buffer.from(buf)])` ဖြင့် **မိတ္တူ** upload — caller buffer လုံးက်ငရန်။ Debug log များ ဖျက်ပြီး။

**စစ်ဆေးချက် — တကယ့် interface မှ အားလုံး အောင်သည်:**
| လမ်းကြောင်း | ရလဒ် |
|---|---|
| (၁) Node authenticated POST `/api/backup/create-download` | ✅ 200 · 3,959,182 B · first4 `504b0304` · EOCD ✅ · Telegram+MEGA `ok:true` · bsdtar ဖြင့် `backup.json`/`manifest.json`/`uploads/...` ဖတ်ရ (C:/tmp/verify-fix-backup.zip) |
| (၂) Browser context (admin session + CSRF အစစ်) မှ ထပ်တူ route ကို ခေါ် | ✅ 200 · `application/zip` · first4 `504b0304` · 19.1s |
| (၃) UI မှ `Backup ဖန်တီးမည်` ကို တကယ်နှိပ် | ✅ record အသစ် `full-backup_2026-10-04-07-17-15.zip` (3866.4 KB) · Telegram+MEGA ✅ 13:47 · console error မရှိ |
| (၄) Auto cloud backup (12h) | ✅ log: `[cloud-backup] auto pushed full-backup_2026-10-04-07-16-22.zip (3959251 bytes)` |

**ဘေးထွက် တွေ့ချက် (ဒီပြဿနာနှင့် မသက်ဆိုင်)** — `[otp] email delivery failed: 535-5.7.8 Username and Password not accepted` —
SMTP app password မှားနေသည်; OTP email မထွက်၊ local trusted-IP (`::1`) bypass ဖြင့်သာ login ဝင်နိုင်သည်။ Google App Password အသစ် ထည့်ရန် လိုသည်။

## မစမ်းခဲ့သည့် အချက် (ကန့်သတ်ချက် — ရည်ရွယ်ချက်ရှိစွာ)

- Create / Update / Delete ခလုတ်များ နှိပ်၍ **မသိမ်း** — ဒေတာ မပျက်စေရန် (form/modal များကို ဖွင့်ကြည့်ပြီး dropdown များသာ စမ်း)။
- Email ပို့ခြင်း၊ WhatsApp/Telegram/MEGA push, ဖိုင် upload, 2FA/TOTP, theme toggle (preference သိမ်းမည်)။
- Session expiry/auto-logout အပြုအမူ (အချက် ၄ တွင် ဖော်ပြထားသည့် ဖြစ်ရပ်ကို မှတ်တမ်းတင်ထားသည်)။
