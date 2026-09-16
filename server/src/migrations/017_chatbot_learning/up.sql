-- ============================================================
--  017 — Chatbot learning logs (အဆင့် ၁ — conversation logging)
--  AI chat မှာ သုံးစွဲသူ မေးသမျှ မေးခွန်း မှတ်တမ်း —
--  ဘယ် FAQ နှင့် ကိုက်သလဲ · မဖြေနိုင်ခဲ့လား · အကြိမ်ရေ —
--  Admin dashboard "မဖြေနိုင်သော မေးခွန်းများ" panel အတွက်
--  (Human-in-the-loop learning — မှားနိုင်ခြေ မရှိ · Admin က အတည်ပြုမှသာ FAQ ဖြစ်သည်)
--  Privacy — မေးခွန်း text + match result သာ သိမ်း (user identity / IP မသိမ်း)
--  idempotent (IF NOT EXISTS) — ရှိပြီး DB တွင် ပြန် run လုပ်၍ ဘာမှ မဖျက်
-- ============================================================

CREATE TABLE IF NOT EXISTS chatbot_logs (
  id SERIAL PRIMARY KEY,
  question TEXT NOT NULL,                          -- သုံးစွဲသူ မေးခွန်း (normalized — trim · 500 char max)
  matched_faq_id INTEGER REFERENCES chatbot_faqs(id) ON DELETE SET NULL,  -- ကိုက်သော FAQ (null = မကိုက်)
  answered BOOLEAN NOT NULL DEFAULT false,         -- bot က အဖြေပေးနိုင်ခဲ့လား (FAQ/article/feature မှ)
  dismissed BOOLEAN NOT NULL DEFAULT false,        -- Admin က "မလိုအပ်တော့" အမှတ်အသား
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chatbot_logs_unanswered ON chatbot_logs (dismissed, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chatbot_logs_question ON chatbot_logs (question);
