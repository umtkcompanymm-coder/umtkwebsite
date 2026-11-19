-- ============================================================
--  🤝 Chat thread events — ဘယ်ဝန်ထမ်းက လက်ခံ / ငြင်း / လွှဲခဲ့သည်
--  · ငြင်းသည့် အကြောင်းရင်း (busy · shift_end · not_my_area) ပါ တွဲမှတ်
--  · schema.sql သည် canonical — လက်ရှိ DB များအတွက် migration အဖြစ်ပါ ထည့် (idempotent)
-- ============================================================
CREATE TABLE IF NOT EXISTS chat_thread_events (
  id SERIAL PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_thread_events_thread ON chat_thread_events (thread_id, created_at DESC);
