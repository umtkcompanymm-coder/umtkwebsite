-- 029 down — lead unlock (credit) စနစ် ဖျက်
DROP INDEX IF EXISTS idx_lead_unlocks_agent;
DROP INDEX IF EXISTS idx_lead_unlocks_pair;
DROP TABLE IF EXISTS lead_unlocks;
ALTER TABLE users DROP COLUMN IF EXISTS credit_balance;
