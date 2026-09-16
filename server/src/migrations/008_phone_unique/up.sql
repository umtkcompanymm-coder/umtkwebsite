-- 008 — ဖုန်းနံပါတ်ဖြင့် အကောင့်ဖွင့်ခြင်း (phone registration) — PHONE-OTP-PLAN.md အဆင့် ၄
-- ဖုန်း dedupe (အသစ်ဆုံး account က ရသည်) + partial UNIQUE index
--
-- ⚠️ SMS OTP အလုပ်လုပ်နေပြီးသား အခြေအနေမှ — ဖုန်းတစ်ခုတည်းကို user တစ်ဦးထက် ပို သုံးထားနိုင်သည်
-- (ဥပမာ — test account များ)။ ထို့ကြောင့် ဤ migration သည် —
--   1) ဖုန်းနံပါတ်များကို normalized ပုံစံ (09...) သို့ ညှိသည် (09-xxx · +959... → 09...)
--   2) ဖုန်း ထပ်နေသော အကောင့်များထဲမှ အသစ်ဆုံး (created_at အကြီးဆုံး) account သာ ဖုန်းကို ထားရှိပြီး
--      ကျန်သူများ၏ ဖုန်းကို ဖျက် (phone = '') — အကောင့်များ မဖျက်ပါ (data-safe)
--   3) partial UNIQUE index ထည့်သည် (phone <> '' အသုံးပြုသူများ အကြား ထပ်နေခွင့် မရှိ)

-- 1) normalize — 959... prefix (0 မပါ) → 0 prefix · အလွန်အကျွံ whitespace ဖယ်
UPDATE users
SET phone = CASE
  WHEN phone LIKE '959%' AND length(phone) > 9 THEN '0' || substr(phone, 4)
  ELSE phone
END
WHERE phone IS NOT NULL
  AND phone <> ''
  AND phone NOT LIKE '09%'
  AND phone ~ '^[0-9]+$';

-- 2) dedupe — ဖုန်းတစ်ခုချင်းစီအတွက် အသစ်ဆုံး account က ဖုန်းရသည် (ကျန်သူ့ ဖုန်း ဖျက် — account မဖျက်)
UPDATE users u
SET phone = ''
WHERE u.phone IS NOT NULL
  AND u.phone <> ''
  AND EXISTS (
    SELECT 1
    FROM users newer
    WHERE newer.phone = u.phone
      AND (newer.created_at > u.created_at
           OR (newer.created_at = u.created_at AND newer.id > u.id))
  );

-- 3) unique — ဖုန်းရှိသူများအကြား ထပ်နေခွင့်မရှိ (partial — '' / NULL များ လွတ်လပ်)
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique ON users(phone) WHERE phone <> '';
