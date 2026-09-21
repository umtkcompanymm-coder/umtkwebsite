-- ============================================================
--  021 — Content i18n (English / 中文 ဘာသာပြန် ကော်လံ)
-- ------------------------------------------------------------
--  မူရင်း ကော်လံများ (title/description/…) သည် မြန်မာ မူရင်း — မထိပါ။
--  ဘာသာပြန်များကို `i18n` JSONB ထဲ သီးသန့် သိမ်းသည်:
--    { "en": { "title": "…" }, "zh": { "title": "…" } }
--  ထို့ကြောင့် English/中文 ဖြည့်ခြင်းက မြန်မာစာ ကို လုံးဝ မပြောင်းပါ။
--  (server/src/lib/i18n.js — sanitize/localize helpers)
-- ============================================================

ALTER TABLE properties ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE testimonials ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE chatbot_faqs ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS i18n JSONB NOT NULL DEFAULT '{}'::jsonb;
