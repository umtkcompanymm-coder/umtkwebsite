-- ============================================================
-- 039 — ⚡ public listing + inbox query အတွက် index များ
-- ------------------------------------------------------------
--  ဘာကြောင့်လဲ — schema.sql တွင် 2026-11-11 က ထည့်ခဲ့သော index ၃ ခုသည်
--  migration chain ထဲ မ ပါသဖြင့် **migration path ဖြင့် တည်ဆောက်သော DB** များတွင်
--  ပျောက်နေခဲ့သည် (test/schema-sync.test.js က ဖမ်းမိသည်)။
--   ① idx_properties_list          — listing/featured စာရင်း (partial: is_active)
--   ② idx_properties_facets        — COUNT + facet ၄ ခု (index-only scan)
--   ③ idx_inquiries_status_created — inquiry badge / status filter
--  ရှိပြီးသား DB များတွင် `IF NOT EXISTS` ဖြစ်၍ ထပ်မ run — no-op သာ။
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_properties_list ON properties (is_active, status, created_at DESC) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_properties_facets ON properties (is_active, status, township, region, ward_village) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_inquiries_status_created ON inquiries (status, created_at DESC);
