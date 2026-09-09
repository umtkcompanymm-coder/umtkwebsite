-- 011 rollback — plans table + users.plan_id ပြန်ဖျက်
DROP INDEX IF EXISTS idx_users_plan_id;
ALTER TABLE users DROP COLUMN IF EXISTS plan_id;
DROP TABLE IF EXISTS plans;