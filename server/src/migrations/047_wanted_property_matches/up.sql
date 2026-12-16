-- 047 — Wanted ↔ အိမ်ခြံမြေ ချိတ်ဆက်မှု (စာရင်း တစ်ခုထက်ပို)
-- ---------------------------------------------------------------
-- အကြောင်းရင်း — ဝယ်လိုသူ တစ်ဦးကို ကိုက်ညီသော စာရင်းများ တစ်ခုထက်ပို ချိတ်ပြီး
--              mail ပို့နိုင်အောင် M:N ချိတ်ဇယား လိုသည်။ ယခင် matched_property_id
--              ကော်လံ တစ်ခုတည်း သာရှိပြီး စာရင်း တစ်ခုသာ ချိတ်နိုင်ခဲ့သည်။
--   wanted_property_matches — (wanted_id, property_id) PK · နှစ်ဖက် CASCADE ဖျက်
--   ယခင် matched_property_id ရှိသော တန်းများကို ဤဇယားထဲ သို့ ရွှေ့ထည့်သည် (backfill)
--   matched_property_id ကော်လံနှင့် status flow ကို ဆက်ထား (legacy/export ဆက်သုံးနိုင်)

CREATE TABLE IF NOT EXISTS wanted_property_matches (
  wanted_id INTEGER NOT NULL REFERENCES wanted_listings(id) ON DELETE CASCADE,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (wanted_id, property_id)
);
CREATE INDEX IF NOT EXISTS idx_wanted_matches_property ON wanted_property_matches (property_id);

INSERT INTO wanted_property_matches (wanted_id, property_id)
SELECT id, matched_property_id FROM wanted_listings WHERE matched_property_id IS NOT NULL
ON CONFLICT (wanted_id, property_id) DO NOTHING;
