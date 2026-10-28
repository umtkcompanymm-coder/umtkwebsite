// ============================================================
//  🗺 QGIS (qgis2web) export → မြေပုံ layer (pure · DB/fs မထိ)
//
//  Admin က QGIS export (zip) ကို တင်လိုက်ချိန်တွင် server က ဤ parser ဖြင့်
//  layer တစ်ခုချင်းစီကို **QGIS ၏ အရောင် · label · zoom အပိုင်းအခြား အတိုင်း**
//  ပြန်ပြရန် data အဖြစ် ပြောင်းသည် (route/plots.js → plot_layers ဇယား)။
//
//  ⚠️ qgis2web ၏ format မှာ machine-generated — ဖတ်နည်း (client/scripts/plots-import.mjs
//  နှင့် အတူတူ · ဤနေရာတွင် fs မလိုဘဲ **text အဖြစ်** ယူသဖြင့် zip ထဲမှ တိုက်ရိုက် ဖတ်နိုင်သည်):
//
//  OpenLayers export —
//    · layers/<name>.js        → data (`var json_<name> = {…};`)
//    · layers/layers.js        → min/maxResolution (ဘယ် zoom တွင် ပြမလဲ) · label field · နာမည်
//    · styles/<name>_style.js  → fill/stroke အရောင် · label font/အရောင် · halo (buffer)
//
//  Leaflet export (qgis2web တွင် "Leaflet" ရွေးထားလျှင်) — ဖိုဒါ ဖွဲ့စည်းပုံ ကွာသည်:
//    · data/<name>.js          → data (တူတူ)
//    · index.html              → **style function · label · zoom အပိုင်းအခြား အားလုံး** ဤနေရာတွင်
//      (`function style_X_0() { return { color: 'rgba(…)', fillColor: '…', weight: 1 } }` ·
//       `layer_X.eachLayer(…)` ထဲ `feature.properties['Plot_No']` ·
//       `if (map.getZoom() <= 16 && map.getZoom() >= 0) { map.addLayer(layer_X); }`)
//      ⇒ `styles/`/`layers/` ဖိုင်များ လုံးဝ မရှိပါ — index.html ကို မဖတ်လျှင် အရောင်/label မရ။
//
//  QGIS ၏ resolution (meter/pixel) ကို Leaflet zoom အဖြစ် ပြောင်းသည် (Web Mercator)။
//  export ဖိုဒါ အတွင်းရှိ အခြား `.js` (leaflet · labelgun · rbush … vendored library) များကို
//  **တိတ်ဆိတ်စွာ ကျော်**သည် — layer data မဟုတ်သဖြင့် သတိပေးချက် မထုတ်ပါ။
//
//  `.geojson` ဖိုင် တိုက်ရိုက် တင်လျှင်လည်း လက်ခံသည် (style မပါ — QGIS default အရောင်)။
// ============================================================
import crypto from 'node:crypto';

export const RES_Z0 = 156543.03392804097; // Web Mercator — zoom 0 တွင် meter/pixel
// ဤ ကော်လံ ပါလျှင် "အကွက် (plot)" layer — မဟုတ်လျှင် နယ်နိမိတ်/အခြား (area)
export const PLOT_KEY_RE = /^(plot_?no|plot|lot_?no|lot|parcel_?no|parcel|ကွက်)$/i;
/** တစ်ကြိမ် zip တွင် လက်ခံသည့် ဖိုင် အရေအတွက် အများဆုံး (zip bomb / ဖိုင် ထောင်ပေါင်းများစွာ ကာရန်) */
export const MAX_ENTRIES = 3000;
/**
 * 🪶 layer တစ်ခုချင်းစီ၏ polygon အများဆုံး (ဧရိယာ ထောင်ပေါင်းများစွာ ပါသော export ကို ငြင်း)
 *
 * 2026-10-28 — 100,000 → **20,000** သို့ ချုံ့။ တိုင်းတာချက်: feature 2,373 ပါ layer တစ်ခုသည်
 * 517 KB (gzip 58 KB) ဖြစ်သဖြင့် 100,000 ဆိုလျှင် ~21 MB payload ဖြစ်မည် — ဖုန်း data ဖြင့်
 * မဖွင့်နိုင်တော့ပါ။ ကန့်သတ်ချက် ကျော်လျှင် layer ကို **ချန်လှပ်** (တိတ်တဆိတ် ဖြတ်မချ) ပြီး
 * ရပ်ကွက်/ဇုန် အလိုက် ခွဲတင်ရန် သတိပေးသည်။
 */
export const MAX_FEATURES = 20000;
/**
 * 🪶 coordinate ကို ချုံ့မည့် ဒဿမ နေရာ — 5 = ~1.1 m အမှား (မြေကွက် နယ်နိမိတ်အတွက် လုံလောက်)
 *
 * QGIS export သည် 7–9 ဒသမ (mm အဆင့်) ဖြင့် လာတတ်သည် — ထိုအတိုင်း သိမ်းလျှင် payload/DB
 * အလကား ကြီးသည် (ဒေတာ တိတိကျကျ တိုင်းထားသည်: 5dp → gzip −12% · 4dp → −29%)။
 */
export const COORD_DIGITS = 5;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/** QGIS resolution (meter/pixel) → Leaflet zoom (ထို lat တွင်) */
export function zoomForResolution(res, lat) {
  const r = num(res);
  if (!r || r <= 0) return null;
  const cos = Math.cos(((num(lat) ?? 0) * Math.PI) / 180);
  return Math.log2((RES_Z0 * cos) / r);
}

/** QGIS maxResolution (res ≤ အများဆုံး) → ပြရမည့် zoom အနည်းဆုံး */
export function minZoomFor(maxRes, lat) {
  const z = zoomForResolution(maxRes, lat);
  return z == null ? null : Math.max(0, Math.ceil(z - 1e-9));
}
/** QGIS minResolution (res ≥ အနည်းဆုံး) → ပြရမည့် zoom အများဆုံး */
export function maxZoomFor(minRes, lat) {
  const z = zoomForResolution(minRes, lat);
  return z == null ? null : Math.max(0, Math.floor(z + 1e-9));
}

export const slug = (s) =>
  String(s || 'plots').toLowerCase().replace(/[^a-z0-9\u1000-\u109f]+/g, '-').replace(/^-+|-+$/g, '') || 'plots';

/** qgis2web ၏ `var json_Layer = { … };` ဖိုင် (သို့) ရိုးရိုး GeoJSON စာသား → object */
export function readGeoJsonLike(text) {
  const src = String(text || '').trim();
  if (src.startsWith('{')) return JSON.parse(src);
  const m = /=\s*([\s\S]*?);?\s*$/.exec(src);
  if (!m) throw new Error('GeoJSON ဖတ်၍ မရပါ');
  return JSON.parse(m[1]);
}

const roundCoord = (v, digits) => Number(Number(v).toFixed(digits));

/** တူညီသော အစက်များ ဖယ် + ring ပိတ်ကြောင်း သေချာစေသည် (coordinate ချုံ့လျှင် ဖြစ်တတ်သည်) */
export function cleanRing(ring, digits = COORD_DIGITS) {
  const out = [];
  for (const pt of Array.isArray(ring) ? ring : []) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    if (!Number.isFinite(Number(pt[0])) || !Number.isFinite(Number(pt[1]))) continue;
    const p = [roundCoord(pt[0], digits), roundCoord(pt[1], digits)];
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

/** Polygon/MultiPolygon သာ လက်ခံ (point/line layer များ ချန်လှပ်) */
export function cleanGeometry(geo, digits = COORD_DIGITS) {
  if (!geo) return null;
  if (geo.type === 'Polygon') {
    const rings = (geo.coordinates || []).map((r) => cleanRing(r, digits)).filter((r) => r.length >= 4);
    return rings.length ? { type: 'Polygon', coordinates: rings } : null;
  }
  if (geo.type === 'MultiPolygon') {
    const polys = (geo.coordinates || [])
      .map((poly) => poly.map((r) => cleanRing(r, digits)).filter((r) => r.length >= 4))
      .filter((poly) => poly.length);
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return null;
}

/**
 * feature စာရင်း → `[south, west, north, east]` (ချုံ့ပြီး coordinate မှ တွက်သည်)
 *
 * Export လုပ်သည် — maintenance script (scripts/qgis-plots-requantize.mjs) က
 * ပြန်ချုံ့ပြီးနောက် bbox ကို ဒေတာနှင့် ကိုက်ညီအောင် ပြန်တွက်ရန် သုံးသည်။
 */
export const bboxOf = (features) => {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  for (const f of features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      for (const ring of poly) {
        for (const pt of ring) {
          const lng = pt[0], lat = pt[1];
          if (lat < s) s = lat;
          if (lat > n) n = lat;
          if (lng < w) w = lng;
          if (lng > e) e = lng;
        }
      }
    }
  }
  return features.length ? [s, w, n, e] : null;
};

/**
 * label field = `fieldLabels` ထဲ 'no label' မဟုတ်သော ကော်လံ (QGIS label ချိန်ထားသည့် ကော်လံ)။
 * ⚠️ QGIS က `{'fid': 'inline label - always visible', 'Plot_No': 'inline label - …'}` ကဲ့သို့
 * **အကော်လံလုံး** ကို အတူတူ သတ်မှတ်တတ်သဖြင့် — အကွက် ကော်လံ (plot/lot/ကွက်) ကို ဦးစားပေး၊
 * ပြီးမှ `fid` (qgis2web ဖြည့်သည့် အတွင်းပိုင်း id) ကဲ့သို့ မဟုတ်သည့် ကော်လံကို ယူသည်။
 */
export function labelFieldOf(fieldLabels) {
  if (!fieldLabels) return null;
  const keys = Object.entries(fieldLabels)
    .filter(([, v]) => v && !/no label/i.test(String(v)))
    .map(([k]) => k);
  if (!keys.length) return null;
  return keys.find((k) => PLOT_KEY_RE.test(String(k).trim()))
    || keys.find((k) => String(k).toLowerCase() !== 'fid')
    || keys[0];
}

const grab = (src, re) => {
  const m = re.exec(src);
  return m ? m[1] : null;
};

/** `styles/<name>_style.js` စာသား → အရောင်/label ဆက်တင် */
export function readStyle(text) {
  const src = String(text || '');
  if (!src) return null;
  // label ချိန်ထားသည့် ကော်လံ — style ဖိုင်က `if (feature.get("Ward") !== null) { labelText = String(feature.get("Ward")); }`
  // ဖြင့် ရေးသည် (qgis2web 3.x · ရှေး ပုံစံ `var labelText = String(feature.get("Plot_No"));` ကိုလည်း လက်ခံသည်)
  const labelFrom = [...src.matchAll(/feature\.get\("([^"]+)"\)\s*!==\s*null/g), ...src.matchAll(/labelText = String\(feature\.get\("([^"]+)"\)\)/g)]
    .map((m) => m[1])
    .find((k) => k && k.trim());
  return {
    // OpenLayers — `fill: new ol.style.Fill({color: 'rgba(…)'})` · `stroke: new ol.style.Stroke({color: '…'})`
    // Leaflet — `fillColor: 'rgba(…)'` · `color: 'rgba(…)'` · `weight: 0.988` (unquoted keys)
    fill: grab(src, /fill: new ol\.style\.Fill\(\{color: '([^']+)'\}\)/) || grab(src, /(?:^|[\s{,])fillColor:\s*['"]([^'"]+)['"]/m),
    stroke: grab(src, /stroke: new ol\.style\.Stroke\(\{color: '([^']+)'/) || grab(src, /(?:^|[\s{,])color:\s*['"]([^'"]+)['"]/m),
    weight: num(grab(src, /stroke[^}]*?width: ([\d.]+)/)) ?? num(grab(src, /(?:^|[\s{,])weight:\s*([\d.]+)/m)),
    labelFrom: labelFrom || null,
    labelFont: grab(src, /var labelFont = "([^"]+)"/),
    labelColor: grab(src, /var labelFill = "([^"]+)"/),
    haloColor: grab(src, /var bufferColor = "([^"]+)"/),
    haloWidth: num(grab(src, /var bufferWidth = ([\d.]+)/)),
    offsetX: num(grab(src, /var offsetX = (-?[\d.]+)/)),
    offsetY: num(grab(src, /var offsetY = (-?[\d.]+)/)),
    textAlign: grab(src, /var textAlign = '([^']+)'/),
  };
}

/** `layers/layers.js` စာသား → layer တစ်ခုချင်းစီ၏ ဆက်တင် (zoom အပိုင်းအခြား · label ကော်လံ · နာမည်) */
export function readLayersJs(text) {
  const src = String(text || '');
  const out = {};
  if (!src) return out;
  // OpenLayers — `var lyr_X = new ol.layer.Vector({` · Leaflet — `var layer_X = new L.geoJson(json_X, {`
  const declRe = /var\s+(?:lyr_|layer_)([A-Za-z0-9_]+)\s*=\s*new\s+(?:ol\.layer\.Vector\(\{|L\.geoJson[n]*\()/g;
  for (const name of new Set([...src.matchAll(declRe)].map((m) => m[1]))) {
    const declM = new RegExp(`var\\s+(?:lyr_|layer_)${name}\\s*=\\s*new`).exec(src);
    const start = declM ? declM.index : -1;
    const end = start < 0 ? -1 : src.indexOf('});', start);
    const block = start < 0 ? '' : src.slice(start, end < 0 ? src.length : end);
    const fieldLabelsSrc = new RegExp(`lyr_${name}\\.set\\('fieldLabels', \\{([^}]*)\\}\\\)`).exec(src);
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

/** `10pt` → `13.3` · `13px` → `13` (QGIS က Leaflet export တွင် pt၊ OL တွင် px ရေးသည်) */
const pxOf = (n, unit) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return n;
  return String(unit || 'px').toLowerCase() === 'pt' ? Math.round(v * (4 / 3) * 10) / 10 : v;
};

/**
 * `css/qgis2web.css` စာသား → layer တစ်ခုချင်းစီ၏ label ဘောင်ခတ်ခြင်း (halo)။
 * Leaflet export တွင် QGIS က label တစ်ခုစီအတွက်
 * `.css_<layer> { pointer-events: none!important; text-shadow: -2px -2px 0 #fafafa, … }`
 * ကို ဤဖိုင်ထဲသာ ရေးသည် — မဖတ်လျှင် အကွက်အရောင်ပေါ် စာသား မဖတ်နိုင်ပါ။
 *
 * @returns {Object<string, {haloColor?: string, haloWidth?: number}>}
 */
export function readQgisCss(text) {
  const out = {};
  const src = String(text || '');
  if (!src) return out;
  for (const m of src.matchAll(/\.css_([A-Za-z0-9_]+)[^{}]*\{([^}]*)\}/g)) {
    const color = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/.exec(m[2]);
    const width = /(-?[\d.]+)px/.exec(m[2]);
    if (!color && !width) continue;
    const s = (out[m[1]] ||= {});
    if (color && !s.haloColor) s.haloColor = color[1];
    if (width && s.haloWidth == null) s.haloWidth = Math.abs(Number(width[1]));
  }
  return out;
}

const layerNameOf = (file) => String(file).split(/[\\/]/).pop().replace(/\.(js|geojson|json)$/i, '').replace(/^json_/, '');
/** layer ဖိုင်၏ "export root" — `<root>/layers/<name>.js` / `<root>/data/<name>.js` ဖြစ်လျှင် `<root>` */
const originOf = (file) => {
  const parts = String(file).replace(/\\/g, '/').split('/');
  parts.pop();
  const dir = parts[parts.length - 1];
  if (dir === 'layers' || dir === 'data') parts.pop();
  return parts.join('/');
};

/** layer data ဖိုင် ဖြစ်နိုင်သော path လား — `layers/*.js` (OL) · `data/*.js` (Leaflet) · `*.geojson` */
const LAYER_DIR_RE = /^(layers|data)$/i;
const META_BASE_RE = /^(layers|index|manifest|qgis2web_expressions)\.(js|json)$/i;
function layerCandidate(path) {
  const p = String(path || '').replace(/\\/g, '/');
  if (/\.geojson$/i.test(p)) return 'geojson';
  if (!/\.js$/i.test(p)) return null;
  const base = p.split('/').pop();
  if (META_BASE_RE.test(base) || /_style\.js$/i.test(base)) return null;
  const dir = p.split('/').slice(-2, -1)[0] || '';
  return LAYER_DIR_RE.test(dir) ? 'layer' : null;
}

/**
 * qgis2web ၏ **Leaflet** export သည် layer ဖွင့်ပုံ (အရောင် · label · zoom အပိုင်းအခြား) ကို
 * `styles/`/`layers/` ဖိုင်များ အစား `index.html` ထဲ တိုက်ရိုက် ထည့်သည်။
 * ထို ဖိုင်မှ layer တစ်ခုချင်းစီ၏ ဆက်တင်ကို ဆွဲထုတ်သည် (မတွေ့လျှင် ဘာမှ မပြောင်း — OL ကို မထိ)။
 *
 * @returns {Object<string, {fill?: string, stroke?: string, weight?: number, labelField?: string,
 *   labelFont?: string, labelColor?: string, haloColor?: string, haloWidth?: number,
 *   minZoom?: number, maxZoom?: number}>}
 */
export function readIndexHtml(text) {
  const src = String(text || '');
  const out = {};
  if (!src) return out;
  const slot = (name) => (out[name] ||= {});

  // style — `function style_X_0() { return { … fillColor: 'rgba(…)', color: 'rgba(…)', weight: 1 } }`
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

  // label — `layer_X.eachLayer(function (layer) { … feature.properties['Plot_No'] … })`
  for (const m of src.matchAll(/(?:^|\n)[^\n]*layer_([A-Za-z0-9_]+)\.eachLayer\(function\s*\(layer\)\s*\{([\s\S]{0,1500}?)\n\s*\}\);/g)) {
    const body = m[2];
    const s = slot(m[1]);
    const field = /\.properties\[['"]([^'"]+)['"]\]/.exec(body);
    if (field) s.labelField = field[1];
    const color = /(?:^|[\s;"'])color:\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/.exec(body);
    if (color) s.labelColor = color[1];
    // QGIS သည် Leaflet export တွင် font ကို `pt` ဖြင့် ရေးသည် (`font-size: 10pt;`) —
    // CSS px သို့ ပြောင်းမှ QGIS နှင့် တူညီသည် (10pt = 13.3px · မပြောင်းလျှင် ၂၅% သေး)
    const size = /font-size:\s*([\d.]+)\s*(pt|px)/.exec(body);
    const fam = /font-family:\s*\\*['"]?([^'";\\]+)/.exec(body);
    if (size) s.labelFont = `${pxOf(size[1], size[2])}px ${(fam ? fam[1].trim() : 'sans-serif')}, sans-serif`;
    else if (fam) s.labelFont = `${fam[1].trim()}, sans-serif`;
    // label ရွှေ့ချက် — QGIS က `offset: [-0, -16]` ဖြင့် ရေးသည် (သင်္ကေတအဖြစ် သိမ်း —
    // client က အတွင်းအမှတ်ကို အလယ်တည့်တည့် ထားလိုသဖြင့် ဤတန်ဖိုးကို မသုံး)
    const off = /(?:^|[\s{,])offset:\s*\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/.exec(body);
    if (off) { s.offsetX = Number(off[1]); s.offsetY = Number(off[2]); }
  }

  // label halo (buffer) — CSS တွင် `text-shadow: -3px -3px #fafafa, …`
  // (Leaflet export မှာ ဤစည်းမျဉ်းများသည် index.html မဟုတ်ဘဲ `css/qgis2web.css` ထဲ — readQgisCss ကြည့်)
  for (const [name, v] of Object.entries(readQgisCss(src))) Object.assign(slot(name), v);

  // zoom အပိုင်းအခြား — `if (map.getZoom() <= 16 && map.getZoom() >= 0) { map.addLayer(layer_Wards_2); }`
  for (const m of src.matchAll(/map\.getZoom\(\)\s*<=\s*(-?[\d.]+)\s*&&\s*map\.getZoom\(\)\s*>=\s*(-?[\d.]+)\s*\)\s*\{\s*map\.addLayer\((?:cluster_|layer_)([A-Za-z0-9_]+)\)/g)) {
    const s = slot(m[3]);
    s.maxZoom = Number(m[1]);
    s.minZoom = Number(m[2]);
  }

  return out;
}

/**
 * qgis2web export (သို့) GeoJSON ဖိုင်များ → layer set များ။
 *
 * @param {Array<{path: string, text: string}>} entries — zip ထဲ/upload ထဲက စာသားဖိုင်များ
 * @param {{ name?: string, label?: string, digits?: number }} opts — `name` က root layer id ကို
 *   အစားထိုးသည် (မြန်မာ ဖိုင်​နာမည်များအတွက်) · `label` က ပြသမည့် နာမည်
 * @returns {{ sets: Array<object>, warnings: string[] }}
 */
export function parseQgisExport(entries, { name, label, digits = COORD_DIGITS } = {}) {
  const warnings = [];
  const list = Array.isArray(entries) ? entries : [];
  const textAt = (p) => {
    const hit = list.find((e) => String(e.path).replace(/\\/g, '/').toLowerCase() === String(p).replace(/\\/g, '/').toLowerCase());
    return hit ? String(hit.text ?? '') : '';
  };

  // layer ဖိုင်များ — `layers/<name>.js` (OL) · `data/<name>.js` (Leaflet) · `.geojson`
  // ⚠️ export ဖိုဒါ ထဲက vendored `.js` (leaflet · labelgun · rbush …) များကို **မထည့်** —
  // ထို့ကြောင့် "ဖတ်၍ မရပါ" သတိပေးချက် ထောင်ပေါင်းများစွာ ပေါ်တော့မည် မဟုတ်ပါ။
  let layerFiles = list.filter((e) => layerCandidate(e.path));
  if (!layerFiles.length) {
    // ရှေးပုံစံ/ဖိုဒါ မပါဘဲ တင်လာသည့် ဖိုင်များ — GeoJSON-like ဟု "အနံ့စမ်း" သည်
    // (parse မရလျှင် တိတ်ဆိတ်စွာ ကျော် — သတိပေးချက် မထုတ်)
    layerFiles = list.filter((e) => {
      const base = String(e.path || '').replace(/\\/g, '/').split('/').pop();
      // ⚠️ `"features":` ကို **၂၀၀၀ အက္ခရာ အထိ** ရှာသည် (မူလ ၄၀၀) — QGIS OL export များတွင်
      // `crs`/`name`/ကော်လံ ဖော်ပြချက် ကြားထား၍ `features` သည် ၄၀၀ ကျော်နိုင်သည်;
      // (ဖိုဒါ ဖိုင်၏ path မပါဘဲ တင်လာသည့် — cache ထဲ ကျန်နေသည့် client — အခြေအနေအတွက် အရန် လမ်း)
      return /\.(js|json)$/i.test(base) && !/_style\.js$/i.test(base) && /["']features["']\s*:/.test(String(e.text || '').slice(0, 2000));
    });
  }
  if (!layerFiles.length) {
    return { sets: [], warnings: ['layers/*.js (သို့) .geojson ဖိုင် မတွေ့ပါ — QGIS export ဖိုဒါ တစ်ခုလုံးကို zip လုပ်ပြီး တင်ပါ'] };
  }
  const inFolder = (e) => layerCandidate(e.path) === 'layer';

  const root = originOf(layerFiles[0].path);
  const layersMeta = readLayersJs(textAt(root ? `${root}/layers/layers.js` : 'layers/layers.js'));
  // index.html — Leaflet export တွင် style/label/zoom အားလုံး ဤနေရာတွင်သာ ရှိသည်
  const htmlAt = (p) => {
    const hit = list.find((e) => String(e.path || '').replace(/\\/g, '/').split('/').pop() === p);
    return hit ? String(hit.text || '') : '';
  };
  const htmlMeta = readIndexHtml(
    textAt(root ? `${root}/index.html` : 'index.html') || htmlAt('index.html')
  );
  // Leaflet export — label halo (text-shadow) သည် `css/qgis2web.css` ထဲသာ ရှိသည်
  const cssMeta = readQgisCss(
    textAt(root ? `${root}/css/qgis2web.css` : 'css/qgis2web.css') || htmlAt('qgis2web.css')
  );

  const sets = [];
  for (const file of layerFiles) {
    const lname = layerNameOf(file.path);
    const meta = layersMeta[lname] || {};
    let gj;
    try {
      gj = readGeoJsonLike(file.text);
    } catch (e) {
      // `layers/`/`data/` ထဲက ဖိုင်သာ တကယ့် layer data ဖြစ်သင့်သဖြင့် — ထိုအခါမှ သတိပေး
      if (inFolder(file)) warnings.push(`${lname} — ဖတ်၍ မရပါ (${e.message}) — ချန်လှပ်`);
      continue;
    }
    const feats = Array.isArray(gj?.features) ? gj.features : [];
    if (feats.length > MAX_FEATURES) {
      warnings.push(`${lname} — feature ${feats.length} ခု (အများဆုံး ${MAX_FEATURES}) — ချန်လှပ် · ရပ်ကွက်/ဇုန် အလိုက် ခွဲ၍ တင်ပါ`);
      continue;
    }

    const out = [];
    for (const f of feats) {
      const geometry = cleanGeometry(f.geometry, digits);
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
      warnings.push(`${lname} — polygon မရှိပါ (point/line layer) — ချန်လှပ်`);
      continue;
    }

    const styleText = textAt(root ? `${root}/styles/${lname}_style.js` : `styles/${lname}_style.js`);
    const style = readStyle(styleText) || {};
    const html = htmlMeta[lname] || {}; // Leaflet export — index.html မှ ဆက်တင် (OL တွင် ဗလာ)
    const css = cssMeta[lname] || {}; // Leaflet export — css/qgis2web.css မှ halo ဘောင်
    const lotKey = Object.keys(out[0].properties).find((k) => PLOT_KEY_RE.test(String(k).trim())) || null;
    const kind = lotKey ? 'plot' : 'area';
    // label ကော်လံ — QGIS fieldLabels → style/labels.js → index.html → အကွက်နံပါတ် ကော်လံ → ပထမ ကော်လံ
    const labelField = labelFieldOf(meta.fieldLabels) || style.labelFrom || html.labelField
      || lotKey || (Object.keys(out[0].properties)[0] ?? null);
    const setBase = slug(name || lname);
    const id = kind === 'plot' ? setBase : `${setBase}-area`;
    const bbox = bboxOf(out);
    const lat = bbox ? (bbox[0] + bbox[2]) / 2 : 0;
    const body = JSON.stringify({ type: 'FeatureCollection', features: out });

    sets.push({
      id,
      kind,
      label: (kind === 'plot' && label ? String(label) : null) || meta.popupTitle || meta.title || lname,
      file: `${id}.geojson`,
      geojson: body,
      hash: crypto.createHash('sha1').update(body).digest('hex').slice(0, 10),
      count: out.length,
      bbox,
      labelField,
      sampleLabel: labelField ? String(out[0].properties[labelField] ?? '') : '',
      minZoom: minZoomFor(meta.maxResolution, lat) ?? html.minZoom ?? null,
      // 🚫 အကွက် (plot) — QGIS ၏ minResolution (ချဲ့လာလျှင် ဖျောက်သည့် scale limit) ကို မယူပါ။
      // အကွက် ဖတ်ရန် ချဲ့ရသဖြင့် ချဲ့လာလျှင် အကွက် ပျောက်စေရ (ပြဿနာ 2026-09-29 —
      // DagonSeikkan_0 z ≤ 17 · NorthDagon_1 z ≤ 0 အဖြစ် ရောက်ပြီး z18 တွင် ၃၈၆ ကွက် ပျောက်ခဲ့သည်) ·
      // ရပ်ကွက်/နယ်နိမိတ် (area) သည် မူလအတိုင်း လိုက်နာသည်။
      maxZoom: kind === 'plot' ? null : (maxZoomFor(meta.minResolution, lat) ?? html.maxZoom ?? null),
      visible: meta.visible !== false,
      style: {
        fill: style.fill || html.fill || null,
        stroke: style.stroke || html.stroke || null,
        weight: style.weight ?? html.weight ?? 1,
        labelFont: style.labelFont || html.labelFont || null,
        labelColor: style.labelColor || html.labelColor || null,
        haloColor: style.haloColor || html.haloColor || css.haloColor || null,
        haloWidth: style.haloWidth ?? html.haloWidth ?? css.haloWidth ?? null,
        offsetX: style.offsetX ?? 0,
        offsetY: style.offsetY ?? 0,
        textAlign: style.textAlign || null,
      },
      source: { file: String(file.path).split('/').pop(), export: root ? root.split('/').pop() : '' },
    });
  }

  // id တူလျှင် နောက်ဆုံးကို ယူ (zip ထဲ ဖိုင် ထပ်နေလျှင်)
  const byId = new Map();
  for (const s of sets) byId.set(s.id, s);
  return { sets: [...byId.values()], warnings };
}

/**
 * DB row များ → client ၏ `/plots/index.json` format (PlotsLayer က ဤ format ကို တိုက်ရိုက် ဖတ်သည်)။
 * `geojson` အပြည့် မပါ — ဖိုင်တစ်ခုချင်းစီကို `/plots/<file>` မှ ဆွဲသည်။
 */
export function toIndexPayload(rows) {
  return {
    version: 2,
    source: 'db',
    sets: (Array.isArray(rows) ? rows : []).map((r) => ({
      id: r.set_id,
      kind: r.kind === 'area' ? 'area' : 'plot',
      label: r.label || r.set_id,
      file: `${r.set_id}.geojson`,
      count: Number(r.feature_count) || 0,
      bbox: Array.isArray(r.bbox) ? r.bbox : null,
      hash: r.content_hash || '',
      labelField: r.label_field || null,
      // Admin ရွေးထားသည့် ကော်လံ စာရင်း (အစီအစဉ်လိုက်) — null = import ချိန် ကော်လံ တစ်ခုတည်း
      labelFields: Array.isArray(r.label_fields) ? r.label_fields : null,
      sampleLabel: r.sample_label || '',
      minZoom: r.min_zoom == null ? null : Number(r.min_zoom),
      maxZoom: r.max_zoom == null ? null : Number(r.max_zoom),
      visible: r.visible !== false,
      style: r.style && typeof r.style === 'object' ? r.style : {},
      importedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
    })),
  };
}
