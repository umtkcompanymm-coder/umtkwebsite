-- 046 down — Free plan listing_limit ကို ၃ သို့ ပြန်ထား (ယခင် seed)
UPDATE plans
   SET features = jsonb_set(features::jsonb, '{listing_limit}', '3'::jsonb, true),
       description = 'အခြေခံ — ဖောက်သည်က Company မှတဆင့်သာ ဆက်သွယ်နိုင် · စာရင်း ၃ ခုအထိ'
 WHERE key = 'free';
