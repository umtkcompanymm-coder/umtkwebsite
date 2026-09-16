-- ============================================================
--  018 — မူလ (default) brand အရောင် — sky cyan #0284c7 → ကုမ္ပဏီအစိမ်း #007a2d
--
--  production (www.umtkrealestate.com) တွင် သတ်မှတ်ထားသော အရောင် #007a2d သည်
--  မူလအရောင် (default) ဖြစ်သည် — client CSS base (--brand: #007a2d) နှင့်
--  lib/theme.js DEFAULT_THEME တို့နှင့် တသမတ်တည်း ဖြစ်စေရန် (အရင်: server default
--  က sky cyan ဖြစ်နေသဖြင့် fresh setup ၏ အရောင်သည် CSS/UI မူလအရင်းနှင့် မကိုက်ခဲ့ပါ)။
--
--  ⚠️ ယခင် default (#0284c7) ဖြင့် ကျန်နေသော setting ကိုသာ ပြောင်းသည် —
--     Admin ကိုယ်တိုင် ရွေးချယ်ထားသော အခြားအရောင်များကို မထိပါ။
--     accent_color (#ef4444) သည် production နှင့် ကိုက်ညီပြီးသား — မပြောင်းပါ။
--
--  idempotent — ရှိပြီး DB တွင် ပြန် run လုပ်၍ ဘာမှ မဖျက် (လက်ရှိ default ဖြစ်နှင့်ပြီးပါက
--  UPDATE 0 row ဖြစ်သည်)
-- ============================================================

UPDATE settings
   SET value = '#007a2d'
 WHERE key = 'primary_color'
   AND LOWER(TRIM(value)) = '#0284c7';
