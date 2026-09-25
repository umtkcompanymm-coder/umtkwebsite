-- 027 down — assigned_to/assigned_at ကော်လံ များ နှင့် index ဖျက်
DROP INDEX IF EXISTS idx_inquiries_assigned;
ALTER TABLE inquiries DROP COLUMN IF EXISTS assigned_at;
ALTER TABLE inquiries DROP COLUMN IF EXISTS assigned_to;
