// ⚙️ routes/plots/style.js — plots.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { APPEARANCE_FIELDS, LABEL_FIELD_RE, MAX_LABEL_FIELDS, MAX_LAYER_LABEL, SIZE_FIELDS, applyAppearancePatch, bust, clampNum, hasNoAppearanceField, loadRows, logActivity, normLabelFields, q1 } from './shared.js';

const router = Router();

router.patch('/style', async (req, res) => {
  const b = req.body || {};
  if (hasNoAppearanceField(b)) return res.status(400).json({ error: 'ပြောင်းလဲရန် တန်ဖိုး မပါပါ' });
  // ⚠️ တစ်ကြိမ် အရင် စစ် — တစ်ခုခု မမှန်လျှင် **ဘယ် layer မှ မထိ** (တစ်ဝက် တစ်ပြတ် မဖြစ်စေရ)
  const probe = applyAppearancePatch({}, b);
  if (!probe.ok) return res.status(400).json({ error: probe.error });

  const rows = (await loadRows()) || [];
  const scope = b.scope === 'plot' || b.scope === 'area' ? b.scope : 'all';
  const ids = Array.isArray(b.ids)
    ? b.ids.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim())
    : null;
  const targets = rows.filter((r) => (ids && ids.length
    ? ids.includes(r.set_id)
    : scope === 'all' ? true : r.kind === scope));
  if (!targets.length) return res.status(400).json({ error: 'ချိန်ညှိရန် QGIS layer မတွေ့ပါ' });

  for (const row of targets) {
    const applied = applyAppearancePatch(row.style, b);
    if (!applied.ok) return res.status(400).json({ error: `${row.set_id} — ${applied.error}` });
    await q1(
      `UPDATE plot_layers SET style = $2, updated_at = now() WHERE set_id = $1`,
      [row.set_id, JSON.stringify(applied.style)]
    );
  }
  bust();
  await logActivity(req.user, 'update_plot_layers_style_bulk', 'plots', null, {
    scope,
    ids: targets.map((r) => r.set_id),
    fields: APPEARANCE_FIELDS.filter((k) => b[k] !== undefined),
  });
  res.json({ ok: true, updated: targets.length, ids: targets.map((r) => r.set_id) });
});

router.patch('/:id/style', async (req, res) => {
  const id = String(req.params.id || '');
  const row = await q1(`SELECT set_id, style, label_field, label_fields FROM plot_layers WHERE set_id = $1`, [id]);
  if (!row) return res.status(404).json({ error: 'မတွေ့ပါ' });
  const b = req.body || {};
  let style = { ...(row.style || {}) };
  const zoom = {};
  let touched = false;
  let labelFields; // undefined = မထိ · null = ဖျက် (import အတိုင်း) · string[] = သတ်မှတ်

  // နံပါတ် ပြရန် ကော်လံ များ — ဥပမာ ["Plot_No", "__area_sqft"] (ဧရိယာ အတုအယောက် key ပါဝင်)
  if (b.labelFields !== undefined) {
    const norm = normLabelFields(b.labelFields);
    if (norm === undefined) {
      return res.status(400).json({ error: `labelFields — ကော်လံ ${MAX_LABEL_FIELDS} ခု အထိ ခွင့်ပြုသည် (ကော်လံ နာမည် ပုံစံ မမှန်)` });
    }
    labelFields = norm;
    touched = true;
  }
  // label တစ်ကော်လံသာ — `labelField: 'Ward'` (ဗလာ ဖြစ်လျှင် import အတိုင်း ပြန်)
  let labelField;
  if (b.labelField !== undefined) {
    const key = String(b.labelField ?? '').trim();
    if (key && !LABEL_FIELD_RE.test(key) && !SIZE_FIELDS.includes(key)) {
      return res.status(400).json({ error: 'labelField — ကော်လံ နာမည် ပုံစံ မမှန်' });
    }
    labelField = key || row.label_field || null;
    touched = true;
  }

  // 🎨 အသွင်အပြင် အားလုံး (fill · အဖြည့် ပုံစံ · stroke · အထူ · နံပါတ် အရောင်/အရွယ် · halo) —
  // lib/plotStylePatch.js မှ စစ်သည် (အုပ်စု တစ်ပြိုင်နက် ချိန်သည့် route နှင့် တူညီရန်)
  const applied = applyAppearancePatch(style, b);
  if (!applied.ok) return res.status(400).json({ error: applied.error });
  style = applied.style;
  if (applied.touched) touched = true;

  // ⚠️ ဗလာ (`''` / null) = **ဖျက်လိုခြင်း** — `Number('')` က 0 ဖြစ်သဖြင့် clampNum ကို တိုက်ရိုက်
  // မပေးရ (ပေးလျှင် max_zoom = 0 ဖြစ်၍ အကွက် လုံးဝ မပေါ်တော့ပါ — ပြဿနာ 2026-09-29:
  // ‟Zoom ဆွဲရင်း နီးလာရင် အကွက် ပျောက်တယ်” ကို UI မှ ပြန်မဖျက် နိုင်ခဲ့)
  const blank = (v) => v === null || v === '' || v === undefined;
  if (b.minZoom !== undefined) zoom.min = blank(b.minZoom) ? null : clampNum(b.minZoom, 0, 22);
  if (b.maxZoom !== undefined) zoom.max = blank(b.maxZoom) ? null : clampNum(b.maxZoom, 0, 22);

  // flag ဖြင့် ခွဲသည် — `null` (ဖျက်) နှင့် `key မပါ` (မထိ) ကို ခွဲနိုင်ရန် (COALESCE က null ကို ဖျက်ပေးမည် မဟုတ်)
  const hasMin = zoom.min !== undefined;
  const hasMax = zoom.max !== undefined;
  const nextMin = hasMin && zoom.min !== null ? Math.trunc(zoom.min) : null;
  const nextMax = hasMax && zoom.max !== null ? Math.trunc(zoom.max) : null;
  if (hasMin || hasMax) touched = true;
  // min ≤ max စစ် (ဖျက်လိုက်သည့် တန်ဖိုး ကို row ရှိရင်းစွဲဖြင့် နှိုင်း)
  if (hasMin || hasMax) {
    const cur = (await loadRows())?.find((r) => r.set_id === id);
    const effMin = hasMin ? nextMin : (cur?.min_zoom == null ? null : Number(cur.min_zoom));
    const effMax = hasMax ? nextMax : (cur?.max_zoom == null ? null : Number(cur.max_zoom));
    if (effMin != null && effMax != null && effMin > effMax) {
      return res.status(400).json({ error: `minZoom (${effMin}) > maxZoom (${effMax}) ဖြစ်နေသည်` });
    }
  }
  // 🏷 **layer အမည်** — QGIS မှ ပါလာသည့် `DagonSeikkan_2` ကဲ့သို့ အမည်ကို Admin က လိုသလို ပြောင်းနိုင်ရန်
  // (အမည်သာ ပြောင်း · set_id / geojson / အကွက် ဒေတာ လုံးဝ မ ထိ)
  let layerLabel; // undefined = မထိ · string = အမည် အသစ်
  if (b.label !== undefined) {
    // နေရာလွတ် များကို တစ်ခုတည်း ချုံ့ + ပတ်လည် ဖြတ် (legend တွင် လှပရန်) · ထိန်းချုပ် စာလုံး ဖျက်
    const name = String(b.label ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
    if (!name) return res.status(400).json({ error: 'layer အမည် ဗလာ ဖြစ်နေသည်' });
    if (name.length > MAX_LAYER_LABEL) {
      return res.status(400).json({ error: `layer အမည် ${MAX_LAYER_LABEL} စာလုံး ကျော်နေသည်` });
    }
    layerLabel = name;
    touched = true;
  }

  const visible = b.visible !== undefined ? (b.visible === true || b.visible === 'true') : undefined;
  if (!touched && visible === undefined) return res.status(400).json({ error: 'ပြောင်းလဲရန် တန်ဖိုး မပါပါ' });

  // label_fields — null ပေးလျှင် NULL သို့ ပြန် (COALESCE မသုံးနိုင် — ဖျက်လိုခြင်း ရည်ရွယ်ချက် ရှိသည်)
  const lfParam = labelFields === undefined ? undefined : labelFields === null ? null : JSON.stringify(labelFields);
  const updated = await q1(
    `UPDATE plot_layers SET
       style = $2,
       min_zoom = CASE WHEN $3::boolean THEN $4::integer ELSE min_zoom END,
       max_zoom = CASE WHEN $5::boolean THEN $6::integer ELSE max_zoom END,
       visible = COALESCE($7, visible),
       label_field = COALESCE($8, label_field),
       label_fields = CASE WHEN $9::boolean THEN $10::jsonb ELSE label_fields END,
       label = COALESCE($11, label),
       updated_at = now()
     WHERE set_id = $1
     RETURNING set_id, label, min_zoom, max_zoom, visible, style, label_field, label_fields`,
    [
      id,
      JSON.stringify(style),
      hasMin,
      hasMin ? nextMin : null,
      hasMax,
      hasMax ? nextMax : null,
      visible === undefined ? null : visible,
      labelField ?? null,
      lfParam !== undefined,
      lfParam === undefined ? null : lfParam,
      layerLabel ?? null,
    ]
  );
  bust();
  await logActivity(req.user, 'update_plot_layer_style', 'plots', id, {
    style,
    zoom: hasMin || hasMax ? { min: hasMin ? nextMin : undefined, max: hasMax ? nextMax : undefined } : undefined,
    visible,
    labelFields: labelFields ?? undefined,
    labelField,
    label: layerLabel,
  });
  res.json({
    ok: true,
    set: {
      id: updated.set_id,
      label: updated.label || '',
      minZoom: updated.min_zoom == null ? null : Number(updated.min_zoom),
      maxZoom: updated.max_zoom == null ? null : Number(updated.max_zoom),
      visible: updated.visible,
      style: updated.style || {},
      labelField: updated.label_field || null,
      labelFields: Array.isArray(updated.label_fields) ? updated.label_fields : null,
    },
  });
});

export default router;
