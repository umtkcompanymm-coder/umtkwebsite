-- 028 down — ခွဲပေးသူ (assigned_by) နှင့် လက်ခံချိန် (accepted_at) ကော်လံများ ဖျက်
DROP INDEX IF EXISTS idx_inquiries_accepted;
ALTER TABLE inquiries DROP COLUMN IF EXISTS accepted_at;
ALTER TABLE inquiries DROP COLUMN IF EXISTS assigned_by;
