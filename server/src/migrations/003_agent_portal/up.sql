-- ============================================================
--  🏪 Agent / Company Portal (Public Marketplace)
--  Properties များကို ပြင်ပ အကျိုးဆောင် (role='agent') များနှင့် ချိတ်ရန်
-- ============================================================

-- စာရင်းပိုင်ရှင် (agent) — ကိုယ့်စာရင်းကိုသာ စီမံနိုင်ရန်
ALTER TABLE properties ADD COLUMN IF NOT EXISTS owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_properties_owner_user ON properties (owner_user_id);

-- agent အကောင့် ကိုယ်တိုင် စာရင်းဖွင့်နိုင်ရန် လိုအပ်သော users columns
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_name TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS listing_limit INTEGER NOT NULL DEFAULT 999999;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'free';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_until TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_mime TEXT DEFAULT '';

-- Website 🚩 Listing reports (scam/spam သတင်းပို့ချက်များ — admin /app/property-reports)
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

-- Website ဝယ်လိုသူ စာရင်းများ (Wanted — admin /app/wanted)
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
  status TEXT NOT NULL DEFAULT 'new',          -- new | contacted | matched | closed
  matched_property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wanted_created ON wanted_listings (created_at DESC);

-- Agent directory/featured ordering အတွက် လိုအပ်သော column
ALTER TABLE properties ADD COLUMN IF NOT EXISTS featured_until TIMESTAMPTZ;