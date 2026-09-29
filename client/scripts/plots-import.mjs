// ============================================================
//  🗺 QGIS (qgis2web) export → မြေပုံပေါ် ပြရန် data (QGIS အတိုင်း အတိအကျ)
//
//  QGIS တွင် "Export → Export to web map (qgis2web)" ဖြင့် ထုတ်ထားသော folder ကို ဖတ်၍
//  client/public/plots/ ထဲ သိမ်းသည် —
//    · <id>.geojson  — layer တစ်ခုချင်း၏ polygon များ (attribute အားလုံး မူရင်းအတိုင်း)
//    · index.json    — layer စာရင်း + QGIS မှ ယူထားသော **အရောင် · label · zoom အပိုင်းအခြား**
//
//  ⚠️ qgis2web ၏ format မှာ machine-generated ဖြစ်သဖြင့် ဖတ်နည်း —
//    OpenLayers export —
//      · layers/<name>.js        → data (`var json_<name> = {…};`)
//      · layers/layers.js        → min/maxResolution (ဘယ် zoom တွင် ပြမလဲ) · label field · နာမည်
//      · styles/<name>_style.js  → fill/stroke အရောင် · label font/အရောင် · halo (buffer)
//    Leaflet export (qgis2web တွင် "Leaflet" ရွေးထားလျှင်) —
//      · data/<name>.js          → data (တူတူ)
//      · index.html              → style · label · zoom အပိုင်းအခြား **အားလုံး** ဤနေရာတွင်သာ
//  QGIS ၏ resolution (meter/pixel) ကို Leaflet zoom အဖြစ် ပြောင်းသည် (Web Mercator)။
//
//  Run: cd client
//    npm run plots:import                        # QGIS export အသစ်ဆုံးကို အလိုအလျောက် ရှာသည်
//    npm run plots:import -- --from="D:/export"   # folder (သို့) .geojson/.js ဖိုင် တိုက်ရိုက်
//    npm run plots:import -- --from=... --name=dagon --label="ဒဂုံ အကွက်များ"
//    npm run plots:import -- --list               # လက်ရှိ သွင်းထားသည့် layer များ
//    npm run plots:import -- --remove=dagon       # ဖျက်
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/plots');
const INDEX_FILE = path.join(OUT_DIR, 'index.json');

const args = process.argv.slice(2);
const arg = (name) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};
const flag = (name) => args.includes(`--${name}`);

const ROUND = Number(arg('round') ?? 6);
// ဤ ကော်လံ ပါလျှင် "အကွက် (plot)" layer — မဟုတ်လျှင် နယ်နိမိတ်/အခြား (area)
const PLOT_KEY_RE = /^(plot_?no|plot|lot_?no|lot|parcel_?no|parcel|ကွက်)$/i;
const RES_Z0 = 156543.03392804097; // Web Mercator — zoom 0 တွင် meter/pixel

// ---------- helper ----------
const roundCoord = (v) => Number(Number(v).toFixed(ROUND));
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/** QGIS resolution (meter/pixel) → Leaflet zoom (ရွေ့လျားနေသူ၏ lat တွင်) */
export function zoomForResolution(res, lat) {
  const r = num(res);
  if (!r || r <= 0) return null;
  const cos = Math.cos(((num(lat) ?? 0) * Math.PI) / 180);
  return Math.log2((RES_Z0 * cos) / r);
}

/** QGIS maxResolution (res ≤ အများဆုံး) → ပြရမည့် zoom အနည်းဆုံး */
const minZoomFor = (maxRes, lat) => {
  const z = zoomForResolution(maxRes, lat);
  return z == null ? null : Math.max(0, Math.ceil(z - 1e-9));
};
/** QGIS minResolution (res ≥ အနည်းဆုံး) → ပြရမည့် zoom အများဆုံး */
const maxZoomFor = (minRes, lat) => {
  const z = zoomForResolution(minRes, lat);
  return z == null ? null : Math.max(0, Math.floor(z + 1e-9));
};

/** QGIS/qgis2web ၏ `var json_Layer = { … };` ဖိုင် (သို့) ရိုးရိုး GeoJSON ကို object အဖြစ် */
function readGeoJsonLike(file) {
  const text = fs.readFileSync(file, 'utf8').trim();
  if (text.startsWith('{')) return JSON.parse(text);
  const m = /=\s*([\s\S]*?);?\s*$/.exec(text);
  if (!m) throw new Error(`GeoJSON ဖတ်၍ မရပါ: ${file}`);
  return JSON.parse(m[1]);
}

/** တူညီသော အစက်များ ဖယ် + ring ပိတ်ကြောင်း သေချာစေသည် (coordinate ချုံ့လျှင် ဖြစ်တတ်သည်) */
function cleanRing(ring) {
  const out = [];
  for (const pt of ring) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const p = [roundCoord(pt[0]), roundCoord(pt[1])];
    const last = out[out.length - 1];
    if (last && last[0] === p[0] && last[1] === p[1]) continue;
    out.push(p);
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) out.push([first[0], first[1]]);
  }
  return out;
}

function cleanGeometry(geo) {
  if (!geo) return null;
  if (geo.type === 'Polygon') {
    const rings = (geo.coordinates || []).map(cleanRing).filter((r) => r.length >= 4);
    return rings.length ? { type: 'Polygon', coordinates: rings } : null;
  }
  if (geo.type === 'MultiPolygon') {
    const polys = (geo.coordinates || [])
      .map((poly) => poly.map(cleanRing).filter((r) => r.length >= 4))
      .filter((poly) => poly.length);
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return null;
}

const bboxOf = (features) => {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  for (const f of features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) for (const ring of poly) for (const [lng, lat] of ring) {
      if (lat < s) s = lat;
      if (lat > n) n = lat;
      if (lng < w) w = lng;
      if (lng > e) e = lng;
    }
  }
  return features.length ? [s, w, n, e] : null;
};

/** label field = `fieldLabels` ထဲ 'no label' မဟုတ်သော ကော်လံ (QGIS label ချိန်ထားသည့် ကော်လံ) */
function labelFieldOf(fieldLabels) {
  if (!fieldLabels) return null;
  for (const [k, v] of Object.entries(fieldLabels)) {
    if (v && !/no label/i.test(String(v))) return k;
  }
  return null;
}

/** `styles/<name>_style.js` မှ အရောင်/label ဆက်တင် */
function readStyle(file) {
  let src = '';
  try {
    src = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const grab = (re) => {
    const m = re.exec(src);
    return m ? m[1] : null;
  };
  // label ချိန်ထားသည့် ကော်လံ — style ဖိုင်က `feature.get("Plot_No")` ဖြင့် ရေးသည်
  const labelFrom = [...src.matchAll(/labelText = String\(feature\.get\("([^"]+)"\)\)/g)]
    .map((m) => m[1])
    .find((k) => k && k.trim());
  const mode = grab(/var placement = '(?:point|[^']*)';/) ? null : null;
  void mode;
  return {
    fill: grab(/fill: new ol\.style\.Fill\(\{color: '([^']+)'\}\)/) || grab(/(?:^|[\s{,])fillColor:\s*['"]([^'"]+)['"]/m),
    stroke: grab(/stroke: new ol\.style\.Stroke\(\{color: '([^']+)'/) || grab(/(?:^|[\s{,])color:\s*['"]([^'"]+)['"]/m),
    weight: num(grab(/stroke[^}]*?width: ([\d.]+)/)) ?? num(grab(/(?:^|[\s{,])weight:\s*([\d.]+)/m)),
    labelFrom: labelFrom || null,
    labelFont: grab(/var labelFont = "([^"]+)"/),
    labelColor: grab(/var labelFill = "([^"]+)"/),
    haloColor: grab(/var bufferColor = "([^"]+)"/),
    haloWidth: num(grab(/var bufferWidth = ([\d.]+)/)),
    offsetX: num(grab(/var offsetX = (-?[\d.]+)/)),
    offsetY: num(grab(/var offsetY = (-?[\d.]+)/)),
    textAlign: grab(/var textAlign = '([^']+)'/),
  };
}

/** `layers/layers.js` မှ layer တစ်ခု၏ ဆက်တင် (zoom အပိုင်းအခြား · label ကော်လံ · နာမည်) */
function readLayersJs(file) {
  let src = '';
  try {
    src = fs.readFileSync(file, 'utf8');
  } catch {
    return {};
  }
  const out = {};
  for (const name of new Set([...src.matchAll(/var lyr_([A-Za-z0-9_]+) = new ol\.layer\.Vector\(\{/g)].map((m) => m[1]))) {
    const start = src.indexOf(`var lyr_${name} = new ol.layer.Vector({`);
    const block = src.slice(start, src.indexOf('});', start));
    const fieldLabelsSrc = new RegExp(`lyr_${name}\\.set\\('fieldLabels', \\{([^}]*)\\}\\)`).exec(src);
    const fieldLabels = {};
    if (fieldLabelsSrc) {
      for (const m of fieldLabelsSrc[1].matchAll(/'([^']+)': '([^']*)'/g)) fieldLabels[m[1]] = m[2];
    }
    const titleM = /title: '<img[^>]*\/> ([^']*)'/.exec(block);
    out[name] = {
      popupTitle: (/popuplayertitle: '([^']*)'/.exec(block) || [])[1] || null,
      title: titleM ? titleM[1] : null,
      minResolution: num((/minResolution:\s*([\d.eE+-]+)/.exec(block) || [])[1]),
      maxResolution: num((/maxResolution:\s*([\d.eE+-]+)/.exec(block) || [])[1]),
      visible: !new RegExp(`lyr_${name}\\.setVisible\\(false\\)`).test(src),
      fieldLabels,
    };
  }
  return out;
}

const slug = (s) =>
  String(s || 'plots').toLowerCase().replace(/[^a-z0-9\u1000-\u109f]+/g, '-').replace(/^-+|-+$/g, '') || 'plots';

// ---------- source ----------
/** `--from` မပေးလျှင် QGIS/qgis2web ထုတ်ထားသည့် folder အသစ်ဆုံးကို ရှာသည် */
function newestQgisExport() {
  const roots = [
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp', 'qgis2web') : null,
    path.join(os.tmpdir(), 'qgis2web'),
  ].filter(Boolean);
  const cands = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root)) {
      const dir = path.join(root, name);
      if (fs.existsSync(path.join(dir, 'layers'))) cands.push({ dir, mtime: fs.statSync(dir).mtimeMs });
    }
  }
  cands.sort((a, b) => b.mtime - a.mtime);
  return cands.length ? cands[0].dir : null;
}

function layerFiles(from) {
  const st = fs.existsSync(from) ? fs.statSync(from) : null;
  if (!st) throw new Error(`မတွေ့ပါ: ${from}`);
  if (st.isFile()) return [from];
  // `layers/` (OpenLayers) · `data/` (Leaflet) · မူလ folder ကိုယ်တိုင်
  for (const d of [path.join(from, 'layers'), path.join(from, 'data'), from]) {
    if (!fs.existsSync(d)) continue;
    const files = fs.readdirSync(d)
      .filter((f) => /\.(js|geojson|json)$/i.test(f) && !/^(layers|index|manifest)\./i.test(f))
      .map((f) => path.join(d, f));
    if (files.length) return files;
  }
  throw new Error(`ဤ folder ထဲ GeoJSON/layers ဖိုင် မတွေ့ပါ: ${from}`);
}

const layerNameOf = (file) => path.basename(file).replace(/\.(js|geojson|json)$/i, '').replace(/^json_/, '');
const originDirOf = (file) => {
  const dir = path.dirname(file);
  const base = path.basename(dir);
  return base === 'layers' || base === 'data' ? path.dirname(dir) : dir;
};

/**
 * qgis2web ၏ **Leaflet** export သည် အရောင် · label · zoom အပိုင်းအခြားကို 
 * `styles/`·`layers/` အစား `index.html` ထဲ တိုက်ရိုက် ထည့်သည် (server ၏ lib/qgisExport.js နှင့် တူ)။
 */
function readIndexHtml(src) {
  const out = {};
  if (!src) return out;
  const slot = (name) => (out[name] ||= {});
  for (const m of src.matchAll(/function\s+style_([A-Za-z0-9_]+)_\d+\s*\([^)]*\)\s*\{([\s\S]{0,2000}?)return\s*\{([\s\S]{0,900}?)\}/g)) {
    const body = m[3];
    const s = slot(m[1]);
    const fill = /(?:^|[\s{,])fillColor:\s*['"]([^'"]+)['"]/.exec(body);
    if (fill && !/(?:^|[\s{,])fill:\s*false/.test(body) && !/(?:^|[\s{,])fillOpacity:\s*0\s*[,}]/.test(body)) s.fill = fill[1];
    const stroke = /(?:^|[\s{,])color:\s*['"]([^'"]+)['"]/.exec(body);
    if (stroke && !/(?:^|[\s{,])stroke:\s*false/.test(body)) s.stroke = stroke[1];
    const weight = /(?:^|[\s{,])weight:\s*([\d.]+)/.exec(body);
    if (weight) s.weight = Number(weight[1]);
  }
  for (const m of src.matchAll(/(?:^|\n)[^\n]*layer_([A-Za-z0-9_]+)\.eachLayer\(function\s*\(layer\)\s*\{([\s\S]{0,1500}?)\n\s*\}\);/g)) {
    const body = m[2];
    const s = slot(m[1]);
    const field = /\.properties\[['"]([^'"]+)['"]\]/.exec(body);
    if (field) s.labelField = field[1];
    const color = /(?:^|[\s;"'])color:\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/.exec(body);
    if (color) s.labelColor = color[1];
    const size = /font-size:\s*([\d.]+)\s*(pt|px)/.exec(body);
    const fam = /font-family:\s*\\*['"]?([^'";\\]+)/.exec(body);
    if (size) s.labelFont = `${size[1]}px ${(fam ? fam[1].trim() : 'sans-serif')}, sans-serif`;
    else if (fam) s.labelFont = `${fam[1].trim()}, sans-serif`;
  }
  for (const m of src.matchAll(/\.css_([A-Za-z0-9_]+)\s*\{[^}]*text-shadow:\s*([^;}]+)/g)) {
    const s = slot(m[1]);
    const color = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/.exec(m[2]);
    const width = /([\d.]+)px/.exec(m[2]);
    if (color) s.haloColor = color[1];
    if (width) s.haloWidth = Number(width[1]);
  }
  for (const m of src.matchAll(/map\.getZoom\(\)\s*<=\s*(-?[\d.]+)\s*&&\s*map\.getZoom\(\)\s*>=\s*(-?[\d.]+)\s*\)\s*\{\s*map\.addLayer\((?:cluster_|layer_)([A-Za-z0-9_]+)\)/g)) {
    const s = slot(m[3]);
    s.maxZoom = Number(m[1]);
    s.minZoom = Number(m[2]);
  }
  return out;
}

// ---------- index ----------
function readIndex() {
  try {
    const j = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    return Array.isArray(j.sets) ? j : { version: 2, sets: [] };
  } catch {
    return { version: 2, sets: [] };
  }
}

function writeIndex(idx) {
  idx.version = 2;
  idx.updatedAt = new Date().toISOString();
  idx.sets = idx.sets.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(INDEX_FILE, JSON.stringify(idx, null, 2) + '\n', 'utf8');
  return idx;
}

const kb = (n) => (n / 1024).toFixed(0) + ' KB';

// ---------- main ----------
function main() {
  const idx = readIndex();

  if (flag('list')) {
    if (!idx.sets.length) return console.log('layer မရှိသေးပါ — `npm run plots:import` ဖြင့် သွင်းပါ');
    for (const s of idx.sets) {
      const z = [s.minZoom != null ? `z≥${s.minZoom}` : null, s.maxZoom != null ? `z≤${s.maxZoom}` : null].filter(Boolean).join(' · ');
      console.log(`• ${s.kind === 'plot' ? 'အကွက်' : 'နယ်နိမိတ်'} — ${s.label} · ${s.count} ခု · ${s.file}${z ? ` · ${z}` : ''}`);
    }
    return;
  }

  const remove = arg('remove');
  if (remove) {
    const hit = idx.sets.find((s) => s.id === remove);
    if (!hit) return console.log(`မတွေ့ပါ: ${remove}`);
    fs.rmSync(path.join(OUT_DIR, hit.file), { force: true });
    writeIndex({ version: 2, sets: idx.sets.filter((s) => s.id !== remove) });
    console.log(`🗑 ဖျက်ပြီး: ${hit.id} (${hit.label}) — မြေပုံပေါ်မှ ချက်ချင်း ပျောက်သွားမည်`);
    return;
  }

  const from = arg('from') ?? newestQgisExport();
  if (!from) {
    console.log('QGIS export မတွေ့ပါ — QGIS တွင် Export → qgis2web ဖြင့် ထုတ်ပြီးမှ ပြန် run ပါ');
    console.log('(သို့) `npm run plots:import -- --from="<folder>"` ဖြင့် တိုက်ရိုက် ညွှန်ပါ');
    process.exitCode = 1;
    return;
  }
  console.log(`📂 ရင်းမြစ်: ${from}`);

  const files = layerFiles(from);
  const origin = originDirOf(files[0]);
  const layersJs = readLayersJs(path.join(origin, 'layers', 'layers.js'));
  // Leaflet export — style · label · zoom အားလုံး index.html ထဲ (မရှိလျှင် ဗလာ)
  let htmlMeta = {};
  try {
    htmlMeta = readIndexHtml(fs.readFileSync(path.join(origin, 'index.html'), 'utf8'));
  } catch {
    htmlMeta = {};
  }

  const newSets = [];
  for (const file of files) {
    const name = layerNameOf(file);
    const meta = layersJs[name] || {};
    let gj;
    try {
      gj = readGeoJsonLike(file);
    } catch (e) {
      console.log(`   ⚠️  ${name} — ဖတ်၍ မရပါ (${e.message})`);
      continue;
    }
    const feats = Array.isArray(gj?.features) ? gj.features : [];

    const out = [];
    for (const f of feats) {
      const geometry = cleanGeometry(f.geometry);
      if (!geometry) continue;
      const props = {};
      let lot = null;
      for (const [k, v] of Object.entries(f.properties || {})) {
        if (k === 'fid') continue; // qgis2web ဖြည့်သည့် အတွင်းပိုင်း id — မလိုပါ
        if (v == null) continue;
        props[k] = v;
        if (!lot && PLOT_KEY_RE.test(String(k).trim())) lot = String(v);
      }
      out.push({
        type: 'Feature',
        properties: lot && !props.lot ? { lot, ...props } : props,
        geometry,
      });
    }
    if (!out.length) {
      console.log(`   ↷ ${name} — polygon မရှိပါ (point/line layer) — ချန်လှပ်`);
      continue;
    }

    const style = readStyle(path.join(origin, 'styles', `${name}_style.js`)) || {};
    const html = htmlMeta[name] || {};
    const lotKey = Object.keys(out[0].properties).find((k) => PLOT_KEY_RE.test(String(k).trim())) || null;
    const labelField = labelFieldOf(meta.fieldLabels) || style.labelFrom || html.labelField
      || lotKey || (Object.keys(out[0].properties)[0] ?? null);
    const kind = lotKey ? 'plot' : 'area';
    const bbox = bboxOf(out);
    const lat = bbox ? (bbox[0] + bbox[2]) / 2 : 0;
    const id = slug(arg('name') || name) + (kind === 'plot' ? '' : '-area');

    const entry = {
      id,
      kind,
      label: (arg('label') && kind === 'plot' ? arg('label') : null) || meta.popupTitle || meta.title || name,
      file: `${id}.geojson`,
      count: out.length,
      bbox,
      labelField,
      sampleLabel: labelField ? String(out[0].properties[labelField] ?? '') : '',
      minZoom: minZoomFor(meta.maxResolution, lat) ?? html.minZoom ?? null,
      // 🚫 အကွက် (plot) — QGIS ၏ minResolution (ချဲ့လာလျှင် ဖျောက်သည့် scale limit) ကို မယူပါ။
      // အကွက် ဖတ်ရန် ချဲ့ရသဖြင့် ချဲ့လာလျှင် အကွက် ပျောက်စေရ (ပြဿနာ 2026-09-29) ·
      // ရပ်ကွက်/နယ်နိမိတ် (area) သည် မူလအတိုင်း လိုက်နာသည်။
      maxZoom: kind === 'plot' ? null : (maxZoomFor(meta.minResolution, lat) ?? html.maxZoom ?? null),
      visible: meta.visible !== false,
      style: {
        fill: style.fill || html.fill || null,
        stroke: style.stroke || html.stroke || null,
        weight: style.weight ?? html.weight ?? 1,
        labelFont: style.labelFont || html.labelFont || null,
        labelColor: style.labelColor || html.labelColor || null,
        haloColor: style.haloColor || html.haloColor || null,
        haloWidth: style.haloWidth ?? html.haloWidth ?? null,
        offsetX: style.offsetX ?? 0,
        offsetY: style.offsetY ?? 0,
        textAlign: style.textAlign || null,
      },
      source: { file: path.basename(file), export: path.basename(origin) },
      importedAt: new Date().toISOString(),
    };

    fs.mkdirSync(OUT_DIR, { recursive: true });
    const body = JSON.stringify({ type: 'FeatureCollection', features: out });
    fs.writeFileSync(path.join(OUT_DIR, entry.file), body, 'utf8');
    // content hash — client က `<file>?v=<hash>` ဖြစ် ဆဲါသည်။ browser cache (၇ ရက်) က
    // ဒေတာ ပြောင်းချိန် အလိုအလျောက် သက်သွားသည် (အဟောင်း အကွက် ပြန်မပေါ်စေရ)
    entry.hash = crypto.createHash('sha1').update(body).digest('hex').slice(0, 10);
    newSets.push(entry);

    const z = [entry.minZoom != null ? `zoom ≥ ${entry.minZoom}` : null, entry.maxZoom != null ? `zoom ≤ ${entry.maxZoom}` : null]
      .filter(Boolean).join(' · ') || 'zoom အားလုံး';
    console.log(`   ✓ ${name} → ${entry.file}`);
    console.log(`     ${kind === 'plot' ? 'အကွက်' : 'နယ်နိမိတ်'} ${out.length} ခု · ${kb(Buffer.byteLength(body))} · ${z}`);
    console.log(`     အရောင် fill ${entry.style.fill || '—'} · stroke ${entry.style.stroke || '—'} · label ${labelField || '—'}${entry.sampleLabel ? ` ("${entry.sampleLabel}")` : ''}`);
    void newSets;
  }

  if (!newSets.length) {
    console.log('⚠️  polygon layer တစ်ခုမှ မသွင်းနိုင်ပါ — QGIS layer များကို စစ်ပါ');
    process.exitCode = 1;
    return;
  }

  // ဤ export မှ layer အားလုံးကို အစားထိုး (အဟောင်း ဖိုင် ရှင်းလင်း)
  const keepIds = new Set(newSets.map((s) => s.id));
  for (const old of idx.sets) {
    if (old.source && old.source.export === path.basename(origin) && !keepIds.has(old.id)) {
      fs.rmSync(path.join(OUT_DIR, old.file), { force: true });
    }
  }
  const byId = new Map(idx.sets.map((s) => [s.id, s]));
  for (const s of newSets) byId.set(s.id, s);
  writeIndex({ version: 2, sets: [...byId.values()] });

  const plots = newSets.filter((s) => s.kind === 'plot').reduce((n, s) => n + s.count, 0);
  console.log(`\n✅ သွင်းပြီး — client/public/plots/index.json (layer ${byId.size} ခု · အကွက် ${plots} ကွက်)`);
  console.log('   App မြေပုံပေါ်ရှိ "အကွက်" ခလုတ်ကို နှိပ်၍ ကြည့်ပါ (QGIS ၏ အရောင်/label/zoom အတိုင်း)');
}

main();
