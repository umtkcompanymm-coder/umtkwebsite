-- ============================================================
--  📨 Inquiry routing (Agent portal inbox)
--  မေးမြန်းချက်တစ်ခုစီကို ဘယ်သူ စီမံမလဲ သတ်မှတ်သည် —
--    'company' → UMTK အဖွဲ့ (Admin) မှတဆင့်သာ — Free agent စာရင်းများမှ မေးမြန်းချက်
--    'agent'   → စာပိုင်ရှင် portal agent ၏ inbox ထဲ တိုက်ရိုက် ဝင်သည် (paid / direct contact)
--  POST /api/public/inquiries တွင် ပိုင်ရှင်၏ plan (isEffectivelyPaid) ပေါ်မူတည်၍ သတ်မှတ်သည် —
--  agent inbox (GET /api/agent/inquiries) က routed_to='agent' သာလျှင် ပြသည်
-- ============================================================
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS routed_to TEXT NOT NULL DEFAULT 'company';
CREATE INDEX IF NOT EXISTS idx_inquiries_routed ON inquiries (routed_to, created_at DESC);