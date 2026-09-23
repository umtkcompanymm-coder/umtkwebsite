// ============================================================
//  🗺 QGIS အကွက် (plot) data — pure helpers
//
//  ဒေတာဖိုင် (client/public/plots/index.json + <id>.geojson) ကို
//  `npm run plots:import` (scripts/plots-import.mjs) မှ ထုတ်သည် —
//  QGIS/qgis2web export ထဲက layer များကို **QGIS ၏ အရောင် · label · zoom အတိုင်း**
//  မြေပုံပေါ် ပြန်ပြရန် (PlotsLayer.jsx)။
//  ဤဖိုင်တွင် DOM/leaflet မပါ — စမ်းသပ်ရ လွယ်စေရန် pure ထားသည်။
// ============================================================

export const PLOTS_INDEX_URL = '/plots/index.json';

const MM_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

/** '773' · 773 · 773.0 · '၇၇၃' → '773' (label/popup အတွက် နံပါတ်စာသား) */
export function normalizeLot(v) {
  if (v == null) return '';
  let s = typeof v === 'number' ? String(v) : String(v).trim();
  s = s.replace(/[၀-၉]/g, (d) => String(MM_DIGITS.indexOf(d)));
  return s.replace(/\.0+$/, '');
}

/** index.json ထဲက file → မြေပုံဆွဲရန် URL (path traversal ကာရန် ဖိုင်နာမည်သာ ယူသည်)
 *  hash ပါလျှင် `?v=<hash>` တပ်သည် — ဒေတာ ပြောင်းတိုင်း URL အသစ် ဖြစ်သဖြင့်
 *  browser/static cache (၇ ရက်) ထဲက အဟောင်း အကွက် ပြန်မပေါ်တော့ပါ။ */
export function plotsFileUrl(file, hash) {
  const base = String(file || '').split(/[\\/]/).pop();
  if (!base) return null;
  const url = `/plots/${encodeURIComponent(base)}`;
  const v = str(hash);
  return v ? `${url}?v=${encodeURIComponent(v)}` : url;
}

const isBbox = (b) =>
  Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number' && Number.isFinite(n));

// null/'' ကို ကိန်း 0 အဖြစ် မယူရ (ဥပမာ maxZoom: null → 0 ဖြစ်လျှင် အကွက် layer လုံးဝ မပေါ်တော့ပါ)
const int = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};
const num = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * QGIS `var labelFont = "13.0px \'Open Sans\', sans-serif"` → CSS font။
 * QGIS သည် label ကို **screen pixel** အဖြစ် (zoom မလိုက်ဘဲ) ဆွဲသဖြင့် CSS px နှင့် တူညီသည် —
 * ထို့ကြောင့် ကိန်းကို မချုံ့ဘဲ ယူသည် (QGIS နှင့် တစ်ပုံစံတည်း ဖြစ်စေရန်)။ `max` သည်
 * ဖျက်ဆီးလုနိုင်သည့် တန်ဖိုး (ဥပမာ 5000px) ကို ကာကွယ်ရန်သာ — 200px အထိ အတိုင်းပါသည်။
 */
export function labelFontCss(font, { max = 200, fallback = 13 } = {}) {
  const src = str(font);
  if (!src) return `${fallback}px`;
  const size = Number((/([\d.]+)px/.exec(src) || [])[1]);
  const family = src.replace(/^[\d.]+px\s*/, '').replace(/\\'/g, "'").replace(/"/g, '"').trim();
  const px = Number.isFinite(size) ? Math.min(Math.max(size, 8), max) : fallback;
  return family ? `${px}px ${family}` : `${px}px`;
}

/** `13.0px \'Open Sans\', sans-serif` → QGIS ၏ ကိန်း (13) — label အရွယ် တွက်ရန် */
export function labelPx(font, { max = 200, fallback = 13 } = {}) {
  const src = str(font);
  const size = src ? Number((/([\d.]+)px/.exec(src) || [])[1]) : NaN;
  return Number.isFinite(size) ? Math.min(Math.max(size, 8), max) : fallback;
}

/**
 * Label အရွယ်ကို QGIS ကိန်းအတိုင်း ယူသည် — သို့သော် **feature (polygon) ထက် ကြီးလျှင်**
 * polygon အတွင်း အံဝင်မည့် အရွယ်သာ ယူသည်။
 *  (QGIS က label ကို feature ထက် ကြီးလျှင်လည်း အတိုင်း ဆွဲသည် — ဥပမာ Ward label 130px သည်
 *   zoom 15 တွင် နယ်နိမိတ်ကို လုံးဝ ဖုံးသွားသဖြင့် မြေပုံ မဖတ်နိုင်တော့ပါ)
 *   → QGIS မှာ ချဲ့ထားသည့် zoom တွင် အတူတူပင်၊ ချုံ့ထားသည့် zoom တွင် အချိုးကျ သေးသွားသည်။
 */
export function fitLabelPx({ qgisPx, boxWidthPx, boxHeightPx, min = 10 }) {
  const base = Number.isFinite(Number(qgisPx)) ? Number(qgisPx) : 13;
  const w = Number(boxWidthPx);
  const h = Number(boxHeightPx);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return base;
  const fit = Math.min(w * 0.26, h * 0.8);
  return Math.round(Math.min(base, Math.max(min, fit)) * 10) / 10;
}

/**
 * index.json ကို သည်းခံစွာ ဖတ်သည် — ဖိုင်မရှိ/format မှား/entry မှား ဖြစ်လျှင်
 * layer ၀ ခု ပြန်ပေးသည် (မြေပုံ ခလုတ်ကို ချက်ချင်း မပြစေရ — UI မကျစေရ)။
 * QGIS မှ လာသည့် အရောင်/label/zoom အားလုံးကို ဘေးကင်းသော default ဖြင့် ယူသည်။
 */
export function parsePlotsIndex(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return { sets: [] };
    }
  }
  const list = obj && Array.isArray(obj.sets) ? obj.sets : [];
  const sets = [];
  for (const s of list) {
    if (!s || typeof s !== 'object') continue;
    const id = str(s.id);
    const file = str(s.file);
    if (!id || !file) continue;
    const style = s.style && typeof s.style === 'object' ? s.style : {};
    const labelField = str(s.labelField);
    // kind မပါသော (အဟောင်း) index — label ကော်လံအလိုက် ခန့်မှန်း (labelField မရှိ = အဟောင်း အကွက် data)
    const kind = s.kind === 'plot' || s.kind === 'area'
      ? s.kind
      : (!labelField || /plot|lot|ကွက်/i.test(labelField) ? 'plot' : 'area');
    sets.push({
      id,
      file,
      kind,
      label: str(s.label) || id,
      count: int(s.count) ?? 0,
      bbox: isBbox(s.bbox) ? s.bbox.map(Number) : null,
      hash: str(s.hash),
      labelField,
      sampleLabel: str(s.sampleLabel) || '',
      minZoom: int(s.minZoom),
      maxZoom: int(s.maxZoom),
      visible: s.visible !== false,
      style: {
        fill: str(style.fill),
        stroke: str(style.stroke),
        weight: num(style.weight) ?? 1,
        labelFont: labelFontCss(style.labelFont),
        labelPx: labelPx(style.labelFont),
        labelColor: str(style.labelColor),
        haloColor: str(style.haloColor),
        haloWidth: num(style.haloWidth),
        offsetX: num(style.offsetX) ?? 0,
        offsetY: num(style.offsetY) ?? 0,
        textAlign: str(style.textAlign),
      },
    });
  }
  return { sets };
}

/** ထို zoom တွင် ပြရမည့် layer လား (QGIS ၏ min/maxResolution မှ ပြောင်းထားသည်) */
export function layerVisibleAtZoom(set, zoom) {
  if (!set || set.visible === false) return false;
  const z = Number(zoom);
  if (!Number.isFinite(z)) return true; // မသိလျှင် ပြသည်
  if (set.minZoom != null && z < set.minZoom) return false;
  if (set.maxZoom != null && z > set.maxZoom) return false;
  return true;
}

/** လက်ရှိ zoom တွင် ပြနေသည့် layer များ */
export function visibleSets(sets, zoom) {
  return (Array.isArray(sets) ? sets : []).filter((s) => layerVisibleAtZoom(s, zoom));
}

/** အကွက် အရေအတွက် (kind = plot သာ) — ခလုတ်/အကြိုပြ အတွက် */
export function plotCount(sets) {
  return (Array.isArray(sets) ? sets : [])
    .filter((s) => s && s.kind === 'plot')
    .reduce((n, s) => n + (Number(s.count) || 0), 0);
}

/** ရပ်ကွက်/နယ်နိမိတ် label (QGIS `Ward` ကော်လံ) — popup အတွက် (မရှိလျှင် '') */
export function areaLabel(sets) {
  const hit = (Array.isArray(sets) ? sets : []).find((s) => s && s.kind === 'area' && s.sampleLabel);
  return hit ? hit.sampleLabel : '';
}

/** အကွက် layer များ ဖွင့်ထားသော်လည်း လက်ရှိ zoom တွင် မမြင်ရလျှင် လိုအပ်သည့် အနည်းဆုံး zoom */
export function zoomHintFor(sets, zoom) {
  const z = Number(zoom);
  const plots = (Array.isArray(sets) ? sets : []).filter((s) => s && s.kind === 'plot' && s.visible !== false);
  if (!plots.length || !Number.isFinite(z)) return null;
  const mins = plots.map((s) => s.minZoom).filter((m) => m != null);
  if (!mins.length) return null;
  const need = Math.max(...mins);
  return z < need ? need : null;
}

/** layer အားလုံး၏ bbox ပေါင်းစု [s,w,n,e] — မြေပုံ fitBounds အတွက် (မရှိလျှင် null) */
export function unionBbox(sets) {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  let any = false;
  for (const set of Array.isArray(sets) ? sets : []) {
    if (!set || !isBbox(set.bbox)) continue;
    const [bs, bw, bn, be] = set.bbox;
    s = Math.min(s, bs); w = Math.min(w, bw);
    n = Math.max(n, bn); e = Math.max(e, be);
    any = true;
  }
  return any ? [s, w, n, e] : null;
}

/** လက်ရှိ မြေပုံ မြင်ကွင်းနှင့် အကွက်နေရာ ထိကြ/မထိကြ (သင့်တင့်သော view အကြံပြုရန်) */
export function boundsIntersect(view, box) {
  if (!view || !box) return true; // မသိလျှင် မြေပုံကို မရွှေ့ရ
  const [vs, vw, vn, ve] = view;
  const [bs, bw, bn, be] = box;
  return !(bn < vs || bs > vn || be < vw || bw > ve);
}
