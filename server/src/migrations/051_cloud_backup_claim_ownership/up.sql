-- 051 — Claim ownership fencing and completion evidence
-- ---------------------------------------------------------------
-- Adds owner_token for fencing stale processes and upload_completed_at
-- for distinguishing incomplete from completed uploads.

ALTER TABLE cloud_backup_attempts
  ADD COLUMN IF NOT EXISTS owner_token TEXT,
  ADD COLUMN IF NOT EXISTS upload_completed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_cloud_backup_attempts_owner
  ON cloud_backup_attempts (owner_token);