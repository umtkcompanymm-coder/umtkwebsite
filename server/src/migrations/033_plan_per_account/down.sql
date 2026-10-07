-- ============================================================
--  033 (rollback) — 💳 per-account plan override column များ ဖျက်
--  (Plan ကိုယ်တိုင်သို့ ပြန်သွားမည် · listing_limit override က ဆက်လက်ကျန်ရှိမည်)
-- ============================================================
ALTER TABLE users DROP COLUMN IF EXISTS featured_limit;
ALTER TABLE users DROP COLUMN IF EXISTS direct_contact;
ALTER TABLE users DROP COLUMN IF EXISTS plan_price_monthly;
