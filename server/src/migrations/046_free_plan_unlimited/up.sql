-- 046 — Free plan listing_limit ကို Unlimited လုပ်ချက်
-- ---------------------------------------------------------------
-- အကြောင်းရင်း — Free plan ကို Admin ဘက်က ကန့်သတ်ချင်တဲ့ အချိန်မှ ကန့်သတ်နိုင်အောင်
--              Free ပေးထားရင် Unlimited တင်နိုင်သည်။
--   listing_limit = null  → အကန့်အသတ်မဲ့ (normalizePlanFeatures null → Infinity)
--   Admin က 💳 Plan များ စီမံရန်မှ Free ၏ listing_limit ကို ဂဏန်း ထည့်၍ ကန့်သတ်နိုင်သည်။
--   Per-account override (users.listing_limit ≠ 999999) က ပို၍ အစွမ်းထက်သည် (မပြောင်း)။

UPDATE plans
   SET features = jsonb_set(features::jsonb, '{listing_limit}', 'null'::jsonb),
       description = 'အခြေခံ — ဖောက်သည်က Company မှတဆင့်သာ ဆက်သွယ်နိုင် · စာရင်း အကန့်အသတ်မဲ့ (Admin က Plan မှ ကန့်သတ်နိုင်သည်)'
 WHERE key = 'free';
