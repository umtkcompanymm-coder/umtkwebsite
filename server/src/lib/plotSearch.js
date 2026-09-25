// ============================================================
//  🔎 QGIS layer ဒေတာ ရှာဖွေရေး (pure · DB မလို)
// ------------------------------------------------------------
//  ဘာကြောင့် လိုသလဲ —
//  မြေပုံ ရှာစကွင်း (MapSearchBox) သည် Nominatim/OSM (နေရာအမည် · လမ်း · အိမ်အမှတ်) ကိုသာ
//  ရှာခဲ့သည်။ Admin တင်ထားသည့် QGIS layer ထဲက **အကွက် နံပါတ် (Plot_No)** (သို့) **ရပ်ကွက် (Ward)**
//  ကဲ့သို့ မြေပုံကိုယ်တိုင်၏ ဒေတာကို ရှာ၍ မရခဲ့ပါ။
//
//  Module ၏ တာဝန် —
//   ① `packLayer`  — layer တစ်ခု၏ feature အားလုံးကို ပေါ့ပါးသည့် အညွှန်း (searchable values +
//      ring + bbox) အဖြစ် ပြောင်းသည် (တစ်ကြိမ်သာ တွက်ပြီး cache လုပ်နိုင်ရန်)
//   ② `searchPlotLayers` — query တစ်ခုနှင့် ကိုက်ညီသည့် **တန်ဖိုးအုပ်စု** များကို ပြန်သည်။
//      ဥပမာ "59 Ward" ကို ရှာလျှင် ထိုရပ်ကွက်ရှိ အကွက် အားလုံး ပါသည့် အုပ်စု တစ်ခု
//      (`count` · ပေါင်းစပ် bbox · rings) ကို ပြန်သဖြင့် client က မြေပုံကို ထိုနေရာသို့
//      ချဲ့ပြီး အကွက်များကို ဘောင်ခတ် ပြနိုင်သည်။
//
//  ရှာသည့် အရာ — feature ၏ property **အားလုံး** (ဖျောက်ထားသည့် `fid` မှလွဲ၍)။
//  မြန်မာဂဏန်း ↔ အာရပ်ဂဏန်း၊ စာလုံးအကြီး/အသေး၊ ပိုလျှံ ကွက်လပ် — အားလုံး normalize လုပ်ပြီး
//  နှိုင်းယှဉ်သဖြင့် "၃၉၅" / "395" / "395  " အားလုံး တူညီသည့် ရလဒ် ရသည်။
// ============================================================
import { outerRings, ringCenter, toArabicDigits } from './qgisPlots.js';
import { PLOT_KEY_RE } from './qgisExport.js';

/** ရှာဖွေမှုတွင် မပါစေရမည့် ကော်လံ — QGIS ကိုယ်တိုင် ထည့်သည့် feature id (အဓိပ္ပာယ် မရှိ) */
export const SEARCH_SKIP_KEYS = new Set(['fid']);

/** ရလဒ် တစ်အုပ်စုအတွင်း ပြန်ပေးမည့် polygon အများဆုံး အရေအတွက် (payload မကြီးစေရ) */
export const MAX_RESULT_RINGS = 200;

/** တန်ဖိုး တစ်ခု၏ အရှည် ကန့်သတ် — ရှည်လွန်းသည့် စာသား (မှတ်ချက်/URL) သည် ရှာဖွေမှုတွင် အသုံးမဝင် */
const MAX_VALUE_LEN = 60;

/**
 * ရှာဖွေမှု နှိုင်းယှဉ်ရန် စာသား normalize —
 * မြန်မာဂဏန်း → အာရပ် · ပိုလျှံ ကွက်လပ် စု · အစ/အဆုံး ဖြတ် · စာလုံးအသေး။
 * @param {unknown} v
 * @returns {string}
 */
export function normalizeSearchText(v) {
  return toArabicDigits(String(v ?? ''))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * ring ([lng,lat] အစု) ၏ bbox — `[minLat, minLng, maxLat, maxLng]` (client ကို တိုက်ရိုက် ပို့သည့် ပုံစံ)
 * @param {Array<[number,number]>} ring
 */
export function ringBBox(ring) {
  let minLat = 90; let maxLat = -90; let minLng = 180; let maxLng = -180;
  for (const [lng, lat] of ring) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return [minLat, minLng, maxLat, maxLng];
}

/** bbox နှစ်ခု ပေါင်းသည် (တစ်ခု မရှိလျှင် ကျန်တာ ပြန်) */
export function unionBBox(a, b) {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/**
 * feature တစ်ခု၏ ရှာဖွေနိုင်သည့် တန်ဖိုးများ — `[field, value, norm]` စာရင်း။
 * `lot` သည် parser က **အကွက် ကော်လံ မိတ္တူ** အဖြစ် ထည့်သည် (`Plot_No` ရှိလျှင်) —
 * နှစ်ခုလုံး ရှာလျှင် ရလဒ် ထပ်နေမည် ဖြစ်သဖြင့် `lot` ကို ချန်သည်။
 * @param {object} props feature properties
 */
export function searchableProps(props) {
  const p = props && typeof props === 'object' ? props : {};
  // `lot` မိတ္တူ ဟုတ်/မဟုတ် — `lot` မှလွဲ၍ အခြား အကွက် ကော်လံ ရှိလျှင် `lot` ကို ချန်
  const hasPlotKey = Object.keys(p).some((k) => k !== 'lot' && PLOT_KEY_RE.test(String(k).trim()));
  const out = [];
  for (const k of Object.keys(p)) {
    if (SEARCH_SKIP_KEYS.has(k)) continue;
    if (k === 'lot' && hasPlotKey) continue;
    const v = p[k];
    if (v === null || v === undefined) continue;
    if (typeof v === 'object' || typeof v === 'boolean') continue;
    const s = String(v).replace(/\s+/g, ' ').trim();
    if (!s || s.length > MAX_VALUE_LEN) continue;
    out.push([k, s, normalizeSearchText(s)]);
  }
  return out;
}

/**
 * layer တစ်ခုကို ရှာဖွေနိုင်သည့် အညွှန်း အဖြစ် ပြောင်းသည် (geojson → ပေါ့ပါးသည့် items)။
 * @param {{ setId:string, label?:string, kind?:string, minZoom?:number|null, maxZoom?:number|null,
 *           style?:object, geojson?:object }} layer
 * @returns {{ setId:string, label:string, kind:string, minZoom:number|null, maxZoom:number|null,
 *            fill:string|null, items:Array<{search:Array, ring:Array, bbox:number[]}> }|null}
 */
export function packLayer({ setId, label, kind, minZoom, maxZoom, style, geojson } = {}) {
  const id = String(setId || '').trim();
  if (!id) return null;
  const feats = geojson && Array.isArray(geojson.features) ? geojson.features : [];
  const items = [];
  for (const f of feats) {
    const ring = outerRings(f && f.geometry)[0];
    if (!ring || ring.length < 3) continue;
    const search = searchableProps(f.properties);
    if (!search.length) continue;
    items.push({ search, ring, bbox: ringBBox(ring) });
  }
  return {
    setId: id,
    label: String(label || id),
    kind: kind === 'area' ? 'area' : 'plot',
    minZoom: minZoom == null ? null : Number(minZoom),
    maxZoom: maxZoom == null ? null : Number(maxZoom),
    fill: (style && typeof style.fill === 'string' && style.fill.trim()) || null,
    items,
  };
}

/**
 * ရှာဖွေမှု — layer များ၏ feature တန်ဖိုး အားလုံးထဲမှ query ပါသည့် တန်ဖိုးများကို
 * **တန်ဖိုးအလိုက် အုပ်စုဖွဲ့** ပြီး အဆင့်သတ်မှတ်ချက် အတိုင်း ပြန်သည်။
 * အဆင့် — ① အတိအကျ တူ ② query ဖြင့် စ ③ ပါဝင် · ထို့နောက် တန်ဖိုး တို/ရှည် ·
 * များစွာ ပါဝင်သည့် အုပ်စု (count ကြီး) ကို ဦးစား။
 * @param {Array} layers packLayer() ရလဒ် စာရင်း
 * @param {string} q
 * @param {{ limit?: number }} [opts]
 */
export function searchPlotLayers(layers, q, { limit = 8 } = {}) {
  const nq = normalizeSearchText(q);
  if (!nq || !Array.isArray(layers)) return [];
  const groups = new Map();
  for (const layer of layers) {
    if (!layer || !Array.isArray(layer.items)) continue;
    for (const it of layer.items) {
      for (const [field, value, norm] of it.search) {
        if (!norm.includes(nq)) continue;
        // key — တူညီသည့် layer + ကော်လံ + တန်ဖိုး ကို တစ်အုပ်စု တည်း စု
        const key = `${layer.setId}\u0000${field}\u0000${norm}`;
        let g = groups.get(key);
        if (!g) {
          g = {
            kind: 'plot',
            setId: layer.setId,
            setLabel: layer.label,
            setKind: layer.kind,
            field,
            value,
            norm,
            count: 0,
            bbox: null,
            rings: [],
            minZoom: layer.minZoom,
            maxZoom: layer.maxZoom,
            fill: layer.fill,
          };
          groups.set(key, g);
        }
        g.count += 1;
        g.bbox = unionBBox(g.bbox, it.bbox);
        if (g.rings.length < MAX_RESULT_RINGS) g.rings.push(it.ring);
      }
    }
  }
  const rank = (g) => (g.norm === nq ? 0 : g.norm.startsWith(nq) ? 1 : 2);
  const sorted = [...groups.values()].sort(
    (a, b) => rank(a) - rank(b)
      || a.value.length - b.value.length
      || b.count - a.count
      || String(a.setId).localeCompare(String(b.setId)),
  );
  return sorted.slice(0, Math.max(1, limit)).map((g) => ({
    kind: 'plot',
    setId: g.setId,
    setLabel: g.setLabel,
    setKind: g.setKind,
    field: g.field,
    value: g.value,
    count: g.count,
    minZoom: g.minZoom,
    maxZoom: g.maxZoom,
    fill: g.fill,
    bbox: g.bbox,
    center: { lat: (g.bbox[0] + g.bbox[2]) / 2, lng: (g.bbox[1] + g.bbox[3]) / 2 },
    rings: g.rings,
  }));
}

/** ring အလယ်ဗဟို (တစ်ကွက် တည်း ဖြစ်လျှင် တိုက်ရိုက် ရောက်ရန်) — qgisPlots မှ ပြန်ထုတ်သည် */
export { ringCenter };
