// ⚙️ routes/plots/list.js — plots.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { bust, loadFieldOptions, loadRows, logActivity, query } from './shared.js';

const router = Router();

router.get('/', async (req, res) => {
  const rows = (await loadRows()) || [];
  const fieldOptions = await loadFieldOptions();
  res.json({
    sets: rows.map((r) => ({
      id: r.set_id,
      kind: r.kind,
      label: r.label,
      count: Number(r.feature_count) || 0,
      labelField: r.label_field || null,
      labelFields: Array.isArray(r.label_fields) ? r.label_fields : null,
      fields: fieldOptions[r.set_id] || [],
      sampleLabel: r.sample_label || '',
      minZoom: r.min_zoom == null ? null : Number(r.min_zoom),
      maxZoom: r.max_zoom == null ? null : Number(r.max_zoom),
      hash: r.content_hash || '',
      style: r.style || {},
      source: r.source || {},
      updatedAt: r.updated_at || null,
    })),
  });
});

router.delete('/', async (req, res) => {
  const r = await query(`DELETE FROM plot_layers`);
  bust();
  await logActivity(req.user, 'clear_plot_layers', 'plots', null, { count: r.rowCount });
  res.json({ ok: true, removed: r.rowCount });
});

export default router;
