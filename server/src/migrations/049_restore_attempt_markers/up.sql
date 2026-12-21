-- 049 — Durable restore attempt markers for PostgreSQL COMMIT outcome reconciliation
-- ---------------------------------------------------------------
-- Each restore attempt that reaches performRestore() can write a marker row
-- inside the same database transaction as the restored application data.
-- The marker exists only when that transaction committed. A rolled-back
-- transaction leaves no committed marker.
--
-- This table is intentionally excluded from backup restore TABLES. Restore
-- must never delete, overwrite, or restore its own recovery evidence.

CREATE TABLE IF NOT EXISTS restore_attempt_markers (
  attempt_id     TEXT PRIMARY KEY,
  restore_kind   TEXT NOT NULL,
  backup_id      INTEGER,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  committed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  outcome        TEXT NOT NULL DEFAULT 'committed'
);

CREATE INDEX IF NOT EXISTS idx_restore_attempt_markers_created_at
  ON restore_attempt_markers (created_at);
