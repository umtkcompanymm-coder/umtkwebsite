# 📱 Phone OTP & Phone Registration — နောက်ပိုင်း ဖွင့်ရန် အစီအစဉ်

> ရည်မှန်း — ဖုန်းနံပါတ်နဲ့ Step 2 OTP + ဖုန်းနံပါတ်ဖြင့် အကောင့်ဖွင့်ခြင်း။
> **အခု လုပ်ပြီးသား (groundwork)** — code က ဒီ feature အတွက် ချိတ်နေရာ ရှိပြီးသား။
> ဖွင့်ချင်တဲ့အခါ အောက်ပါ အဆင့်တွေ လိုက်လုပ်ရုံပါ။

## ✅ အခု ထည့်ပြီးသား (2026-09)

| အပိုင်း | အချက်အလက် |
|---|---|
| DB | `users.phone_verified_at` column + `idx_users_phone` index (migration **007_phone_ready.sql**) |
| Server lib | `server/src/lib/sms.js` — `isSmsEnabled()` · `sendOtpSms()` · `normalizeMyanmarPhone()` (telegram.js pattern အတိုင်း) |
| Login flow | **📱 SMS default (2026-09-08)** — ဖုန်းနံပါတ်ရှိသော အကောင့် (`otp_method` = 'email' default) သည် SMS ဖွင့်ထားလျှင် OTP ကို SMS ဖြင့် အလိုအလျောက် လက်ခံသည် (authenticator/telegram ရွေးထားသူ မထိခိုက်) · SMS မဖွင့်/မပို့နိုင်လျှင် email ကို အလိုအလျောက် ကျဆင်းသည် — ဘာမှ မပျက် |
| OTP method API | `POST /api/auth/totp/method` တွင် `'sms'` လက်ခံ — SMS မဖွင့်ရသေးလျှင် 400 ပြန်သည် (အကောင့် မပျက်စေ) |
| Settings | `otp_sms_enabled` key + Admin → ဆက်တင် → OTP အပိုင်းတွင် toggle |
| **Dev test mode** | `SMS_DEV_CONSOLE=1` (server .env) — provider မချိတ်ရသေးဘဲ code ကို server log သို့ ရိုက်ပြီး E2E စမ်းလို့ရသည် (register → SMS OTP screen → code → အကောင့်ဖွင့်) |
| **Register SMS OTP** | `register_otp_enabled` ဖွင့်ထားလျှင် + SMS ဖွင့်ထားလျှင် — ဖုန်းရှိသော agent အကောင့်တိုင်းကို SMS OTP ပို့သည် (SMS မရလျှင် email သို့ ကျဆင်း — ဘာမှ မပျက်) |
| Client UI | Login/Register OTP screen တွင် `method='sms'` label + hint (📱 ဖုန်းနံပါတ်သို့ SMS ပို့ထားသော Code) |
| **OTP Resend (2026-09-09)** | `POST /api/auth/resend-otp` — code မရောက်လျှင် 30 စက္ကန့်တစ်ခါ ပြန်ပို့ (rate limit — 429 + `retry_after_seconds`) · login/register OTP နှစ်မျိုးလုံး · method ရွေးချယ်မှု login အတိုင်း (SMS fail → email ကျဆင်း · response တွင် method အသစ်) · unknown username ကို `ok:true` ပြန် (user enumeration ကာကွယ်) · Client — OTP screen တွင် "🔄 Code မရောက်ပါက ပြန်ပို့မည်" ခလုတ် + 30s countdown (authenticator မှာ မပြ) · tests — server `OTP resend` suite + client Login.test.jsx resend test |
| Register | ဖုန်းနံပါတ်ကို **normalized (09...)** အဖြစ် သိမ်း + client မှာ မြန်မာ ဖုန်း format စစ်ဆေးချက် (09xxxxxxxxx / +959...) |
| Login lookup | ဖုန်းနံပါတ်ဖြင့် ဝင်ခြင်း — `09...` / `+959...` / `09-775 541 222` အားလုံး တစ်ဖြစ်လေစ် (ပြီးခဲ့တဲ့ unified login မှာ ပါပြီးသား) |
| **🔐 Strict mode (2026-10-04)** | Login OTP ဖွင့်ထားချိန် **staff/admin/manager/viewer** အကောင့်တွင် code ပို့နိုင်သော လမ်း (Email · SMS · Telegram · Authenticator) မရှိလျှင် **၄၀၃ `otp_no_channel` ဖြင့် ဝင်ခွင့် မပေး** (session cookie မထုတ် · `login_otp_blocked` log) — "စကားဝှက်ဖြင့်သာ" fallback **ပျက်ပစ်** · role `agent`/`customer` သာ OTP မမေး (`login_otp_skipped`) · emergency — 🛡️ Trusted IP (ပို့မှု မအောင်မြင်သော request တွင်သာ) သို့ server ထဲမှ `npm run otp:off` · အကောင့်စာရင်း — `GET /api/admin/otp-channel-audit` (`users.manage`/`settings.manage`) · UI — Admin → ဆက်တင် → 🔐 လုံခြုံရေး · OTP |

## 🔜 ဖွင့်ရန် ကျန်သော အဆင့်များ

### အဆင့် ၁ — SMS Provider ရွေး + ချိတ်
Myanmar SMS gateway (ဥပမာ — Ooredoo/SMS gateway reseller) HTTP API ယူပါ။ server `.env` ထဲ ထည့်ပါ:

```
SMS_HTTP_URL=https://your-sms-provider.com/api/send?api_key=KEY&to={phone}&text={message}
SMS_API_KEY=            # (optional) Bearer token လိုပါက
SMS_SENDER=UMTK         # (optional) sender id
SMS_HTTP_METHOD=GET     # GET သို့မဟုတ် POST
```

`{phone}` · `{message}` · `{code}` · `{sender}` placeholder များကို server က အလိုအလျောက် အစားထိုးပေးသည်။

### အဆင့် ၂ — ဖွင့်
Admin → ဆက်တင် → 🔐 OTP အပိုင်း → **"📱 OTP via SMS (ဖုန်းနံပါတ်)"** ဖွင့် → သိမ်း။
(Setting ဖွင့်ထားသော်လည်း env မရှိလျှင် စနစ်က အလိုအလျောက် ပိတ်ထားသလို ဖြစ်နေမည် — အကောင့် မပျက်)

**Provider မချိတ်ရသေး dev/test** — `server/.env` တွင် `SMS_DEV_CONSOLE=1` ထားပါ — code ကို server log သို့ ရိုက်ပြီး flow တစ်ခုလုံး (register → OTP screen → verify) စမ်းနိုင်သည်။

### အဆင့် ၃ — ✅ ပြီးပါပြီ (2026-09-08) — SMS default + Account Settings picker
- **Server** — login OTP: `otp_method` = 'email' (default) ဖြစ်ပြီး ဖုန်းနံပါတ်ရှိသူအားလုံးကို SMS ဖြင့် အလိုအလျောက် ပို့သည် (authenticator/telegram ရွေးထားသူ မထိခိုက်) · SMS ပို့မရ → email OTP အလိုအလျောက် ကျဆင်း · email မရှိလျှင် SMS error သာ ပြန်
- **Client** — Account Settings → 2FA picker တွင် "📱 SMS (ဖုန်းနံပါတ်)" option ထပ်ထည့်ပြီး (ဖုန်းရှိ + `otp_sms_enabled='1'` မှသာ ပြသည်) · လက်ရှိနည်းလမ်း label တွင် SMS/Telegram ပါ ပြသည်
- User များ `otp_method` ကို authenticator/telegram သီးသန့် ရွေးလိုပါက Account Settings မှ ပြောင်းနိုင်သည် (SMS ဖြင့် အမြဲ အလုပ်လုပ်နေမည်)

### အဆင့် ၄ — ✅ ပြီးပါပြီ (2026-09-09) — ဖုန်းနံပါတ်ဖြင့် အကောင့်ဖွင့်ခြင်း (phone registration)
- **ဖုန်း dedupe + Unique index** — migration **008_phone_unique** — normalize (959... → 09...) · ဖုန်း ထပ်နေသော အကောင့်များထဲမှ အသစ်ဆုံးကသာ ဖုန်းရသည် (ကျန်သူ့ ဖုန်း ဖျက် — အကောင့် မဖျက်) · `CREATE UNIQUE INDEX idx_users_phone_unique ON users(phone) WHERE phone <> ''`
- **Register endpoint** — agent အတွက် **email optional** (customer ယခင်အတိုင်း email လို) · ဖုန်း မပါ/မမှန်လျှင် 400 · dup check (username + ဖုန်း) မှ 409 friendly error (unique index မတိုင်မီ) · email မရှိလျှင် **username ကို ဖုန်းမှ ဖန်တီး** (`u09xxxxxxxxx` — collision ရှိလျှင် numeric suffix)
- **OTP verify → phone_verified_at** — migration **009_phone_verify** ၏ `otp_last_channel` column ဖြင့် OTP ပို့ခဲ့သော channel ကို မှတ်ပြီး verify-otp အောင်မှ `phone_verified_at = now()` အမှတ်သည် (SMS ဖြင့် verify သူသာ — email/telegram verify မထိခိုက်)
- **Client wizard** — Login.jsx register wizard တွင် email field ကို optional ပြောင်း (ဖုန်းနံပါတ် အဓိက) · email မရှိလျှင် server ပြန်လာသော phone-derived username ဖြင့် OTP screen ဆက်လုပ်သည်
- **Tests** — server suite `Phone registration (email optional + phone unique)` 5 tests (register without email → 202 SMS OTP · verify → session + phone_verified_at · dup → 409 · invalid → 400 · customer unchanged) — စုစုပေါင်း **151 tests pass**

### အဆင့် ၅ — ✅ ပြီးပါပြီ (2026-09-09) — စမ်းသပ်မှုများ (server suite 151 tests)
- ✔ Login (ဖုန်းနံပါတ်) → OTP SMS (SMS_DEV_CONSOLE) ရောက် → verify → ဝင် (SMS dev console suite)
- ✔ `totp/method` 'sms' → guard အလုပ်လုပ်မှု (Phone OTP groundwork suite)
- ✔ Register → phone normalize → duplicate စစ်မှု → 409 (Phone registration suite)
- ✔ OTP resend / SMS⇄Email switch — code အသစ်တစ်ခါတည်း verify ရ (resend/switch suites)
- ⏳ SMS provider အမှန် (Ooredoo/reseller HTTP API) ချိတ်ပြီး လက်တွေ့ ဖုန်းနဲ့ စမ်းရန်ကျန်သည် (အဆင့် ၁–၂)

### 🔐 အဆင့် ၆ — ✅ ပြီးပါပြီ (2026-10-04) — Strict mode · code ပို့မှသာ ဝင်ခွင့်
- ✔ **စကားဝှက်ဖြင့်သာ ဝင်ခွင့် path ပိတ်** — `routes/auth.js` — `no_delivery_channel` အတွက် ၄၀၃ + `code: 'otp_no_channel'` + `otp_skipped_reason` (cookie/user/session မထုတ်)
- ✔ `lib/otpChannels.js` — `otpSkipExplanation('no_delivery_channel')` က "စကားဝှက်ဖြင့်သာ မပေး" ဟု ပြောသည် · `auditOtpChannels()` က channel/dry-run logic နှင့် တစ်ထပ်တည်း
- ✔ **Admin UI** — ဆက်တင်ခန့်တွင် **🔐 လုံခြုံရေး · OTP** tab သီးသန့် (OTP/SMS/Trusted IP/Email အပြင််အဆင်) + `📱 SMS` provider badge + "ဝင်ခွင့် မရှပါ (စကားဝှက်ဖြင့်သာလည်း ၄၀၃)" သတိပေးချက်
- ✔ **Tests** — server `api.test.js` "Login OTP gating" suite (staff+email မရှိ → ၄၀၃ + `otp_no_channel` + `login_otp_blocked`) · `lang-en`/`lang-zh` သစ်ကိုယ် key များ (parity/dead-key/coverage guard များ အပြည့်)
- ⚠️ **အကောင့်မရှိသော staff/admin တိုင်းသည် ယခု မဝင်နိုင်** — Admin ဆက်တင်တွင် email (သို့) ဖုန်း ထည့်ပေးရန် (သို့) OTP ပိတ်ထားရန်
