-- 052 — Telegram MTProto durable random_id for idempotent backup publication
-- -----------------------------------------------------------------------
-- Stores the 64-bit random_id used for messages.sendMedia idempotency so that
-- the same logical backup attempt reuses exactly one ID across retries,
-- restarts, concurrent workers, and response-loss recovery. BIGINT is used
-- because the value is a 64-bit integer and must never pass through an unsafe
-- JavaScript Number.

ALTER TABLE cloud_backup_attempts
  ADD COLUMN IF NOT EXISTS telegram_random_id BIGINT;

-- Uniqueness: two distinct logical attempts must never share a Telegram
-- random_id. NULLs are allowed (Bot API / non-MTProto attempts) and do not
-- violate uniqueness under PostgreSQL's NULL-distinct semantics.
CREATE UNIQUE INDEX IF NOT EXISTS idx_cloud_backup_attempts_telegram_random_id
  ON cloud_backup_attempts (telegram_random_id)
  WHERE telegram_random_id IS NOT NULL;