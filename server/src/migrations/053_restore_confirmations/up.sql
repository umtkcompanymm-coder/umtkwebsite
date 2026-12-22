-- 053 — Durable restore confirmation state for multi-instance safety
-- ---------------------------------------------------------------
-- Restore confirmation tokens are persisted here so that a restore
-- prepared by one application instance can be confirmed by another.
-- Only a SHA-256 hash of the high-entropy token is stored.

CREATE TABLE IF NOT EXISTS restore_confirmations (
  token_hash     TEXT PRIMARY KEY,
  -- No foreign keys to users/backups: restore replaces rows in those tables,
  -- and must not cascade-delete active confirmations or consumed audit rows.
  user_id        INTEGER NOT NULL,
  restore_kind   TEXT NOT NULL,
  backup_id      INTEGER,
  staged_path    TEXT,
  staging_dir    TEXT NOT NULL,
  replaced_dir   TEXT,
  original_name  TEXT,
  staged_files   JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL,
  consumed_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_restore_confirmations_user
  ON restore_confirmations (user_id);

CREATE INDEX IF NOT EXISTS idx_restore_confirmations_expires
  ON restore_confirmations (expires_at);

CREATE INDEX IF NOT EXISTS idx_restore_confirmations_consumed
  ON restore_confirmations (consumed_at);