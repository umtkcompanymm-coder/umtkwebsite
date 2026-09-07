-- 005 — Remember Device (OTP/2FA ခဏခဏ မမေးရအောင်)
-- verify-otp အောင်မြင်လျှင် ထုတ်ပေးသော 30 ရက် ကိရိယာ token များ (hashed)
CREATE TABLE IF NOT EXISTS device_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  user_agent VARCHAR(300) DEFAULT '',
  ip VARCHAR(100) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_device_tokens_expiry ON device_tokens(expires_at);
