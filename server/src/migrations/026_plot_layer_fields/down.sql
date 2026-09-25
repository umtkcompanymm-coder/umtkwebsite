-- Rollback 026 — label_fields ကော်လံ ဖျက်
-- (layer များ၏ data/style/zoom မထိ — label သည် import ချိန် ကော်လံ (label_field) သို့ ပြန်ရောက်သည်)
ALTER TABLE plot_layers DROP COLUMN IF EXISTS label_fields;
