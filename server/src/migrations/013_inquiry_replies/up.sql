-- 013 — Admin reply (Company မှ ဖောက်သည်ထံ ဖြေကြားချက် မှတ်တမ်း)
-- ---------------------------------------------------------------
-- inquiry_replies — company-routed inquiry တစ်ခုကို Admin က ဖြေကြားတိုင်း မှတ်တမ်းတင်သည်
--   (email / SMS ဘယ် channel ဖြင့် ပို့ခဲ့လဲ · ဘယ်သူ ဖြေကြားခဲ့လဲ · ဘယ် message ပို့ခဲ့လဲ)
--   မှတ်တမ်းရရှိခြင်းအားဖြင့် — inquiry history တစ်ခုလုံးကို detail page မှာ ပြန်ဖတ်နိုင်သည်
CREATE TABLE IF NOT EXISTS inquiry_replies (
  id SERIAL PRIMARY KEY,
  inquiry_id INTEGER NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  replied_by INTEGER REFERENCES users(id) ON DELETE SET NULL,   -- ဖြေကြားသော admin/staff
  message TEXT NOT NULL DEFAULT '',
  via_email BOOLEAN NOT NULL DEFAULT false,                     -- email channel ဖြင့် ပို့ခဲ့လား
  via_sms BOOLEAN NOT NULL DEFAULT false,                       -- SMS channel ဖြင့် ပို့ခဲ့လား
  email_to TEXT DEFAULT '',                                     -- ပို့ခဲ့သော email (မှတ်တမ်း)
  phone_to TEXT DEFAULT '',                                     -- ပို့ခဲ့သော ဖုန်း (မှတ်တမ်း)
  email_ok BOOLEAN,                                             -- email ပို့မှု အောင်မြင်လား (null = မပို့)
  sms_ok BOOLEAN,                                               -- SMS ပို့မှု အောင်မြင်လား (null = မပို့)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inquiry_replies_inquiry ON inquiry_replies (inquiry_id, created_at DESC);
