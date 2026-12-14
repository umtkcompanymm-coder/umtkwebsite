// ⚙️ routes/plots/ingest.js — plots.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { DATA_ROUTES, MAX_PART_FILES, MAX_UPLOAD_FILES, MAX_ZIP_MB, assemble, buildManualLayer, bust, closeSession, listImportLog, loadRows, logActivity, openSession, partUpload, q1, rollbackToSnapshot, runImport, savePart, saveRows, sessionFail, statusOf, uploadMem } from './shared.js';

const router = Router();

router.post('/import', uploadMem.fields([{ name: 'file', maxCount: 1 }, { name: 'files', maxCount: MAX_UPLOAD_FILES }]), async (req, res, next) => {
  try {
    return await runImport(req, res, {
      zip: (req.files?.file || [])[0] || null,
      loose: req.files?.files || [],
    });
  } catch (e) {
    if (e?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: `zip အရွယ်အစား ${MAX_ZIP_MB}MB ကျော်နေသည်` });
    next(e);
  }
});

router.post('/import/session', async (req, res, next) => {
  try {
    res.json({ ok: true, session: await openSession(req.body || {}, req.user) });
  } catch (e) {
    sessionFail(res, e, next);
  }
});

router.get('/import/session/:id', async (req, res, next) => {
  try {
    res.json({ ok: true, session: await statusOf(req.params.id) });
  } catch (e) {
    sessionFail(res, e, next);
  }
});

router.post('/import/session/:id/part/:index', partUpload.fields([{ name: 'chunk', maxCount: 1 }, { name: 'files', maxCount: MAX_PART_FILES }]), async (req, res, next) => {
  try {
    const session = await savePart(req.params.id, req.params.index, {
      chunk: (req.files?.chunk || [])[0] || null,
      files: req.files?.files || [],
    });
    res.json({ ok: true, session });
  } catch (e) {
    sessionFail(res, e, next);
  }
});

router.post('/import/session/:id/commit', async (req, res, next) => {
  try {
    const { zip, loose } = await assemble(req.params.id);
    await runImport(req, res, { zip, loose });
    if (String(req.body?.dry || '') !== '1') await closeSession(req.params.id);
  } catch (e) {
    sessionFail(res, e, next);
  }
});

router.delete('/import/session/:id', async (req, res, next) => {
  try {
    res.json({ ok: true, closed: await closeSession(req.params.id) });
  } catch (e) {
    next(e);
  }
});

router.post('/manual', async (req, res) => {
  const b = req.body || {};
  const built = buildManualLayer(b, { by: req.user?.username || '' });
  if (built.error) return res.status(400).json({ error: built.error });

  const previewOnly = String(b.dry || '') === '1';
  if (previewOnly) {
    const s = built.set;
    return res.json({
      ok: true,
      preview: true,
      warnings: built.warnings,
      name: s.id,
      label: s.label,
      count: s.count,
      hash: s.hash,
      sample: [s.sampleLabel],
    });
  }

  // id ထပ်နေလျှင် `-2`, `-3` … — နာမည်တူ သိမ်းလျှင် အဟောင်း layer မပျောက်စေရ
  const existing = new Set(((await loadRows()) || []).map((r) => r.set_id));
  const baseName = String(b.name ?? '').trim();
  let set = built.set;
  if (existing.has(set.id)) {
    if (baseName) {
      // ပထမ လွတ်သည့် နံပါတ်
      let n = 2;
      while (existing.has(`${baseName}-${n}`) && n <= 99) n++;
      const retry = buildManualLayer({ ...b, name: `${baseName}-${n}` }, { by: req.user?.username || '' });
      if (retry.error) return res.status(400).json({ error: retry.error });
      set = retry.set;
    } else {
      return res.status(400).json({ error: 'နာမည် ထပ်နေသည် — အခြား နာမည် ပေးပါ' });
    }
  }

  await saveRows([set], req);
  bust();
  await logActivity(req.user, 'create_plot_manual', 'plots', set.id, { count: set.count });
  res.json({
    ok: true,
    preview: false,
    warnings: built.warnings,
    set: {
      id: set.id,
      label: set.label,
      kind: set.kind,
      count: set.count,
      hash: set.hash,
      bbox: set.bbox,
      labelField: set.labelField,
      style: set.style,
      minZoom: set.minZoom,
      maxZoom: set.maxZoom,
      visible: true,
      source: set.source,
    },
    indexUrl: DATA_ROUTES,
  });
});

router.get('/import-log', async (req, res) => {
  res.json({ items: await listImportLog() });
});

router.post('/import-log/:id/rollback', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });
    const row = await q1(`SELECT id, username, export_root, restored_at FROM plot_import_log WHERE id = $1`, [id]);
    if (!row) return res.status(404).json({ error: 'မှတ်တမ်း မတွေ့ပါ' });
    if (row.restored_at) return res.status(404).json({ error: 'snapshot အသုံးပြုပြီးသား — ပြန်ခေါက်လို့ မရတော့ပါ' });
    const { restored } = await rollbackToSnapshot(id);
    bust();
    await logActivity(req.user, 'rollback_plot_layers', 'plots', null, { to: id, restored });
    res.json({ ok: true, restored, to: id });
  } catch (e) {
    if (e?.status === 404) return res.status(404).json({ error: e.message });
    next(e);
  }
});

router.delete('/import-log/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });
    const row = await q1(
      `DELETE FROM plot_import_log WHERE id = $1
       RETURNING id, export_root, snapshot_layers, restored_at`,
      [id],
    );
    if (!row) return res.status(404).json({ error: 'မှတ်တမ်း မတွေ့ပါ' });
    await logActivity(req.user, 'delete_plot_import_log', 'plots', null, {
      id: row.id, exportRoot: row.export_root, restored: !!row.restored_at,
    });
    res.json({ ok: true, id: row.id });
  } catch (e) {
    next(e);
  }
});

export default router;
