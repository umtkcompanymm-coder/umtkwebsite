-- Rollback 025 — QGIS မြေပုံ layer ဇယား ဖျက်
-- (build-time bundle (client/public/plots/) မထိ — ၎င်းသည် ယခင်အတိုင်း ဆက်လည်ပတ်သည်)
DROP TABLE IF EXISTS plot_layers;
