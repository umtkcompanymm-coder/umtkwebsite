-- ============================================================
--  027 — Website inquiry ကို ဝန်ထမ်း/Admin ထံ ခွဲဝေခြင်း (assign)
-- ------------------------------------------------------------
--  ပြဿနာ: Website မှ မေးမြန်းချက် ဝင်လျှင် အသင်းအတွက် တစ်ဆိုင်တည်း ရောက်နေပြီး
--  ဘယ်သူက ဖြေရမလဲ ဆုံးဖြတ်ချက် မရှိ — ဝန်ထမ်းများကြား ထပ်တူ ဖြေခြင်း (သို့)
--  မည်သူမှ မဖြေဘဲ ကျန်နေခြင်း ဖြစ်နိုင်သည်။
--
--  ဖြေရှင်း: `assigned_to` (users.id) — Admin/Manager က inquiry စာရင်း (သို့)
--  အသေးစိတ် စာမျက်နှာမှ ဝန်ထမ်း တစ်ဦးကို ရွေးချယ် ခွဲဝေသည်။ NULL = မခွဲရသေး။
--  ဝန်ထမ်း ဖျက်လျှင် SET NULL (တာဝန်ခံ မရှိသော အခြေအနေသို့ ပြန်ရောက်)။
--
--  `assigned_at` — ခွဲဝေချိန် မှတ်တမ်း (တာဝန်ခံအား 🔔 အသိပေးချက် အစီအစဉ်၏ အစီအစဉ်ကွက် ·
--  အသစ် ခွဲခံရမှုကို အရင်း ပြသရန်)။ unassign လုပ်လျှင် ပါ ရှင်းသည်။
-- ============================================================

ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_inquiries_assigned ON inquiries (assigned_to, status);
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
