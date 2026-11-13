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
import { q1, query, pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { parseQgisExport, toIndexPayload, MAX_ENTRIES, PLOT_KEY_RE } from '../lib/qgisExport.js';
import { buildManualLayer } from '../lib/manualPlots.js';
import { attachAreas, packLayer, searchPlotLayers } from '../lib/plotSearch.js';
import {
  openSession, savePart, statusOf, assemble, closeSession,
  ImportSessionError, MAX_PART_BYTES, MAX_PART_FILES,
} from '../lib/importSessions.js';
import { APPEARANCE_FIELDS, applyAppearancePatch, clampNum, hasNoAppearanceField, isColor } from '../lib/plotStylePatch.js';
import { plotDataCacheControl } from '../lib/publicCache.js';

/** snapshot များ အများဆုံး ထားသည့် အရေအတွက် (geojson ကြီးသဖြင့် DB အရွယ်အစား ထိန်းရန်) */
const MAX_IMPORT_SNAPSHOTS = 5;

// ---------------- 🗺 import မှတ်တမ်း + rollback ----------------
// import **မလုပ်မီ** plot_layers ဇယား အပြည့်အစုံကို `plot_layers_backup` သို့ copy —
// မှားတင်မိလျှင် ထို snapshot ဖြင့် ဇယား အလုံးစုံ အစားထိုး၍ ပြန်ရ (rollback)။

/**
 * import မလုပ်မီ snapshot သိမ်း — (log_id, layer_count, plot_count) ပြန်။
 * ဇယား မရှိသေးလျှင် (migration 030 မပြေးရသေး/dev sqlite-free setup) null — app မကျ။
 * အောင်မြင်လျှင် အဟောင်း snapshot (MAX ကျော်) များကို ဖျက်သည်။
 * @param {{ id?: number, username?: string }|null} user — တင်မည့် admin
 * @param {string} exportRoot — QGIS export ဖိုဒါ အမည် (qgis2web_…)
 * @param {Array<{id: string, kind: string, count: number}>} incomingSets — တင်မည့် layer များ
 * @returns {Promise<{ logId: number, layerCount: number, plotCount: number }|null>}
 */
export async function snapshotBeforeImport(user, exportRoot, incomingSets) {
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // လက်ရှိ ဇယားထဲ ဘယ်နှကွက် ရှိသည် (စာရင်း ပြရန်)
      const cur = await client.query(
        `SELECT COUNT(*)::int AS layers, COALESCE(SUM(feature_count) FILTER (WHERE kind = 'plot'), 0)::int AS plots FROM plot_layers`,
      );
      const { layers, plots } = cur.rows[0] || { layers: 0, plots: 0 };
      const log = await client.query(
        `INSERT INTO plot_import_log
           (user_id, username, export_root, layer_ids, layer_count, plot_count, snapshot_layers, snapshot_plots)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [user?.id ?? null, user?.username || '', exportRoot || '', incomingSets.map((s) => s.id), incomingSets.length,
         incomingSets.filter((s) => s.kind === 'plot').reduce((n, s) => n + s.count, 0), layers, plots],
      );
      // snapshot တွင် ရှိနေသည့် layer/အကွက် အရေအတွက် — UI တွင် "ပြန်ရလျှင် ဘယ်လောက် ရမည်" ပြရန်
      const snapLayers = layers;
      const logId = log.rows[0].id;
      // လက်ရှိ plot_layers အပြည့်အစုံ → backup (restore လုပ်ချိန် အတိအကျ ပြန်ရစေရန်)
      // (ဇယား ဗလာလျှင် backup row မရှိ — rollback လုပ်လျှင် ဗလာ အခြေ ပြန်ရမည်)
      if (layers > 0) {
        await client.query(
          `INSERT INTO plot_layers_backup
             (log_id, set_id, kind, label, label_field, sample_label, min_zoom, max_zoom, visible,
              style, bbox, feature_count, content_hash, source, geojson, label_fields, created_at, updated_at)
           SELECT $1, set_id, kind, label, label_field, sample_label, min_zoom, max_zoom, visible,
                  style, bbox, feature_count, content_hash, source, geojson, label_fields, created_at, updated_at
           FROM plot_layers`,
          [logId],
        );
      }
      // အဟောင်း snapshot များ ဖျက် — နောက်ဆုံး MAX_IMPORT_SNAPSHOTS ခုသာ ကျန်စေရန်
      await client.query(
        `DELETE FROM plot_import_log
         WHERE id NOT IN (SELECT id FROM plot_import_log ORDER BY snapshot_at DESC, id DESC LIMIT $1)`,
        [MAX_IMPORT_SNAPSHOTS],
      );
      await client.query('COMMIT');
      return { logId, layerCount: snapLayers, plotCount: plots };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (e) {
    // snapshot မအောင်မြင်လျှင်လည်း import ဆက်လုပ် (မှတ်တမ်း/rollback သာ မရ) — တိတ်ဆိတ်စွာ log
    console.error('[plots] snapshot before import failed:', e.message);
    return null;
  }
}

/**
 * မှတ်တမ်း စာရင်း — admin UI (ဇယား) အတွက် · geojson မပါ (ပေါ့ပေါ့ပါး)
 * @returns {Promise<Array<{id, username, exportRoot, layerIds, layerCount, plotCount, snapshotAt, restored}>>}
 */
async function listImportLog() {
  try {
    const res = await query(
      `SELECT l.id, l.username, l.export_root, l.layer_ids, l.layer_count, l.plot_count,
              l.snapshot_layers, l.snapshot_plots, l.snapshot_at, l.restored_at,
              EXISTS (SELECT 1 FROM plot_layers_backup b WHERE b.log_id = l.id) AS has_snapshot
       FROM plot_import_log l
       ORDER BY l.snapshot_at DESC, l.id DESC LIMIT 20`,
    );
    return (res.rows || []).map((r) => ({
      id: r.id,
      username: r.username,
      exportRoot: r.export_root,
      layerIds: r.layer_ids || [],
      layerCount: r.layer_count,
      plotCount: r.plot_count,
      snapshotLayers: r.snapshot_layers, // rollback ရရှိမည့် layer အရေအတွက်
      snapshotPlots: r.snapshot_plots,
      snapshotAt: r.snapshot_at,
      // snapshot တစ်ခါသုံး — ပြန်ပြီးသား လျှင် ပြန်၍ မရ (ဗလာ snapshot — import မလုပ်မီ ဇယား ဗလာ — လည်း တရားဝင်)
      hasSnapshot: !r.restored_at,
      restoredAt: r.restored_at || null,
    }));
  } catch (e) {
    if (/plot_import_log/.test(e.message)) return []; // ဇယား မရှိ — မှတ်တမ်း မပြ
    throw e;
  }
}

/**
 * 🔙 rollback — log row တစ်ခု၏ snapshot (import မလုပ်မီ အခြေအနေ) ကို ပြန်ယူသည်။
 * transaction ထဲ — plot_layers ဇယား အလုံးစုံ ဖျက် → snapshot rows ပြန်တင် → sequence ချိန်။
 * @param {number} logId
 * @returns {Promise<{ restored: number }>} ပြန်ရသည့် layer အရေအတွက်
 */
async function rollbackToSnapshot(logId) {
  const client = await pool.connect();
  // rollback ပြီးလျှင် မှတ် — snapshot ကုန်သွားသည် (ဇယားတွင် "snapshot ကုန်ပြီ" ပြရန်)
  const markRestored = (id) => client.query(`UPDATE plot_import_log SET restored_at = now() WHERE id = $1`, [id]);
  try {
    await client.query('BEGIN');
    // snapshot ဗလာလည်း တရားဝင် — ထိုအချိန်က ဇယား ဗလာ ဖြစ်နေခြင်း (ပထမဆုံး import) — ပြန်လျှင် ဗလာ ရမည်
    const snap = await client.query(`SELECT COUNT(*)::int AS n FROM plot_layers_backup WHERE log_id = $1`, [logId]);
    const row = await client.query(`SELECT restored_at FROM plot_import_log WHERE id = $1 FOR UPDATE`, [logId]);
    if (!row.rows.length) throw Object.assign(new Error('မှတ်တမ်း မတွေ့ပါ'), { status: 404 });
    if (row.rows[0].restored_at) throw Object.assign(new Error('snapshot အသုံးပြုပြီးသား — ပြန်ခေါက်လို့ မရတော့ပါ'), { status: 404 });
    if (!snap.rows[0].n && !(await client.query(`SELECT 1 FROM plot_import_log WHERE id = $1 AND snapshot_layers = 0`, [logId])).rows.length) {
      // backup row မရှိ + snapshot အချိန်က ဇယား ဗလာ မဟုတ် — snapshot ဆုံးရှုံးနေသည်
      throw Object.assign(new Error('snapshot မတွေ့ပါ'), { status: 404 });
    }
    await client.query('DELETE FROM plot_layers');
    await client.query(
      `INSERT INTO plot_layers
         (set_id, kind, label, label_field, sample_label, min_zoom, max_zoom, visible,
          style, bbox, feature_count, content_hash, source, geojson, label_fields, created_at, updated_at)
       SELECT set_id, kind, label, label_field, sample_label, min_zoom, max_zoom, visible,
              style, bbox, feature_count, content_hash, source, geojson, label_fields, created_at, updated_at
       FROM plot_layers_backup WHERE log_id = $1`,
      [logId],
    );
    // id sequence — snapshot rows က id မပါသဖြင့် (SERIAL) နောက် insert များ မတိုင်အောင် ချိန်
    await client.query(
      `SELECT setval(pg_get_serial_sequence('plot_layers', 'id'),
                     COALESCE((SELECT MAX(id) FROM plot_layers), 0) + 1, false)`,
    );
    // backup rows ရှိခဲ့လျှင် ဖျက် (ဗလာ snapshot က မဖြစ်)
    await client.query('DELETE FROM plot_layers_backup WHERE log_id = $1', [logId]); // snapshot တစ်ခါသုံး (နောက် import က အသစ် ယူမည်)
    await markRestored(logId);
    await client.query('COMMIT');
    return { restored: snap.rows[0].n };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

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
/**
 * တင်လာသည့် ဖိုင်၏ **နှိုင်းရ path** (QGIS export ဖွဲ့စည်းပုံ ဖတ်ရန်) — `originalname` မှ ယူသည်။
 * ⚠️ multer `preservePath: true` ဖြင့် ဖိုဒါ ဖိုဒါ ပါလာသဖြင့် `..`/absolute/drive-letter များကို
 * ဖြတ်၍ **ဘေးကင်းသည့် နှိုင်းရ path** သာ ကျန်စေရ (disk ပေါ် မရေးသော်လည်း path အဖြစ် သုံးသည်)။
 * @param {string} name `qgis2web…/layers/x.js` (သို့) `C:\\a\\layers\\x.js`
 */
function relPathOf(name) {
  return String(name || '')
    .replace(/\\/g, '/')
    .replace(/^[A-Za-z]:/, '')
    .split('/')
    .filter((s) => s && s !== '.' && s !== '..')
    .join('/');
}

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
  // ⚠️ **preservePath** မဖြစ်မနေ လိုသည် — multer/busboy သည် ပုံသေအားဖြင့် ဖိုင်နာမည်မှ
  // ဖိုဒါကို ဖျက်လိုက်သည် (`basename`)။ ဖိုဒါ တင်လျှင် `originalname` = `qgis2web…/layers/x.js`
  // ဖြစ်သဖြင့် ဖျက်လိုက်လျှင် `layers/` · `styles/` · `index.html` တို့ကို **မရှာနိုင်တော့** —
  // QGIS အရောင် · zoom · label ဆက်တင် အားလုံး ဆုံးရှုံးသည် (zip လမ်းတွင်သာ path ပါသဖြင့် မှန်နေသည်)။
  preservePath: true,
  limits: { fileSize: MAX_ZIP_MB * 1024 * 1024, files: MAX_UPLOAD_FILES },
});

// ---------------- DB helpers ----------------
// 🏷 layer အမည် (Admin ပြောင်းနိုင်သည်) — label စာလုံး အများဆုံး
const MAX_LAYER_LABEL = 80;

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

/**
 * 🎨 zoom ဆက်ထိန်း cache — `loadPrevStyles()` က ဖြည့်သည် · saveRows က ဖတ်သည်
 * (styleFrom='app' ဖြစ်လျှင် အကွက်/ရပ်ကွက် ချိန်ထားသည့် min/max zoom ဆက်သုံးမည် — 2026-10-07)
 */
const prevZooms = new Map();
const prevByLabel = new Map(); // 🎨 label → style (set id ပြောင်းလျှင် အရန် လမ်း)
const prevZoomByLabel = new Map(); // 🎨 label → zoom

/**
 * 🎨 လက်ရှိ DB ထဲရှိ layer များ၏ **style အပြည့်အစုံ** ဖတ်သည် — အသုံးပြုမည့် နေရာ ၂ ခု —
 *  · `selectColor` — QGIS export ထဲ မပါသဖြင့် (`style = EXCLUDED.style` က ပြန်တင်တိုင်း
 *    ဖျက်ပစ်မည်) re-import တိုင်း ဆက်ထိန်းရန် (အမြဲ — styleFrom မည်သို့ပင် ဖြစ်စေ)
 *  · `styleFrom='app'` — Admin က panel တွင် ချိန်ထားသည့် အရောင်/ပုံစံ **အားလုံး**
 *    (fill · pattern · ဖျော့မှု · stroke · နံပါတ် · halo · selectColor) ဆက်ထိန်းရန်
 * ဇယား/စာကြောင်း မရှိသေးလျှင် (ပထမ import) Map ဗလာ — app မကျစေရ။
 * @returns {Promise<Map<string, object>>} set_id → style JSON
 */
async function loadPrevStyles() {
  const out = new Map();
  prevZooms.clear(); // ယခင် import ၏ zoom cache ရှင်း — အသစ် ဖတ်သည်နှင့် အတိအကျ ဖြစ်ရမည်
  prevByLabel.clear();
  prevZoomByLabel.clear();
  try {
    const r = await query(`SELECT set_id, label, style, min_zoom AS "minZoom", max_zoom AS "maxZoom" FROM plot_layers`);
    for (const row of r.rows || []) {
      if (row.style && typeof row.style === 'object') out.set(row.set_id, row.style);
      const zoom = (row.minZoom != null || row.maxZoom != null) ? { minZoom: row.minZoom, maxZoom: row.maxZoom } : null;
      if (zoom) prevZooms.set(row.set_id, zoom);
      // 🎨 label အလိုက် ရှာနိုင်ရန် — set_id သည် QGIS layer index ပါသဖြင့် ပြောင်းနိုင်သည်
      const label = normLabel(row.label);
      if (label) {
        if (row.style && typeof row.style === 'object' && !prevByLabel.has(label)) prevByLabel.set(label, row.style);
        if (zoom && !prevZoomByLabel.has(label)) prevZoomByLabel.set(label, zoom);
      }
    }
  } catch { /* plot_layers ဇယား မရှိ — ဆက်သွား (selectColor မရှိသေးသူ) */ }
  return out;
}

/** 🎨 set id ကို အခြေခံ ပုံစံသို့ — `wards-4-area` → `wards` · `dagonseikkan-2` → `dagonseikkan` */
export const idBaseOf = (id) => String(id || '').replace(/-area$/, '').replace(/-\d+$/, '');

/** 🎨 label နှိုင်းယှဉ်ရန် — စာလုံး အသေး/အကြီး · နေရာလွတ် မတူလျှင်လည်း တူဟု မှတ် */
export const normLabel = (label) => String(label || '').trim().toLowerCase()
  .replace(/_\d+$/, '') // `DagonSeikkan_2` → `dagonseikkan` — QGIS layer index ကို ချန်လှပ်
  .replace(/-area$/, '')
  .replace(/\s+/g, ' ');

/** 🎨 ယခင် style/zoom ကို id အတိအကျ → **label** → အခြေခံ id အစဉ်အတိုင်း ရှာသည်။ */
function prevForKey(map, id) {
  if (!map || !id) return null;
  if (map.has(id)) return map.get(id);
  const base = idBaseOf(id);
  if (!base) return null;
  for (const [k, v] of map) if (idBaseOf(k) === base) return v;
  return null;
}

/**
 * 🎨 ယခင် layer ၏ style — set id ကို ရှာ၍ မရလျှင် **layer နာမည်** ဖြင့် ရှာသည်။
 * QGIS export အသစ်တွင် layer index (`_0` → `_2`) လွဲသွားသဖြင့် set id ပြောင်းသော်လည်း
 * Admin ချိန်ထားသည့် အရောင်/zoom မ ပျောက်စေရ (2026-11-12 တိုင်ချက်)။
 */
function prevStyleOf(prevStyles, id, label) {
  const byLabel = prevByLabel.get(normLabel(label));
  if (prevStyles?.has(id)) return prevStyles.get(id) || byLabel || null;
  return byLabel || prevForKey(prevStyles, id);
}

/** 🎨 ယခင် layer ၏ zoom — အထက်နှင့် တူညီသည့် အစဉ်အတိုင်း */
function prevZoomOf(prevZoomsMap, id, label) {
  const byLabel = prevZoomByLabel.get(normLabel(label));
  if (prevZoomsMap?.has(id)) return prevZoomsMap.get(id) || byLabel || null;
  return byLabel || prevForKey(prevZoomsMap, id);
}

/**
 * layer များ သိမ်း — `opts.styleFrom` —
 *  · `'qgis'` (ပုံသေ) — QGIS export ထဲက အရောင်/ပုံစံ အတိုင်း (selectColor သာ ဆက်ထိန်း)
 *  · `'app'` — ယခင်က တင်ထားပြီး layer များ၏ **Admin ချိန်ထားသည့် style အားလုံး** ဆက်သုံး
 *    (ဥပမာ — QGIS မှာ အနီ ဆွဲထားလည်း APP မှာ အပြာ ချိန်ထားလျှင် အပြာ ဆက်ပြမည်)
 *    layer အသစ် (ယခင် row မရှိ) များက QGIS အရောင် အတိုင်း ပါလာမည်။
 * @param {Array<object>} sets parse ပြီး layer များ
 * @param {object} req express request (user)
 * @param {{ styleFrom?: string, zoomFrom?: string, prevStyles?: Map<string, object> }} [opts]
 */
async function saveRows(sets, req, opts = {}) {
  const root = sets[0]?.source?.export || '';
  const keepIds = sets.map((s) => s.id);
  const styleFrom = opts.styleFrom === 'app' ? 'app' : 'qgis';
  // 🔍 zoomFrom — styleFrom နှင့် အလားတူ — 'app' = Admin ချိန်ထားသည့် zoom ဆက်သုံး
  // (styleFrom='app' ဖြစ်လျှင် caller က zoomFrom မပို့လည်း 'app' — storage ပုံစံ တူညီစေရန်)
  const zoomFrom = opts.zoomFrom === 'qgis' ? 'qgis' : (opts.styleFrom === 'app' ? 'app' : 'qgis');
  // 🎨 selectColor — QGIS export မှ မလာသည့် app-specific ချိန်ညှိချက် (import တွင် မပျောက်စေရ)
  const prevStyles = opts.prevStyles || await loadPrevStyles();
  // styleFrom='app' ဖြစ်လျှင် layer အသစ်များအတွက်လည်း app ၏ selectColor/selectStyle/labelWeight
  // ကို global template ရယူသည် (bulk panel က all အတွက် ချိန်ထားသည့် တန်ဖိုးများ)
  let globalSelectColor = null;
  let globalSelectStyle = null;
  let globalLabelWeight = null;
  if (styleFrom === 'app') {
    for (const v of prevStyles.values()) {
      if (v && typeof v === 'object') {
        if (globalSelectColor == null && v.selectColor) globalSelectColor = v.selectColor;
        if (globalSelectStyle == null && v.selectStyle) globalSelectStyle = v.selectStyle;
        if (globalLabelWeight == null && v.labelWeight != null) globalLabelWeight = v.labelWeight;
        if (globalSelectColor != null && globalSelectStyle != null && globalLabelWeight != null) break;
      }
    }
  }
  for (const s of sets) {
    // 🎨 styleFrom='app' — ယခင် row ရှိလျှင် ထို style **အပြည့်အစုံ** ပြန်သုံး (အရောင် မပျက်)
    const kept = styleFrom === 'app' ? prevStyleOf(prevStyles, s.id, s.label) : null;
    // 🎨 zoom ဆက်ထိန်း — Admin ချိန်ထားသည့် min/max zoom (ဆွဲ၍ ချိန်ထားသည့် အတိုင်း —
    // QGIS export zoom နှင့် **လုံးဝ မတူ** နိုင်သဖြင့်) — ပြန်တင်တိုင်း မပျက်စေရ (2026-10-07)
    const keptZooms = zoomFrom === 'app' ? prevZoomOf(prevZooms, s.id, s.label) : null;
    const prevSelect = prevStyleOf(prevStyles, s.id, s.label)?.selectColor || globalSelectColor;
    // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type) — selectColor ကဲ့သို့ QGIS export ထဲ မပါသဖြင့်
    // re-import တိုင်း ဆက်ထိန်း (မဟုတ်လျှင် export အသစ် တင်တိုင်း Admin ချိန်ထားသည့် မျဉ်းပုံစံ ပျောက်မည်)
    const prevSelectStyle = prevStyleOf(prevStyles, s.id, s.label)?.selectStyle || globalSelectStyle;
    // 🖋 နံပါတ် အထူ — QGIS export ထဲ မပါသည့် app ချိန်ညှိချက် ဖြစ်သဖြင့် selectColor ကဲ့သို့ပင်
    // re-import တိုင်း ဆက်ထိန်း (မဟုတ်လျှင် export အသစ် တင်တိုင်း Admin ချိန်ထားသည့် အထူ ပျောက်မည်)
    const prevWeight = prevStyleOf(prevStyles, s.id, s.label)?.labelWeight ?? globalLabelWeight;
    await q1(
      `INSERT INTO plot_layers (${COLUMNS})
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, now())
       ON CONFLICT (set_id) DO UPDATE SET
         kind = EXCLUDED.kind, label = EXCLUDED.label, label_field = EXCLUDED.label_field,
         sample_label = EXCLUDED.sample_label,
         min_zoom = CASE WHEN $16::text = 'keep' THEN plot_layers.min_zoom ELSE EXCLUDED.min_zoom END,
         max_zoom = CASE WHEN $17::text = 'keep' THEN plot_layers.max_zoom ELSE EXCLUDED.max_zoom END,
         visible = EXCLUDED.visible, style = EXCLUDED.style, bbox = EXCLUDED.bbox,
         feature_count = EXCLUDED.feature_count, content_hash = EXCLUDED.content_hash,
         source = EXCLUDED.source, geojson = EXCLUDED.geojson, label_fields = EXCLUDED.label_fields,
         updated_at = now()`,
      [
        s.id, s.kind, s.label, s.labelField, s.sampleLabel, s.minZoom, s.maxZoom, s.visible !== false,
        // 🎨 styleFrom='app' → Admin ချိန်ထားသည့် style (အပြည့်အစုံ) · 'qgis' → QGIS အရောင် —
        // selectColor ကိုမူ နှစ်မျိုးလုံးတွင် ဆက်ထိန်း (QGIS export ထဲ မပါသဖြင့် — 2026-10-06)
        JSON.stringify(kept || {
          ...(s.style || {}),
          ...(prevSelect && !(s.style && s.style.selectColor)
            ? { selectColor: prevSelect }
            : {}),
          ...(prevSelectStyle && !(s.style && s.style.selectStyle)
            ? { selectStyle: prevSelectStyle }
            : {}),
          ...(prevWeight && !(s.style && s.style.labelWeight)
            ? { labelWeight: prevWeight }
            : {}),
        }), s.bbox ? JSON.stringify(s.bbox) : null, s.count, s.hash,
        JSON.stringify({ ...s.source, by: req.user?.username || '', at: new Date().toISOString() }),
        s.geojson,
        // export အသစ် ပြန်တင်လျှင် label ကော်လံ ရွေးချယ်မှုကို QGIS အတိုင်း ပြန်ချိန်
        // (style ကိုလည်း ထိုအတိုင်း ပြန်ချိန်သည် — export သည် source of truth)
        null,
        // 🎨 zoom ဆက်ထိန်း — styleFrom='app' + ယခင် row တွင် zoom ချိန်ထားသည် —
        // `'keep'` marker ဖြင့် SQL CASE က DB ၏ **ယခင် တန်ဖိုး** (plot_layers.min_zoom)
        // ကို ဆက်ထားမည် · styleFrom='qgis'/layer အသစ်/zoom မချိန်ထားသူ → NULL →
        // မူလ အတိုင်း EXCLUDED.min_zoom (QGIS export zoom) ဝင်မည် (2026-10-07)
        keptZooms && keptZooms.minZoom != null ? 'keep' : null,
        keptZooms && keptZooms.maxZoom != null ? 'keep' : null,
      ]
    );
  }
  // အသစ် import လုပ်သော layer များမှ မဟုတ်သော အဟောင်း layer အားလုံးကို ဖျက် (export root ကွဲပြားလျှင်လည်း ထပ်မကုန်စေရ)
  if (keepIds.length) {
    await query(
      `DELETE FROM plot_layers WHERE NOT (set_id = ANY($1::text[]))`,
      [keepIds]
    );
  } else if (root) {
    await query(
      `DELETE FROM plot_layers
       WHERE source->>'export' = $1`,
      [root]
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
  // 🏘 ရပ်ကွက် (area) အညွှန်း မှ အကွက် တစ်ကွက်ချင်း ဘယ် ရပ်ကွက် ထဲ ကျလဲ ချိတ်သည် —
  // "16B Ward ထဲက 103" ကဲ့သို့ ရှာနိုင်ရန် (ရလဒ်ကို cache လုပ်သဖြင့် တစ်ကြိမ်သာ တွက်)
  attachAreas(layers);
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
    // 🗂 cache — client က `?v=<content_hash>` တပ်သဖြင့် hash မှန်လျှင် immutable (တစ်နှစ်):
    // zoom/pan/ပြန်လာသည့် user များ ဤဖိုင် (အကွက် ထောင်ချီ · MB အတော်ငယ်) ကို ပြန်မဆွဲရ။
    // hash မပါ/မမှန် လျှင် no-cache — revalidate (ဒေတာ အဟောင်း မကျန်စေရ)။
    // @see lib/publicCache.js · plotDataCacheControl (အကြောင်းရင်း အပြည့်အစုံ)
    res.set('Cache-Control', plotDataCacheControl(req.query.v));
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

/** zip (သို့) folder upload → parse → DB ထဲ သိမ်း · `dry=1` = preview သာ ·
 *  `styleFrom='app'` = ယခင် Admin ချိန်ထားသည့် အရောင်/ပုံစံ ဆက်သုံး ('qgis' ပုံသေ) */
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
/**
 * တင်ထားသည့် payload (raw buffers) ကို parse → preview (`dry=1`) (သို့) DB ထဲ သိမ်း။
 *  · `/import` — တစ်ခါတည်း multipart တင်ခြင်း (အဟောင်း/အသေး လမ်း)
 *  · `/import/session/:id/commit` — အပိုင်းလိုက် တင် (resume ရနိုင်သည်) ပြီးနောက် သွင်းခြင်း
 * နှစ်ခုလုံး **တူညီသည့် အပြုအမူ** ရရန် ဤတစ်နေရာတည်းမှ သွားသည် (preview · style/zoom badge အားလုံး)။
 *
 * @param {import('express').Request} req — `req.user` (snapshot/log) · `req.body.styleFrom|zoomFrom|dry|name|label`
 * @param {object} payload — `{ zip: {originalname, buffer}|null, loose: Array<{originalname, buffer}> }`
 */
async function runImport(req, res, { zip, loose }) {
  // ⚠️ `let` — ဖိုဒါ (loose) လမ်းသည် `entries = loose.map(...)` ဖြင့် အစားထိုးသည်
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
      // (multer ၏ `preservePath: true` ဖြင့်သာ — မဟုတ်လျှင် `basename` သာ ကျန်သည်)
      path: relPathOf(f.originalname),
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
  // 🎨 styleFrom — 'app' = Admin ချိန်ထားသည့် အရောင်/ပုံစံ ဆက်သုံး · 'qgis' (ပုံသေ) = QGIS အတိုင်း
  // (client ၏ အကြိုပြ ကဒ်တွင် ခလုတ် ၂ ခုနှင့် ရွေးသည် — "QGIS က အနီ · APP မှာ အပြာ ဆို အပြာအတိုင်း")
  const styleFrom = String(req.body?.styleFrom || '') === 'app' ? 'app' : 'qgis';
  // 🔍 zoomFrom — 'app' = Admin ချိန်ထားသည့် min/max zoom ဆက်သုံး ('qgis' ပုံသေ = QGIS zoom)
  // styleFrom တန်ဖိုး **app** ဖြစ်လျှင် ပုံသေ 'app' — ခလုတ် တစ်ခုတည်းလဲလျှင် နှစ်ခုလုံး အတူ လဲရမည်
  const zoomFrom = String(req.body?.zoomFrom || (styleFrom === 'app' ? 'app' : '')) === 'app' ? 'app' : 'qgis';
  // preview တွင်ပါ **တကယ် သိမ်းမည့် style** ပြရန် အရင် ဖတ် (styleFrom='app' ဖြစ်လျှင် ယခင် style)
  const prevStyles = await loadPrevStyles();
  let globalSelectColorPrev = null;
  let globalSelectStylePrev = null;
  let globalLabelWeightPrev = null;
  if (styleFrom === 'app') {
    for (const v of prevStyles.values()) {
      if (v && typeof v === 'object') {
        if (globalSelectColorPrev == null && v.selectColor) globalSelectColorPrev = v.selectColor;
        if (globalSelectStylePrev == null && v.selectStyle) globalSelectStylePrev = v.selectStyle;
        if (globalLabelWeightPrev == null && v.labelWeight != null) globalLabelWeightPrev = v.labelWeight;
        if (globalSelectColorPrev != null && globalSelectStylePrev != null && globalLabelWeightPrev != null) break;
      }
    }
  }
  if (!preview) {
    // 🗺 import မလုပ်မီ snapshot — မှားတင်မိလျှင် တစ်ချက်နှိပ် rollback လုပ်နိုင်ရန်
    await snapshotBeforeImport(req.user, sets[0]?.source?.export || '', sets.map((s) => ({ id: s.id, kind: s.kind, count: s.count })));
    await saveRows(sets, req, { styleFrom, zoomFrom, prevStyles });
    bust();
    await logActivity(req.user, 'import_plot_layers', 'plots', sets[0].id, {
      export: sets[0].source?.export || '',
      styleFrom,
      zoomFrom,
      sets: sets.map((s) => ({ id: s.id, kind: s.kind, count: s.count })),
    });
  }

  res.json({
    ok: true,
    preview,
    warnings,
    export: sets[0].source?.export || '',
    plots: sets.filter((s) => s.kind === 'plot').reduce((n, s) => n + s.count, 0),
    sets: sets.map((s) => {
      // 🎨 styleFrom='app' — ယခင် row ရှိလျှင် ထို style (Admin ချိန်ထားသည့် အရောင်) ပြ။
      // saveRows က သိမ်းမည့် style နှင့် **အတိအကျ တူ** ရမည် — အကြိုပြက မူးယဉ် မဖြစ်စေရ
      const keptStyle = styleFrom === 'app' ? prevStyleOf(prevStyles, s.id, s.label) : null;
      const kept = !!keptStyle;
      // 🎨 zoom ဆက်သုံး — zoomFrom='app' + ယခင် row တွင် zoom ချိန်ထားသည် —
      // saveRows ၏ SQL CASE marker နှင့် **အတိအကျ တူ** (အကြိုပြက မူးယဉ် မဖြစ်စေရ)
      const prevZoom = zoomFrom === 'app' ? prevZoomOf(prevZooms, s.id, s.label) : null;
      const keptZoom = !!prevZoom;
      return {
        id: s.id,
        kind: s.kind,
        label: s.label,
        count: s.count,
        bbox: s.bbox,
        labelField: s.labelField,
        sampleLabel: s.sampleLabel,
        // 🔍 zoom ဆက်သုံးလျှင် **တကယ် သိမ်းမည့် တန်ဖိုး** (APP) ပြ — အကြိုပြက မူးယဉ် မဖြစ်စေရ
        minZoom: keptZoom && prevZoom.minZoom != null ? prevZoom.minZoom : s.minZoom,
        maxZoom: keptZoom && prevZoom.maxZoom != null ? prevZoom.maxZoom : s.maxZoom,
        // 🎨 UI badge — ဤ layer ၏ zoom ကို APP မှ ချိန်ထားသည့်အတိုင်း ဆက်သုံးမည်
        ...(keptZoom ? { zoomKept: true } : {}),
        style: kept
          ? keptStyle
          : (styleFrom === 'app'
            ? {
                ...(s.style || {}),
                ...(globalSelectColorPrev ? { selectColor: globalSelectColorPrev } : {}),
                ...(globalSelectStylePrev ? { selectStyle: globalSelectStylePrev } : {}),
                ...(globalLabelWeightPrev != null ? { labelWeight: globalLabelWeightPrev } : {}),
              }
            : s.style),
        // 🎨 UI badge — ဤ layer ၏ အရောင်ကို APP မှ ချိန်ထားသည့်အတိုင်း ဆက်သုံးမည်
        ...((kept || (styleFrom === 'app' && (globalSelectColorPrev || globalSelectStylePrev || globalLabelWeightPrev != null))) ? { styleKept: true } : {}),
        hash: s.hash,
      };
    }),
  });
}

// ---------------- 📡 ပြန်စနိုင်သည့် (resumable) တင်သွင်းမှု — session · အပိုင်းလိုက် ----------------
//  အင်တာနက် ပြတ်ကျလျှင် အစမှ ပြန်မတင်ရဘဲ **ကျန်သည့် အပိုင်းများသာ** ပြန်တင်သည်။
//   · zip  → ဖိုင်ကို 4MB အပိုင်းများ ဖြတ် (အပိုင်း တစ်ခုစီ = request တစ်ခု)
//   · ဖိုဒါ → ဖိုင် ≤150 ခု = အပိုင်း တစ်ခု (request အရေအတွက် ချွေတာ · relative path များအတိုင်း)
//  ⚠️ session ဖိုဒါများသည် `os.tmpdir()` အောက်တွင်သာ — client သို့ တစ်နေရာမှ မပြန်ပို့။
const partUpload = multer({
  storage: multer.memoryStorage(),
  preservePath: true, // ⚠️ folder လမ်း — အပေါ် `uploadMem` နှင့် တူညီသည့် အကြောင်းရင်း (layers/styles path မပျောက်ရ)
  limits: { fileSize: MAX_PART_BYTES, files: MAX_PART_FILES },
});

/** session အမှား (400/409/410) ကို သတ်မှတ် status ဖြင့် ပြန် — ကျန်အမှား `next` */
const sessionFail = (res, e, next) => {
  if (e && (e instanceof ImportSessionError || e.name === 'ImportSessionError')) {
    return res.status(e.status || 400).json({ error: e.message });
  }
  return next(e);
};

/** session အသစ် — client က ဖိုင် စာရင်း (manifest) ကို ကြိုတင် ပို့သည် */
router.post('/import/session', async (req, res, next) => {
  try {
    res.json({ ok: true, session: await openSession(req.body || {}, req.user) });
  } catch (e) {
    sessionFail(res, e, next);
  }
});

/** session အခြေအနေ — အင်တာနက် ပြတ်ပြီး ပြန်လာချိန် တင်ပြီးသား အပိုင်းများ သိရန် */
router.get('/import/session/:id', (req, res, next) => {
  try {
    res.json({ ok: true, session: statusOf(req.params.id) });
  } catch (e) {
    sessionFail(res, e, next);
  }
});

/** အပိုင်း တစ်ခု တင် — zip အပိုင်း (`chunk`) (သို့) ဖိုဒါ ဖိုင် အစု (`files`) */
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

/**
 * တင်ပြီးသား အပိုင်းများကို စု၍ import လုပ်သည် (runImport ကိုပင် ခေါ် — အပြုအမူ တူညီရမည်)။
 *  · `dry=1` — အကြိုပြ သာ · session ကို **ဆက်ထား** (တကယ် သွင်းချိန် ပြန်မတင်ရ)
 *  · `dry` မပါ — တကယ် သွင်း · ပြီးလျှင် session ဖိုဒါ ချက်ချင်း ဖျက်
 * ⚠️ ဤလမ်းကြောင်းတွင် ဒုတိယအကြိမ် **ဖိုင်တင်စရာ မလိုပါ** — မူလက payload ကို အကြိုပြ/သွင်း
 * နှစ်ကြိမ် တင်ရသဖြင့် ဒုတိယအကြိမ်တွင် ပြတ်လျှင်လည်း အလုပ်ဆုံးရှုံးသည်။
 */
router.post('/import/session/:id/commit', async (req, res, next) => {
  try {
    const { zip, loose } = await assemble(req.params.id);
    await runImport(req, res, { zip, loose });
    if (String(req.body?.dry || '') !== '1') await closeSession(req.params.id);
  } catch (e) {
    sessionFail(res, e, next);
  }
});

/** session ပယ် — client က ဖိုင် ပြောင်းရွေး/ဖျက်လျှင် ဆာဗာပေါ်ရှိ ဖိုဒါ ချက်ချင်း ရှင်းရန် */
router.delete('/import/session/:id', async (req, res, next) => {
  try {
    res.json({ ok: true, closed: await closeSession(req.params.id) });
  } catch (e) {
    next(e);
  }
});

/**
 * layer style/zoom ချိန်ညှိချက် (Admin) — QGIS က ပေးလာသည့် တန်ဖိုးများကို App အတွက်
 * လိုက်အောင် ပြင်ယူသည် (ဥပမာ — fill အပြည့်အစား မှိတ်နေသဖြင့် ဖျော့၍ ဂြိုဟ်တု မြေပုံ မြင်ရစေရန်)။
 * ခွင့်ပြုသည့် field များသာ ထိသည် — geojson/hash ကို မထိ (နောက် import တွင် အလိုအလျောက် ပြန်ညှိမည်)။
 * body: { fill?, fillOpacity?, fillStyle?, stroke?, weight?, labelColor?, labelPx?, haloColor?, haloWidth?,
 *         selectColor?, minZoom?, maxZoom?, visible? }
 * `selectColor` — ရှာဖွေရေး (MapSearchBox) တွင် အကွက်ကို ဘောင်ခတ်သည့် အရောင်။ QGIS export ထဲ
 * မပါသဖြင့် re-import တွင် saveRows က လက်ရှိ တန်ဖိုးကို ဆက်ထိန်းသည်။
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

/** မှတ်တမ်း စာရင်း — ဘယ်သူ · ဘယ်အချိန် · ဘယ် layer */
router.get('/import-log', async (req, res) => {
  res.json({ items: await listImportLog() });
});

/** 🔙 rollback — snapshot တစ်ခု၏ အချိန် (import မလုပ်မီ) သို့ ဇယား အလုံးစုံ ပြန် */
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

/**
 * 🗑 import မှတ်တမ်း တစ်ခု ဖျက် — ထို snapshot ၏ backup rows ပါ ဖျက်မည် (FK ON DELETE CASCADE)။
 * ဇယား (plot_layers) ကို **မ ထိ**ပါ — မှတ်တမ်း စာရင်း ရှင်းလင်းရုံသာ (2026-11-12 တောင်းဆိုချက်)။
 */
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
