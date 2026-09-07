-- 007 — ဖုန်းနံပါတ် OTP / ဖုန်းနံပါတ်ဖြင့် အကောင့်ဖွင့်ခြင်း အတွက် ကြိုတင်ပြင်ဆင်ချက် (groundwork)
-- အသေးစိတ် ဖွင့်ရန် အဆင့် — docs/PHONE-OTP-PLAN.md ကြည့်ပါ

-- ဖုန်းနံပါတ် အတည်ပြုပြီးကြောင်း အမှတ်အသား (SMS OTP ဖွင့်သောအခါ အသုံးပြုမည်)
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;

-- login (phone = $2 lookup) ဖြစ်စေရန် index — users.phone သည် 09... (normalized) ပုံစံဖြင့် သိမ်းမည်
CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone <> '';

-- မှတ်ချက် — ဖုန်း unique index ကို ဒီတိုင်း မထည့်ရသေးပါ (existing ဒေတာမှာ ထပ်နေမှု ရှိနိုင်လို့)။
-- ဖုန်းဖြင့် အကောင့်ဖွင့်ခြင်း ဖွင့်မည့်အခါ — dedupe ပြီးမှ UNIQUE index ထည့်ရန် (PHONE-OTP-PLAN.md အဆင့် ၄)
