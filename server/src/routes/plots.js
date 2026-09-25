// ============================================================
//  🗺 QGIS မြေပုံ layer — Admin upload (zip) → App မြေပုံပေါ် ချက်ချင်း
//
//  · serveRoutes (mounted at `/plots` — static client မတိုင်မီ) —
//      GET /plots/index.json        → DB ထဲ ရှိသော layer စာရင်း (PlotsLayer ဖတ်သည့် format)
//      GET /plots/<set_id>.geojson  → polygon data
//      GET /plots/search?q=…        → layer ဒေတာ (Ward · Plot_No စသည်) ကို ရှာသည် —
//                                     ရှာစကွင်း (MapSearchBox) မှ သုံးသည် (layer ကို မဖွင့်ထားလည်း ရ)
//    DB ထဲ row မရှိ (သို့) ဇယား မရှိသေးလျှင် `next()` — build-time bundle
//    (client/public/plots/) ကို ယခင်အတိုင်း ဆက်ကျွေးသည် (လုံးဝ backward compatible)။
//
//  · default (mounted at `/api/plots`) — Admin:
//      GET    /api/plots               → တင်ထားသည့် layer စာရင်း (geojson မပါ)
//      POST   /api/plots/import        → zip (သို့) ဖိုင်များ တိုက်ရိုက် · `dry=1` = preview
//      DELETE /api/plots/:id           → layer တစ်ခု ဖျက်
//      DELETE /api/plots               → တင်ထားသည့် အားလုံး ဖျက် (build bundle ပြန်သုံး)
//
//  QGIS → zip လုပ်နည်း: export ဖိုဒါ (`qgis2web_…`) ကို ညာဖက် click →
//  Send to → Compressed (zipped) folder · ထို zip ကို Admin → မြေပုံ တွင် တင်ပါ။
// ============================================================
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ZipReader, BlobReader, Uint8ArrayWriter, configure } from '@zip.js/zip.js/index-native.js';
import { q1, query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { parseQgisExport, toIndexPayload, MAX_ENTRIES, PLOT_KEY_RE } from '../lib/qgisExport.js';
import { buildManualLayer } from '../lib/manualPlots.js';
import { packLayer, searchPlotLayers } from '../lib/plotSearch.js';
import { APPEARANCE_FIELDS, applyAppearancePatch, clampNum, hasNoAppearanceField, isColor } from '../lib/plotStylePatch.js';

/** `server/src/routes` → repo အောက်ရှိ `client/public/plots` (build-time bundle) */
const BUNDLE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../client/public/plots');

configure({ useWebWorkers: false }); // Node — Web Worker မသုံး (backup.js နှင့် တူ)

/**
 * parse လုပ်ရန် လိုသော စာသားဖိုင်များ —
 *   · `.js`/`.json`/`.geojson` — layer data (`layers/`·`data/`) · style · layers.js
 *   · `index.html` — qgis2web ၏ **Leaflet** export တွင် အရောင် · label · zoom အားလုံး
 *     ဤဖိုင်ထဲသာ ရှိသည် (`styles/`·`layers/` ဖိုဒါ လုံးဝ မရှိ)။
 * ⚠️ ဤဖိုင်များကို **စာသားအဖြစ်သာ ဖတ်၍ regex ဖြင့် ဆွဲထုတ်သည်** — disk ပေါ် မရေး၊
 * browser သို့ ပြန်မပို့ (web-executable အဖြစ် တစ်နေရာမှ မထုတ်သဖြင့် လုံခြုံသည်)။
 */
const TEXT_FILE_RE = /\.(js|json|geojson)$/i;
const isTextEntry = (name) => TEXT_FILE_RE.test(String(name)) || /(^|\/)index\.html$/i.test(String(name).replace(/\\/g, '/'));
/** QGIS export ၏ vendored library/asset ဖိုဒါများ — ဖတ်မထုတ် (memory · အချိန် ချွေတာ) */
const NOISE_DIR_RE = /(^|\/)(js|css|images|img|legend|markers|webfonts|plugins|fonts|resources)\//i;
/**
 * ချွင်းချက် — `css/qgis2web.css` (Leaflet export) သည် vendored library မဟုတ်၊
 * QGIS ကိုယ်တိုင် ရေးသည့် label ဘောင် (halo · text-shadow) ပါသည် — မဖတ်လျှင်
 * အကွက်အရောင်ပေါ် နံပါတ် ဖတ်၍ မရနိုင်ပါ။
 */
const CSS_ALLOW_RE = /(^|\/)qgis2web\.css$/i;
/** ဤ upload တွင် ဖတ်ရမည့် ဖိုင် ဟုတ်/မဟုတ် */
const keepEntry = (name) => {
  const p = String(name || '').replace(/\\/g, '/');
  if (CSS_ALLOW_RE.test(p)) return true;
  return isTextEntry(p) && !NOISE_DIR_RE.test(p);
};

/** zip တစ်ခု၏ အများဆုံး အရွယ်အစား (QGIS export များသည် ~1–3MB သာ) */
const MAX_ZIP_MB = 25;
/** တစ်ကြိမ် တင်လို့ရသည့် ဖိုင် အရေအတွက် (folder upload) */
const MAX_UPLOAD_FILES = 3000;

// memoryStorage — ဖိုင်များကို disk ပေါ် **မရေး** (parse ပြီး DB ထဲသာ သိမ်း)။
// ⚠️ middleware/upload.js ရဲ့ multer ကို မသုံးနိုင်ပါ — ၎င်းက `.js`/`.css`/`.html` များကို
// (web-executable အနေဖြင့်) ပိတ်ထားသည်၊ QGIS export မှာ ထိုဖိုင်များ မဖြစ်မနေ ပါသည်။
// ဤနေရာတွင် ဖိုင်များကို ဖတ်ရုံသာ (execute/serve မလုပ်) ဖြစ်သဖြင့် zip ကို ဖွင့်၍
// layer ၏ data/style ကိုသာ ဆွဲထုတ်သည်။
const uploadMem = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ZIP_MB * 1024 * 1024, files: MAX_UPLOAD_FILES },
});

// ---------------- DB helpers ----------------
const COLUMNS = `set_id, kind, label, label_field, sample_label, min_zoom, max_zoom, visible,
                 style, bbox, feature_count, content_hash, source, geojson, label_fields, updated_at`;

let memCache = { at: 0, sets: null, rows: null }; // data router — request တိုင်း DB မထိတော့ရန်
const TTL_MS = 30000;
// ရှာဖွေမှု အညွှန်း (packLayer ရလဒ်) — request တိုင်း geojson အပြည့် ပြန် parse မလုပ်ရန်
let searchCache = { at: 0, layers: null };
const bust = () => { memCache = { at: 0, sets: null, rows: null }; searchCache = { at: 0, layers: null }; };

/** ဇယား မရှိသေးလျှင် (migration မပြေးရသေး) null — app မကျစေရ */
async function loadRows() {
  try {
    const res = await query(
      `SELECT set_id, kind, label, label_field, sample_label, min_zoom, max_zoom, visible,
              style, bbox, feature_count, content_hash, source, label_fields, updated_at
       FROM plot_layers ORDER BY kind, set_id`
    );
    return res.rows || [];
  } catch (e) {
    if (/plot_layers/.test(e.message)) return null; // ဇယား မရှိ — build bundle ဆက်သုံး
    throw e;
  }
}

async function cachedRows() {
  if (memCache.at && Date.now() - memCache.at < TTL_MS) return memCache.rows;
  const rows = await loadRows();
  memCache = { at: Date.now(), rows };
  return rows;
}

async function saveRows(sets, req) {
  const root = sets[0]?.source?.export || '';
  const keepIds = sets.map((s) => s.id);
  for (const s of sets) {
    await q1(
      `INSERT INTO plot_layers (${COLUMNS})
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, now())
       ON CONFLICT (set_id) DO UPDATE SET
         kind = EXCLUDED.kind, label = EXCLUDED.label, label_field = EXCLUDED.label_field,
         sample_label = EXCLUDED.sample_label, min_zoom = EXCLUDED.min_zoom, max_zoom = EXCLUDED.max_zoom,
         visible = EXCLUDED.visible, style = EXCLUDED.style, bbox = EXCLUDED.bbox,
         feature_count = EXCLUDED.feature_count, content_hash = EXCLUDED.content_hash,
         source = EXCLUDED.source, geojson = EXCLUDED.geojson, label_fields = EXCLUDED.label_fields,
         updated_at = now()`,
      [
        s.id, s.kind, s.label, s.labelField, s.sampleLabel, s.minZoom, s.maxZoom, s.visible !== false,
        JSON.stringify(s.style || {}), s.bbox ? JSON.stringify(s.bbox) : null, s.count, s.hash,
        JSON.stringify({ ...s.source, by: req.user?.username || '', at: new Date().toISOString() }),
        s.geojson,
        // export အသစ် ပြန်တင်လျှင် label ကော်လံ ရွေးချယ်မှုကို QGIS အတိုင်း ပြန်ချိန်
        // (style ကိုလည်း ထိုအတိုင်း ပြန်ချိန်သည် — export သည် source of truth)
        null,
      ]
    );
  }
  // ဤ export မှ မပါတော့သည့် layer များကို ရှင်း (အခြား export မှ layer များကို မထိ)
  if (root) {
    await query(
      `DELETE FROM plot_layers
       WHERE source->>'export' = $1 AND NOT (set_id = ANY($2::text[]))`,
      [root, keepIds]
    );
  }
}

// ---------------- /plots (data) — static မတိုင်မီ ----------------
export const serveRoutes = Router();

/**
 * ရှာဖွေနိုင်သည့် layer အညွှန်း စာရင်း — DB ထဲ row ရှိလျှင် ထိုမှ · မရှိလျှင် build-time bundle
 * (`client/public/plots/`) မှ ဖတ်သည် (index.json ကျွေးသည့် ယုတ္တိနှင့် တူညီမှု ရှိရန်)။
 * `packLayer` ရလဒ်ကို 30s cache လုပ်သည် — query တိုင်း geojson အပြည့် parse မလုပ်ရန်။
 * @returns {Promise<Array>} ရှာဖွေနိုင်သည့် layer စာရင်း (build bundle လည်း မရလျှင် [])
 */
async function searchableLayers() {
  if (searchCache.layers && Date.now() - searchCache.at < TTL_MS) return searchCache.layers;
  let layers = [];
  const rows = (await loadRows()) || [];
  if (rows.length) {
    const gj = await query(`SELECT set_id, geojson FROM plot_layers`);
    const byId = new Map((gj.rows || []).map((r) => [r.set_id, r.geojson]));
    layers = rows.map((r) => packLayer({
      setId: r.set_id,
      label: r.label,
      kind: r.kind,
      minZoom: r.min_zoom,
      maxZoom: r.max_zoom,
      style: r.style,
      geojson: byId.get(r.set_id),
    })).filter(Boolean);
  } else {
    layers = await bundleLayers();
  }
  searchCache = { at: Date.now(), layers };
  return layers;
}

/** build-time bundle (`client/public/plots/index.json` + `<id>.geojson`) မှ layer အညွှန်း */
async function bundleLayers() {
  try {
    const idx = JSON.parse(await fs.readFile(path.join(BUNDLE_DIR, 'index.json'), 'utf8'));
    const out = [];
    for (const s of (idx && idx.sets) || []) {
      const file = String((s && s.file) || '');
      // ⚠️ path traversal မဖြစ်စေရ — ဖိုင် အမည် ပုံစံ တင်းကြပ် စစ်သည်
      if (!s || !s.id || !/^[a-z0-9\u1000-\u109f-]+\.geojson$/i.test(file)) continue;
      try {
        const geojson = JSON.parse(await fs.readFile(path.join(BUNDLE_DIR, file), 'utf8'));
        const layer = packLayer({
          setId: s.id,
          label: s.label,
          kind: s.kind,
          minZoom: s.minZoom,
          maxZoom: s.maxZoom,
          style: s.style,
          geojson,
        });
        if (layer) out.push(layer);
      } catch { /* ဖိုင် တစ်ခု မရ — ကျန်တာ ဆက် */ }
    }
    return out;
  } catch {
    return []; // bundle မရှိ / index မမှန် — ရှာဖွေမှု ဗလာ ပြန် (app မကျစေရ)
  }
}

serveRoutes.get('/index.json', async (req, res, next) => {
  try {
    const rows = (await cachedRows()) || [];
    if (!rows.length) return next(); // build bundle ဆက်ကျွေး
    res.set('Cache-Control', 'no-cache');
    res.type('application/json').send(JSON.stringify(toIndexPayload(rows)));
  } catch (e) {
    console.error('[plots] index', e.message);
    next();
  }
});

/**
 * 🔎 layer ဒေတာ ရှာဖွေမှု — `?q=` (Ward · Plot_No · မည်သည့် property မဆို) · `?limit=`
 * မြေပုံ ရှာစကွင်း (MapSearchBox) မှ ခေါ်သည်။ layer ကို မြေပုံပေါ် ဖွင့်မထားလည်း ရသည်။
 * ပြန်သည့် ရလဒ်တွင် ring များ ပါသဖြင့် client က အကွက်ကို ဘောင်ခတ် ပြပြီး ထိုနေရာသို့ ချဲ့နိုင်သည်။
 */
serveRoutes.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').slice(0, 80);
    const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 8));
    if (!q.trim()) return res.json({ q: '', results: [] });
    const layers = await searchableLayers();
    if (!layers.length) return next(); // DB မရှိ · bundle မရှိ — static (404) သို့ ဆက်ပို့
    res.set('Cache-Control', 'no-cache');
    res.json({ q, results: searchPlotLayers(layers, q, { limit }) });
  } catch (e) {
    console.error('[plots] search', e.message);
    next();
  }
});

serveRoutes.get('/:file', async (req, res, next) => {
  try {
    const m = /^([a-z0-9\u1000-\u109f-]+)\.geojson$/i.exec(String(req.params.file || ''));
    if (!m) return next();
    const rows = (await cachedRows()) || [];
    if (!rows.length) return next();
    const row = rows.find((r) => r.set_id === m[1]);
    if (!row) return next();
    const gj = await q1(`SELECT geojson FROM plot_layers WHERE set_id = $1`, [row.set_id]);
    if (!gj) return next();
    res.set('Cache-Control', 'no-cache');
    res.type('application/json').send(JSON.stringify(gj.geojson));
  } catch (e) {
    console.error('[plots] file', e.message);
    next();
  }
});

// ---------------- /api/plots (admin) ----------------
const router = Router();
router.use(requireAuth, requirePerm('properties.import'));

/**
 * layer တစ်ခုချင်းစီ၏ **ရွေးနိုင်သည့် ကော်လံများ** (label အတွက်) — feature ပထမဆုံး၏
 * properties ကို Postgres ၏ JSONB လမ်းကြောင်းဖြင့် **အပိုင်းသာ** ဆွဲသည် (geojson အပြည့်
 * မဆွဲ — layer တစ်ခုက ဆယ်ဂဏန်း MB ရှိနိုင်သည်)။ ဇယား မရှိသေးလျှင် {} (UI က ဗလာ ပြမည်)။
 * @returns {Promise<Object<string, Array<{key: string, sample: string}>>>}
 */
async function loadFieldOptions() {
  try {
    const r = await query(`SELECT set_id, geojson->'features'->0->'properties' AS props FROM plot_layers`);
    const out = {};
    for (const row of r.rows || []) {
      const props = row.props && typeof row.props === 'object' ? row.props : {};
      const keys = Object.keys(props).filter((k) => k !== 'fid');
      // `lot` သည် parser ဖြည့်သည့် ကော်လံ တူ (Plot_No → lot) — ကော်လံ အစစ် ရှိလျှင် ဖျောက်
      if (keys.includes('Plot_No') && keys.includes('lot')) keys.splice(keys.indexOf('lot'), 1);
      const plotKey = keys.find((k) => PLOT_KEY_RE.test(String(k).trim()));
      // အကွက် နံပါတ် ကော်လံ ရှေ့ဆုံး (label အတွက် အသုံးအများဆုံး) — ကျန်တာ ရှိသည့်အတိုင်း
      const ordered = plotKey ? [plotKey, ...keys.filter((k) => k !== plotKey)] : keys;
      out[row.set_id] = ordered.slice(0, 12).map((k) => ({ key: k, sample: String(props[k] ?? '').slice(0, 40) }));
    }
    return out;
  } catch (e) {
    if (/plot_layers/.test(e.message)) return {}; // ဇယား မရှိ — UI က ဗလာ ပြမည်
    throw e;
  }
}

/** တင်ထားသည့် layer များ (geojson မပါ — စာရင်း/UI အတွက်) */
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

/** zip (သို့) folder upload → parse → DB ထဲ သိမ်း · `dry=1` = preview သာ */
router.post('/import', uploadMem.fields([{ name: 'file', maxCount: 1 }, { name: 'files', maxCount: MAX_UPLOAD_FILES }]), async (req, res, next) => {
  try {
    const zip = (req.files?.file || [])[0];
    const loose = req.files?.files || [];
    let entries = [];

    if (zip) {
      const isZip = /\.zip$/i.test(zip.originalname || '') || (zip.buffer?.[0] === 0x50 && zip.buffer?.[1] === 0x4b);
      if (!isZip) {
        const name = String(zip.originalname || 'file');
        entries = [{ path: name, text: zip.buffer.toString('utf8') }];
      } else {
        const reader = new ZipReader(new BlobReader(new Blob([zip.buffer])));
        const zEntries = await reader.getEntries();
        try {
          for (const e of zEntries) {
            if (e.directory) continue;
            if (entries.length >= MAX_ENTRIES) {
              return res.status(400).json({ error: `zip ထဲ ဖိုင် ${MAX_ENTRIES} ခု ကျော်နေသည် — QGIS export ဖိုဒါကိုသာ zip လုပ်ပါ` });
            }
            // စာသားဖိုင်များသာ လိုသည် (data/style/layers/index.html) — ပုံ/ဖောင့်/vendored js များ ဖတ်မထုတ်
            if (!keepEntry(e.filename)) continue;
            const bytes = await e.getData(new Uint8ArrayWriter());
            entries.push({ path: e.filename, text: Buffer.from(bytes).toString('utf8') });
          }
        } finally {
          await reader.close();
        }
      }
    } else if (loose.length) {
      entries = loose.map((f) => ({
        // Chrome — folder upload (`webkitdirectory`) တွင် `originalname` က နှိုင်းရ path ပါလာသည်
        path: String(f.originalname || ''),
        text: f.buffer.toString('utf8'),
      // ⚠️ client က လိုသည့်ဖိုင်သာ ပို့သည် — သို့သော် အဟောင်း/cache ရှိသည့် client တစ်ခုက
      // export ဖိုဒါ တစ်ခုလုံး (leaflet.js · labelgun · rbush …) ပို့လာလျှင်လည်း ဤနေရာတွင်
      // တိတ်ဆိတ်စွာ ချန်လှပ်သည် ("format မမှန်" သတိပေးချက် ထောင်ပေါင်းများစွာ မထွက်စေရ)။
      })).filter((e) => keepEntry(e.path));
    }

    if (!entries.length) {
      return res.status(400).json({ error: 'QGIS export မတွေ့ပါ — qgis2web_… ဖိုဒါကို zip လုပ်၍ တင်ပါ (သို့) ဖိုဒါကို ရွေးတင်ပါ' });
    }

    const { sets, warnings } = parseQgisExport(entries, {
      name: req.body?.name || null,
      label: req.body?.label || null,
    });

    if (!sets.length) {
      return res.status(400).json({
        error: 'polygon layer တစ်ခုမှ မသွင်းနိုင်ပါ — QGIS layer များကို စစ်ပါ',
        warnings,
      });
    }

    const preview = String(req.body?.dry || '') === '1';
    if (!preview) {
      await saveRows(sets, req);
      bust();
      await logActivity(req.user, 'import_plot_layers', 'plots', sets[0].id, {
        export: sets[0].source?.export || '',
        sets: sets.map((s) => ({ id: s.id, kind: s.kind, count: s.count })),
      });
    }

    res.json({
      ok: true,
      preview,
      warnings,
      export: sets[0].source?.export || '',
      plots: sets.filter((s) => s.kind === 'plot').reduce((n, s) => n + s.count, 0),
      sets: sets.map((s) => ({
        id: s.id,
        kind: s.kind,
        label: s.label,
        count: s.count,
        bbox: s.bbox,
        labelField: s.labelField,
        sampleLabel: s.sampleLabel,
        minZoom: s.minZoom,
        maxZoom: s.maxZoom,
        style: s.style,
        hash: s.hash,
      })),
    });
  } catch (e) {
    if (e?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: `zip အရွယ်အစား ${MAX_ZIP_MB}MB ကျော်နေသည်` });
    next(e);
  }
});

/**
 * layer style/zoom ချိန်ညှိချက် (Admin) — QGIS က ပေးလာသည့် တန်ဖိုးများကို App အတွက်
 * လိုက်အောင် ပြင်ယူသည် (ဥပမာ — fill အပြည့်အစား မှိတ်နေသဖြင့် ဖျော့၍ ဂြိုဟ်တု မြေပုံ မြင်ရစေရန်)။
 * ခွင့်ပြုသည့် field များသာ ထိသည် — geojson/hash ကို မထိ (နောက် import တွင် အလိုအလျောက် ပြန်ညှိမည်)။
 * body: { fill?, fillOpacity?, stroke?, weight?, labelColor?, labelPx?, minZoom?, maxZoom?, visible? }
 */
// clampNum · isColor — lib/plotStylePatch.js မှ (layer တစ်ခုချင်းနှင့် အုပ်စု တစ်ပြိုင်နက်
// ချိန်ညှိမှု နှစ်ခုလုံး တူညီသည့် validation သုံးရန် အပြင်တွင် ထားသည်)

/** label အတွက် ခွင့်ပြုသည့် ကော်လံ key — မြန်မာ/အင်္ဂလိပ် အက္ခရာ · ကိန်း · _ · - · ကွက် */
const LABEL_FIELD_RE = /^[A-Za-z0-9_\u1000-\u109f .-]{1,48}$/;
/** အတုအယောက် key — polygon ဧရိယာ (client က geometry မှ တွက်၍ ပြသည်) */
export const SIZE_FIELDS = ['__area_sqft', '__area_sqm', '__area_acre'];
/** label တွင် တစ်ကြိမ် ပြလို့ရသည့် ကော်လံ အများဆုံး (မြေပုံ မရှုပ်စေရ) */
const MAX_LABEL_FIELDS = 4;

/**
 * label ကော်လံ စာရင်း စစ် — ခွင့်ပြုသည့် ပုံစံ/အရေအတွက်/ထပ်မှု မရှိရ။
 * `[]` (သို့) null = ဖျက် (import ချိန် ကော်လံ တစ်ခုတည်း ပြန်ပြ)။
 * @returns {string[]|null|undefined} undefined = အမှား (caller က 400 ပြန်ရန်)
 */
function normLabelFields(v) {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v)) return undefined;
  const out = [];
  for (const raw of v) {
    const key = String(raw ?? '').trim();
    if (!key) continue;
    if (!LABEL_FIELD_RE.test(key) && !SIZE_FIELDS.includes(key)) return undefined;
    if (!out.includes(key)) out.push(key);
  }
  if (out.length > MAX_LABEL_FIELDS) return undefined;
  return out.length ? out : null;
}

/**
 * 🎨 **အုပ်စု တစ်ပြိုင်နက်** ချိန်ညှိရန် — `PATCH /api/plots/style`
 * body: `{ scope?: 'all'|'plot'|'area', ids?: string[], …အသွင်အပြင် field များ }`
 * ဥပမာ — အကွက် layer အားလုံးကို အစိမ်း · Dense 3 · ဖျော့မှု 60% သို့ တစ်ချက် တည်း ပြောင်း
 * (layer တစ်ခုချင်း ဖွင့်၍ ချိန်ရသည့် အလုပ်ကို layer ၁၀ ခုအတွက် ၁၀ ကြိမ် လုပ်စရာ မလို)
 * ⚠️ `minZoom`/`maxZoom` · `labelFields` · `visible` မပါ — ၎င်းတို့သည် layer တစ်ခုချင်း၏
 *    သဘောသဘာဝ (ဥပမာ အကွက် z17+ · ရပ်ကွက် z3–16)၊ အုပ်စု တစ်ပြိုင်နက် သတ်မှတ်လျှင် မြေပုံ ပျက်မည်
 */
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

  if (b.minZoom !== undefined) zoom.min = clampNum(b.minZoom, 0, 22);
  if (b.maxZoom !== undefined) zoom.max = clampNum(b.maxZoom, 0, 22);

  const sets = [];
  for (const [k, col] of [['min', 'min_zoom'], ['max', 'max_zoom']]) {
    if (zoom[k] !== undefined) {
      if (zoom[k] === null) { sets.push([col, null]); touched = true; continue; }
      sets.push([col, Math.trunc(zoom[k])]);
      touched = true;
    }
  }
  // min ≤ max စစ် (row ပေါ်မှ နှိုင်း)
  if (sets.length) {
    const cur = (await loadRows())?.find((r) => r.set_id === id);
    const nextMin = sets.find((s) => s[0] === 'min_zoom') ? Number(sets.find((s) => s[0] === 'min_zoom')[1]) : (cur?.min_zoom == null ? null : Number(cur.min_zoom));
    const nextMax = sets.find((s) => s[0] === 'max_zoom') ? Number(sets.find((s) => s[0] === 'max_zoom')[1]) : (cur?.max_zoom == null ? null : Number(cur.max_zoom));
    if (nextMin != null && nextMax != null && nextMin > nextMax) {
      return res.status(400).json({ error: `minZoom (${nextMin}) > maxZoom (${nextMax}) ဖြစ်နေသည်` });
    }
  }
  const visible = b.visible !== undefined ? (b.visible === true || b.visible === 'true') : undefined;
  if (!touched && visible === undefined) return res.status(400).json({ error: 'ပြောင်းလဲရန် တန်ဖိုး မပါပါ' });

  // label_fields — null ပေးလျှင် NULL သို့ ပြန် (COALESCE မသုံးနိုင် — ဖျက်လိုခြင်း ရည်ရွယ်ချက် ရှိသည်)
  const lfParam = labelFields === undefined ? undefined : labelFields === null ? null : JSON.stringify(labelFields);
  const updated = await q1(
    `UPDATE plot_layers SET
       style = $2,
       min_zoom = COALESCE($3, min_zoom),
       max_zoom = COALESCE($4, max_zoom),
       visible = COALESCE($5, visible),
       label_field = COALESCE($6, label_field),
       label_fields = CASE WHEN $7::boolean THEN $8::jsonb ELSE label_fields END,
       updated_at = now()
     WHERE set_id = $1
     RETURNING set_id, min_zoom, max_zoom, visible, style, label_field, label_fields`,
    [
      id,
      JSON.stringify(style),
      sets.find((s) => s[0] === 'min_zoom')?.[1] ?? null,
      sets.find((s) => s[0] === 'max_zoom')?.[1] ?? null,
      visible === undefined ? null : visible,
      labelField ?? null,
      lfParam !== undefined,
      lfParam === undefined ? null : lfParam,
    ]
  );
  bust();
  await logActivity(req.user, 'update_plot_layer_style', 'plots', id, { style, zoom: sets, visible, labelFields: labelFields ?? undefined, labelField });
  res.json({
    ok: true,
    set: {
      id: updated.set_id,
      minZoom: updated.min_zoom == null ? null : Number(updated.min_zoom),
      maxZoom: updated.max_zoom == null ? null : Number(updated.max_zoom),
      visible: updated.visible,
      style: updated.style || {},
      labelField: updated.label_field || null,
      labelFields: Array.isArray(updated.label_fields) ? updated.label_fields : null,
    },
  });
});

/** index.json ကို ချက်ချင်း ပြန်ကျွေးရန် (client ၏ ၆၀ စက္ကန့် poll မစောင့်ရ) */
const DATA_ROUTES = '/plots/index.json';

/**
 * ✍️ ကွက်တစ်ကွက်ချင်း ဆွဲထားသည့် အကွက်များ (leaflet-draw edit + save) →
 * QGIS layer နှင့် **တူတူ** ဇယားထဲ သိမ်းသည်။ `dry=1` — အစစ်စစ် မသိမ်းမီ
 * စစ်ဆေးချက်သာ (အကွက် အရေအတွက် · နံပါတ် ထပ်နေမှု)။
 * body: { parcels: [{ lot, polygon, ward? }], name?, label?, ward? }
 */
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

/** layer တစ်ခု ဖျက် */
router.delete('/:id', async (req, res) => {
  const id = String(req.params.id || '');
  const row = await q1(`DELETE FROM plot_layers WHERE set_id = $1 RETURNING set_id`, [id]);
  bust();
  if (!row) return res.status(404).json({ error: 'မတွေ့ပါ' });
  await logActivity(req.user, 'delete_plot_layer', 'plots', id, null);
  res.json({ ok: true, id: row.set_id });
});

/** တင်ထားသည့် အားလုံး ဖျက် — build-time bundle ကို ပြန်သုံးသည် */
router.delete('/', async (req, res) => {
  const r = await query(`DELETE FROM plot_layers`);
  bust();
  await logActivity(req.user, 'clear_plot_layers', 'plots', null, { count: r.rowCount });
  res.json({ ok: true, removed: r.rowCount });
});

export default router;
