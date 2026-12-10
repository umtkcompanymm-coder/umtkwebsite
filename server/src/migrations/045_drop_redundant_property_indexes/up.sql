-- ============================================================
-- 045 — 🧹 အပိုဖြစ်​နေသော properties index ၆ ခုကို ဖျက်
-- ------------------------------------------------------------
--  2026-12-10 EXPLAIN စစ်ဆေးချက် (local dev DB · tx rollback · 50k-row realistic run)
--  အခြေခံ — `2026-12-10` audit တွင် သုံးသော index များကို သာ ထား:
--    * idx_properties_list (is_active, status, created_at DESC) — main listing
--    * idx_properties_featured — featured အစု
--    * idx_properties_updated_at — related/admin/reports
--    * idx_properties_type · idx_properties_owner_user · agent_name (044)
--  ဖျက်မည့် ၆ ခု:
--    1. idx_properties_active (is_active) — boolean ၁ ကော်လံသာ · selectivity
--       မ ရှိ · idx_properties_list က is_active ဖြင့် စပြီးသား
--       (2026-11-11 တွင် ဖျက်မည်ဟု ကျန်ခဲ့သော မှတ်ချက်အတိုင်း)
--    2. idx_properties_status (status) — idx_properties_list ၏ ဒုတိယ ကော်လံသာ ·
--       status=… ချည်း query တွင် list ကိုပင် သုံးနိုင်သည်
--    3. idx_properties_facets (is_active,status,township,region,ward_village) —
--       EXPLAIN တွင် facet ၄ ခု `Seq Scan` သာ ဖြစ်သည် (UNION+DISTINCT) ·
--       ၅ မိနစ် cache ဖြင့် ဖြေရှင်းထားပြီးဖြစ်၍ index မလိုပါ
--    4. idx_properties_street (street) — filter မှာ ILIKE '%x%' သာ ဖြစ်သဖြင့်
--       btree က အကျိုး မ ရပါ (routes/ads.js:181)
--    5. idx_properties_township (township) — listing ဘက်တွင် ILIKE သာ ·
--       ads/ai ဘက် equality က `idx_properties_list` နှင့် seq scan ဖြင့်
--       လုံလောက်သည် (facet UNION များက seq scan ဖြစ်သည်)
--    6. idx_properties_region (region) — township ကဲ့သို့ပင် (listing ILIKE ·
--       eq. သုံးသော report query များက `idx_properties_list` · facets seq)
--  ⚠️ warn — `idx_properties_ward (ward_village)` ကို ဤ migration တွင်
--     မ ဖျက်ပါ — listing ILIKE ဖြစ်သော်လည်း `public/ai.js:166` `ward_village=$`
--     ဟူသော equality သုံးသော ကြောင့်ဖြစ်သည်။
--  ဖျက်ပါက သေခြာစစ်ရန် — deploy ပြီးနောက် properties write/query တိုင်းကို
--     monitor လုပ်ပြီး EXPLAIN (ANALYZE, BUFFERS) ဖြင့် plan ကို ပြန်စစ်ပါ။
--     dev DB တွင် properties ၁၃ row သာ ရှိသဖြင့် idx_scan အရေအတွက်က
--     သုံးမသုံး ကို မ ဆုံးဖြတ်နိုင်ပါ (EXPLAIN သည် 50k-row run တွင် စစ်ခဲ့သည်)။
-- ============================================================

DROP INDEX IF EXISTS idx_properties_active;
DROP INDEX IF EXISTS idx_properties_status;
DROP INDEX IF EXISTS idx_properties_facets;
DROP INDEX IF EXISTS idx_properties_street;
DROP INDEX IF EXISTS idx_properties_township;
DROP INDEX IF EXISTS idx_properties_region;
