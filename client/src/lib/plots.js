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
 * 🖋 နံပါတ် **အထူ** (font-weight) အဆင့်များ — QGIS export ထဲ မပါသည့် app ချိန်ညှိချက်။
 * QGIS မှာ label font ကို bold ရွေးနိုင်သကဲ့သို့ — ဤ app တွင်လည်း နံပါတ် ကို ထူ/မထူ ချိန်နိုင်ရမည်
 * (2026-10-08 တောင်းဆိုချက်: ‟QGIS မှာ နံပါတ်အထူလဲ ချိန်လို့ရအောင်လုပ်ပေးပါ”)။
 *
 * ⚠️ **မသတ်မှတ်လျှင် `null`** — ထို အခါ inline font-weight ကို မထည့်ဘဲ CSS ၏ မူလ
 * (`map.css` — `.plot-label` 600 · `.plot-label-area` 800) အတိုင်း ထား
 * (မဟုတ်လျှင် ဤ feature မထည့်မီ ၏ အသွင်အပြင် ပျက်သွားမည် — လက်ရှိ အကွက်များ ရုတ်တရက် ပါးသွားမည်)။
 */
export const LABEL_WEIGHTS = [300, 400, 500, 600, 700, 800, 900];

/**
 * သိမ်းထားသည့် `labelWeight` → အသုံးပြုနိုင်သည့် font-weight (မရှိ/မမှန် = `null`)
 * @returns {number|null} null = မသတ်မှတ် (CSS မူလ အတိုင်း)
 */
export function labelWeightOf(v) {
  const n = Number(v);
  return LABEL_WEIGHTS.includes(n) ? n : null;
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
 * Label ကို **ဤ zoom တွင် ပြသင့်/မသင့်** — feature (polygon) ၏ မြေပုံပေါ် အရွယ် (px) သည်
 * နံပါတ် တစ်လုံးစာ မထည့်နိုင်လောက်အောင် သေးလျှင် `false` (= label ကို ဖျောက်ရမည်)။
 *
 * ⚠️ `fitLabelPx` သည် အနိမ့်ဆုံး 10px ဖြင့် ချုပ်ထားသဖြင့် zoom အဝေးတွင် feature က ၃–၉px သာ
 *    ကျန်သော်လည်း နံပါတ်များ 10px အတိုင်း ဆက်ပေါ်နေသည် (ဥပမာ 20×30m အကွက် ၃၈၆ ကွက် —
 *    z14 တွင် ၃၈၆ လုံး တစ်ခုပေါ်တစ်ခု ထပ်၍ မြေပုံ တစ်ခုလုံး ဖုံးသွားသည်)။ ဤ function က
 *    "အကွက် အတွင်း အံဝင်မှသာ ပြမည်" ဆိုသည့် QGIS ၏ သဘောကို ဖြည့်ပေးသည် — zoom
 *    ပြန်နီးလာသည်နှင့် အလိုအလျောက် ပြန်ပေါ်သည် (config ချိန်စရာ မလို)။
 *
 * @param {{boxWidthPx:number, boxHeightPx:number, minWidthPx?:number, minHeightPx?:number}} p
 *   minWidthPx — ဂဏန်း ၂–၃ လုံးစာ အကျယ် (14px) · minHeightPx — စာလုံး အမြင့် (10px font + line-height = 12px)
 * @returns {boolean} true = ပြရမည်
 */
export function labelFitsOnBox({ boxWidthPx, boxHeightPx, minWidthPx = 14, minHeightPx = 12 }) {
  const w = Number(boxWidthPx);
  const h = Number(boxHeightPx);
  // အရွယ် မတွက်နိုင် (မြေပုံ မရ) — ပြသည် (fitLabelPx နှင့် တူညီသော သည်းခံမှု)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return true;
  return w >= minWidthPx && h >= minHeightPx;
}

// ---------------- label နေရာ — polygon အတွင်း ----------------
// Leaflet က vector tooltip ကို **bbox အလယ်** မှာ ထားသည် — အနားစပ် ကွဲနေသော/
// စပ်နေသော အကွက်များတွင် နံပါတ်က အကွက်အပြင် (လမ်းပေါ်) ရောက်သည်။
// QGIS က label ကို polygon အတွင်းမှာသာ ထားသဖြင့် — အတွင်းသော့ (interior point)
// ကိုယ့်ဘက်မှာ တွက်ပြီး tooltip ကို ထိုနေရာမှာ ချထားသည် (pure — test ရလွယ်)။// ⚠️ **ဒေသကို ဖြတ်၍ တွက်ရမည် (origin shift)** — မြန်မာ ကိုဩဒိနိတ်သည် lng ~96 · lat ~16
// ဖြစ်သဖြင့် `x1*y2` ကဲ့သို့ absolute မြှောက်ကိန်းသည် ~1600 အဆင့် ဖြစ်ပြီး အကွက် (၂၀ မီတာ)
// ၏ ဧရိယာ (~1e-8) ကို ထို ကိန်းကြီးများ၏ ချေဖျက်မှုအောက်တွင် မြုပ်သွားစေသည် → centroid
// သည် မီတာ ဆယ်ဂဏန်း အထိ လွဲသည် (ဥပမာ အကွက် ၇၆၆ → ၁၉ မီတာ)။
// ရှေးဦး vertex ကို origin ယူ၍ (ကိန်းသေးများဖြင့်) တွက်ပြီးမှ ပြန်ပေါင်းသည်။
/** ring ၏ origin (ပထမဆုံး တရားဝင် vertex) — ကိန်း ချေဖျက်မှု ရှောင်ရန် */
function ringOrigin(ring) {
  for (const c of ring) {
    if (Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])) return [c[0], c[1]];
  }
  return [0, 0];
}

/** ring ဧရိယာ (shoelace · လက်တွေ့ တန်ဖိုး မလို — အကြီးဆုံး ring ရွေးရုံ) */
function ringArea(ring) {
  const [ox, oy] = ringOrigin(ring);
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue;
    a += (x1 - ox) * (y2 - oy) - (x2 - ox) * (y1 - oy);
  }
  return a / 2;
}

/** ring ၏ centroid ([x, y] = [lng, lat]) — concave ဖြစ်လျှင် အပြင်ရောက်နိုင်သည် */
function ringCentroid(ring) {
  const [ox, oy] = ringOrigin(ring);
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue;
    const ax = x1 - ox, ay = y1 - oy, bx = x2 - ox, by = y2 - oy;
    const f = ax * by - bx * ay;
    a += f; cx += (ax + bx) * f; cy += (ay + by) * f;
  }
  a /= 2;
  if (!a) { // degenerate — ပျမ်းမျှ ယူ
    let sx = 0, sy = 0, k = 0;
    for (const [x, y] of ring) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      sx += x - ox; sy += y - oy; k += 1;
    }
    if (!k) return [ox, oy];
    return [ox + sx / k, oy + sy / k];
  }
  return [ox + cx / (6 * a), oy + cy / (6 * a)];
}

/** pt ([x, y]) သည် ring အတွင်းလား (ray casting · ring ပိတ်ထားရမည် မဟုတ်ရလည်း ရ) */
function pointInRing(pt, ring) {
  const [px, py] = pt;
  let inside = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** pt မှ ring အတွင်း အနီးဆုံး အနားမျဉ်းအတိုင်း အကွာအဝေး² */
function distToRingSq(pt, ring) {
  const [px, py] = pt;
  let best = Infinity;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const [x1, y1] = ring[j];
    const [x2, y2] = ring[i];
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const ex = px - (x1 + t * dx), ey = py - (y1 + t * dy);
    const d = ex * ex + ey * ey;
    if (d < best) best = d;
  }
  return best;
}

/**
 * feature geometry → polygon အတွင်း နေရာချထားရန် အမှတ် [lat, lng]။
 *  · အကြီးဆုံး ring ၏ centroid — အတွင်းမှာ ရှိလျှင် အဲဒီအတိုင်း (အကွက် အများစုမှာ ဒီနေရာ)
 *  · concave/multipart ဖြစ်ပြီး centroid အပြင် ရောက်နေလျှင် — grid sample ဖြင့်
 *    နယ်နိမိတ်နှင့် အဝေးဆုံး အတွင်းအမှတ် ရွေး (QGIS ၏ pole of inaccessibility လျှော့ချပုံ)
 *  · မရနိုင်လျှင် null — ခေါ်သည့် ဘက်က bbox-center ဆက်သုံးလို့ ရသည်
 */
export function labelPointOf(geometry) {
  const g = geometry || {};
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let rings = null, bestA = 0;
  for (const p of polys) {
    if (!Array.isArray(p) || !Array.isArray(p[0])) continue;
    const a = Math.abs(ringArea(p[0]));
    if (a > bestA) { bestA = a; rings = p; }
  }
  if (!rings) return null;
  const ring = rings[0].filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]));
  if (ring.length < 3) return null;
  const c = ringCentroid(ring);
  if (pointInRing(c, ring)) return [c[1], c[0]];
  // fallback — bbox grid (24×24) ထဲက အတွင်းအမှတ်များသာ — နယ်နိမိတ်မှ အဝေးဆုံး ရွေး
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
  const N = 24;
  let bestPt = null, bestD = -1;
  for (let i = 1; i < N; i++) {
    for (let j = 1; j < N; j++) {
      const pt = [minX + ((maxX - minX) * i) / N, minY + ((maxY - minY) * j) / N];
      if (!pointInRing(pt, ring)) continue;
      const d = distToRingSq(pt, ring);
      if (d > bestD) { bestD = d; bestPt = pt; }
    }
  }
  return bestPt ? [bestPt[1], bestPt[0]] : null;
}

// ---------------- label တွင် ပြမည့် ကော်လံများ (Admin ရွေး) ----------------
//  QGIS export တွင် "အကျယ်/Size" ကော်လံ မပါလျှင် Admin က ဧရိယာကို polygon မှ တွက်၍
//  ပြနိုင်ရန် `__area_*` အတုအယောက် key များ — server ကလည်း ဤ key များကို လက်ခံသည်
//  (route/plots.js · SIZE_FIELDS)။
export const SIZE_KEYS = ['__area_sqft', '__area_sqm', '__area_acre'];
const M2_PER_SQFT = 1 / 10.763910416709722;
const M2_PER_ACRE = 4046.8564224;
const M_PER_DEG_LAT = 110574; // WGS84 — တစ်ဒီဂရီ လတ္တီတွဒ် (မီတာ · ခန့်မှန်း)
/** တစ်ဒီဂရီ လောင်ဂျီတွဒ် (မီတာ) — လတ္တီတွဒ်အလိုက် ကျဉ်းသွားသည် */
const mPerDegLng = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);

/** ကော်လံ နာမည်သည် အကွက် နံပါတ် လား (Plot_No · lot · ကွက်) — normalizeLot သုံးရန် */
export const isPlotKey = (k) => /plot|lot|ကွက်/i.test(String(k || ''));

/**
 * polygon ဧရိယာ (စတုရန်းမီတာ) — အကြီးဆုံး ring ကို ဒေသခံ မီတာ ကိုဩဒိနိတ်သို့ ပြောင်းမှ တွက်သည်။
 * ⚠️ ဒီဂရီ ပမာဏကို တိုက်ရိုက် shoelace လုပ်လျှင် မြန်မာ ကိုဩဒိနိတ် (lng 96 · lat 16) တွင်
 * ကိန်း ချေဖျက်မှုကြောင့် လွဲသဖြင့် — origin shift (ပထမ vertex) လုပ်ပြီးမှ တွက်သည်။
 * ပုံစံမမှန်/point/line ဖြစ်လျှင် null။
 */
export function polygonAreaSqm(geometry) {
  const g = geometry || {};
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let rings = null, bestA = 0;
  for (const p of polys) {
    if (!Array.isArray(p) || !Array.isArray(p[0])) continue;
    const a = Math.abs(ringArea(p[0]));
    if (a > bestA) { bestA = a; rings = p; }
  }
  if (!rings) return null;
  const ring = rings[0].filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]));
  if (ring.length < 4) return null;
  const [ox, oy] = ringOrigin(ring);
  const kx = mPerDegLng(oy);
  const ky = M_PER_DEG_LAT;
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const x1 = (ring[i][0] - ox) * kx, y1 = (ring[i][1] - oy) * ky;
    const x2 = (ring[(i + 1) % n][0] - ox) * kx, y2 = (ring[(i + 1) % n][1] - oy) * ky;
    a += x1 * y2 - x2 * y1;
  }
  const sqm = Math.abs(a / 2);
  return sqm > 0 ? sqm : null;
}

/**
 * အရောင် စာသားကို ခွဲထုတ်သည် — `<input type="color">` သည် hex ၆ လုံးသာ လက်ခံသဖြင့်
 * QGIS ၏ `rgba(0,255,6,0.66)` ကို hex + alpha အဖြစ် ခွဲရမည်။ မခွဲလျှင် Admin က
 * ကော်လံ တစ်ခုတည်း ချိန်ရန်လျှင်ပင် fillOpacity သည် default 1 ဖြစ်သွား၍
 * မူလ ဖျော့မှု (0.66) ပျောက်သဖြင့် အရောင် တောင်းတင်း ဖြစ်သွားမည်။
 * @returns {{ hex: string|null, alpha: number|null }} — hex = ၆ လုံး (`#rrggbb`) သို့ null
 */
export function splitColor(color) {
  const raw = typeof color === 'string' ? color.trim() : '';
  if (!raw) return { hex: null, alpha: null };
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(raw);
  if (m) {
    const to2 = (n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0');
    const hex = `#${to2(m[1])}${to2(m[2])}${to2(m[3])}`;
    const a = m[4] == null || m[4] === '' ? 1 : Number(m[4]);
    return { hex, alpha: Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1 };
  }
  if (/^#[0-9a-f]{6}$/i.test(raw)) return { hex: raw.toLowerCase(), alpha: null };
  if (/^#[0-9a-f]{3}$/i.test(raw)) {
    const c = raw.slice(1).toLowerCase();
    return { hex: `#${c[0]}${c[0]}${c[1]}${c[1]}${c[2]}${c[2]}`, alpha: null };
  }
  return { hex: null, alpha: null };
}

// ============================================================
//  🎯 ရှာဖွေမှု ရလဒ်ကို ချဲ့ပြခြင်း (fitBounds) — QGIS zoom အတိုင်း
// ============================================================

/** အကွက် တစ်ကွက်/အုပ်စု ကို ချဲ့ပြရာတွင် အများဆုံး zoom (Leaflet `maxZoom` option) */
export const PLOT_FIT_MAX_ZOOM = 19;
/** ရပ်ကွက်/နယ်နိမိတ် (area) ကို ချဲ့ပြရာတွင် အများဆုံး zoom (ဧရိယာ ကြီး — အလွန်ဝေး မချဲ့ရ) */
export const AREA_FIT_MAX_ZOOM = 16;

/**
 * 🔎 ရှာဖွေမှု ရလဒ် (QGIS layer ထဲက အကွက် · ရပ်ကွက်) ကို **`flyToBounds(bounds, { maxZoom })`**
 * ဖြင့် ချဲ့ပြရာတွင် သုံးမည့် အများဆုံး zoom ကို ဖြေသည်။
 *
 * ⚠️ ဘာကြောင့် helper လိုသလဲ (ပြဿနာ 2026-10-06 —
 *    "Plot_No / Ward ရှာလျှင် မြေပုံ **zoom out** ဖြစ်သွားသည် — အကွက်ကို အနီးကပ် မပြဘူး")။
 *    QGIS export မှ ရလာသည့် layer များတွင် `maxZoom` သည် **0** ဖြစ်နိုင်သည်
 *    (ဥပမာ အတွင်းပိုင်း export တွင် `maxScale = 0` → zoom 0)။ မူလ ကုဒ်က
 *    `Math.min(maxZoom, Math.max(minZoom, 19))` ဟု တွက်သဖြင့် ထို အခြေအနေတွင် **0** ရကာ
 *    `flyToBounds({ maxZoom: 0 })` ဖြစ်၍ မြေပုံ တစ်ကမ္ဘာလုံး ချုံ့သွားခဲ့သည်။
 *
 * စည်းမျဉ်း —
 *  · **အကွက်** (kind ≠ 'area') — `maxZoom` ကို **မယုံ** (`layerVisibleAtZoom` ကလည်း
 *    အကွက်ကို `maxZoom` ဖြင့် မဖျောက်သဖြင့် fit တွင်လည်း အကန့်အသတ် မထားသင့်)။
 *    `PLOT_FIT_MAX_ZOOM` (19) အထိ ချဲ့နိုင် · `minZoom` က ပိုကြီးလျှင် ထိုတန်ဖိုး (အကွက် မပျောက်စေရ)။
 *  · **ရပ်ကွက်/နယ်နိမိတ်** — သတ်မှတ်ထားသည့် `maxZoom` (0/မမှန် မဟုတ်လျှင်) အတိုင်း ·
 *    မရှိ/မမှန် လျှင် `AREA_FIT_MAX_ZOOM` (16)။
 * @param {{kind?:string, setKind?:string, minZoom?:number|null, maxZoom?:number|null}} set
 * @param {{plot?:number, area?:number}} [opts]
 * @returns {number} Leaflet ၏ `maxZoom` option အဖြစ် တိုက်ရိုက် ပေးနိုင်သည့် ကိန်း
 */
export function fitMaxZoom(set, { plot = PLOT_FIT_MAX_ZOOM, area = AREA_FIT_MAX_ZOOM } = {}) {
  const s = set && typeof set === 'object' ? set : {};
  const zMin = int(s.minZoom);
  const zMax = int(s.maxZoom);
  const isArea = s.kind === 'area' || s.setKind === 'area';
  const base = isArea
    ? (zMax != null && zMax > 0 ? Math.min(area, zMax) : area)
    : plot;
  return Math.max(base, zMin != null && zMin > 0 ? zMin : 0);
}

// ============================================================
//  🎨 ရွေးချယ်မှု အရောင် (selection color)
// ============================================================

/** ရွေးချယ်မှု အရောင် ပုံသေ — QGIS layer က မသတ်မှတ်ထားလျှင် ဤအရောင် (Google Maps ၏ အနီ) */
export const SELECT_COLOR_DEFAULT = '#ea4335';

/**
 * 🎨 ရှာဖွေမှု ရလဒ် (သို့) layer ကို မြေပုံပေါ်တွင် **ရွေးထားသည်** အဖြစ် ဘောင်ခတ်/အရောင်တင်ရာတွင်
 * သုံးမည့် အရောင် — QGIS တင်သွင်းသည့် panel (QGIS Import → layer ချိန်ညှိရန်)
 * မှ `style.selectColor` ဖြင့် ချိန်နိုင်သည်။
 *
 * `selectColor` ကို ရလဒ် ၂ ပုံစံ လက်ခံသည် —
 *  ① `/plots/search` ရလဒ် (top-level `selectColor`)
 *  ② `/plots/index.json` ၏ set (`style.selectColor`)
 * အရောင် မမှန် (ဗလာ · `#zzz` · ကျပန်း စာသား) ဖြစ်လျှင် ပုံသေ (`SELECT_COLOR_DEFAULT`) ပြန်သည် —
 * `<input type="color">`/Leaflet ထဲ ကျပန်း စာသား မရောက်စေရ။
 * @param {object|null} set ရလဒ် (သို့) index set
 * @returns {string} `#rrggbb`
 */
export function selectColorOf(set) {
  const s = set && typeof set === 'object' ? set : {};
  const own = str(s.selectColor) || (s.style && typeof s.style === 'object' ? str(s.style.selectColor) : null);
  return (own && splitColor(own).hex) || SELECT_COLOR_DEFAULT;
}

// ============================================================
//  ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (selection line style — “Selection Type”)
// ------------------------------------------------------------
//  ယခင် — ရှာဖွေရေး ရလဒ် အကွက်ကို ဘောင်ခတ်သည့် မျဉ်းက `6 4` (dashed) ပုံသေ **ခိုင်မာ**
//  ဖြစ်ခဲ့သည် (MapSearchBox တွင် hard-code)။ Admin QGIS import panel တွင်
//  အရောင် (`selectColor`) သာ ချိန်နိုင်သည်။
//
//  ယခု — 2026-10-13 အသုံးပြုသူ တောင်းဆိုချက် (“Selection Type ကို Line Style ရွေးလို့ရချင်တယ်”) အရ
//  မျဉ်းပုံစံကိုပါ layer အလိုက် ချိန်နိုင်သည် (`style.selectStyle`) — အစိုင်အခဲ · မျဉ်းပြတ် ·
//  အစက် · မျဉ်းပြတ်+အစက်။ မသတ်မှတ်လျှင် `dash` (ယခင် behavior အတိုင်း)။
// ============================================================

/** ရွေးချယ်မှု မျဉ်းပုံစံ ပုံသေ — ယခင် `dashArray: '6 4'` နှင့် တူညီစေရ */
export const SELECT_STYLE_DEFAULT = 'dash';

/** ခွင့်ပြုသည့် ရွေးချယ်မှု မျဉ်းပုံစံများ — `dash` = Leaflet ၏ `dashArray` (null = အစိုင်အခဲ)
 *  ⚠️ key များသည် server (`server/src/lib/plotStylePatch.js` — SELECT_STYLES) နှင့် ညီရမည် */
export const SELECT_STYLES = [
  { key: 'solid', dash: null, label: 'Solid — မျဉ်း အစိုင်အခဲ' },
  { key: 'dash', dash: '6 4', label: 'Dashed — မျဉ်းပြတ် (မူလ)' },
  { key: 'dot', dash: '1 3', label: 'Dotted — အစက်' },
  { key: 'dashdot', dash: '6 4 1 4', label: 'Dash-dot — မျဉ်းပြတ် + အစက်' },
];

/** ခွင့်ပြုသည့် key များ */
export const SELECT_STYLE_KEYS = SELECT_STYLES.map((x) => x.key);

/** ရွေးချယ်မှု မျဉ်းပုံစံ ဟုတ်/မဟုတ် (`''` · null → false) */
export function isSelectStyle(v) {
  return SELECT_STYLE_KEYS.indexOf(String(v ?? '')) !== -1;
}

/**
 * ရွေးချယ်မှု မျဉ်းပုံစံ — `/plots/search` ရလဒ် (top-level `selectStyle`) (သို့) index set
 * (`style.selectStyle`) နှစ်မျိုးလုံး လက်ခံသည် (selectColorOf နှင့် တူသည်)။
 * မမှန်/မရှိလျှင် `SELECT_STYLE_DEFAULT` (= dash — ယခင် အသွင်အပြင် မပျက်စေရ)။
 * @param {object|null} set
 * @returns {string} key — SELECT_STYLE_KEYS ထဲက တစ်ခု
 */
export function selectStyleOf(set) {
  const s = set && typeof set === 'object' ? set : {};
  const own = str(s.selectStyle) || (s.style && typeof s.style === 'object' ? str(s.style.selectStyle) : null);
  return own && isSelectStyle(own) ? own : SELECT_STYLE_DEFAULT;
}

/**
 * Leaflet polygon ၏ `dashArray` တန်ဖိုး — အစိုင်အခဲ လျှင် `null` (Leaflet ၏ မူလ = dashed မဟုတ်)
 * @param {object|null} set ရလဒ် (သို့) layer set
 * @returns {string|null}
 */
export function selectDashArray(set) {
  const hit = SELECT_STYLES.find((x) => x.key === selectStyleOf(set));
  return hit ? hit.dash : '6 4'; // selectStyleOf က မှန်သည့် key သာ ပြန်သဖြင့် ဤအခြေအနေ မရောက်
}

/** ဧရိယာ → ပြစာသား (`__area_sqft` / `__area_sqm` / `__area_acre`) */
export function formatSize(key, sqm) {
  const v = Number(sqm);
  if (!Number.isFinite(v) || v <= 0) return '';
  const n = (x, d = 0) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (key === '__area_sqm') return `${n(v)} m²`;
  if (key === '__area_acre') return `${n(v / M2_PER_ACRE, 3)} acre`;
  return `${n(v / M2_PER_SQFT)} sq ft`;
}

/** layer တွင် label အတွက် ပြမည့် ကော်လံ key များ (Admin ရွေးမထားလျှင် import ချိန် ကော်လံ တစ်ခုတည်း) */
export function labelFieldsOf(set) {
  const sel = set && Array.isArray(set.labelFields) ? set.labelFields.filter((k) => typeof k === 'string' && k.trim()) : [];
  if (sel.length) return sel;
  return set && set.labelField ? [set.labelField] : [];
}

/**
 * feature တစ်ခု၏ label စာသား — ရွေးထားသည့် ကော်လံများကို `' · '` ဖြင့် ဆက်သည်။
 *  · အကွက် နံပါတ် ကော်လံ → normalizeLot (773.0 → '773')
 *  · `__area_*` → polygon ဧရိယာ (geometry မှ တွက်)
 *  · တန်ဖိုး မရှိသည့် ကော်လံ ကျော် · အားလုံး ဗလာ ဖြစ်လျှင် '' (label မပြသင့်)
 */
export function labelTextOf(set, feature) {
  const keys = labelFieldsOf(set);
  const props = (feature && feature.properties) || {};
  const sqm = keys.some((k) => SIZE_KEYS.includes(k)) ? polygonAreaSqm(feature && feature.geometry) : null;
  const parts = [];
  for (const k of keys) {
    if (SIZE_KEYS.includes(k)) {
      const s = formatSize(k, sqm);
      if (s) parts.push(s);
      continue;
    }
    const raw = props[k];
    if (raw == null || raw === '') continue;
    const s = isPlotKey(k) ? normalizeLot(raw) : String(raw).trim();
    if (s) parts.push(s);
  }
  // ရွေးထားသည့် ကော်လံ တန်ဖိုး လုံးဝ မရလျှင် — import ချိန် ကော်လံသို့ ပြန် (label လုံးဝ မပျောက်စေရ)
  if (!parts.length && set && set.labelField && !keys.includes(set.labelField)) {
    const raw = props[set.labelField];
    if (raw != null && raw !== '') return isPlotKey(set.labelField) ? normalizeLot(raw) : String(raw).trim();
  }
  return parts.join(' · ');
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
      // Admin ရွေးထားသည့် ကော်လံများ (အစီအစဉ်လိုက်) — null = import ချိန် ကော်လံ တစ်ခုတည်း
      labelFields: Array.isArray(s.labelFields) ? s.labelFields.filter((k) => typeof k === 'string' && k.trim()) : null,
      sampleLabel: str(s.sampleLabel) || '',
      minZoom: int(s.minZoom),
      maxZoom: int(s.maxZoom),
      visible: s.visible !== false,
      style: {
        fill: str(style.fill),
        stroke: str(style.stroke),
        weight: num(style.weight) ?? 1,
        // Admin ချိန်ညှိချက် — fill ဖျော့မှု (0..1 · မပါလျှင် 1 = QGIS အတိုင်း)
        fillOpacity: num(style.fillOpacity) ?? 1,
        // 🖌 အဖြည့် ပုံစံ (QGIS Fill style — h/v/cross/d1…d7 · 'none' = အဖြည့် မလို)
        fillStyle: str(style.fillStyle),
        labelFont: labelFontCss(style.labelFont),
        labelPx: labelPx(style.labelFont),
        // 🖋 နံပါတ် အထူ (font-weight) — Admin ချိန်သည့် အဆင့် (မရှိ = 400 ပုံမှန်)
        labelWeight: labelWeightOf(style.labelWeight),
        labelColor: str(style.labelColor),
        haloColor: str(style.haloColor),
        haloWidth: num(style.haloWidth),
        // 🎨 ရွေးချယ်မှု အရောင် — QGIS တင်သွင်းသည့် panel မှ ချိန်နိုင် (MapSearchBox က အကွက် ဘောင်ခတ်ရာတွင် သုံး)
        selectColor: str(style.selectColor),
        // ✏️ ရွေးချယ်မှု **မျဉ်းပုံစံ** (Selection Type — Line Style) — app ချိန်ညှိချက် (2026-10-13)
        selectStyle: str(style.selectStyle),
        offsetX: num(style.offsetX) ?? 0,
        offsetY: num(style.offsetY) ?? 0,
        textAlign: str(style.textAlign),
      },
    });
  }
  return { sets };
}

/**
 * ထို zoom တွင် ပြရမည့် layer လား (QGIS ၏ min/maxResolution မှ ပြောင်းထားသည်)။
 * ⚠️ အကွက် (plot) သည် zoom မည်မျှ ချဲ့ချုံ့လျှင်မဆို **QGIS အပိုင်းအခြားအတိုင်းသာ**
 * ပေါ်/ပျောက်သည် — ချဲ့လျှင်လည်း မဖျောက် (အကွက် ဖတ်ရန် ချဲ့တတ်သဖြင့် — ပြဿနာ
 * 2026-09-24) · ချုံ့လျှင်လည်း QGIS minZoom အတိုင်း (အဝေးတွင် အကွက် ၃–၉px လေးများ
 * အလိုအလျောက် ဖျောက်ထားသည်က QGIS ၏ မူလ ဒီဇိုင်း)။
 * 🚫 **အကွက် (plot) သည် အပေါ်ဘက် ကန့်သတ် (maxZoom) ကို လိုက်နာ မလိုက်ပါ** — အကွက် ဖတ်ရန်
 * **ချဲ့**ရသဖြင့် ချဲ့လျှင် မဖျောက်ရ (တောင်းဆိုချက် 2026-09-29: ‟Zoom ဆွဲရင်း နီးလာရင် အကွက်က
 * ပျောက်သွားတယ် · မပျောက်ချင်ဘူး”)။ QGIS export သည် layer ၏ scale visibility ကို
 * `minResolution` အဖြစ် ပါလာတတ်သဖြင့် (ထုတ်လုပ်မှု index တွင် DagonSeikkan_0 → z ≤ 17 ·
 * NorthDagon_1 → z ≤ 0) z18 တွင် အကွက် ၃၈၆ ကွက် လုံးဝ ပျောက်ခဲ့သည် (ပြဿနာ 2026-09-29)။
 * `minZoom` (ချုံ့ထားစဉ် ဖျောက်ခြင်း) ကိုမူ မူလအတိုင်း လိုက်နာသည်။
 * @param {{kind?:string, minZoom?:number|null, maxZoom?:number|null, visible?:boolean}} set
 */
export function layerVisibleAtZoom(set, zoom) {
  if (!set || set.visible === false) return false;
  const z = Number(zoom);
  if (!Number.isFinite(z)) return true; // မသိလျှင် ပြသည်
  if (set.minZoom != null && z < set.minZoom) return false;
  // 🚫 အကွက် (plot) — အပေါ်ဘက် ကန့်သတ် မအုပ် (zoom ချဲ့လာလျှင် အကွက် မပျောက်ရ · ပြဿနာ 2026-09-29)
  if (set.kind === 'plot') return true;
  if (set.maxZoom != null && z > set.maxZoom) return false;
  return true;
}

/**
 * လက်ရှိ zoom တွင် ပြနေသည့် layer များ — QGIS zoom အပိုင်းအခြား (min/maxZoom)
 * အတိအကျ အတိုင်း + 🏠 **Ward ဦးစားပေး စည်းမျဉ်း** (တောင်းဆိုချက် 2026-09-25 —
 * ‟Zoom ဝေး Ward ပေါ်လာရင် အတွင်းက Plot တွေ မပေါ်ချင်တော့ဘူး · Ward ပျောက်မှ Plot ပေါ်ရမည်”)။
 *
 *  · ရပ်ကွက်/နယ်နိမိတ် (kind='area') layer သည် ဤ zoom တွင် မြင်ရနေလျှင် — အကွက်
 *    (kind='plot') အားလုံး ဖျောက်သည် (zoom အပိုင်းအခြား ထပ်နေသည့် အခြေအနေမှာပါ)။
 *    zoom ချဲ့၍ Ward ပျောက်သွားမှ (ဥပမာ Ward max 16 · အကွက် min 17) အကွက်များ ပြန်ပေါ်သည်။
 *    ⚠️ ယခင် ‟လက်ဆင့်ကမ်း“ စည်းမျဉ်း (zoom ≥ 18 တွင် အကွက် ဖျောက်) နှင့် မတူ —
 *    အဲဒီက zoom **ချဲ့**လိုက်တိုင်း အကွက် ပျောက်သဖြင့် ပြဿနာ ဖြစ်ခဲ့သည် (2026-09-24);
 *    ဤစည်းမျဉ်းကမူ **ချုံ့**ထားစဉ် (Ward မြင်ရစဉ်) သာ အကွက် ဖျောက်သည် — ချဲ့လျှင်
 *    Ward ပျောက်၍ အကွက် အလိုအလျောက် ပြန်ပေါ်သည်။
 *  · zoom မသိ (undefined/NaN) လျှင် စည်းမျဉ်း မအုပ် — မြင်ရသည့် အားလုံး ပြန်ပေး (မြေပုံ မပျက်စေရ)။
 */
export function visibleSets(sets, zoom) {
  const list = Array.isArray(sets) ? sets : [];
  const shown = list.filter((s) => layerVisibleAtZoom(s, zoom));
  if (!Number.isFinite(Number(zoom))) return shown; // zoom မသိ — စည်းမျဉ်း မအုပ်
  if (!shown.some((s) => s && s.kind === 'area')) return shown; // Ward မမြင်ရ — အတိအကျ
  return shown.filter((s) => s && s.kind !== 'plot'); // Ward ဦးစားပေး — အကွက် ဖျောက်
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

/**
 * အကွက် layer များ ဖွင့်ထားသော်လည်း လက်ရှိ zoom တွင် မမြင်ရလျှင် **ချိန်ရမည့် zoom**
 * နှစ်မျိုးလုံးကို ဖြေသည်:
 *  ① ချုံ့၍ အကွက် ၏ minZoom အောက် ရောက်နေလျှင် — ထို minZoom (ချဲ့ရမည့် zoom)။
 *  ② minZoom ရောက်ပြီးသား ဖြစ်သော်လည်း **Ward ဦးစားပေး စည်းမျဉ်း** က ဖျောက်ထားလျှင်
 *     (area layer မြင်ရနေစဉ် — ထို area layer ၏ maxZoom ကျော်မှ အကွက် ပြန်ပေါ်သည်) —
 *     ထို zoom (maxZoom + 1)။
 *
 *  ⚠️ ② မပါခဲ့လျှင် — ထုတ်လုပ်မှု ဒေတာ (အကွက် minZoom = null · ရပ်ကွက် max 15) တွင်
 *  "အကွက်" ခလုတ် နှိပ်၍ ဘာမှ မပေါ်ဘဲ သတိပေးချက်လည်း မရှိသဖြင့် "အကွက် မပေါ်ဘူး" ဟု
 *  ထင်ရသည် (ပြဿနာ 2026-10-01)။
 * @returns {number|null}
 */
export function zoomHintFor(sets, zoom) {
  const z = Number(zoom);
  const list = Array.isArray(sets) ? sets : [];
  const plots = list.filter((s) => s && s.kind === 'plot' && s.visible !== false);
  if (!plots.length || !Number.isFinite(z)) return null;
  const mins = plots.map((s) => s.minZoom).filter((m) => m != null);
  const need = mins.length ? Math.max(...mins) : null;
  if (need != null && z < need) return need;
  // ② zoom ရောက်ပြီးသား — အကွက် မြင်ရနေလျှင် သတိပေးချက် မလို
  if (visibleSets(list, z).some((s) => s && s.kind === 'plot')) return null;
  const areas = list.filter((s) => s && s.kind === 'area' && s.visible !== false && layerVisibleAtZoom(s, z));
  const maxs = areas.map((s) => s.maxZoom).filter((m) => m != null);
  if (!areas.length || !maxs.length) return null;
  return Math.max(...maxs) + 1;
}

/**
 * QGIS ၏ layer scale visibility ကဲ့သို့ — **zoom အပိုင်းအခြား ရောက်သည်နှင့် အလိုအလျောက်**
 * layer များကို ပြသင့်/မသင့် (pure · ခလုတ် မနှိပ်ရဘဲ QGIS မြေပုံနှင့် တူညီစေရန်)။
 *
 *  · လက်ရှိ zoom တွင် မြင်ရမည့် layer (min/maxZoom အတွင်း) မရှိလျှင် — false
 *    (ဥပမာ အကွက် z≥17 · ရပ်ကွက် z3–16 — z14 တွင် ရပ်ကွက် ရှိသဖြင့် true)
 *  · မြေပုံ မြင်ကွင်းသည် ဒေတာ နေရာ (bbox) နှင့် မထိကြလျှင် — false (အခြား မြို့ကို
 *    ကြည့်နေစဉ် ဖိုင်ကြီး မဆွဲရ — admin က zoom ချဲ့ထားသည့် စာမျက်နှာများတွင်လည်း မဆွယ်ရ)
 *
 * @param {Array} sets index.json မှ layer များ
 * @param {number} zoom လက်ရှိ zoom
 * @param {number[]|null} view လက်ရှိ မြင်ကွင်း [s, w, n, e] (မရလျှင် null — မြင်ကွင်း စစ်ခြင်း ကျော်)
 * @returns {boolean} true = အလိုအလျောက် ဖွင့်ရမည်
 */
export function autoShowAtView(sets, zoom, view) {
  const list = Array.isArray(sets) ? sets : [];
  if (!list.length) return false;
  if (!visibleSets(list, zoom).length) return false; // zoom မရောက်သေး — ဘာမှ မဆွဲရ
  return boundsIntersect(view, unionBbox(list)); // မြင်ကွင်းနှင့် ဒေတာ ထိကြလား
}

/**
 * index တစ်ခုလုံး၏ fingerprint — layer id + hash + count များကို ပေါင်း၍ နှိုင်းယှဉ်ရန် စာသား။
 * QGIS export အသစ် ပြန်တင်လိုက်လျှင် (Admin) hash များ ပြောင်းသဖြင့် ဤတန်းဖိုးလည်း ပြောင်းသည် —
 * PlotsLayer က အချိန်အတိုင်းအတာတစ်ခုချင်း စစ်ပြီး ပြောင်းလျှင် မြေပုံပေါ်ရှိ layer များကို
 * **အလိုအလျောက် ပြန်ဆွဲ** သည် (စာမျက်နှာ refresh မလုပ်ရ)။
 */
export function indexFingerprint(sets) {
  return (Array.isArray(sets) ? sets : [])
    .map((s) => [
      s.id, s.hash || '', s.count ?? 0, s.visible === false ? '0' : '1',
      // Admin က အရောင်/label/zoom ချိန်လိုက်ချိန်တွင်လည်း fingerprint ပြောင်းရမည် —
      // မဟုတ်လျှင် ဖွင့်ထားသူများတွင် ပြန်ဆွဲရန် အကြောင်း မပေါ်ဘဲ အဟောင်း ဆက်မြင်နေမည်
      s.labelField || '', Array.isArray(s.labelFields) ? s.labelFields.join(',') : '',
      s.minZoom ?? '', s.maxZoom ?? '', JSON.stringify(s.style || {}),
    ].join(':'))
    .sort()
    .join('|');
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

/**
 * 📐 point (မြေပုံ container px) တစ်ခုသည် rect အတွင်း ရှိ/မရှိ (pad px ဖြင့် အနည်းငယ် ချဲ့နိုင်)။
 *
 * ညာဘက်အောက်ထောင့် ခလုတ်စု (`.map-corner-stack` — ‟အကွက်” + ‟နယ်နိမိတ်” ခလုတ်များ) ၏
 * မျက်နှာပြင် ဧရိယာ (= ခလုတ်များ + ကြားကွက်) အောက်တွင် အကွက်နံပါတ် ခိုးပေါ်နေခြင်းကို
 * တားရန် PlotsLayer က သုံးသည် — ကွက်တစ်ကွက်၏ label ချထားသည့် အမှတ် (anchor) သည်
 * ထို box အတွင်း ကျလျှင် `true` (= label မချိတ်ရ)။
 * (ပြဿနာ 2026-10-08: ‟အကွက် နဲ့ နယ်နိမိတ် Button ကြားမှာ နံပါတ် ပြနေတယ် — ဖျောက်လိုက်ပါ”)။
 *
 * ကိန်း မမှန်/box မရ လျှင် `false` — မစစ်ထုတ်ဘဲ label များ ပုံမှန်အတိုင်း ချိတ်စေရ (မြေပုံ/box
 * တစ်ခုခု မရသည့် အခြေအနေတွင် နံပါတ်များ လုံးဝ ပျောက်ခြင်းမှာ ပိုဆိုးသည်)။
 *
 * @param {{x:number,y:number}|null|undefined} point — container px
 * @param {{x:number,y:number,w:number,h:number}|null|undefined} rect — container px (ဘယ်ထိပ် မှ စ)
 * @param {number} [pad=0] — tooltip သည် anchor ၏ အလယ်တွင်သာ ရှိသဖြင့် အစွန်းမှ ကျော်ထွက်သည်
 * @returns {boolean}
 */
export function pointInRect(point, rect, pad = 0) {
  if (!point || !rect) return false;
  const x = Number(point.x);
  const y = Number(point.y);
  const rx = Number(rect.x);
  const ry = Number(rect.y);
  const w = Number(rect.w);
  const h = Number(rect.h);
  if (![x, y, rx, ry, w, h].every(Number.isFinite)) return false;
  const p = Number.isFinite(Number(pad)) ? Math.max(0, Number(pad)) : 0;
  return x >= rx - p && x <= rx + w + p && y >= ry - p && y <= ry + h + p;
}

/**
 * မြင်ကွင်း (view [s,w,n,e]) ကို မြေပုံ အချိုးအစား (ratio ဆ) ဖြင့် ချဲ့ထားသည့် view —
 * ဘယ် feature များ ‟မြင်ကွင်း အနီးအနား” ဟု သတ်မှတ်ရန်။ ချဲ့ခြင်း အကြောင်းရင်း —
 * label များကို မြင်ကွင်းအတွင်းသာ ချိတ်သည့် စနစ်တွင် မြင်ကွင်း စပ်နားမှ features များ
 * (မြင်ကွင်း အနည်းငယ်သာ ထိသည့်) ကိုလည်း ယူရမည် — pan လုပ်လျှင် ချက်ချက် ပေါ်ရန်။
 * view မရ (null) လျှင် null ပြန် — ခေါ်သည့် နေရာက ဆုံးဖြတ်သည် (ပုံမှန် အားလုံး ယူ)။
 */
export function paddedView(view, ratio = 0.5) {
  if (!view) return null;
  const [s, w, n, e] = view;
  const dLat = (n - s) * ratio;
  const dLng = (e - w) * ratio;
  return [s - dLat, w - dLng, n + dLat, e + dLng];
}

/**
 * 🏷 **နံပါတ် ချိတ်မည့် အကွက် ရွေးချယ်မှု** (PlotsLayer.updateLabels သုံး) —
 * label တစ်ခုသည် DOM element တစ်ခု ဖြစ်သဖြင့် `max` ခုအထိသာ ချိတ်သည် (perf)။
 * ပြဿနာ (2026-10-08 အသုံးပြုသူ တိုင်ချက် — ‟Zoom တူတူ၊ မြေပုံ အပေါ်ပိုင်းလောက်သာ အကွက်နံပါတ်
 * ပေါ်တယ်၊ အောက်ရောက်တာနဲ့ ပျောက်တယ်”) — ယခင် ရွေးချယ်မှုသည် **ဖိုင် အစီအစဉ်**
 * (QGIS ထုတ်လုပ်သည့် အစီအစဉ် ≈ မြောက်→တောင်) အတိုင်း ပထမ `max` ခုကို ယူသဖြင့် —
 * မြင်ကွင်းအတွင်း အကွက် ၄၀၀ ကျော်ရှိသည့် နေရာတွင် **အစုတစ်ခုသာ** (အနောက်မြောက် အခြမ်း)
 * နံပါတ် ပေါ်ပြီး ကျန်အခြမ်း လုံးဝ မပေါ်ခဲ့ခြင်း (ထုတ်လုပ်မှု ဒေတာ northdagon-1 (၁၄၅၈ ကွက်)
 * တွင် z17 ၌ မြင်ကွင်း အတွင်း ၅၅၅ ကွက် / padded view တွင် ၇၇၉ ကွက် — ၄၀၀ သည် အစပိုင်း ဖိုင်
 * အစီအစဉ်အလိုက် အစုလိုက် ရွေးခံရသည်)။
 *
 * ယခု — **မြင်ကွင်းအတွင်း အကွက်များ အရင်**၊ ပြီးမှ **မြင်ကွင်း အလယ်နှင့် အနီးဆုံး** အစီအစဉ်ဖြင့်
 * ယူသည် (ကြည့်နေသည့် နေရာ ကို ဦးစားပေး · မြင်ကွင်း အတွင်း ကွက်ကို စွန့်၍ မြင်ကွင်းအပြင်
 * ကွက်ကို မယူရ — pad ချဲ့ထားသည့် အစွန်းမှ ကွက်များသည် အလယ်နှင့် နီးနိုင်သဖြင့်
 * tier ဖြင့် အရင် ခွဲထားသည်)။ အလယ်နှင့် အကွာအဝေးကို မြင်ကွင်း ၏ ထက်ဝက်
 * အကျယ်/အမြင့်ဖြင့် စားထားသဖြင့် လတ္တီတွဒ်/လောင်ဂျီတွဒ် အချိုးအစား မတူသည့်ဒေသတွင်လည်း
 * မျဉ်းကွေး (အလယ်ဗဟို စက်) သည် ပုံပျက် မဖြစ်ပါ။
 *
 * @param {Array<{item:{latLng:number[]}}>} candidates မြင်ကွင်း အနီးအနား အကွက်များ (@see PlotsLayer)
 * @param {number[]} view [s, w, n, e] — ချဲ့ မထားသည့် မူလ မြင်ကွင်း
 * @param {{max?:number, padRatio?:number}} [opts]
 * @returns {Array} ရွေးချယ်ထားသည့် ကွက်များ (မူလ object အတိုင်း — အစီအစဉ် ပြောင်း)
 */
export function pickLabels(candidates, view, { max = 400, padRatio = 0.25 } = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (!view || !list.length || !(Number(max) > 0)) return [];
  const [s, w, n, e] = view.map(Number);
  if (![s, w, n, e].every(Number.isFinite)) return [];
  const pad = paddedView([s, w, n, e], padRatio) || [s, w, n, e];
  // ① မြင်ကွင်း အနီးအနား (ချဲ့ထားသည့် view) အတွင်း ကွက်များသာ — အပြင်ဘက် ကွက်များ label
  //    ချိတ်ထားလျှင် pan လုပ်တိုင်း DOM ဖျက်/ပြန် ဖန်တီးရသဖြင့် နှေးသည်
  const near = [];
  for (const c of list) {
    const ll = c && c.item && c.item.latLng;
    if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) continue;
    if (ll[0] >= pad[0] && ll[0] <= pad[2] && ll[1] >= pad[1] && ll[1] <= pad[3]) near.push(c);
  }
  if (near.length <= max) return near; // ကန့်သတ်ချက် အတွင်း — အားလုံး (အလိုအလျောက် မြင်ကွင်း အစီအစဉ် မထိ)
  // ② ကန့်သတ်ချက် ကျော်လျှင် — အလယ်ဗဟို အနီးဆုံး အစီအစဉ်ဖြင့် ဖြတ် (ဖိုင် အစီအစဉ် မဟုတ်)
  const cLat = (s + n) / 2;
  const cLng = (w + e) / 2;
  const hLat = (n - s) / 2 || 1; // မြင်ကွင်း အမြင့် တစ်ဝက် (°)
  const hLng = (e - w) / 2 || 1; // မြင်ကွင်း အကျယ် တစ်ဝက် (°)
  const scored = near.map((c, i) => {
    const ll = c.item.latLng;
    const dy = (ll[0] - cLat) / hLat;
    const dx = (ll[1] - cLng) / hLng;
    // tier 0 = မြင်ကွင်း အတွင်း (မျက်နှာပြင်တွင် တကယ် မြင်ရ) · tier 1 = pad ချဲ့ထားသည့် အစွန်း
    const tier = ll[0] >= s && ll[0] <= n && ll[1] >= w && ll[1] <= e ? 0 : 1;
    return { c, i, tier, d: dx * dx + dy * dy };
  });
  // မြင်ကွင်း အတွင်း အရင် → အလယ်နှင့် အနီးဆုံး → မူလ အစီအစဉ် (stable · pan လုပ်တိုင်း
  // label ခုန်ခြင်း မဖြစ်စေရ)
  scored.sort((a, b) => (a.tier - b.tier) || (a.d - b.d) || (a.i - b.i));
  return scored.slice(0, max).map((x) => x.c);
}
