-- ============================================================
-- 038 — 💬 Live Chat · ဝန်ထမ်း အွန်လိုင်း အခြေအနေ + လက်ခံခွဲဝေမှု + အလုပ်ချိန်ပြင် ပြန်ကြားစာ
-- ------------------------------------------------------------
--  ဘာကြောင့်လဲ — 037 တွင် စကားပြောခန်း/စာများ သာ ရှိခဲ့သည်။
--   ① widget ခေါင်းစဉ်တွင် “🟢 အွန်လိုင်း” ကို အမြဲ ပြခဲ့သည် — တကယ့် ဝန်ထမ်း
--      အွန်လိုင်း/အော့ဖ်လိုင်း ကို မသိသဖြင့် ဖောက်သည်ကို မှားယွင်းစွာ ကတိပေးနေခဲ့သည်။
--   ② ဝန်ထမ်း များစွာ ရှိလျှင် ဘယ်သူ ဖြေမည် မသတ်မှတ်နိုင် (တစ်ပြိုင်နက် ဖြေမိ / မည်သူမှ မဖြေ)။
--   ③ ဝန်ထမ်း မရှိချိန် ဖောက်သည် ဘာမှ မပြောဘဲ စောင့်နေရသည်။
--
--  ဖွဲ့စည်းပုံ —
--   · chat_presence           — ဝန်ထမ်း တစ်ဦးချင်း၏ နောက်ဆုံး inbox ကြည့်ချိန် (heartbeat ၃၀ စက္ကန့်)
--                               · ၉၀ စက္ကန့် အတွင်း ရှိလျှင် “အွန်လိုင်း” ဟု သတ်မှတ်သည်
--   · chat_threads.assigned_to — စကားပြောခန်းကို လက်ခံထားသူ (NULL = မလက်ခံရသေး)
--   · chat_threads.offline_reply_at — အလုပ်ချိန်ပြင် ပြန်ကြားစာ ပို့ခဲ့သည့် အချိန်
--                               (တူညီသော ခန်းတွင် ထပ်ခါထပ်ခါ မပို့စေရ — cooldown)
-- ============================================================

ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS offline_reply_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_chat_threads_assigned ON chat_threads (assigned_to, status);

CREATE TABLE IF NOT EXISTS chat_presence (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_presence_seen ON chat_presence (last_seen_at DESC);
