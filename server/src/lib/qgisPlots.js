// ============================================================
//  🗺 QGIS / qgis2web အကွက် polygons → App polygon (pure · DB မလို)
// ------------------------------------------------------------
//  ဘာကြောင့် လိုသလဲ —
//  QGIS တွင် ဆွဲထားသည့် အကွက်များ (Dagon Seikkan grid စသည်) ကို qgis2web ဖြင့် export
//  လုပ်လျှင် **GeoJSON (CRS84 = lng,lat)** အဖြစ် layers/<name>.js ထဲ ရောက်လာသည်။
//  App ၏ `properties.polygon` (JSONB) သည်လည်း တူညီသော GeoJSON Polygon
//  (`{ type:'Polygon', coordinates:[[[lng,lat],…]], properties:{ fill } }`) ဖြစ်သဖြင့်
//  အဆိုပါ အကွက်များကို ဖောင်တွင် လက်ဖြင့် ပြန်ဆွဲရန် မလို — တိုက်ရိုက် သွင်းနိုင်သည်။
//
//  Module ၏ တာဝန် —
//   ① qgis2web export ဖိုင် (သို့) .geojson ကို ဖတ်၍ အကွက် တစ်ခုချင်း၏ အချက်အလက် ထုတ်သည်
//   ② စာရင်း (property) တစ်ခုနှင့် **အကွက် တစ်ကွက်** ကို တွဲပေးသည် —
//      · lot_no ကိုက် (မြန်မာဂဏန်း ↔ အာရပ်ဂဏန်း normalize) — အတိကျဆုံး
//      · lat/lng က အကွက် အတွင်း ကျ (point-in-polygon) — စာရင်းတွင် lot_no မရှိလျှင်
//      · အကွက် အလယ်ဗဟို အနီးဆုံး (maxMeters အတွင်း) — နောက်ဆုံး နည်းလမ်း
//   ③ အကွက်ကို app polygon format အဖြစ် ပြောင်းသည်
// ============================================================
import { computePolygonAreas } from './area.js';

/** မြန်မာဂဏန်း → အာရပ်ဂဏန်း ('၉၈၄' → '984') */
export const MY_DIGITS = '၀၁၂၃၄၅၆၇၈၉';
export function toArabicDigits(s) {
  return String(s ?? '').replace(/[၀-၉]/g, (d) => String(MY_DIGITS.indexOf(d)));
}

/**
 * lot_no / Plot_No တို့ကို နှိုင်းယှဉ်နိုင်သည့် ပုံစံသို့ ပြောင်းသည် —
 * '၉၈၄' → '984' · 773.0 → '773' · ' ၄၉၈+၄၉၉ ' → '498+499' · '' / null → ''
 */
export function normalizeLotNo(v) {
  if (v === null || v === undefined || v === '') return '';
  let s = toArabicDigits(String(v)).trim();
  // 773.0 (QGIS numeric) → 773 · 773.5 → 773.5
  if (/^-?\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s.replace(/\s+/g, '').toLowerCase();
}

/**
 * qgis2web layer JS (သို့) raw GeoJSON စာသားမှ FeatureCollection ကို ထုတ်သည်။
 * qgis2web က `var json_<layer> = {…};` ဟု ရေးသည် — ဖိုင်ထဲမှာ အခြား code များပါသဖြင့်
 * brace-balance ဖြင့် object ကို ဆွဲထုတ်သည်။
 * @param {string} text
 * @returns {{ type:string, features:Array }|null}
 */
export function extractGeoJson(text) {
  const s = String(text ?? '');
  if (!s.includes('"FeatureCollection"')) return null;
  const start = s.indexOf('{', s.indexOf('"FeatureCollection"') - 40 >= 0 ? 0 : 0);
  if (start < 0) return null;
  // brace balance — string ထဲက brace များ မရေတွက်စေရန် quote state ကို ခြေရာခံသည်
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          const obj = JSON.parse(s.slice(start, i + 1));
          return obj && obj.type === 'FeatureCollection' ? obj : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** ring ([lng,lat] များ) ၏ အလယ်ဗဟို — ပိတ် vertex ကို မရေတွက် */
export function ringCenter(ring) {
  const pts = ring.length > 1
    && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.slice(0, -1) : ring;
  if (!pts.length) return null;
  const lng = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const lat = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return { lat, lng };
}

/** GeoJSON Polygon/MultiPolygon → outer rings ([lng,lat] အစုများ) */
export function outerRings(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return geometry.coordinates.slice(0, 1);
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.map((p) => p[0]);
  return [];
}

/** 2 အမှတ် အကွာအဝေး (မီတာ) — haversine */
export function distanceMeters(a, b) {
  const R = 6371008.8;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** point-in-polygon (ray casting) — ring = [[lng,lat],…] */
export function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const hit = (yi > lat) !== (yj > lat)
      && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

/**
 * Feature တစ်ခုကို အကွက် အချက်အလက် အဖြစ် ပြောင်းသည်။
 * @param {object} feature GeoJSON Feature (Polygon)
 * @param {{ areaFill?: string }} [opts]
 */
export function plotFromFeature(feature, { areaFill = '#16a34a' } = {}) {
  const ring = outerRings(feature?.geometry)[0];
  if (!ring || ring.length < 3) return null;
  const geometry = { type: 'Polygon', coordinates: [ring] };
  const c = computePolygonAreas(geometry);
  const lngs = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return {
    plotNo: normalizeLotNo(feature?.properties?.Plot_No ?? feature?.properties?.plot_no ?? feature?.properties?.lot_no),
    raw: feature?.properties ?? {},
    ring,
    center: ringCenter(ring),
    bbox: { minLng: Math.min(...lngs), maxLng: Math.max(...lngs), minLat: Math.min(...lats), maxLat: Math.max(...lats) },
    sqm: c.sqm,
    acres: c.acres,
    sqft: c.sqft,
    fill: areaFill,
  };
}

/** FeatureCollection (သို့) features စာရင်း → plots */
export function plotsFromGeoJson(geojson, opts) {
  const features = geojson?.features ?? (Array.isArray(geojson) ? geojson : []);
  const out = [];
  for (const f of features) {
    const p = plotFromFeature(f, opts);
    if (p) out.push(p);
  }
  return out;
}

/**
 * စာရင်း (property row) တစ်ခုအတွက် အကွက် တစ်ကွက် ရွေးသည်။
 * @param {object} p { lot_no, latitude, longitude, township, ward_village, area_value, area_unit }
 * @param {Array} plots plotsFromGeoJson() ရလဒ်
 * @param {{ maxMeters?: number }} [opts]
 * @returns {{ plot:object, reason:'lot_no'|'contained'|'nearest', distance:number|null }|null}
 */
export function matchPropertyToPlot(p, plots, { maxMeters = 300 } = {}) {
  if (!plots?.length) return null;
  const lot = normalizeLotNo(p?.lot_no);

  // ① lot_no တိုက်ရိုက် ကိုက် ("၉၈၄" → "984") — အတိကျဆုံး
  if (lot) {
    const hit = plots.find((pl) => pl.plotNo && pl.plotNo === lot);
    if (hit) return { plot: hit, reason: 'lot_no', distance: null };
    // "498+499" ကဲ့သို့ ပေါင်းထားသည့် အကွက် — အပိုင်းတစ်ခုခု ကိုက်လျှင် လက်ခံ
    if (lot.includes('+')) {
      const parts = lot.split('+').filter(Boolean);
      const any = plots.find((pl) => pl.plotNo && parts.includes(pl.plotNo));
      if (any) return { plot: any, reason: 'lot_no', distance: null };
    }
  }

  const lat = Number(p?.latitude);
  const lng = Number(p?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  // ② စာရင်း၏ နေရာမှတ် အကွက် အတွင်း ကျ
  const contained = plots.find((pl) => pointInRing(lng, lat, pl.ring));
  if (contained) return { plot: contained, reason: 'contained', distance: 0 };

  // ③ အနီးဆုံး အကွက် အလယ်ဗဟို (maxMeters အတွင်း)
  let best = null;
  for (const pl of plots) {
    if (!pl.center) continue;
    const d = distanceMeters({ lat, lng }, pl.center);
    if (!best || d < best.d) best = { d, plot: pl };
  }
  if (best && best.d <= maxMeters) return { plot: best.plot, reason: 'nearest', distance: best.d };
  return null;
}

/** app ၏ `properties.polygon` format အဖြစ် ပြောင်း (properties.fill ပါ ထည့်) */
export function toAppPolygon(plot, fill) {
  return {
    type: 'Polygon',
    coordinates: [plot.ring],
    properties: { fill: fill || plot.fill || '#16a34a' },
  };
}
