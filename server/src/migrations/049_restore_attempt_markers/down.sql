-- 049 down — remove durable restore attempt markers
DROP INDEX IF EXISTS idx_restore_attempt_markers_created_at;
DROP TABLE IF EXISTS restore_attempt_markers;
