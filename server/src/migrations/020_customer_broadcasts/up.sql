-- ============================================================
--  020 — Customer broadcasts (ဝယ်သူ/ငှားသူ များထံ ကြေညာချက် ပို့ခြင်း)
--  Admin က ခေါင်းစဉ် + စာသား (+ လင့်) ရေးပြီး လက်ခံသူ (audience) ကို ရွေး၍ ပို့သည် —
--    · all          — ဝယ်သူ/ငှားသူ အကောင့် အားလုံး (users.role = 'customer' · active)
--    · saved_search — ရှာဖွေမှု သိမ်းထားသူများ (အကြောင်းကြားချက် လိုချင်သူများ)
--    · ids          — ရွေးထားသည့် အကောင့် id များ
--  ပို့သည့် အချက်အလက် (audience · လူဦးရေ) ကို ဤဇယားတွင် မှတ်ထားပြီး —
--  လက်ခံသူ တစ်ဦးချင်း၏ ခေါင်းလောင်းထဲ customer_notifications
--  (type = 'announcement' · payload = { broadcast_id, title, body, link }) သို့ ဖြန့်သည်။
--  idempotent (IF NOT EXISTS) — ရှိပြီး DB တွင် ပြန် run လုပ်၍ ဘာမှ မဖျက်
-- ============================================================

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
