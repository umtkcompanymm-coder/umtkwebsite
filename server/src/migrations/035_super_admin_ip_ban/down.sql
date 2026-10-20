-- 035 rollback — ip_bans ဖျက် · superadmin အကောင့်များကို admin သို့ ပြောင်းပြီး
-- role CHECK ကို အဟောင်း စာရင်းသို့ ပြန်ထားသည် (superadmin row ကျန်နေလျှင် constraint ကျမည်)
DROP INDEX IF EXISTS idx_ip_bans_expires;
DROP TABLE IF EXISTS ip_bans;

UPDATE users SET role = 'admin' WHERE role = 'superadmin';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin','manager','staff','viewer','agent','customer'));
