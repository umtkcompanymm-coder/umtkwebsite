-- Security alerts sent (cooldown to avoid spam)
CREATE TABLE IF NOT EXISTS security_alerts_sent (
  id SERIAL PRIMARY KEY,
  ip TEXT NOT NULL,
  action TEXT NOT NULL,
  count_at_alert INTEGER NOT NULL DEFAULT 0,
  last_alerted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  details JSONB,
  UNIQUE (ip, action)
);
CREATE INDEX IF NOT EXISTS idx_security_alerts_sent_ip ON security_alerts_sent (ip);
CREATE INDEX IF NOT EXISTS idx_security_alerts_sent_action ON security_alerts_sent (action);
