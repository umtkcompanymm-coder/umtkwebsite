// Spherical polygon area calculation (same method as Turf.js / Google Maps)
// Returns area in square meters. Works for GeoJSON rings or [lat,lng] arrays.
//
// ⚠️ 2026-09-23 — အရင် ကုဒ်သည် x/y ကို လွဲ၍ (x = latitude · y = longitude) တွက်ခဲ့သဖြင့်
// ဧရိယာသည် **~၉ ဆ သေး** ထွက်ခဲ့သည် (QGIS အကွက် ၁၁၈.၆ m² → ၁၃.၅ m² အဖြစ် မှတ်)။
// ထို တန်ဖိုးကို `properties.polygon_area_acres/sqft/sqm` ထဲ သိမ်းသဖြင့် စာရင်း/
// MarketWatch/PDF တို့တွင် ဧရိယာ မှားပြခဲ့သည် (မြေပုံ popup က client turf ဖြစ်၍ မှန်ခဲ့သည် —
// နှစ်ဘက် ကွာနေခြင်းကို ဖမ်းမိသည်မှာ `test/area.test.js` ဖြစ်သည်)။
//
// Turf.js နှင့် တူညီရမည် — x = **longitude** (rad) · y = **latitude** (rad)
// (GeoJSON ၏ [lng, lat] အစီအစဉ်အတိုင်း)။

const EARTH_RADIUS_M = 6378137; // WGS84 equatorial radius
const rad = (deg) => (deg * Math.PI) / 180;

/** @param {Array<[number,number]>} coords ring — [lng, lat] အစီအစဉ် */
function ringAreaM2(coords) {
  let area = 0;
  const n = coords.length;
  if (n < 3) return 0;
  for (let i = 0; i < n; i++) {
    const p1 = coords[i];
    const p2 = coords[(i + 1) % n];
    const x1 = rad(p1[0]); // lng
    const y1 = rad(p1[1]); // lat
    const x2 = rad(p2[0]);
    const y2 = rad(p2[1]);
    area += (x2 - x1) * (2 + Math.sin(y1) + Math.sin(y2));
  }
  return (area * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2;
}

// Accepts GeoJSON geometry or a raw array of [lat,lng] pairs
export function polygonAreaM2(input) {
  let rings = [];
  if (!input) return 0;
  if (input.type === 'Polygon') {
    rings = input.coordinates; // rings of [lng,lat]
  } else if (input.type === 'MultiPolygon') {
    for (const poly of input.coordinates) rings = rings.concat(poly);
  } else if (Array.isArray(input)) {
    // assume array of [lat, lng] (Leaflet gives [lat,lng])
    const ring = input.map((p) => [p[1], p[0]]);
    rings = [ring];
  } else if (input.type === 'Feature' && input.geometry) {
    return polygonAreaM2(input.geometry);
  }
  let total = 0;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    total += ringAreaM2(ring);
  }
  return Math.abs(total);
}

export function areaConversions(sqm) {
  return {
    sqm,
    sqft: sqm * 10.763910417,
    acres: sqm / 4046.8564224,
    perches: sqm / 25.29285264,
    sq_yds: sqm * 1.1959900463,
  };
}

// Display formatting per unit
export function formatArea(value, unit = 'acres', digits) {
  if (value === null || value === undefined || isNaN(value)) return '—';
  const d = digits !== undefined ? digits : unit === 'acres' || unit === 'perches' ? 3 : 0;
  return Number(value).toLocaleString(undefined, {
    maximumFractionDigits: d,
  });
}

export function computePolygonAreas(geoJson) {
  const sqm = polygonAreaM2(geoJson);
  return areaConversions(sqm);
}
