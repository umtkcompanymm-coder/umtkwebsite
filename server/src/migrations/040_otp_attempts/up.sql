-- ============================================================
--  🔐 OTP code တစ်ခုအတွက် မှားယွင်း ကြိုးစားမှု အရေအတွက် (per-code limit)
--  · ၃ ကြိမ် ပြည့်လျှင် ကုဒ်ကို ဖျက် (routes/auth.js → bumpOtpAttempts)
--  · schema.sql သည် canonical ဖြစ်သော်လည်း လက်ရှိ DB များတွင် ensureSetup မ ပြန် run သဖြင့်
--    migration အဖြစ် ထည့်ထားသည် (idempotent — ထပ် run လျှင် အန္တရာယ် မ ရှိ)
-- ============================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_attempts INTEGER NOT NULL DEFAULT 0;
