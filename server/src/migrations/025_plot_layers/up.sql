-- ============================================================
--  025 — QGIS မြေပုံ layer များ (Admin upload → App မြေပုံ)
-- ------------------------------------------------------------
--  ပြဿနာ: QGIS export (qgis2web) ကို မြေပုံပေါ် ပြရန် `npm run plots:import`
--  (CLI) ဖြင့်သာ ထည့်နိုင်သည် → client bundle ထဲ ရေး၍ deploy ပြန်ရသည်။
--  Admin က ကိုယ်တိုင် (production တွင်ပါ) မတင်နိုင်။
--
--  ဖြေရှင်း: export ကို Admin မှ zip အဖြစ် တင်လျှင် server က parse (lib/qgisExport.js) ၍
--  ဤဇယားတွင် သိမ်းသည် · route/plots.js က
--    · GET /plots/index.json          → client PlotsLayer ဖတ်သည့် index (DB ထဲ row ရှိမှသာ)
--    · GET /plots/<set_id>.geojson    → polygon data
--  အဖြစ် ကျွေးသည် (DB တွင် မရှိလျှင် build-time bundle ကို ဆက်ကျွေး — ယခင်အတိုင်း)။
--
--  `source` — { file, export, by, at } (ဘယ် export/ဘယ်သူ/ဘယ်အချိန်)
--  `content_hash` — client က `?v=<hash>` ဖြင့် ဆွဲသဖြင့် browser cache အဟောင်း မပေါ်စေရ
-- ============================================================

CREATE TABLE IF NOT EXISTS plot_layers (
  id            SERIAL PRIMARY KEY,
  set_id        TEXT NOT NULL UNIQUE,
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
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_plot_layers_kind ON plot_layers(kind);
