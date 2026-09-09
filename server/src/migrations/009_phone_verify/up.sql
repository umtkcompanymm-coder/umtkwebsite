-- 009 — ဖုန်းနံပါတ် အတည်ပြုမှု (phone verification) ပြီးမြောက်ကြောင်း ခြေရာခံရန်
-- PHONE-OTP-PLAN.md အဆင့် ၄ — register/login OTP ကို ဖုန်းနံပါတ် (SMS) ဖြင့် အတည်ပြုသောအခါ
-- phone_verified_at အမှတ်အသား လုပ်ရန် — OTP ကို မည်သည့် channel (sms/email/telegram/authenticator)
-- ဖြင့် ပို့ခဲ့လဲ သိရန် otp_last_channel ထားသည် ('' = မသိ)

ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_last_channel TEXT DEFAULT '';
