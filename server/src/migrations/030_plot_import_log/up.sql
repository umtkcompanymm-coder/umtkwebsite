-- ============================================================
--  030 — 🗺 QGIS import မှတ်တမ်း + တစ်ချက်နှိပ် rollback
-- ------------------------------------------------------------
--  နောက်ခံ:
--   · Admin က QGIS export (zip/ဖိုဒါ) တင်သည့်အခါ အရင် layer များ
--     အစားထိုး/ဖျက်ခံရနိုင်သည် — မှားတင်မိလျှင် ပြန်ရနိုင်ရန်
--     import **မလုပ်မီ** snapshot (plot_layers ဇယား အပြည့်အစုံ) သိမ်းသည်။
--   · snapshot ကို `plot_layers_backup` ဇယားထဲ raw rows (geojson အပါ)
--     copy လုပ်၍ log row နှင့် ချိတ်သည် — restore သည် ဇယား အလုံးစုံ
--     ထို rows ဖြင့် အစားထိုးသည် (style/label ချိန်ညှိမှုများ အပါ)။
--
--  သိမ်းသည့် အချက်အလက် (ဘယ်သူ · ဘယ်အချိန် · ဘယ် layer):
--   · user_id/username — ဘယ် Admin က တင်သည်
--   · export_root — QGIS export ဖိုဒါ အမည် (qgis2web_2026_09_25-…)
--   · layer_ids[]/layer_count — သွင်းလိုက်သည့် layer (set_id) များ
--   · plot_count — အကွက် စုစုပေါင်း
--   · snapshot_at — အချိန်
--
--  ကန့်သတ်ချက် — snapshot နောက်ဆုံး N (default 5) ခုသာ ထားသည်
--  (geojson ကြီးသဖြင့် DB အရွယ်အစား ထိန်းရန်) — အဟောင်းများ auto ဖျက်။
-- ============================================================

CREATE TABLE IF NOT EXISTS plot_import_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL DEFAULT '',
  export_root TEXT NOT NULL DEFAULT '',
  layer_ids TEXT[] NOT NULL DEFAULT '{}',
  layer_count INTEGER NOT NULL DEFAULT 0,       -- တင်မည့် layer အရေအတွက်
  plot_count INTEGER NOT NULL DEFAULT 0,        -- တင်မည့် အကွက် အရေအတွက်
  -- snapshot ၏ မူလအခြေ (import မလုပ်မီ ဇယားထဲ ရှိနေသည့် အရေအတွက်) —
  -- rollback လုပ်လျှင် ဤအရေအတွက် ပြန်ရမည် (0 = ဗလာ အခြေ ပြန်ရမည်)
  snapshot_layers INTEGER NOT NULL DEFAULT 0,
  snapshot_plots INTEGER NOT NULL DEFAULT 0,
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- rollback လုပ်ပြီးလျှင် မှတ် — snapshot တစ်ခါသုံး (null = ပြန်ရသေး)
  restored_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_plot_import_log_at ON plot_import_log (snapshot_at DESC);

-- snapshot storage — plot_layers ၏ အပြည့်အစုံ copy (restore လုပ်ချိန် အတိအကျ ပြန်ရစေရန်)
-- ဇယား ပုံစံ ကိုက်အောင် columns များသည် plot_layers (migration 025+026) နှင့် တူသည်။
CREATE TABLE IF NOT EXISTS plot_layers_backup (
  log_id INTEGER NOT NULL REFERENCES plot_import_log(id) ON DELETE CASCADE,
  set_id        TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'plot',
  label         TEXT NOT NULL DEFAULT '',
  label_field   TEXT,
  sample_label  TEXT NOT NULL DEFAULT '',
  min_zoom      INTEGER,
  max_zoom      INTEGER,
  visible       BOOLEAN NOT NULL DEFAULT TRUE,
  style         JSONB NOT NULL DEFAULT '{}'::jsonb,
  bbox          JSONB,
  feature_count INTEGER NOT NULL DEFAULT 0,
  content_hash  TEXT NOT NULL DEFAULT '',
  source        JSONB NOT NULL DEFAULT '{}'::jsonb,
  geojson       JSONB NOT NULL,
  label_fields  JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_plot_layers_backup_log ON plot_layers_backup (log_id);
