-- ============================================================
-- 037 — 💬 Website Live Chat (ဖောက်သည် ↔ ဝန်ထမ်း တိုက်ရိုက် စကားပြော)
-- ------------------------------------------------------------
--  ဘာကြောင့်လဲ — ယခင် website တွင် AI chat widget (RAG) နှင့်
--  “ဆက်သွယ်ရန် ပုံစံ” (inquiries → email/SMS ဖြင့် နောက်မှ ပြန်) သာ ရှိခဲ့သည်။
--  ဖောက်သည်က မျက်နှာပြင်ပေါ်မှာ ချက်ချင်း ပြန်ဖြေမှု မရခဲ့ပါ။
--
--  ဖွဲ့စည်းပုံ —
--   · chat_threads  — ဖောက်သည် တစ်ဦး၏ စကားပြောခန်း (token ဖြင့် ပြန်လည်ဝင်ရောက်)
--   · chat_messages — စာတစ်စောင် ချင်း (visitor | staff | system)
--   · unread ကို ကော်လံ ၂ ခုဖြင့် ခွဲထားသည် (staff_unread · visitor_unread) —
--     မည်သူ မဖတ်ရသေးသည်ကို polling တွင် တွက်ချက်စရာ မလိုဘဲ တိုက်ရိုက် ပြသည်
--
--  🔐 token သည် ဖောက်သည်ဘက်တွင်သာ ရှိသည် (localStorage) — ထို token မပါဘဲ
--     စကားပြောခန်း စာများကို ဖတ်/ရေးလို့ မရပါ (route က token ဖြင့် ရှာသည်)။
-- ============================================================

CREATE TABLE IF NOT EXISTS chat_threads (
  id SERIAL PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  visitor_name TEXT NOT NULL DEFAULT '',
  visitor_phone TEXT NOT NULL DEFAULT '',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open',
  staff_unread INTEGER NOT NULL DEFAULT 0,
  visitor_unread INTEGER NOT NULL DEFAULT 0,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_visitor_seen_at TIMESTAMPTZ,
  last_staff_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_threads_last_message ON chat_threads (last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_threads_staff_unread ON chat_threads (status, staff_unread);

CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  sender TEXT NOT NULL DEFAULT 'visitor',
  sender_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_thread ON chat_messages (thread_id, id);
