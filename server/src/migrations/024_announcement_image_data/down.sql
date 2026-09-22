-- Rollback 024 — ကြော်ငြာ ပုံ၏ DB မိတ္တူ ကော်လံများ ဖျက်
-- (မူရင်း `image` URL ကော်လံကို မထိ — disk ပေါ်ရှိ ဖိုင်များလည် မထိ)
ALTER TABLE announcements DROP COLUMN IF EXISTS image_data;
ALTER TABLE announcements DROP COLUMN IF EXISTS image_mime;
