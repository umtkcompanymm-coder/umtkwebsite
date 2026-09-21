-- Rollback 021 — ဘာသာပြန် ကော်လံများ ဖျက် (မြန်မာ မူရင်း ကော်လံများ မထိ)
ALTER TABLE properties DROP COLUMN IF EXISTS i18n;
ALTER TABLE knowledge DROP COLUMN IF EXISTS i18n;
ALTER TABLE announcements DROP COLUMN IF EXISTS i18n;
ALTER TABLE testimonials DROP COLUMN IF EXISTS i18n;
ALTER TABLE chatbot_faqs DROP COLUMN IF EXISTS i18n;
ALTER TABLE plans DROP COLUMN IF EXISTS i18n;
ALTER TABLE settings DROP COLUMN IF EXISTS i18n;
