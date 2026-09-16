-- 006: Link inquiries to customer accounts — inquiry history on /account
ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_inquiries_user ON inquiries (user_id, created_at DESC);