-- ============================================================
--  029 — 💳 Lead unlock (Free agent များအတွက် credit ဖြင့် lead ဖွင့်ခြင်း)
-- ------------------------------------------------------------
--  နောက်ခံ:
--   · Free agent စာရင်းများပေါ်က မေးမြန်းချက် (lead) များသည် Company (admin)
--     inbox သို့ ရောက်သည် (routed_to='company') — agent က ဖောက်သည်၏
--     ဆက်သွယ်ရန် အချက်အလက် (ဖုန်း/အီးမေးလ်) ကို မမြင်ရ။
--   · Paid plan မလိုသော အခြား ရွေးချယ်စရာ — agent က credit ဝယ်၍ (Admin မှ
--     ထည့်ပေးသည်) lead တစ်ခုချင်းစီကို ကုန်ကျစရိတ်ဖြင့် ဖွင့်နိုင်သည်။
--     (cost — settings ထဲ 'lead_unlock_cost' · default 1)
--
--  ဖြေရှင်း —
--   `users.credit_balance` INTEGER NOT NULL DEFAULT 0 — Admin မှ ထည့်/ချိန်ညှိ။
--   `lead_unlocks` — inquiry × agent တစ်ခုချင်းစီ၏ unlock မှတ်တမ်း:
--     · UNIQUE (inquiry_id, agent_id) — နှစ်ကြိမ် ပေးချေမိခြင်း မရှိစေရ
--       (unlock ပြီးသား lead ကို ပြန်ဖွင့်လျှင် အခမဲ့)
--     · inquiry ဖျက်လျှင် CASCADE · agent အကောင့် ဖျက်လျှင် CASCADE
--     · cost ကို unlock ချိန်က ဈေးနှုန်း အတိုင်း မှတ်သည် (နောက်မှ ဈေးပြောင်းလျှင်လည်း
--       မှတ်တမ်း မှန်ကန်စေရန်)
-- ============================================================

ALTER TABLE users ADD COLUMN IF NOT EXISTS credit_balance INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS lead_unlocks (
  id SERIAL PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  agent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cost INTEGER NOT NULL DEFAULT 1,               -- ဖွင့်ချိန် ကုန်ကျသည့် credit
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_unlocks_pair ON lead_unlocks (inquiry_id, agent_id);
CREATE INDEX IF NOT EXISTS idx_lead_unlocks_agent ON lead_unlocks (agent_id, unlocked_at DESC);
