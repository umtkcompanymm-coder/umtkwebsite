-- 050 — Durable cloud backup attempt claims for idempotency and recovery
-- ---------------------------------------------------------------
-- Each cloud backup attempt is identified by a stable idempotency key
-- (derived from backup_id + a caller-provided or generated nonce).
-- The claim table provides atomic cross-process claim acquisition,
-- lease-based stale recovery, and durable result storage.

CREATE TABLE IF NOT EXISTS cloud_backup_attempts (
  idempotency_key  TEXT PRIMARY KEY,
  attempt_id       TEXT NOT NULL,
  backup_id        INTEGER,
  status           TEXT NOT NULL DEFAULT 'claimed',
  attempt_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '10 minutes',
  result_json      JSONB,
  error_text       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cloud_backup_attempts_status
  ON cloud_backup_attempts (status);

CREATE INDEX IF NOT EXISTS idx_cloud_backup_attempts_lease
  ON cloud_backup_attempts (lease_expires_at);
