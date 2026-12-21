DROP INDEX IF EXISTS idx_cloud_backup_attempts_telegram_random_id;

ALTER TABLE cloud_backup_attempts
  DROP COLUMN IF EXISTS telegram_random_id;