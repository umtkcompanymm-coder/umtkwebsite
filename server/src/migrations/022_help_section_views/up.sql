-- ============================================================
--  022 — Help section view analytics (Help လမ်းညွှန် အသုံးပြုမှု စာရင်း)
-- ------------------------------------------------------------
--  Help စာမျက်နှာ (admin) ရှိ အခန်းတစ်ခုချင်းစီကို ဘယ် user များ
--  အများဆုံး ဖွင့်ကြောင်း စာရင်းထားရန် —
--    · အခန်း (section_key) အလိုက် ဖွင့်မှု အရေအတွက်
--    · user တစ်ဦးချင်းစီ၏ ဖွင့်မှု အရေအတွက် (top users)
--    · နောက်ဆုံး ဖွင့်သည့် အချိန်
--  (POST /api/help/track · GET /api/help/stats — routes/help.js)
--  idempotent (IF NOT EXISTS) — ရှိပြီး DB တွင် ပြန် run လုပ်၍ ဘာမှ မဖျက်
-- ============================================================

CREATE TABLE IF NOT EXISTS help_section_views (
  id SERIAL PRIMARY KEY,
  section_key TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_help_views_section ON help_section_views (section_key, viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_help_views_user ON help_section_views (user_id, viewed_at DESC);
