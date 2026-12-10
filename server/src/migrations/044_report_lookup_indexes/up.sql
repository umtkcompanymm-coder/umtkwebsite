-- ============================================================
-- 044 — ⚡ report/client lookup အတွက် index ၃ ခု (N× full scan ဖြေ)
-- ------------------------------------------------------------
--  ဘာကြောင့်လဲ — report/page query ၃ ခုသည် row တစ်ခုစီအတွက် ဇယားတစ်ခုလုံးကို ဖတ်နေခဲ့သည်:
--   ① routes/reports.js `/agents` · routes/agents.js · lib/reportQueries.js
--       `SELECT COUNT(*) FROM properties p2 WHERE p2.is_active=true AND p2.agent_name = a.name`
--       ⇒ properties.agent_name တွင် index မ ရှိ ⇒ agent တစ်ယောက်စီအတွက် seq scan
--   ② routes/reports.js `/agents` · routes/agents.js
--       `SELECT COUNT(*) FROM ads ad WHERE ad.agent_name = a.name`
--       ⇒ ads.agent_name တွင် index မ ရှိ (idx_ads_property က property_id သာ)
--   ③ routes/clients.js · routes/reports.js `/clients`
--       `SELECT COUNT(*) FROM follow_ups f WHERE f.client_id = c.id AND f.status='pending'`
--       ⇒ follow_ups တွင် index ၃ ခု (due_date · assigned_to,status · status) ရှိသော်လည်
--          client_id ဖြင့် စသည့် index မ ရှိ ⇒ client row တစ်ခုစီအတွက် seq scan
--  ⇒ properties(agent_name) partial (is_active) · ads(agent_name) · follow_ups(client_id, status)
--  ⚠️ migration runner က BEGIN/COMMIT အတွင်း run သဖြင့် `CONCURRENTLY` မ သုံးရ —
--     ဇယား ၃ ခုသည် row အနည်းငယ်သာ ဖြစ်သဖြင့် index ဖန်တီးချိန် lock ခဏသာ (no-op လျှင် ချက်ချင်း)။
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_properties_agent_name ON properties (agent_name) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_ads_agent_name ON ads (agent_name);
CREATE INDEX IF NOT EXISTS idx_followups_client_status ON follow_ups (client_id, status);
