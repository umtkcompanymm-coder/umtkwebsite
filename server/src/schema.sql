-- ============================================================
--  Real Estate Management System - PostgreSQL Schema
-- ============================================================

-- App settings / company branding
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

-- User groups (ခွင့်ပြုချက် အဖွဲ့များ)
CREATE TABLE IF NOT EXISTS user_groups (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  description TEXT DEFAULT '',
  permissions TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Users
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('superadmin','admin','manager','staff','viewer','agent','customer')), -- superadmin | admin | manager | staff | viewer | agent | customer (L-1 + 035)
  group_id INTEGER REFERENCES user_groups(id) ON DELETE SET NULL,
  permissions TEXT[] DEFAULT '{}',          -- per-user ခွင့်ပြုချက် (group နှင့် ပေါင်းစပ်အသုံးပြုသည်)
  active BOOLEAN NOT NULL DEFAULT true,
  avatar TEXT DEFAULT '',
  must_change_password BOOLEAN NOT NULL DEFAULT false,  -- default အားနည်းသော password ဖြင့် ပထမဆုံး ဝင်လျှင် ပြောင်းခိုင်းရန်
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- idempotent for databases created before these columns existed
ALTER TABLE users ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES user_groups(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS permissions TEXT[] DEFAULT '{}';
-- phone OTP / phone registration groundwork — ဖုန်း အတည်ပြုမှု flag + login lookup index (docs/PHONE-OTP-PLAN.md)
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;
-- OTP ပို့ခဲ့သော နောက်ဆုံး channel ('sms' | 'email' | 'telegram' | '') — verify-otp မှ phone_verified_at အမှတ်ရန်
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_last_channel TEXT DEFAULT '';
-- ဖုန်းဖြင့် အကောင့်ဖွင့်ခြင်း — ဖုန်းနံပါတ် ထပ်နေခွင့်မရှိ (register မှ dup check ဖြင့် အရင်ကာဆီးပြီးသား)
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique ON users(phone) WHERE phone <> '';
-- password reset + login OTP (email) — feature: password reset email & 2FA
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_expires TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_code TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_code_expires TIMESTAMPTZ;
-- 🔐 OTP code တစ်ခုအတွက် မှားယွင်း ကြိုးစားမှု အရေအတွက် (၃ ကြိမ်ပြည့်လျှင် ကုဒ် ပျက် — per-code limit)
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_attempts INTEGER NOT NULL DEFAULT 0;
-- Authenticator App (TOTP) 2FA — per-user
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_backup_codes TEXT[] DEFAULT '{}';  -- hashed backup codes (sha256)
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_method TEXT NOT NULL DEFAULT 'email';  -- 'email' | 'authenticator' | 'telegram'
ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT DEFAULT '';  -- Telegram Bot OTP အတွက် chat ID
-- 🔐 C-2 fix — Telegram OTP link အတွက် one-time token (webhook တွင် verify ပြီးမှသာ chat ID ချိတ်သည်)
ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_link_token TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_link_token_expires TIMESTAMPTZ;
-- profile picture (Account Settings)
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT DEFAULT '';
-- agent portal (003) — ပြင်ပ အကျိုးဆောင်/ကုမ္ပဏီ ကိုယ်တိုင် စာရင်းဖွင့်
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_name TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS agent_verified BOOLEAN NOT NULL DEFAULT false;  -- verified badge (admin မှ ပေး)
ALTER TABLE users ADD COLUMN IF NOT EXISTS listing_limit INTEGER NOT NULL DEFAULT 999999;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'free';  -- 'free' | 'paid' (compat — plan_id မရှိလျှင် fallback)
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_until TIMESTAMPTZ;          -- paid သက်တမ်း (NULL = အကန့်အသတ်မဲ့)

-- ============================================================
-- 011 — Admin-defined Plans (coding မလိုဘဲ Plan ဖန်တီး/သတ်မှတ်နိုင်ရန်)
-- plans — feature entitlements စာရင်း (Admin မှ စီမံနိုင်သည်)
--   features JSONB: { "direct_contact": bool, "listing_limit": 3|null, "featured_limit": 0|null }
--   (null = အကန့်အသတ်မဲ့)
-- ============================================================
CREATE TABLE IF NOT EXISTS plans (
  id SERIAL PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,          -- slug — 'free' | 'paid' (reserved) | custom (ဥပမာ 'pro')
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_monthly NUMERIC NOT NULL DEFAULT 0,
  features JSONB NOT NULL DEFAULT '{}',
  is_default BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO plans (key, label, description, price_monthly, features, is_default, sort_order) VALUES
  ('free', 'Free', 'အခြေခံ — ဖောက်သည်က Company မှတဆင့်သာ ဆက်သွယ်နိုင် · စာရင်း အကန့်အသတ်မဲ့ (Admin က Plan မှ ကန့်သတ်နိုင်သည်)', 0,
   '{"direct_contact": false, "listing_limit": null, "featured_limit": 0}', true, 0),
  ('paid', '⭐ Paid', 'အဆင့်မြင့် — ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင် · စာရင်း အကန့်အသတ်မဲ့ · Featured ရ', 0,
   '{"direct_contact": true, "listing_limit": null, "featured_limit": null}', false, 1)
ON CONFLICT (key) DO NOTHING;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL;
UPDATE users SET plan_id = (SELECT id FROM plans WHERE key = 'paid') WHERE plan_id IS NULL AND plan_tier = 'paid';
UPDATE users SET plan_id = (SELECT id FROM plans WHERE key = 'free') WHERE plan_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_plan_id ON users(plan_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_mime TEXT DEFAULT '';

-- ============================================================
-- 💳 Per-account plan override — Admin မှ အကောင့်တစ်ခုချင်းစီအတွက်
--    စိတ်ကြိုက်စီမံနိုင်ရန် (Plan ကိုယ်တိုင်က အများပြည့်သည်ကို အဖြည်မဖုံးဘဲ)
--   featured_limit     — ⭐ ထိပ်တန်းစာရင်း အများဆုံး (999999 = Plan အတိုင်း auto)
--   direct_contact     — ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်ခွင့် (NULL = Plan အတိုင်း)
--   plan_price_monthly — ထိုအကောင့်အတွက် သီးသန့် လစဉ်ကြေး (NULL = Plan ဈေး)
--   (listing_limit ကို 003 တွင် ပြီးသား — ဤသည်နှင့် တူညီသော သီးသန့်သတ်မှတ်)
-- ============================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS featured_limit INTEGER NOT NULL DEFAULT 999999;
ALTER TABLE users ADD COLUMN IF NOT EXISTS direct_contact BOOLEAN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_price_monthly NUMERIC(12,2);

-- 📛 email duplicate ကာကွယ် — partial unique (လွတ်နေသော email များကို ချန်သည်)
-- (register/admin create က 409 ပြန်သည် — ဤ index က hard guarantee)
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (LOWER(email)) WHERE email <> '';

-- ============================================================
-- 012 — Plan ကုန်ခါနီး အကြောင်းကြားချက် (email reminder) — ပို့ပြီးသား မှတ်တမ်း
-- (user_id, days) တွဲ တစ်ခါပို့ပြီးလျှင် နောက်တစ်ခါ မပို့စေရန်
-- ============================================================
CREATE TABLE IF NOT EXISTS plan_expiry_notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  days INTEGER NOT NULL,            -- ကုန်ဆုံးမည့် ရက် (30 / 7 / 1)
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, days)
);

-- Activity log (user actions)
CREATE TABLE IF NOT EXISTS activity_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT DEFAULT '',
  entity_id INTEGER,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user ON activity_logs (user_id);

-- Security alerts sent (cooldown to avoid spam)
CREATE TABLE IF NOT EXISTS security_alerts_sent (
  id SERIAL PRIMARY KEY,
  ip TEXT NOT NULL,
  action TEXT NOT NULL,
  count_at_alert INTEGER NOT NULL DEFAULT 0,
  last_alerted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  details JSONB,
  UNIQUE (ip, action)
);
CREATE INDEX IF NOT EXISTS idx_security_alerts_sent_action ON security_alerts_sent (action);

-- 🚫 IP Ban — ဆူပါ အက်ဒမင် (role='superadmin') က Admin Panel မှ ပိတ်သည့် IP/CIDR (migration 035)
-- expires_at NULL = အမြဲ · သက်တမ်းကုန်လျှင် middleware က အလိုအလျောက် လျစ်လျူရှုသည်
CREATE TABLE IF NOT EXISTS ip_bans (
  id SERIAL PRIMARY KEY,
  ip TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ip_bans_expires ON ip_bans (expires_at);

-- Properties (real estate listings)
CREATE TABLE IF NOT EXISTS properties (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'land' CHECK (type IN ('house','condo','land','farm','shop','office','other')),         -- house | condo | land | farm | shop | office | other (L-1)
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','sold','rented','withdrawn')),  -- available | sold | rented | withdrawn (L-1)
  purpose TEXT NOT NULL DEFAULT 'sale' CHECK (purpose IN ('sale','rent','both')),      -- sale | rent | both (L-1)
  price NUMERIC(15,2),
  rent_price NUMERIC(15,2),
  currency TEXT NOT NULL DEFAULT 'MMK',
  -- Area: manual input + value computed from drawn polygon
  area_value NUMERIC(14,4),
  area_unit TEXT DEFAULT 'acres',            -- acres | sqft | sqm | perches
  area_computed NUMERIC(14,4),
  area_computed_unit TEXT DEFAULT 'acres',
  description TEXT,
  address TEXT,
  township TEXT DEFAULT '',
  region TEXT DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  google_map_url TEXT DEFAULT '',
  polygon JSONB,                             -- GeoJSON polygon drawn by user
  polygon_area_acres NUMERIC(14,6),
  polygon_area_sqft NUMERIC(14,4),
  polygon_area_sqm NUMERIC(14,4),
  bedrooms INTEGER,
  bathrooms INTEGER,
  floors INTEGER,
  facing TEXT DEFAULT '',
  owner_name TEXT DEFAULT '',
  owner_phone TEXT DEFAULT '',
  agent_name TEXT DEFAULT '',               -- အကျိုးဆောင် အမည်
  agent_phone TEXT DEFAULT '',              -- အကျိုးဆောင်း ဖုန်း
  agent_phone2 TEXT DEFAULT '',             -- အကျိုးဆောင် ဖုန်း ၂ (ကြော်ငြာ post တွင် နံပါတ် ၂ ခု ပါလေ့ရှိသည်)
  -- Myanmar land-record details
  building_name TEXT DEFAULT '',          -- အဆောက်အဦး/ အိမ်/ ကွင်းအမည်
  ward_village TEXT DEFAULT '',          -- ရပ်ကွက်/ ကျေးရွာ
  street TEXT DEFAULT '',                -- လမ်း (Online ကြော်ငြာများ နှိုင်းယှဉ်ရန်)
  lot_no TEXT DEFAULT '',                -- အိမ်/ ကွင်း/ အကွက်အမှတ်
  parcel_no TEXT DEFAULT '',             -- ဦးပိုင်/ မြေကွက်အမှတ်
  land_type TEXT DEFAULT '',             -- မြေအမျိုးအစား
  doc_type TEXT DEFAULT '',              -- စာရွက်စာတမ်းအမျိုးအစား
  owner_status TEXT DEFAULT '',          -- alive | deceased
  dim_length NUMERIC(14,4),              -- အလျား (ပေ)
  dim_width NUMERIC(14,4),               -- အနံ (ပေ)
  frontage_ft NUMERIC(14,4),             -- မျက်နှာစာ ပေအကျယ်
  price_per_sqft NUMERIC(15,2),          -- 1 စတုရန်းပေ ဈေးနှုန်း
  tags TEXT[] DEFAULT '{}',
  features JSONB,
  project_status TEXT DEFAULT '',               -- '' | pre_sale | under_construction | completed (New Projects — condo/development)
  payment_plan TEXT DEFAULT '',                 -- installment/payment plan အကြောင်းအရာ (free text — '30% down · 24 months' စသည်)
  entry_date DATE,                        -- Data သွင်းသည့်နေ့ (Last Update အတွက် အခြေခံ)
  fb_url TEXT DEFAULT '',                  -- Social Media ကြော်ငြာလင့် (ဤအိမ်ခြံမြေ သီးသန့်)
  tiktok_url TEXT DEFAULT '',
  youtube_url TEXT DEFAULT '',
  instagram_url TEXT DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  -- agent portal (003) — ပိုင်ရှင် agent + featured ကြော်ငြာ
  owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  featured_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_properties_owner_user ON properties (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_properties_featured ON properties (featured_until DESC) WHERE featured_until IS NOT NULL;
-- idempotent for databases created before this column existed
ALTER TABLE properties ADD COLUMN IF NOT EXISTS updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS building_name TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS ward_village TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS street TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS lot_no TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS parcel_no TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS land_type TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS doc_type TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS owner_status TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS agent_name TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS agent_phone TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS agent_phone2 TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS dim_length NUMERIC(14,4);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS dim_width NUMERIC(14,4);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS frontage_ft NUMERIC(14,4);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS price_per_sqft NUMERIC(15,2);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS entry_date DATE;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS fb_url TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS tiktok_url TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS youtube_url TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS instagram_url TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS linkedin_url TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS x_url TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_properties_updated_at ON properties (updated_at DESC);
-- ⚡ 2026-11-11 — public listing (is_active + status + created_at DESC)
-- index ကို ORDER BY expression မ ပါသော စာရင်းများ (ဥပမာ အသစ်ဆုံး အစဉ်) အတွက် သုံးသည်
-- ⚡ 2026-11-11 — ထပ်နေသော index များ ဖျက်ပြီ (ဖုံးထားသည့် unique/pkey index ရှိပြီးသား:
--   idx_plan_expiry_user ⊂ (user_id, days) · idx_security_alerts_sent_ip ⊂ (ip, action)
--   idx_customer_favorites_user ⊂ (user_id, property_id) · idx_locations_region ⊂ (region, township, ward)
--   idx_sales_stats_period ⊂ (year, month, region, township) · idx_users_phone ⊂ idx_users_phone_unique
--   ↩️ 2026-11-27 — migration parity အတွက် ထို ၆ ခုကို ဖိုင် အောက်ဆုံးတွင် ပြန်ထည့်ပြန်သည်
CREATE INDEX IF NOT EXISTS idx_properties_list ON properties (is_active, status, created_at DESC) WHERE is_active;
-- 🧹 045 — idx_properties_facets (is_active,status,township,region,ward_village) ကို ဖျက်ပြီးဖြစ်သည်
-- (count/facet များက UNION+DISTINCT · ၃၀ စက္ကန့်/၅ မိနစ် cache — EXPLAIN 2026-12-10 · 50k-row run
--  တွင် planner က facet များကို Seq Scan ရွေးခဲ့သည်)
CREATE INDEX IF NOT EXISTS idx_properties_type ON properties (type);
-- 🧹 045 — idx_properties_status (status alone) နှင့် idx_properties_township (township alone) ကို ဖျက်ပြီးဖြစ်သည်
-- (status သည် idx_properties_list ၏ ၂ ခုမြောက် ကော်လံ · township filter များက ILIKE '%x%' ဖြစ်၍ btree မ သုံးနိုင်)
CREATE INDEX IF NOT EXISTS idx_properties_purpose ON properties (purpose);
-- ⚡ 044 — report/agents က `SELECT COUNT(*) FROM properties WHERE is_active AND agent_name = …`
-- agent တစ်ယောက်စီအတွက် ဖတ်သည် — agent_name တွင် index မ ရှိဘဲ seq scan ဖြစ်ခဲ့သည်
-- (partial: query အားလုံးက `is_active = true` ဖြင့် စသည်)
CREATE INDEX IF NOT EXISTS idx_properties_agent_name ON properties (agent_name) WHERE is_active;

-- Property media (photos / videos / documents)
CREATE TABLE IF NOT EXISTS property_media (
  id SERIAL PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'photo',        -- photo | video | document
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  mime TEXT DEFAULT '',
  size BIGINT DEFAULT 0,
  caption TEXT DEFAULT '',
  is_cover BOOLEAN NOT NULL DEFAULT false,  -- စာရင်း/ကတ်များတွင် ပြရမည့် မူလပုံ
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- idempotent for databases created before this column existed
ALTER TABLE property_media ADD COLUMN IF NOT EXISTS is_cover BOOLEAN NOT NULL DEFAULT false;
-- မူလပုံ ပြသပုံ ချိန်ညှိချက် — object-position (CSS "x% y%") — Portrait/Landscape နှစ်မျိုးလုံး
-- Cover လှအောင် မြင်ချင်သည့် နေရာ (focal point) ကို Admin မှ ရွေးထားနိုင်သည်
ALTER TABLE property_media ADD COLUMN IF NOT EXISTS cover_pos TEXT NOT NULL DEFAULT '50% 50%';
CREATE INDEX IF NOT EXISTS idx_property_media_prop ON property_media (property_id);
CREATE INDEX IF NOT EXISTS idx_property_media_cover ON property_media (property_id, is_cover) WHERE is_cover;

-- Property ပုံများကို DB ထဲတွင်လည်း base64 သိုလှောင်ခြင်း (avatar_data pattern အတိုင်း) —
-- /uploads/photo/:file route က disk မှ မရလျှင် property_media.data (base64) မှ ပြန်ကျွေးသည်။
-- data = base64 ပုံ · mime က ရှိပြီးသား mime column ကိုသုံး · photo (> MAX_DB_*) မဟုတ်လျှင် '' (disk ဖြင့်သာ)
ALTER TABLE property_media ADD COLUMN IF NOT EXISTS data TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_property_media_filename ON property_media (filename);

-- Property change history (every field change is recorded)
CREATE TABLE IF NOT EXISTS property_history (
  id SERIAL PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  field TEXT DEFAULT '',
  old_value JSONB,
  new_value JSONB,
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT DEFAULT '',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_property_history_prop ON property_history (property_id, changed_at DESC);

-- Customer favorites — public website ဝယ်သူ/ငှားသူ (role='customer') အကောင့်၏ စိတ်ကြိုက် အိမ်ခြံမြေစာရင်း
-- (localStorage မဟုတ်ဘဲ server တွင် သိမ်း — device အားလုံးတွင် အတူတူ ပေါ်ရန် · Track C1)
CREATE TABLE IF NOT EXISTS customer_favorites (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, property_id)
);

-- Customer saved searches — filter state (URL query string) ကို သိမ်း · /account တွင် ပြန်ဖွင့်နိုင် (Track C1)
CREATE TABLE IF NOT EXISTS customer_saved_searches (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'My search',
  query TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_saved_searches_user ON customer_saved_searches (user_id);

-- Customer in-app notifications — saved search matching · announcements · system messages
-- (🔔 NotificationsBell — customer user များအတွက် — saved search နှင့် ကိုက်ညီသော စာရင်းအသစ်)
CREATE TABLE IF NOT EXISTS customer_notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'system',             -- new_listing_match | announcement | system
  payload JSONB NOT NULL DEFAULT '{}',             -- { property_id, title, search_id, search_name, ... }
  read_at TIMESTAMPTZ,                             -- null = မဖတ်ရသေး
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_notifications_user ON customer_notifications (user_id, created_at DESC);

-- 📣 Customer broadcasts — Admin မှ ဝယ်သူ/ငှားသူ များထံ ကြေညာချက် ပို့ခြင်း (announcement)
-- ပို့သည့် အချက်အလက် (audience · လူဦးရေ) ကို ဤနေရာတွင် မှတ်၍ — လက်ခံသူ တစ်ဦးချင်း၏
-- ခေါင်းလောင်းထဲ customer_notifications (type = 'announcement', payload.broadcast_id) သို့ ဖြန့်သည်
CREATE TABLE IF NOT EXISTS customer_broadcasts (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',                  -- '' = လင့် မရှိ · '/' ဖြင့် စတင် = အတွင်းလမ်းကြောင်း · http(s) = ပြင်ပ
  audience TEXT NOT NULL DEFAULT 'all',           -- all | saved_search | ids
  audience_label TEXT NOT NULL DEFAULT '',        -- လူဖတ်ရန် ရှင်းလင်းချက် (ဥပမာ 'ရွေးထားသူ ၅ ဦး')
  recipients_count INTEGER NOT NULL DEFAULT 0,    -- ပို့ခဲ့သည့် အရေအတွက် (snapshot)
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_broadcasts_created ON customer_broadcasts (created_at DESC);

-- Clients (CRM)
CREATE TABLE IF NOT EXISTS clients (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'buyer',        -- buyer | seller | renter | landlord | both
  status TEXT NOT NULL DEFAULT 'new',        -- new | interested | negotiating | won | lost (CRM pipeline)
  budget_min NUMERIC DEFAULT NULL,
  budget_max NUMERIC DEFAULT NULL,
  preferred_townships TEXT[] DEFAULT '{}',
  preferred_types TEXT[] DEFAULT '{}',
  lead_source TEXT DEFAULT '',              -- website | facebook | referral | walk-in | other
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  address TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  tags TEXT[] DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- idempotent for databases created before these CRM columns existed
ALTER TABLE clients ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS budget_min NUMERIC(15,2);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS budget_max NUMERIC(15,2);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS preferred_townships TEXT[] DEFAULT '{}';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS preferred_types TEXT[] DEFAULT '{}';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS lead_source TEXT DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;

-- CRM — Client ဆက်သွယ်မှုမှတ်တမ်း (ဖုန်းခေါ် / WhatsApp / email / မှတ်စု)
CREATE TABLE IF NOT EXISTS client_notes (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'note',        -- note | call | whatsapp | email
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_notes_client ON client_notes (client_id, created_at DESC);

-- CRM — Client တွဲဖိုင်များ (ID card, စာချုပ်, ဓာတ်ပုံ)
CREATE TABLE IF NOT EXISTS client_media (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'photo',       -- photo | video | document
  filename TEXT NOT NULL,
  original_name TEXT DEFAULT '',
  mime TEXT DEFAULT '',
  size BIGINT DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_media_client ON client_media (client_id, id);

-- Follow-up tasks (CRM)
CREATE TABLE IF NOT EXISTS follow_ups (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT '',
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | done | overdue | cancelled
  notes TEXT DEFAULT '',
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- တာဝန်ယူမည့် User
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_followups_due ON follow_ups (due_date);
CREATE INDEX IF NOT EXISTS idx_followups_assigned ON follow_ups (assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_followups_status ON follow_ups (status);
-- ⚡ 044 — client report/page က `WHERE f.client_id = c.id AND f.status='pending'` ဖြင့်
-- client row တစ်ခုစီအတွက် ဖတ်သည် — အပေါ် index ၃ ခုက client_id ဖြင့် မ စသဖြင့်
-- seq scan ဖြစ်ခဲ့သည် ⇒ (client_id, status) ဖြင့် စသော index
CREATE INDEX IF NOT EXISTS idx_followups_client_status ON follow_ups (client_id, status);
-- ⚡ 2026-11-11 — `idx_clients_active (is_active)` ဖျက်ပြီ (boolean တစ်ကော်လံ · selectivity မ ရှိ ·
-- clients သည် row နည်းသေးသည် · filter များက clients_pkey/agent_name ဖြင့် ရသည်)
-- ↩️ 2026-11-27 — migration parity အတွက် ဖိုင် အောက်ဆုံးတွင် ပြန်ထည့ပြန်သည်
-- idempotent for databases created before this column existed
ALTER TABLE follow_ups ADD COLUMN IF NOT EXISTS assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;
-- Follow-up အလိုအလျောက် သတိပေးချက် — နောက်ဆုံး သတိပေးခဲ့သော အချိန် (တစ်နေ့ တစ်ကြိမ်သာ ပို့ရန်)
ALTER TABLE follow_ups ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ;

-- Transactions (sales / rentals) - a property can be transacted many times
CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'sale' CHECK (kind IN ('sale','rent')),         -- sale | rent (L-1)
  price NUMERIC(15,2),
  currency TEXT NOT NULL DEFAULT 'MMK',
  commission NUMERIC(15,2) DEFAULT 0,
  commission_pct NUMERIC(6,2) DEFAULT 0,
  deal_date DATE,
  status TEXT NOT NULL DEFAULT 'completed',  -- pending | completed | cancelled
  notes TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_transactions_property ON transactions (property_id);
CREATE INDEX IF NOT EXISTS idx_transactions_client ON transactions (client_id);
-- ရောင်း/ငှား မှတ်တမ်းကို အကျိုးဆောင် (Agent) နှင့် ချိတ်ရန် — agent detail စာမျက်နှာတွင် စုပြရန်
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS agent_name TEXT DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS agent_phone TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_transactions_agent_name ON transactions (agent_name);
CREATE INDEX IF NOT EXISTS idx_transactions_dealdate ON transactions (deal_date);
-- Report/Dashboard aggregates filter (status='completed' AND deal_date) — full-scan ရှောင်ရန်
CREATE INDEX IF NOT EXISTS idx_transactions_status_deal ON transactions (status, deal_date);
CREATE INDEX IF NOT EXISTS idx_transactions_kind ON transactions (kind);
-- Properties active-filter aggregates
-- 🧹 045 — idx_properties_active/status/facets/street/township/region ကို ဖျက်ပြီးဖြစ်သည်
-- (EXPLAIN 2026-12-10 — 50k-row run တွင် အမှန်တကယ် သုံးသော index များကိုသာ ထား)
CREATE INDEX IF NOT EXISTS idx_properties_ward ON properties (ward_village);
-- idx_properties_street ကို 045 တွင် ဖျက်ပြီး (ILIKE '%x%' filter — btree မ သုံးနိုင်)

-- Transaction media (contracts, photos, videos attached to a deal)
-- Client ကို အကျိုးဆောင် (Agent) နှင့် ချိတ်ရန် — agent detail စာမျက်နှာတွင် စုပြရန်
ALTER TABLE clients ADD COLUMN IF NOT EXISTS agent_name TEXT DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS agent_phone TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_clients_agent_name ON clients (agent_name);

CREATE TABLE IF NOT EXISTS transaction_media (
  id SERIAL PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'document',     -- photo | video | document
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  mime TEXT DEFAULT '',
  size BIGINT DEFAULT 0,
  caption TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_transaction_media_tx ON transaction_media (transaction_id);

-- Public website inquiries
CREATE TABLE IF NOT EXISTS inquiries (
  id SERIAL PRIMARY KEY,
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,  -- CRM ချိတ်ဆက် (website မှ မေးမြန်းလာသူ)
  name TEXT NOT NULL DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  message TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',        -- new | contacted | closed
  routed_to TEXT NOT NULL DEFAULT 'company', -- 'company' (UMTK မှတဆင့်) | 'agent' (portal agent inbox) — inquiry ဖန်တီးချိန်တွင် ပိုင်ရှင်၏ plan ပေါ်မူတည်၍ သတ်မှတ်
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- 027 — တာဝန်ယူဖြေရှင်းမည့် Staff/Admin (ဝန်ထမ်း ခွဲဝေခြင်း)
  assigned_at TIMESTAMPTZ,                   -- 027 — ခွဲဝေချိန် (🔔 အသိပေးချက် အစီအစဉ်ကွက် · unassign လျှင် ရှင်း)
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL, -- 028 — ခွဲဝေပေးလိုက်သူ (Admin/Manager)
  accepted_at TIMESTAMPTZ,                   -- 028 — တာဝန်ခံ ကိုယ်တိုင် “လက်ခံပြီး” အတည်ပြုချိန် (NULL = မလက်ခံရသေး)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inquiries_created ON inquiries (created_at DESC);
-- ⚡ 2026-11-11 — inquiry inbox / status filter + created_at အစဉ် (100k row bench: 27.8ms → 0.07ms)
CREATE INDEX IF NOT EXISTS idx_inquiries_status_created ON inquiries (status, created_at DESC);
-- 027 — တာဝန်ခံအလိုက် စစ်ထုတ်/စာရင်းယူရန် (assigned_to · NULL = မခွဲရသေး)
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_inquiries_assigned ON inquiries (assigned_to, status);
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
-- 028 — ခွဲပေးသူ + လက်ခံအတည်ပြုချက် (မလက်ခံရသေးသူများကို ရှာရန် index ပါ)
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_inquiries_accepted ON inquiries (assigned_to, accepted_at);
-- idempotent for databases created before this column existed
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL;
-- Track C1 — inquiry history: logged-in customer မှ ပို့သော မေးမြန်းချက်ကို user နှင့် ချိတ် (/account တွင် ပြန်ကြည့်နိုင်)
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_inquiries_user ON inquiries (user_id, created_at DESC);

-- 013 — Admin reply (Company မှ ဖောက်သည်ထံ ဖြေကြားချက် မှတ်တမ်း) — company-routed inquiry တွင် 'ဖြေကြားမည်' နှိပ်လျှင်
CREATE TABLE IF NOT EXISTS inquiry_replies (
  id SERIAL PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  replied_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  message TEXT NOT NULL DEFAULT '',
  via_email BOOLEAN NOT NULL DEFAULT false,
  via_sms BOOLEAN NOT NULL DEFAULT false,
  email_to TEXT DEFAULT '',
  phone_to TEXT DEFAULT '',
  email_ok BOOLEAN,
  sms_ok BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inquiry_replies_inquiry ON inquiry_replies (inquiry_id, created_at DESC);

-- Backups (metadata of created backups)
CREATE TABLE IF NOT EXISTS backups (
  id SERIAL PRIMARY KEY,
  filename TEXT NOT NULL,
  size BIGINT DEFAULT 0,
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Managed location lists (မြို့နယ်/ရပ်ကွက် — Administration မှ ကြိုထည့်ထားသော စာရင်း)
-- Row တစ်ခုတွင် region+township+ward — ward မရှိသော township သည် ward='' ဖြင့် ထားနိုင်သည်
CREATE TABLE IF NOT EXISTS locations (
  id SERIAL PRIMARY KEY,
  region TEXT NOT NULL DEFAULT '',
  township TEXT NOT NULL DEFAULT '',
  ward TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (region, township, ward)
);
CREATE INDEX IF NOT EXISTS idx_locations_township ON locations (township);

-- Website ကြော်ငြာ / သတင်းများ (banner slider + news section)
CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT DEFAULT '',
  link TEXT DEFAULT '',
  image TEXT DEFAULT '',
  video TEXT DEFAULT '',
  placement TEXT NOT NULL DEFAULT 'banner',  -- banner | news
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_announcements_active ON announcements (active, placement, sort_order);
-- idempotent for databases created before the video column existed
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS video TEXT DEFAULT '';
-- 024 — ကြော်ငြာ ပုံ၏ DB မိတ္တူ (base64) — uploads/ ဖိုင် ပျောက်လျှင်လည်း Banner ပုံ ဆက်ပေါ်နိုင်ရန်
-- (property_media.data နည်းတူ · server/src/index.js — serveDbPhoto · migration 024_announcement_image_data)
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS image_data TEXT DEFAULT '';
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS image_mime TEXT DEFAULT '';

-- အကျိုးဆောင်များ (Agent) — အိမ်ခြံမြေစာရင်းတွင် ရွေးရန် စီမံထားသော စာရင်း
CREATE TABLE IF NOT EXISTS agents (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Online ကြော်ငြာမှတ်တမ်းများ (Ads) — အိမ်ခြံမြေတစ်ခုတွင် ကြော်ငြာ အများအပြား ရှိနိုင်သည်
-- Row တစ်ခုစီ = ကြော်ငြာ တစ်ကြိမ်ချင်း (သို့) ကြော်ငြာတစ်ခုရဲ့ ဈေးနှုန်း အပ်ဒိတ် — ရက်စွဲအလိုက် ဈေးနှုန်းသမိုင်း ဖြစ်သည်
CREATE TABLE IF NOT EXISTS ads (
  id SERIAL PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  ad_id TEXT DEFAULT '',                 -- ကြော်ငြာ ID (ကြော်ငြာတင်သည့် ဆိုက်မှ)
  ad_website TEXT DEFAULT '',            -- ကြော်ငြာတင်သည့် website
  agent_name TEXT DEFAULT '',            -- ကြော်ငြာတင်သူ (အကျိုးဆောင်)
  agent_phone TEXT DEFAULT '',
  price NUMERIC(15,2),                   -- ကြော်ငြာဈေး
  currency TEXT NOT NULL DEFAULT 'MMK',
  ad_date DATE,                          -- ကြော်ငြာတင်သည့်ရက်
  status TEXT NOT NULL DEFAULT 'active', -- active | superseded | removed — ကြော်ငြာဟောင်း (superseded) ဖြစ်ပါက timeline တွင် အရောင်ဖျော့ပြမည်
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ads_property ON ads (property_id, ad_date DESC, id DESC);
-- ⚡ 044 — report/agents က `SELECT COUNT(*) FROM ads WHERE agent_name = …` — agent တစ်ယောက်စီအတွက်
-- ဖတ်သည် (idx_ads_property က property_id သာ ⇒ agent_name ဖြင့် seq scan ဖြစ်ခဲ့)
CREATE INDEX IF NOT EXISTS idx_ads_agent_name ON ads (agent_name);

-- ဒေသအလိုက် Line ဇယား (region-trend) အတွက် နှစ်ဟောင်း/လက်စွဲ စာရင်း
-- ရောင်း/ဝယ်/ငှား အကွက်အရေအတွက် — လ/နှစ် + ဒေသ (+ မြို့နယ် optional) + အရေအတွက် + ငွေပမာဏ (optional)
-- township='' ဆိုလျှင် ဒေသတစ်ခုလုံးအတွက် စာရင်း ဖြစ်သည်
CREATE TABLE IF NOT EXISTS sales_stats (
  id SERIAL PRIMARY KEY,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  region TEXT NOT NULL DEFAULT '',
  township TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  amount NUMERIC(15,2),
  currency TEXT NOT NULL DEFAULT 'MMK',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_stats_uniq ON sales_stats (year, month, region, township);
-- idempotent — ငွေကြေး ကော်လံ (အရင်က မရှိသော database များအတွက်)
ALTER TABLE sales_stats ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'MMK';

-- ---------- Avatar/ပရိုဖိုင်ပုံ များကို DB ထဲတွင် base64 သိုလှောင်ခြင်း ----------
-- ပုံဖိုင်ကို disk တွင် သိမ်းရုံသာမက DB ထဲတွင်လည်း base64 အဖြစ် သိမ်းသည်
-- (brand logo ၏ logo_data pattern အတိုင်း) — /uploads/photo/:file route က disk မှ မရလျှင် DB မှ ပြန်ကျွေးသည်။
-- avatar = ပုံ URL (/uploads/photo/xxx) · avatar_data = base64 · avatar_mime = image type
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_mime TEXT DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS avatar TEXT DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS avatar_data TEXT DEFAULT '';
ALTER TABLE clients ADD COLUMN IF NOT EXISTS avatar_mime TEXT DEFAULT '';
ALTER TABLE agents ADD COLUMN IF NOT EXISTS avatar TEXT DEFAULT '';
ALTER TABLE agents ADD COLUMN IF NOT EXISTS avatar_data TEXT DEFAULT '';
ALTER TABLE agents ADD COLUMN IF NOT EXISTS avatar_mime TEXT DEFAULT '';

-- အားနည်းသော မူလ password (admin123) ဖြင့် ကျန်နေသော အကောင့်များကို ပြောင်းခိုင်းရန်
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;

-- ---------- Website view tracking (unique visitor) ----------
-- ရေတွက်ခြင်း: bot ဖယ်ပြီး · IP တစ်ခု ၂၄ နာရီအတွင်း property တစ်ခုကို ၁ ကြိမ်သာ ရေတွက်သည်
-- (ip_hash = sha256(IP) — privacy အတွက် raw IP ကို မသိမ်း)
CREATE TABLE IF NOT EXISTS property_view_log (
  id BIGSERIAL PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  ip_hash TEXT NOT NULL,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- တူညီသော IP + property + နေ့ → တစ်ကြိမ်သာ (race-safe)
-- (timestamptz::date က index တွင် immutable မဟုတ်သောကြောင့် AT TIME ZONE 'UTC' သုံး)
CREATE UNIQUE INDEX IF NOT EXISTS uq_property_view_day
  ON property_view_log (property_id, ip_hash, ((viewed_at AT TIME ZONE 'UTC')::date));
-- အဟောင်းမှတ်တမ်း ရှင်းရန် (periodic cleanup)
CREATE INDEX IF NOT EXISTS idx_property_view_at ON property_view_log (viewed_at);

-- ---------- Knowledge articles (Website အသိပညာ page) ----------
CREATE TABLE IF NOT EXISTS knowledge (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  category TEXT NOT NULL DEFAULT '',          -- ကဏ္ဍ: buy | sell | rent | tax | legal | guide ('') = မရွေးရသေး
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_knowledge_active ON knowledge (active, sort_order, id DESC);
-- idempotent for databases created before the category column existed
ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_knowledge_category ON knowledge (category);
-- Pin (ထိပ်ဆုံးတင်ရန်) — manual sort_order နံပါတ်စနစ် အစား ★ နှိပ်ရုံဖြင့် ထိပ်ဆုံးပြ · အသစ်ဆုံးက ထိပ်ဆုံးမှ အလိုအလျောက်ပြ
ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_knowledge_pinned ON knowledge (pinned, created_at DESC);
-- Cover tile (မျက်နှာဖုံး) — admin မှ emoji + အရောင် ရွေးထားနိုင်သည် (မရွေးပါက ခေါင်းစဉ်မှ အလိုအလျောက်)
ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS cover_emoji TEXT NOT NULL DEFAULT '';
ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS cover_color TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS knowledge_files (
  id SERIAL PRIMARY KEY,
  knowledge_id INTEGER NOT NULL REFERENCES knowledge(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'document',
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  mime TEXT DEFAULT '',
  size BIGINT DEFAULT 0,
  caption TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_knowledge_files_knowledge ON knowledge_files (knowledge_id);

-- ---------- Knowledge view counting (unique visitor — property_view_log ပုံစံ) ----------
-- ရေတွက်ခြင်း: bot ဖယ်ပြီး · IP တစ်ခု ၂၄ နာရီအတွင်း article တစ်ခုကို ၁ ကြိမ်သာ ရေတွက်သည်
-- (ip_hash = sha256(IP) — privacy အတွက် raw IP ကို မသိမ်း)
ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS views INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_knowledge_views ON knowledge (views DESC);

CREATE TABLE IF NOT EXISTS knowledge_view_log (
  id BIGSERIAL PRIMARY KEY,
  knowledge_id INTEGER NOT NULL REFERENCES knowledge(id) ON DELETE CASCADE,
  ip_hash TEXT NOT NULL,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- တူညီသော IP + article + နေ့ → တစ်ကြိမ်သာ (race-safe)
CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_view_day
  ON knowledge_view_log (knowledge_id, ip_hash, ((viewed_at AT TIME ZONE 'UTC')::date));
-- အဟောင်းမှတ်တမ်း ရှင်းရန် (periodic cleanup)
CREATE INDEX IF NOT EXISTS idx_knowledge_view_at ON knowledge_view_log (viewed_at);

CREATE TABLE IF NOT EXISTS user_sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_jti TEXT UNIQUE NOT NULL,
  user_agent TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, created_at DESC);

-- Website 🚩 Listing reports (scam/spam သတင်းပို့ချက်များ — admin /app/property-reports) (003)
CREATE TABLE IF NOT EXISTS property_reports (
  id SERIAL PRIMARY KEY,
  property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  details TEXT DEFAULT '',
  reporter_name TEXT DEFAULT '',
  reporter_phone TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',   -- open | resolved
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_property_reports_status ON property_reports(status);
CREATE INDEX IF NOT EXISTS idx_property_reports_property ON property_reports(property_id);
-- admin list — status အလိုက် အသစ်ဆုံးအရင် (036_property_reports_repair)
CREATE INDEX IF NOT EXISTS idx_property_reports_created ON property_reports(created_at DESC);

-- Website ဝယ်လိုသူ စာရင်းများ (Wanted — admin /app/wanted) (003)
CREATE TABLE IF NOT EXISTS wanted_listings (
  id SERIAL PRIMARY KEY,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  property_type TEXT DEFAULT '',
  purpose TEXT NOT NULL DEFAULT 'sale',        -- sale | rent | both
  region TEXT DEFAULT '',
  township TEXT DEFAULT '',
  budget_min NUMERIC,
  budget_max NUMERIC,
  currency TEXT NOT NULL DEFAULT 'MMK',
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',          -- new | contacted | closed
  matched_property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wanted_created ON wanted_listings (created_at DESC);

-- Wanted ↔ အိမ်ခြံမြေ ချိတ်ဆက်မှု (စာရင်း တစ်ခုထက်ပို) (047) — matched_property_id ကော်လံကို primary အဖြစ် ဆက်ထား
CREATE TABLE IF NOT EXISTS wanted_property_matches (
  wanted_id INTEGER NOT NULL REFERENCES wanted_listings(id) ON DELETE CASCADE,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (wanted_id, property_id)
);
CREATE INDEX IF NOT EXISTS idx_wanted_matches_property ON wanted_property_matches (property_id);

-- Customer testimonials — ဖောက်သည် ချီးကျူးစာများ (Admin က ထည့်/အတည်ပြု → About page မှာ ပြသည်)
CREATE TABLE IF NOT EXISTS testimonials (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  role TEXT DEFAULT '',            -- ဖောက်သည်/ဝယ်ယူသူ/ငှားရမ်းသူ စသည်
  content TEXT NOT NULL DEFAULT '',
  rating INTEGER DEFAULT 5,        -- 1..5 (star) — Admin ထည့်နိုင်
  approved BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_testimonials_approved ON testimonials (approved, sort_order DESC, id DESC);
-- Agent Rating — ချီးကျူးစာကို အကျိုးဆောင် တစ်ဦးချင်းစီတွင် ချိတ်ရန်
ALTER TABLE testimonials ADD COLUMN IF NOT EXISTS agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL;

-- Help chapter edits — Admin က Help စာမျက်နှာမှ တည်းဖြတ်ထားသော အကြောင်းအရာ (JSONB overrides)
-- (default content က server/src/routes/help.js ထဲမှာ — ဒီဇယားထဲ ရှိလျှင် အဲ့ဒါကို ဦးစားပေး)
CREATE TABLE IF NOT EXISTS help_overrides (
  chapter_key TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Help section view analytics — Help အခန်းတစ်ခုချင်းစီကို ဘယ် user များ အများဆုံး ဖွင့်ကြောင်း
-- (POST /api/help/track · GET /api/help/stats — routes/help.js · migration 022_help_section_views)
CREATE TABLE IF NOT EXISTS help_section_views (
  id SERIAL PRIMARY KEY,
  section_key TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_help_views_section ON help_section_views (section_key, viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_help_views_user ON help_section_views (user_id, viewed_at DESC);

-- ---------- Property Alerts (စာရင်းအသစ် အကြောင်းကြားချက်) ----------
-- Website မှ "ဤအခြေအနေနှင့် ကိုက်ညီသော စာရင်းအသစ် ပေါ်ပါက အကြောင်းကြားပါ" စာရင်းသွင်းသူများ
-- filter တူသော အိမ်ခြံမြေ အသစ် ပေါ်တိုင်း email/Telegram ဖြင့် အကြောင်းကြားသည်
CREATE TABLE IF NOT EXISTS property_alerts (
  id SERIAL PRIMARY KEY,
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  telegram_chat_id TEXT DEFAULT '',
  township TEXT DEFAULT '',          -- ဗလာဆိုလျှင် အားလုံး
  region TEXT DEFAULT '',
  purpose TEXT DEFAULT '',           -- sale | rent | both | '' (အားလုံး)
  type TEXT DEFAULT '',              -- house | land | ... | '' (အားလုံး)
  max_price NUMERIC(15,2),           -- သိန်းဖြင့် (NULL = ကန့်သတ်မထား)
  token TEXT DEFAULT '',             -- unsubscribe/token စစ်ရန်
  active BOOLEAN NOT NULL DEFAULT true,
  last_notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_property_alerts_active ON property_alerts (active);

-- Alert ပို့မှု idempotency (migration 043) — (alert_id, property_id) တွဲ တစ်ခုကို
-- တစ်ကြိမ်သာ ပို့ရန် · `INSERT … ON CONFLICT DO NOTHING RETURNING` ဖြင့် ကြိုတင် ကိုင်သည်၊
-- ပို့ မ အောင်လျှင် row ကို ပြန် ဖျက်သဖြင့် ပို့အောင်မြင်သည့် တွဲများသာ ကျန်
-- ℹ️ idempotency ကို PK တစ်ခုတည်းက ကိုင်သည် (ပို့သည့် ရက်/index မ ထည့်)
CREATE TABLE IF NOT EXISTS property_alert_sends (
  alert_id INTEGER NOT NULL REFERENCES property_alerts(id) ON DELETE CASCADE,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (alert_id, property_id)
);

-- ---------- AI Chatbot FAQ (မကြာခဏ မေးလေ့ရှိသော မေးခွန်းများ) ----------
-- Admin က ထည့်ထားသော Q&A — website AI chat (searchSiteContent) က
-- မေးခွန်း စာလုံးများ ကိုက်ညီမှု ရှိလျှင် တိုက်ရိုက် အဖြေ ပေးသည်
CREATE TABLE IF NOT EXISTS chatbot_faqs (
  id SERIAL PRIMARY KEY,
  question TEXT NOT NULL,            -- ပြသမည့် မေးခွန်း (suggested chip / list)
  keywords TEXT NOT NULL DEFAULT '',  -- ကိုက်ညီမှု စစ်ရန် စာလုံးများ (space ခွဲ) — ဗလာဆိုလျှင် question မှ ယူ
  answer TEXT NOT NULL DEFAULT '',    -- အဖြေ
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chatbot_faqs_active ON chatbot_faqs (active, sort_order, id);

-- 📚 Chatbot learning logs — သုံးစွဲသူ မေးခွန်း မှတ်တမ်း (migration 017)
-- Human-in-the-loop learning — Admin dashboard "မဖြေနိုင်သော မေးခွန်းများ" panel အတွက်
-- Privacy — မေးခွန်း text + match result သာ သိမ်း (user identity / IP မသိမ်း)
CREATE TABLE IF NOT EXISTS chatbot_logs (
  id SERIAL PRIMARY KEY,
  question TEXT NOT NULL,                          -- သုံးစွဲသူ မေးခွန်း (normalized — trim · 500 char max)
  matched_faq_id INTEGER REFERENCES chatbot_faqs(id) ON DELETE SET NULL,  -- ကိုက်သော FAQ (null = မကိုက်)
  answered BOOLEAN NOT NULL DEFAULT false,         -- bot က အဖြေပေးနိုင်ခဲ့လား (FAQ/article/feature မှ)
  dismissed BOOLEAN NOT NULL DEFAULT false,        -- Admin က "မလိုအပ်တော့" အမှတ်အသား
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chatbot_logs_unanswered ON chatbot_logs (dismissed, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chatbot_logs_question ON chatbot_logs (question);

-- ============================================================
-- 005 — Remember Device (OTP/2FA ခဏခဏ မမေးရအောင်)
-- verify-otp အောင်မြင်လျှင် ထုတ်ပေးသော 30 ရက် ကိရိယာ token များ (hashed)
-- ============================================================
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

-- 006 — Company/Agent Logo (Portal Profile Settings — personal avatar နှင့် သီးသန့်)
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo_data TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo_mime TEXT DEFAULT '';

-- ============================================================
-- 021 — Content i18n (English / 中文 ဘာသာပြန်)
-- မူရင်း ကော်လံများ (title/description/…) = မြန်မာ မူရင်း (မထိ) · ဘာသာပြန်များ = i18n JSONB
--   { "en": { "title": "…" }, "zh": { "title": "…" } }
-- (server/src/lib/i18n.js — sanitize/localize · migration 021_content_i18n)
-- ============================================================
ALTER TABLE properties ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE testimonials ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE chatbot_faqs ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
-- 023 — Location name i18n (တိုင်း/မြို့နယ်/ရပ်ကွက် နာမည် ဘာသာပြန်)
-- မူရင်း region/township/ward ကော်လံများ မထိ — ဘာသာပြန် = i18n JSONB
-- (server/src/lib/i18n.js — TRANSLATABLE.locations · migration 023_locations_i18n)
ALTER TABLE locations ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ============================================================
-- 025 — QGIS မြေပုံ layer များ (Admin upload → App မြေပုံ)
-- (migration 025_plot_layers — အသေးစိတ် ရှင်းလင်းချက်ကို migration up.sql တွင်)
-- ============================================================
CREATE TABLE IF NOT EXISTS plot_layers (
  id            SERIAL PRIMARY KEY,
  set_id        TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL DEFAULT 'plot',
  label         TEXT NOT NULL DEFAULT '',
  label_field   TEXT,
  sample_label  TEXT NOT NULL DEFAULT '',
  min_zoom      INTEGER,
  max_zoom      INTEGER,
  visible       BOOLEAN NOT NULL DEFAULT TRUE,
  style         JSONB NOT NULL DEFAULT '{}'::jsonb,
  bbox          JSONB,
  feature_count INTEGER NOT NULL DEFAULT 0,
  content_hash  TEXT NOT NULL DEFAULT '',
  source        JSONB NOT NULL DEFAULT '{}'::jsonb,
  geojson       JSONB NOT NULL,
  -- label တွင် ပြမည့် ကော်လံ စာရင်း (migration 026 — အစီအစဉ်လိုက် · '{}'·NULL = label_field တစ်ခုတည်း)
  label_fields  JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_plot_layers_kind ON plot_layers(kind);

-- ============================================================
-- 029 — 💳 Lead unlock (Free agent အကောင့်များအတွက် credit ဖြင့် ဆက်သွယ်ရန်
--        အချက်အလက် ဖွင့်ခြင်း — Admin က credit ထည့်ပေး · agent က မေးမြန်းချက်
--        (lead) တစ်ခုချင်းစီကို credit ဖြင့် ဖွင့်သည်)
-- ============================================================
-- credit balance — agent အကောင့်တစ်ခုချင်းစီ (Admin မှ ထည့်/ချိန်ညှိ)
ALTER TABLE users ADD COLUMN IF NOT EXISTS credit_balance INTEGER NOT NULL DEFAULT 0;
-- unlock မှတ်တမ်း — inquiry တစ်ခုကို မည်သည့် agent က မည်သည့် credit ဖြင့် ဖွင့်ခဲ့သည်
-- (UNIQUE (inquiry_id, agent_id) — နှစ်ကြိမ် ကုန်ကျခြင်း မရှိစေရ; inquiry ဖျက်လျှင် CASCADE)
CREATE TABLE IF NOT EXISTS lead_unlocks (
  id SERIAL PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  agent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cost INTEGER NOT NULL DEFAULT 1,               -- ဖွင့်ချိန် ကုန်ကျသည့် credit (settings — lead_unlock_cost)
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_unlocks_pair ON lead_unlocks (inquiry_id, agent_id);
CREATE INDEX IF NOT EXISTS idx_lead_unlocks_agent ON lead_unlocks (agent_id, unlocked_at DESC);

-- ============================================================
-- 030 — 🗺 QGIS import မှတ်တမ်း + တစ်ချက်နှိပ် rollback
-- (migration 030_plot_import_log — အသေးစိတ် ရှင်းလင်းချက်ကို migration up.sql တွင်)
--   · plot_import_log — ဘယ်သူ · ဘယ်အချိန် · ဘယ် layer (import **မလုပ်မီ** မှတ်)
--   · plot_layers_backup — အဲ့ဒီအချိန်က plot_layers အပြည့်အစုံ copy (restore ရန်)
--   · snapshot နောက်ဆုံး 5 ခုသာ ထား — အဟောင်းများ auto ဖျက်
-- ============================================================
CREATE TABLE IF NOT EXISTS plot_import_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL DEFAULT '',
  export_root TEXT NOT NULL DEFAULT '',
  layer_ids TEXT[] NOT NULL DEFAULT '{}',
  layer_count INTEGER NOT NULL DEFAULT 0,       -- တင်မည့် layer အရေအတွက်
  plot_count INTEGER NOT NULL DEFAULT 0,        -- တင်မည့် အကွက် အရေအတွက်
  snapshot_layers INTEGER NOT NULL DEFAULT 0,   -- import မလုပ်မီ ရှိနေသည့် layer (rollback ရရှိမည့် အရေအတွက်)
  snapshot_plots INTEGER NOT NULL DEFAULT 0,    -- import မလုပ်မီ ရှိနေသည့် အကွက်
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  restored_at TIMESTAMPTZ  -- rollback ပြီးလျှင် မှတ် — snapshot တစ်ခါသုံး
);
CREATE INDEX IF NOT EXISTS idx_plot_import_log_at ON plot_import_log (snapshot_at DESC);

CREATE TABLE IF NOT EXISTS plot_layers_backup (
  log_id INTEGER NOT NULL REFERENCES plot_import_log(id) ON DELETE CASCADE,
  set_id        TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'plot',
  label         TEXT NOT NULL DEFAULT '',
  label_field   TEXT,
  sample_label  TEXT NOT NULL DEFAULT '',
  min_zoom      INTEGER,
  max_zoom      INTEGER,
  visible       BOOLEAN NOT NULL DEFAULT TRUE,
  style         JSONB NOT NULL DEFAULT '{}'::jsonb,
  bbox          JSONB,
  feature_count INTEGER NOT NULL DEFAULT 0,
  content_hash  TEXT NOT NULL DEFAULT '',
  source        JSONB NOT NULL DEFAULT '{}'::jsonb,
  geojson       JSONB NOT NULL,
  label_fields  JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_plot_layers_backup_log ON plot_layers_backup (log_id);

-- ============================================================
-- 031 — 🖼 မူလပုံ (Cover) ကို Landscape Ratio အတိုင်း Reframe
-- (migration 031_cover_zoom — အသေးစိတ် ရှင်းလင်းချက်ကို migration up.sql တွင်)
--   · cover_zoom — 1 = မူလ (zoom မရှိ) · 1–3 အတွင်း
--     (object-fit: cover + object-position: cover_pos + scale(cover_zoom))
-- ============================================================
ALTER TABLE property_media ADD COLUMN IF NOT EXISTS cover_zoom NUMERIC(4,2) NOT NULL DEFAULT 1;

-- ============================================================
-- 037 — 💬 Website Live Chat (ဖောက်သည် ↔ ဝန်ထမ်း)
-- (migration 037_live_chat — အသေးစိတ် ရှင်းလင်းချက်ကို up.sql တွင်)
--   · token — ဖောက်သည်ဘက်တွင်သာ ရှိသော လျှို့ဝှက် key (စကားပြောခန်း ပြန်ဝင်ရန်)
--   · staff_unread / visitor_unread — မဖတ်ရသေးသည့် စာ အရေအတွက်
-- ============================================================
CREATE TABLE IF NOT EXISTS chat_threads (
  id SERIAL PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  visitor_name TEXT NOT NULL DEFAULT '',
  visitor_phone TEXT NOT NULL DEFAULT '',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open',
  staff_unread INTEGER NOT NULL DEFAULT 0,
  visitor_unread INTEGER NOT NULL DEFAULT 0,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_visitor_seen_at TIMESTAMPTZ,
  last_staff_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_threads_last_message ON chat_threads (last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_threads_staff_unread ON chat_threads (status, staff_unread);
-- 038 — လက်ခံထားသူ + အလုပ်ချိန်ပြင် ပြန်ကြားစာ ပို့ခဲ့ချိန် (idempotent)
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
-- 042 — တာဝန်ရသူ ခန်း ဖွင့်/လက်ခံချိန် (⏳ ၉၀ စက္ကန့် timeout အတွက် · မ ဖွင့်လျှင် ပြန်လွှတ်)
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS assigned_ack_at TIMESTAMPTZ;
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS offline_reply_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_chat_threads_assigned ON chat_threads (assigned_to, status);

-- 038 — ဝန်ထမ်း အွန်လိုင်း အခြေအနေ (inbox ဖွင့်ထားချိန် ၃၀ စက္ကန့်တစ်ချက် heartbeat · ၉၀ စက္ကန့် အတွင်း = အွန်လိုင်း)
CREATE TABLE IF NOT EXISTS chat_presence (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_presence_seen ON chat_presence (last_seen_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  sender TEXT NOT NULL DEFAULT 'visitor',
  sender_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_thread ON chat_messages (thread_id, id);

-- 🤝 စကားပြောခန်း တာဝန်ခံမှု သမိုင်း — ဘယ်ဝန်ထမ်းက လက်ခံ/ငြင်း/လွှဲခဲ့သည် (chat timeline တွင် ပြ)
CREATE TABLE IF NOT EXISTS chat_thread_events (
  id SERIAL PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,                 -- accept | reject | release | takeover
  reason TEXT NOT NULL DEFAULT '',      -- busy | shift_end | not_my_area (reject)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_thread_events_thread ON chat_thread_events (thread_id, created_at DESC);

-- ============================================================
--  🔁 migration parity indexes (2026-11-27)
-- ------------------------------------------------------------
--  ဘာကြောင့်: boot (`lib/ensureSetup.js`) သည် **ဤ schema.sql** ဖြင့် DB ဆောက်သည်။
--  ရှိပြီးသား prod DB များကိုမူ migration chain (001→NNN) ဖြင့် တည်ဆောက်ထားသည်။
--  ထို လမ်းနှစ်ခုတွင် index စာရင်း ကွဲနေလျှင် (ယခင် migration-only ၁၀ ခု) —
--  boot DB တွင် query plan ကွာမည်။ ထို့ကြောင့် migration ထဲတွင်သာ ရှိသည့်
--  index ၁၀ ကို ဤနေရာတွင် **ပြန်ထည့်**ပြီး လမ်းနှစ်ခု တူညီစေသည်
--  (`schema-sync` test နှင့် `check-arch-review-numbers` က စစ်သည်)။
--
--  🧹 045 (2026-12-10) — idx_properties_active ကို ချိန်ညှိပြီးဖြစ်သည်
--  2026-11-11 အရင် မှတ်ချက်အတိုင်း ဖျက်ရန် ရည်ရွယ်ထားသော်လည်း 2026-11-27 parity
--  အတွက် ပြန်ထည့်ထားခဲ့သည်။ ယခု 045 migration ဖြင့် ဖျက်၍ လမ်းနှစ်ခုလုံး
--  ထိုအတိုင်း တူညီစေပြီး · idx_properties_list က is_active ဖြင့် စပြီးသားဖြစ်သည်။
--  (ကျန်သော parity index ၉ ခုမှာ clients_active · locations_region ·
--   sales_stats_period · customer_favorites_user · inquiries_routed ·
--   plan_expiry_user · users_phone · properties_project_status ·
--   security_alerts_sent_ip)
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_clients_active ON clients (is_active);
CREATE INDEX IF NOT EXISTS idx_locations_region ON locations (region);
CREATE INDEX IF NOT EXISTS idx_sales_stats_period ON sales_stats (year, month);
CREATE INDEX IF NOT EXISTS idx_customer_favorites_user ON customer_favorites (user_id);
CREATE INDEX IF NOT EXISTS idx_inquiries_routed ON inquiries (routed_to, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_plan_expiry_user ON plan_expiry_notifications (user_id);
CREATE INDEX IF NOT EXISTS idx_users_phone ON users (phone) WHERE phone <> '';
CREATE INDEX IF NOT EXISTS idx_properties_project_status ON properties (project_status) WHERE project_status <> '';
CREATE INDEX IF NOT EXISTS idx_security_alerts_sent_ip ON security_alerts_sent (ip);

-- 049 — Durable restore attempt markers for PostgreSQL COMMIT outcome reconciliation
CREATE TABLE IF NOT EXISTS restore_attempt_markers (
  attempt_id     TEXT PRIMARY KEY,
  restore_kind   TEXT NOT NULL,
  backup_id      INTEGER,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  committed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  outcome        TEXT NOT NULL DEFAULT 'committed'
);

CREATE INDEX IF NOT EXISTS idx_restore_attempt_markers_created_at
  ON restore_attempt_markers (created_at);

-- 050 — Durable cloud backup attempt claims for idempotency and recovery
CREATE TABLE IF NOT EXISTS cloud_backup_attempts (
  idempotency_key  TEXT PRIMARY KEY,
  attempt_id       TEXT NOT NULL,
  backup_id        INTEGER,
  status           TEXT NOT NULL DEFAULT 'claimed',
  attempt_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '10 minutes',
  result_json      JSONB,
  error_text       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cloud_backup_attempts_status
  ON cloud_backup_attempts (status);

CREATE INDEX IF NOT EXISTS idx_cloud_backup_attempts_lease
  ON cloud_backup_attempts (lease_expires_at);

-- 051 — Claim ownership fencing and completion evidence
ALTER TABLE cloud_backup_attempts
  ADD COLUMN IF NOT EXISTS owner_token TEXT,
  ADD COLUMN IF NOT EXISTS upload_completed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_cloud_backup_attempts_owner
  ON cloud_backup_attempts (owner_token);

-- 052 — Telegram MTProto durable random_id for idempotent backup publication
ALTER TABLE cloud_backup_attempts
  ADD COLUMN IF NOT EXISTS telegram_random_id BIGINT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cloud_backup_attempts_telegram_random_id
  ON cloud_backup_attempts (telegram_random_id)
  WHERE telegram_random_id IS NOT NULL;

-- 053 — Durable restore confirmation state for multi-instance safety
CREATE TABLE IF NOT EXISTS restore_confirmations (
  token_hash     TEXT PRIMARY KEY,
  -- No foreign keys to users/backups: restore replaces rows in those tables,
  -- and must not cascade-delete active confirmations or consumed audit rows.
  user_id        INTEGER NOT NULL,
  restore_kind   TEXT NOT NULL,
  backup_id      INTEGER,
  staged_path    TEXT,
  staging_dir    TEXT NOT NULL,
  replaced_dir   TEXT,
  original_name  TEXT,
  staged_files   JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL,
  consumed_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_restore_confirmations_user
  ON restore_confirmations (user_id);

CREATE INDEX IF NOT EXISTS idx_restore_confirmations_expires
  ON restore_confirmations (expires_at);

CREATE INDEX IF NOT EXISTS idx_restore_confirmations_consumed
  ON restore_confirmations (consumed_at);
