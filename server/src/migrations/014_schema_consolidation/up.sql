-- ============================================================
--  014 — Schema consolidation (M-4 fix)
--  legacy server/migrations/005-007 ဖိုင်များ (runner မှ မလည်ပတ် — dead) တွင်သာ
--  ရှိခဲ့သော schema parts များကို တရားဝင် migration chain ထဲ ရွှေ့ထည့်ခြင်း ·
--  ထို့ပြင် schema.sql တွင်သာ ရှိခဲ့သော 🔐 security-critical parts ပါ ထည့်သည် —
--    · telegram_link_token(+expires) — C-2 fix (Telegram webhook one-time link token)
--    · idx_users_email_unique — email duplicate hard-guarantee (register 409)
--    · idx_users_phone — phone login lookup index
--    · idx_properties_featured — featured listing query index
--    · device_tokens — Remember-Device (30-day OTP skip) ဇယား
--  အားလုံး idempotent (IF NOT EXISTS) — ရှိပြီး DB တွင် ပြန် run လုပ်၍ ဘာမှ မဖျက်
--  (schema.sql ကို canonical အဖြစ် သတ်မှတ် — test/schema-sync.test.js က drift ကို စောင့်ကြည့်သည်)
-- ============================================================

-- 🔐 C-2 — Telegram OTP link one-time token
ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_link_token TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_link_token_expires TIMESTAMPTZ;

-- phone OTP groundwork — ဖုန်း အတည်ပြုမှု flag + login lookup index
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone <> '';

-- 📛 email duplicate ကာကွယ် — partial unique (လွတ်နေသော email များကို ချန်သည်)
-- (register/admin create က 409 ပြန်သည် — ဤ index က hard guarantee)
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (LOWER(email)) WHERE email <> '';

-- ⭐ featured listings — public home featured query index
-- ⚠️ production edge — 003 ကိu schema_migrations တွင် 'applied' အမှတ်အသား ထင်ရှိသော်လည်း
--    column လက်တွေ့ မရောက်နိုင်သော DB (stamped conversion) အတွက် — index မတည်ဆောက်မီ
--    column ကို ယခု migration ထဲမှာပင် အာမခံ (idempotent — ရှိပြီးလျှင် no-op)
ALTER TABLE properties ADD COLUMN IF NOT EXISTS featured_until TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_properties_featured ON properties (featured_until DESC) WHERE featured_until IS NOT NULL;

-- 005 (legacy) — Remember Device (OTP/2FA ခဏခဏ မမေးရအောင်) — verify-otp အောင်မြင်လျှင်
-- ထုတ်ပေးသော 30 ရက် ကိရိယာ token များ (hashed)
CREATE TABLE IF NOT EXISTS device_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  user_agent VARCHAR(300) DEFAULT '',
  ip VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_device_tokens_expiry ON device_tokens(expires_at);

-- agent verified badge (admin မှ ပေးသော ✅ အမှတ်အသား)
ALTER TABLE users ADD COLUMN IF NOT EXISTS agent_verified BOOLEAN NOT NULL DEFAULT false;

-- 006 (legacy) — Company/Agent Logo (Portal Profile Settings — personal avatar နှင့် သီးသန့်)
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo_data TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo_mime TEXT DEFAULT '';

-- 007 (legacy) — ဖုန်းနံပါတ် OTP groundwork (phone_verified_at အထက်တွင် ပါပြီး —
--  phone unique index သည် 008_phone_unique တွင် ရှိပြီး)
