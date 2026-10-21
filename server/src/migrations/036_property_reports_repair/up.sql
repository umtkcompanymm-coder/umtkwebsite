-- ============================================================
--  🩹 036 — property_reports (Website 🚩 Report) ကို ပြန်လည် အာမခံခြင်း
-- ------------------------------------------------------------
--  ဘာကြောင့်လဲ — admin /app/property-reports စာမျက်နှာက
--  `GET /api/properties/reports` ကို ခေါ်ရာ production တွင် 500 (ဆာဗာ အမှား)
--  ပြန်လာသည်။ Local (schema.sql ဖြင့် ဆောက်ထားသော DB) တွင် အလုပ်လုပ်သည်။
--
--  ကွာခြားချက်မှာ — production DB ကို **migration chain** ဖြင့် တည်ဆောက်သည်။
--  003_agent_portal တွင် ဇယား/ကော်လံ တစ်ခုခု မရောက်ခဲ့လျှင် (migration ကို
--  "applied" ဟု မှတ်ထားပြီး DDL မရောက်ခြင်း · လက်ဖြင့် ဖန်တီးထားသော ဇယား ·
--  အစောပိုင်း ကော်လံ မပါသော ဇယား) — runner က 003 ကို ပြန်မလုပ်တော့သဖြင့်
--  အမြဲ 500 ဖြစ်နေမည်။
--
--  ဤ migration သည် **idempotent ပြုပြင်မှု** ဖြစ်သည် —
--   · ဇယား မရှိလျှင် ဖန်တီး · ရှိပြီးသားဖြစ်လျှင် ဘာမှ မလုပ်
--   · ကော်လံ တစ်ခုခု ပျောက်နေလျှင် ထည့် · ရှိပြီးသားဖြစ်လျှင် ဘာမှ မလုပ်
--   · index များ ပြန်အာမခံ
--  (ဒေတာ မဖျက် · မပြောင်း — ဖွဲ့စည်းပုံ ပြုပြင်မှုသာ)
-- ============================================================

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

-- အစောပိုင်း/လက်ဖြင့် ဖန်တီးထားသော ဇယားတွင် ကော်လံ တစ်ခုခု မပါလျှင် ဖြည့်သည်
-- (IF NOT EXISTS — ရှိပြီးသား ကော်လံကို မထိ · ဒေတာ မဆုံးရှုံး)
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS property_id INTEGER;
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS reason TEXT DEFAULT '';
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS details TEXT DEFAULT '';
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS reporter_name TEXT DEFAULT '';
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS reporter_phone TEXT DEFAULT '';
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'open';
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS resolved_by INTEGER;
ALTER TABLE property_reports ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

-- admin list က status အလိုက် + အသစ်ဆုံးအရင်စီသည် · public report က property အလိုက်
CREATE INDEX IF NOT EXISTS idx_property_reports_status ON property_reports(status);
CREATE INDEX IF NOT EXISTS idx_property_reports_property ON property_reports(property_id);
-- /api/properties/reports?status=… ORDER BY created_at DESC LIMIT 200
CREATE INDEX IF NOT EXISTS idx_property_reports_created ON property_reports(created_at DESC);
