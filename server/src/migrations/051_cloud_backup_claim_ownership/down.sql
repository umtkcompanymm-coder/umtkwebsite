ALTER TABLE cloud_backup_attempts
  DROP COLUMN IF EXISTS owner_token,
  DROP COLUMN IF EXISTS upload_completed_at;

DROP INDEX IF EXISTS idx_cloud_backup_attempts_owner;