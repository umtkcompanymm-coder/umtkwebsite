-- ============================================================
--  035 — ဆူပါ အက်ဒမင် (Super Admin) + IP Ban
--
--  ① users.role CHECK တွင် 'superadmin' ထည့် — ဆူပါ အက်ဒမင်သည် admin ၏
--     ခွင့်ပြုချက်အားလုံး ရပြီး Security (IP Ban · alert email/threshold) ကို
--     သီးသန့် စီမံနိုင်သည် (shared/roles.js)
--  ② ip_bans — Admin Panel → Super Admin → Security မှ ပိတ်သည့် IP/CIDR စာရင်း
--     · သက်တမ်းကုန်လျှင် middleware က အလိုအလျောက် လျစ်လျူရှုသည် (expires_at)
-- ============================================================

-- ① role constraint (PostgreSQL auto-name — users_role_check)
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('superadmin','admin','manager','staff','viewer','agent','customer'));

-- ② IP bans
CREATE TABLE IF NOT EXISTS ip_bans (
  id SERIAL PRIMARY KEY,
  ip TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ip_bans_expires ON ip_bans (expires_at);
