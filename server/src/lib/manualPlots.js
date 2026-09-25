// ============================================================
//  ✍️ manualPlots.js — ကွက်တစ်ကွက်ချင်း ကိုယ့်ဘာသာ ဆွဲထားသော အကွက်များ →
//  QGIS layer နှင့် **တူတူ** set (plot_layers ဇယားထဲ သိမ်းနိုင်သည့် ပုံစံ)
//
//  ဆွဲထားသည့် polygon တစ်ခုချင်းစီသည် အကွက် တစ်ကွက် (Plot_No/နာမည် ကိုယ်ပိုင်) —
//  QGIS export မှ မပါသည့် အကွက်များကို ကိုယ်တိုင် ဆွဲ၍ ဖြည့်ရန်။
//  ကိုဩဒိနိတ် တွက်ချက်မှု အကုန် client (Leaflet) မှ လာသဖြင့် server က
//  **စစ်ဆေး/ပုံစံချခြင်းသာ** လုပ်သည် (pure — test ရလွယ်သည်)။
// ============================================================
import crypto from 'node:crypto';
import { slug } from './qgisExport.js';

/** တစ် layer အတွက် အများဆုံး အကွက် (မရှိမဖြစ် ကန့်သတ် — DB/ရင်းမြစ် ကာကွယ်ရန်) */
export const MAX_MANUAL_PARCELS = 5000;
/** ကိုဩဒိနိတ် အနှစ်ချုပ် ဂဏန်း (7 လုံး ≈ 1cm — မြေကွက် အတွက် လုံလောက်) */
const DIGITS = 7;

const num = (v) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

/**
 * GeoJSON အမျိုးအစား အမျိုးမျိုး (Feature / FeatureCollection / Polygon / MultiPolygon) →
 * Polygon rings စာရင်း (outer ring တစ်ခုချင်း — holes များ ချန်)
 */
export function toRings(input) {
  if (!input || typeof input !== 'object') return [];
  if (input.type === 'FeatureCollection') {
    return (input.features || []).flatMap((f) => toRings(f));
  }
  if (input.type === 'Feature') return toRings(input.geometry);
  const g = input;
  if (g.type === 'Polygon') return g.coordinates?.length ? [g.coordinates[0]] : [];
  if (g.type === 'MultiPolygon') return (g.coordinates || []).map((p) => p[0]).filter(Boolean);
  return [];
}

/** ring သန့်ရှင်းရေး — ဂဏန်း အတိအကျ · အနည်းဆုံး အမှတ် ၄ (ပိတ်ထားသည့် အသံုးအနှုန်း) */
export function cleanRing(ring) {
  if (!Array.isArray(ring)) return null;
  const pts = [];
  for (const p of ring) {
    if (!Array.isArray(p) && (p == null || typeof p !== 'object')) return null;
    const lng = num(Array.isArray(p) ? p[0] : p.lng);
    const lat = num(Array.isArray(p) ? p[1] : p.lat);
    if (lng == null || lat == null) return null;
    pts.push([Number(lng.toFixed(DIGITS)), Number(lat.toFixed(DIGITS))]);
  }
  if (pts.length < 4) return null;
  // ပိတ်ထားရမည် — မပိတ်လျှင် ပိတ် (ပထမအမှတ်နှင့် တူလျှင် မထပ်ထည့်)
  const [a, b] = [pts[0], pts[pts.length - 1]];
  if (a[0] !== b[0] || a[1] !== b[1]) pts.push([a[0], a[1]]);
  // polygon ဧရိယာ (shoelace) — 0 ဖြစ်နေလျှင် မှား (မျဉ်းဖြောင့်/အမှတ်တစ်ခုတည်း)
  let area2 = 0;
  for (let i = 0, n = pts.length - 1; i < n; i++) {
    area2 += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  }
  if (!Number.isFinite(area2) || Math.abs(area2) < 1e-9) return null;
  return pts;
}

/**
 * client ပို့သည့် parcels စာရင်း → { set, warnings } (သို့) { error }
 *
 * @param {object} body
 * @param {Array<{lot?: string|number, polygon: object, ward?: string}>} body.parcels
 * @param {string} [body.name] @param {string} [body.label] @param {string} [body.ward]
 * @param {{ by?: string }} [meta]
 */
export function buildManualLayer(body = {}, meta = {}) {
  const raw = Array.isArray(body.parcels) ? body.parcels : [];
  if (!raw.length) {
    return { error: 'အကွက် အနည်းဆုံး တစ်ကွက် ဆွဲပါ' };
  }
  if (raw.length > MAX_MANUAL_PARCELS) {
    return { error: `အကွက် ${raw.length} ခု — အများဆုံး ${MAX_MANUAL_PARCELS} ခု ဆွဲနိုင်သည်` };
  }

  const warnings = [];
  const defaultWard = String(body.ward ?? '').trim().slice(0, 40);
  const used = new Map(); // lot ထပ်နေမှု စစ်ရန်
  const features = [];
  let autoNo = 1;

  for (let i = 0; i < raw.length; i++) {
    const p = raw[i] || {};
    const ring = cleanRing(toRings(p.polygon)[0]);
    if (!ring) {
      return { error: `အကွက် ${i + 1} — ပုံစံ မမှန်ပါ (polygon အနည်းဆုံး အမှတ် ၃ ခု လိုသည်)` };
    }
    let lot = String(p.lot ?? '').trim().slice(0, 40);
    if (!lot) { lot = String(autoNo++); warnings.length || warnings.push('နံပါတ် မထည့်ထားသည့် အကွက်များကို အလိုအလျောက် နံပါတ် စဉ်ပေးသည်'); }
    const key = lot.toLowerCase();
    if (used.has(key)) {
      return { error: `နံပါတ် "${lot}" ထပ်နေသည် — အကွက်နံပါတ် မတူစေရ` };
    }
    used.set(key, true);
    const ward = String(p.ward ?? defaultWard).trim().slice(0, 40);
    features.push({
      type: 'Feature',
      properties: { Plot_No: lot, ...(ward ? { Ward: ward } : {}) },
      geometry: { type: 'Polygon', coordinates: [ring] },
    });
  }

  const name = slug(String(body.name ?? '').trim() || 'manual-plots') || 'manual-plots';
  const label = String(body.label ?? '').trim() || 'ကွက်များ (ဆွဲထားသည့်အတိုင်း)';
  const body2 = JSON.stringify({ type: 'FeatureCollection', features });
  // bbox [s, w, n, e]
  let s = Infinity, w = Infinity, n2 = -Infinity, e = -Infinity;
  for (const f of features) {
    for (const [lng, lat] of f.geometry.coordinates[0]) {
      if (lat < s) s = lat; if (lat > n2) n2 = lat;
      if (lng < w) w = lng; if (lng > e) e = lng;
    }
  }

  return {
    warnings,
    set: {
      id: name,
      kind: 'plot',
      label,
      file: `${name}.geojson`,
      geojson: body2,
      hash: crypto.createHash('sha1').update(body2).digest('hex').slice(0, 10),
      count: features.length,
      bbox: [s, w, n2, e],
      labelField: 'Plot_No',
      sampleLabel: features[0].properties.Plot_No,
      // zoom အကန့်အသတ် မရှိ — Admin က ချိန်ညှိရန် ဇယားတွင် ပြောင်းနိုင်သည်
      minZoom: null,
      maxZoom: null,
      visible: true,
      style: {
        fill: '#f97316',
        stroke: '#c2410c',
        weight: 1.2,
        fillOpacity: 0.35,
        labelFont: '13px sans-serif',
        labelColor: '#0f172a',
        haloColor: '#ffffff',
        haloWidth: 2,
        offsetX: 0,
        offsetY: 0,
        textAlign: null,
      },
      source: {
        file: 'manual',
        export: `manual:${name}`,
        count: features.length,
        by: meta.by || '',
        at: new Date().toISOString(),
      },
    },
  };
}

