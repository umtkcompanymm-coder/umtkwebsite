# 📱 Phone OTP & Phone Registration — နောက်ပိုင်း ဖွင့်ရန် အစီအစဉ်

> ရည်မှန်း — ဖုန်းနံပါတ်နဲ့ Step 2 OTP + ဖုန်းနံပါတ်ဖြင့် အကောင့်ဖွင့်ခြင်း။
> **အခု လုပ်ပြီးသား (groundwork)** — code က ဒီ feature အတွက် ချိတ်နေရာ ရှိပြီးသား။
> ဖွင့်ချင်တဲ့အခါ အောက်ပါ အဆင့်တွေ လိုက်လုပ်ရုံပါ။

## ✅ အခု ထည့်ပြီးသား (2026-09)

| အပိုင်း | အချက်အလက် |
|---|---|
| DB | `users.phone_verified_at` column + `idx_users_phone` index (migration **007_phone_ready.sql**) |
| Server lib | `server/src/lib/sms.js` — `isSmsEnabled()` · `sendOtpSms()` · `normalizeMyanmarPhone()` (telegram.js pattern အတိုင်း) |
| Login flow | `user.otp_method === 'sms'` branch — SMS ဖွင့်ထားမှ အလုပ်လုပ်သည် (မဖွင့်ရသေးလျှင် email ကို အလိုအလျောက် ကျဆင်းသည် — ဘာမှ မပျက်) |
| OTP method API | `POST /api/auth/totp/method` တွင် `'sms'` လက်ခံ — SMS မဖွင့်ရသေးလျှင် 400 ပြန်သည် (အကောင့် မပျက်စေ) |
| Settings | `otp_sms_enabled` key + Admin → ဆက်တင် → OTP အပိုင်းတွင် toggle |
| Register | ဖုန်းနံပါတ်ကို **normalized (09...)** အဖြစ် သိမ်း + client မှာ မြန်မာ ဖုန်း format စစ်ဆေးချက် (09xxxxxxxxx / +959...) |
| Login lookup | ဖုန်းနံပါတ်ဖြင့် ဝင်ခြင်း — `09...` / `+959...` / `09-775 541 222` အားလုံး တစ်ဖြစ်လေစ် (ပြီးခဲ့တဲ့ unified login မှာ ပါပြီးသား) |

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

### အဆင့် ၃ — User များ otp_method = 'sms' ပြောင်း
Account Settings (ကိုယ်ရေး 2FA အပိုင်း) မှ ဝန်ထမ်း/အကျိုးဆောင်ကိုယ်တိုင် ပြောင်းနိုင်သည် —
client picker တွင် "SMS" option ထပ်ထည့်ရန် လိုအပ်နိုင်သည် (server API က ပြီးသား)။

### အဆင့် ၄ — ဖုန်းနံပါတ်ဖြင့် အကောင့်ဖွင့်ခြင်း (phone registration)
- **ဖုန်း dedupe** — `SELECT phone, COUNT(*) FROM users WHERE phone <> '' GROUP BY phone HAVING COUNT(*) > 1` ဖြင့် ထပ်နေမှု ရှာ/ဖြေရှင်း
- **Unique index** — `CREATE UNIQUE INDEX idx_users_phone_unique ON users(phone) WHERE phone <> ''`
- **Register endpoint** — email optional ဖြစ်အောင် ပြင် (username ကို ဖုန်းနံပါတ်မှ ဖန်တီး၊ dup check တွင် phone ပါ)
- **OTP verify** — register OTP ကို email အစား SMS ဖြင့် ပို့ + `phone_verified_at` အမှတ်
- **Client wizard** — email field ကို optional ပြောင်း / ဖုန်း အဓိက ပြောင်း

### အဆင့် ၅ — စမ်းသပ်
- Login (ဖုန်းနံပါတ်) → OTP SMS ရောက် → verify → ဝင်
- `totp/method` 'sms' → guard အလုပ်လုပ်မှု
- Register → phone normalize → duplicate စစ်မှု
