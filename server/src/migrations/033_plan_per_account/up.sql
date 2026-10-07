-- ============================================================
--  033 — 💳 Per-account plan override (Admin မှ အကောင့်တစ်ခုချင်းစီ စိတ်ကြိုက်စီမံ)
-- ------------------------------------------------------------
--  နောက်ခံ:
--   · Plan ကိုယ်တိုင်က အများပြည့်သော plan တစ်ခုတည်းဖြစ်လာသဖြင့် သီးသန့်
--     အောင်နှစ်ဦး အကောင့်အတွက် plan/ဈေး/limit ကို စိတ်ကြိုက် ချိန်၍ မရသည်။
--   · listing_limit (003) သာ အကောင့်တစ်ခုချင်းစီအတွက် override ရှိခဲ့သည် —
--     ⭐ featured_limit · direct_contact · လစဉ်ကြေး (plan_price_monthly) က မရှိသေး
--   · sentinel 999999 = **Plan အတိုင်း** (auto) · NULL = Plan အတိုင်း
--     (listing_limit နှင့် တူညီသော စနစ်)
--  အကျိုးဆက်:
--   · monetization.js — getPlanFeatures() က ဤ override များကို Plan features ထံ
--     သုံးသပ်သည် (mode free/trial က အကန့်အသတ်မဲ့ ပေးသည့်လည်း ဤ override က ထပ်ဖုံး)
--   · admin.js — POST/PUT /api/admin/users တွင် field ၃ ခုကို လက်ခံသည်
--   · public.js — agent/owner queries များတွင် column များ ထည့်ရန် (direct_contact
--     override က website ပေါ်တွင် အလုပ်လုပ်ရန် လိုအပ်)
--  ⚠️ existing rows များအတွက် sentinel (999999 / NULL) ဖြစ်သဖြင့် လက်ရှိ
--     အခြေအနေ (Plan အတိုင်း) မပြောင်းလဲပါ — မူလ behaviour နေရာတွင်ပင် ဆက်လက်အလုပ်လုပ်မည်။
-- ============================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS featured_limit INTEGER NOT NULL DEFAULT 999999;
ALTER TABLE users ADD COLUMN IF NOT EXISTS direct_contact BOOLEAN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_price_monthly NUMERIC(12,2);
