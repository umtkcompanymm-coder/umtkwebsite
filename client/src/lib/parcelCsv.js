// ============================================================
//  📥 parcelCsv.js — CSV → ကွက်နံပါတ် တန်းစီ (queue) / polygon ပါ ကွက်များ
//
//  QGIS မှ "Export → Save Features As → CSV" (WKT ပါ) ဖြင့်ဖြစ်စေ၊
//  မြေစာရင်း/ကွက်နံပါတ် စာရင်း (lot, ward) ဖြင့်ဖြစ်စေ တင်နိုင်သည်။
//  pure — Leaflet/React မလို · vitest ဖြင့် တိုက်ရိုက် စစ်သည်။
//
//  ကော်လံ (ခေါင်းစီး လိုသည် · စာလုံးအသေး/ကွက်လပ်/_ မခွဲ):
//    lot | plot_no | Plot No | ကွက်အမှတ်      → အကွက်နံပါတ်
//    ward | Ward | ရပ်ကွက်                     → ရပ်ကွက် (မလို)
//    wkt | geom | WKT                          → POLYGON ((lng lat, …))
//    geojson | json                            → Polygon / MultiPolygon / Feature
//  polygon မပါသော လိုင်းများသည် **နံပါတ် တန်းစီ** ထဲ ဝင်သည် (ဆွဲသည့်အတိုင်း အစဉ်လိုက် ဖြည့်)။
// ============================================================

/** ကော်လံ ခေါင်းစီး နှိုင်းယှဉ်ရန် ပုံစံ — "Plot_No" → "plotno" */
const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[\s_\-().]/g, '');

const ALIASES = {
  lot: ['lot', 'lotno', 'plot', 'plotno', 'plotnumber', 'ကွက်အမှတ်', 'ကွက်', 'အမှတ်'],
  ward: ['ward', 'wardno', 'wardname', 'ရပ်ကွက်', 'ကျေးရွာအုပ်စု'],
  wkt: ['wkt', 'geom', 'geometry', 'thegeom', 'shape', 'polygon'],
  geojson: ['geojson', 'json'],
};

/** CSV လိုင်း တစ်လိုင်း → cells (quote "…" နှင့် "" escape ကို ထောက်ပံ့) */
export function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  const src = String(line ?? '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/**
 * WKT POLYGON → ring [[lat,lng]…] (Leaflet အစီအစဉ်)
 * `SRID=4326;POLYGON ((96.1 16.8, 96.2 16.8, …))` · `MULTIPOLYGON` ၏ ပထမ polygon ကို ယူသည်။
 * hole (အတွင်း ring) များ ချန် — manual layer က outer ring သာ သိမ်းသည်။
 */
export function parseWktRing(wkt) {
  const s = String(wkt ?? '').trim();
  const m = s.match(/^\s*(?:SRID=\d+;\s*)?(?:MULTI)?POLYGON\s*(?:Z|M|ZM)?\s*\(\s*\(([^()]*)\)/i);
  if (!m) return null;
  const pts = [];
  for (const pair of m[1].split(',')) {
    const nums = pair.trim().split(/\s+/).map(Number);
    if (!Number.isFinite(nums[0]) || !Number.isFinite(nums[1])) return null;
    pts.push([nums[1], nums[0]]); // WKT = "lng lat" → Leaflet = [lat, lng]
  }
  return pts.length >= 3 ? pts : null;
}

/** GeoJSON (Polygon / MultiPolygon / Feature) → ring [[lat,lng]…] */
export function parseGeojsonRing(raw) {
  let gj;
  try { gj = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  const geo = gj?.type === 'Feature'
    ? gj.geometry
    : (gj?.type === 'FeatureCollection' ? gj.features?.[0]?.geometry : gj);
  if (!geo) return null;
  const ring = geo.type === 'Polygon'
    ? geo.coordinates?.[0]
    : (geo.type === 'MultiPolygon' ? geo.coordinates?.[0]?.[0] : null);
  if (!Array.isArray(ring) || ring.length < 3) return null;
  const pts = ring
    .map((p) => [Number(p?.[1]), Number(p?.[0])])
    .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
  return pts.length >= 3 ? pts : null;
}

/**
 * CSV စာသား → { rows, header, queue, parcels, errors }
 *  · queue   — { lot, ward } (polygon မပါ · ဆွဲသည့်အတိုင်း အစဉ်လိုက် ဖြည့်ရန်)
 *  · parcels — { lot, ward, ring } (ring = [lat,lng] · ချက်ချင်း မြေပုံပေါ် ထည့်နိုင်)
 */
export function parseParcelCsv(text, { maxParcels = 5000 } = {}) {
  const out = { rows: 0, header: [], queue: [], parcels: [], errors: [] };
  const lines = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  if (!lines.length) {
    out.errors.push('CSV ဖိုင် ဗလာ ဖြစ်နေသည်');
    return out;
  }

  const header = splitCsvLine(lines[0]).map(norm);
  const col = {};
  for (const [key, names] of Object.entries(ALIASES)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i >= 0) col[key] = i;
  }
  if (col.lot == null && col.wkt == null && col.geojson == null) {
    out.errors.push('ကော်လံ ခေါင်းစီး မ တွေ့ပါ — အနည်းဆုံး "lot" (သို့) "wkt" ကော်လံ လိုသည်');
    return out;
  }
  out.header = header;

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    if (!cells.some((c) => c !== '')) continue;
    out.rows += 1;
    const lot = col.lot != null ? String(cells[col.lot] ?? '').trim().slice(0, 40) : '';
    const ward = col.ward != null ? String(cells[col.ward] ?? '').trim().slice(0, 40) : '';
    const wkt = col.wkt != null ? cells[col.wkt] ?? '' : '';
    const js = col.geojson != null ? cells[col.geojson] ?? '' : '';

    if (!wkt && !js) {
      if (lot) out.queue.push({ lot, ward });
      else out.errors.push(`လိုင်း ${i + 1} — ကွက်နံပါတ် မပါ`);
      continue;
    }
    const ring = wkt ? parseWktRing(wkt) : parseGeojsonRing(js);
    if (!ring) {
      out.errors.push(`လိုင်း ${i + 1} — polygon ဖတ်၍ မရပါ`);
      continue;
    }
    if (out.parcels.length >= maxParcels) {
      out.errors.push(`အကွက် အများဆုံး ${maxParcels} ခု — ကျန်လိုင်းများ ချန်ခဲ့သည်`);
      break;
    }
    out.parcels.push({ lot, ward, ring });
  }
  return out;
}
