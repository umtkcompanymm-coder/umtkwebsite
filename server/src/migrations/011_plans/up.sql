-- 011 — Admin-defined Plans (coding မလိုဘဲ Plan ဖန်တီး/သတ်မှတ်နိုင်ရန်)
-- ---------------------------------------------------------------
-- plans — feature entitlements စာရင်း (တစ်ခုချင်းစီကို Admin မှ စီမံနိုင်သည်)
--   features JSONB:
--     { "direct_contact": true|false,
--       "listing_limit": 3,          -- null/absent = အကန့်အသတ်မဲ့
--       "featured_limit": 0 }        -- null/absent = အကန့်အသတ်မဲ့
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

-- မူလ default plans — feature တန်ဖိုးများသည် အရင် monetization.js PLAN_DEFS နှင့် အတိအကျ တူညီရမည်
INSERT INTO plans (key, label, description, price_monthly, features, is_default, sort_order) VALUES
  ('free', 'Free', 'အခြေခံ — ဖောက်သည်က Company မှတဆင့်သာ ဆက်သွယ်နိုင် · စာရင်း ၃ ခုအထိ', 0,
   '{"direct_contact": false, "listing_limit": 3, "featured_limit": 0}', true, 0),
  ('paid', '⭐ Paid', 'အဆင့်မြင့် — ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင် · စာရင်း အကန့်အသတ်မဲ့ · Featured ရ', 0,
   '{"direct_contact": true, "listing_limit": null, "featured_limit": null}', false, 1)
ON CONFLICT (key) DO NOTHING;

-- users → plan_id (backfill: plan_tier မှ ခန့်မှန်း)
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL;
UPDATE users SET plan_id = (SELECT id FROM plans WHERE key = 'paid') WHERE plan_id IS NULL AND plan_tier = 'paid';
UPDATE users SET plan_id = (SELECT id FROM plans WHERE key = 'free') WHERE plan_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_plan_id ON users(plan_id);