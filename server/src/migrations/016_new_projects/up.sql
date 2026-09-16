-- ============================================================
--  016 — New Projects fields (condo/development listings)
--  · project_status — '' | pre_sale | under_construction | completed
--    (New Projects section — pre-sale/တည်ဆောက်နေသော project များ ခွဲခြားရန်)
--  · payment_plan — installment plan အကြောင်းအရာ (free text — '30% down · 24 လ' စသည်)
--  idempotent — ရှိပြီး DB တွင် ပြန် run လုပ်၍ ဘာမှ မဖျက်
-- ============================================================

ALTER TABLE properties ADD COLUMN IF NOT EXISTS project_status TEXT DEFAULT '';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS payment_plan TEXT DEFAULT '';

-- New Projects filter — project_status ဖြင့် ရှာလေ့ရှိသဖြင့် partial index
CREATE INDEX IF NOT EXISTS idx_properties_project_status ON properties (project_status) WHERE project_status <> '';
