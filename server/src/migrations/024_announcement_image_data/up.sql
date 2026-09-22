-- ============================================================
--  024 — ကြော်ငြာ (announcement) ပုံ၏ DB မိတ္တူ (base64)
-- ------------------------------------------------------------
--  ပြဿနာ: `server/uploads/` သည် .gitignore ဖြစ်သဖြင့် clone/zip ဖြင့်
--  ရလာသော checkout တွင် မီဒီယာဖိုင်များ မပါလာပါ။ DB ထဲက row များက
--  `/uploads/photo/<file>` ကို ဆက်ညွှန်နေသဖြင့် ကြော်ငြာ Banner ပုံ ကျိုးသည်
--  (အလွတ် အမှောင် ကတ် ဖြစ်သွားသည်)။
--
--  ဖြေရှင်း: property_media.data · users.avatar_data · settings.logo_data တို့ကဲ့သို့
--  ကြော်ငြာ ပုံကိုပါ DB ထဲ base64 အဖြစ် မိတ္တူ သိမ်းထားသည်။ ဖိုင် ပျောက်လျှင်
--  `/uploads/photo/:file` route က DB ထဲမှ ပြန်ကျွေးသည် (server/src/index.js —
--  serveDbPhoto)။ မူရင်း `image` URL ကော်လံကို လုံးဝ မထိ — အဟောင်း DB များ
--  အတိုင်း ဆက်လုပ်သည် (မိတ္တူ မရှိသေးလျှင် ယခင်အတိုင်း disk မှ ကျွေး)။
-- ============================================================

ALTER TABLE announcements ADD COLUMN IF NOT EXISTS image_data TEXT DEFAULT '';
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS image_mime TEXT DEFAULT '';
