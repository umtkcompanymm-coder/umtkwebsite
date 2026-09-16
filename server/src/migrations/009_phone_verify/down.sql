-- 009 rollback
ALTER TABLE users DROP COLUMN IF EXISTS otp_last_channel;
