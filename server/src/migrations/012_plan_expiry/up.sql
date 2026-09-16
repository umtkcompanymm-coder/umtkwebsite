-- 012 — Plan ကုန်ခါနီး အကြောင်းကြားချက် (email reminder) အတွက် ပို့ပြီးသားမှတ်တမ်း
-- ---------------------------------------------------------------
-- plan_expiry_notifications — (user_id, days) တွဲ တစ်ခါပို့ပြီးလျှင် နောက်တစ်ခါ မပို့စေရန်
--   (ဥပမာ 30 ရက် သတိပေးပြီးပြီ → 29 ရက်/28 ရက်… ပြန်မပို့ — 7 နှင့် 1 ရက် ကျမှ ပြန်ပို့)
CREATE TABLE IF NOT EXISTS plan_expiry_notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  days INTEGER NOT NULL,            -- ကုန်ဆုံးမည့် ရက် (30 / 7 / 1)
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, days)
);

CREATE INDEX IF NOT EXISTS idx_plan_expiry_user ON plan_expiry_notifications(user_id);