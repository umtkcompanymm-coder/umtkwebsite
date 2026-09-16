-- ============================================================
--  Public customer accounts — saved favorites (Track C1)
--  Website မှာ ဝယ်သူ/ငှားသူ (role='customer') အကောင့်ဖွင့်ပြီး
--  စိတ်ကြိုက် အိမ်ခြံမြေစာရင်း (favorites) ကို browser localStorage
--  မဟုတ်ဘဲ server မှာ သိမ်းနိုင်သည် (device မည်မျှမဆို အတူတူ)
-- ============================================================
CREATE TABLE IF NOT EXISTS customer_favorites (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, property_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_favorites_user ON customer_favorites (user_id);