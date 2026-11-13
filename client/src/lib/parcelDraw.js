// ============================================================
//  ✍️ parcelDraw.js — ကွက်တစ်ကွက်ချင်း ဆွဲထားသော အကွက်များ (manual parcels)
//  pure helpers — ParcelDrawEditor.jsx (Leaflet) နှင့် test များ သုံးသည်။
//  Server (POST /api/plots/manual) က နောက်ထပ် စစ်ဆေးသည် — ဤမှာ အမြန် စစ်ခြင်း။
// ============================================================

/** parcel id — တစ်ခုချင်း ခေါ်ဆိုရလွယ်ရန် (server မပို့ — client သီးသန့်) */
export const nextParcelId = (ids = []) => (ids.reduce((m, x) => Math.max(m, Number(x) || 0), 0) + 1);

/** GeoJSON Polygon (client) — parcel ring ([lng,lat] …) */
export const parcelPolygon = (latlngs) => ({
  type: 'Polygon',
  coordinates: [latlngs.map(([lat, lng]) => [lng, lat])],
});

/** အကွက် အရေအတွက် ကန့်သတ် — client မှာလည်း ကာ (server က MAX_MANUAL_PARCELS) */
export const MAX_PARCELS = 5000;

/** ring ၏ အလယ် — နံပါတ် label ချရန် (pseudocenter: bbox အလယ်) */
export function ringCenter(ring = []) {
  let sLat = 0, sLng = 0, n = 0;
  for (const [lng, lat] of ring) { sLat += lat; sLng += lng; n++; }
  return n ? [sLat / n, sLng / n] : null;
}

/**
 * parcels state → POST /api/plots/manual body ၏ `parcels`
 * ({ id, lot, layer, ring }) → ({ lot, polygon, ward })
 */
export function toApiParcels(parcels = [], defaultWard = '') {
  return parcels
    .filter((p) => p && p.ring && p.ring.length >= 3)
    .map((p) => ({
      lot: String(p.lot || '').trim(),
      ward: String(p.ward || defaultWard).trim(),
      polygon: { type: 'Polygon', coordinates: [p.ring.map(([lat, lng]) => [lng, lat])] },
    }));
}

/**
 * server set (geojson string) → parcels state (ပြင်ရန် ပြန်ဖွင့်ချိန်သုံးရန်)
 * PlotsLayer နှင့် **မရောစေရ** — ဤမှာ ParcelDrawEditor ၏ state ပုံစံသာ။
 */
export function fromLayerSet(set) {
  let gj = null;
  try { gj = typeof set.geojson === 'string' ? JSON.parse(set.geojson) : set.geojson; } catch { return []; }
  const feats = gj?.features || [];
  const out = [];
  for (const f of feats) {
    const ring = f.geometry?.type === 'Polygon' ? f.geometry.coordinates?.[0] : null;
    if (!ring || ring.length < 4) continue;
    out.push({
      id: out.length + 1,
      lot: String(f.properties?.Plot_No ?? '').trim(),
      ward: String(f.properties?.Ward ?? '').trim(),
      ring: ring.slice(0, -1).map(([lng, lat]) => [lat, lng]), // [lat,lng] (Leaflet)
    });
  }
  return out;
}

/** နံပါတ် အလိုအလျောက် — ရှိပြီးသား နံပါတ်များကို ကျော်၍ လွတ်သည့် ဂဏန်း */
export function nextAutoLot(parcels = []) {
  const used = new Set(parcels.map((p) => String(p.lot || '').trim()).filter(Boolean));
  let n = 1;
  while (used.has(String(n))) n++;
  return String(n);
}
/**
 * 🚀 အမြန် ဆွဲခြင်း — နောက်ဆုံး ဂဏန်း နံပါတ်၏ **နောက်တစ်လုံး** (773 → 774)
 * ဂဏန်း နံပါတ် မရှိလျှင် `fallback` → မရှိလျှင် nextAutoLot (၁ မှ စ)
 */
export function nextAutoLotFrom(parcels = [], fallback = null) {
  let max = 0;
  for (const p of parcels) {
    const s = String(p?.lot ?? '').trim();
    if (/^\d+$/.test(s)) max = Math.max(max, Number(s));
  }
  if (max > 0) return String(max + 1);
  const fb = String(fallback ?? '').trim();
  if (fb) return fb;
  return nextAutoLot(parcels);
}

/**
 * 🔢 ရွေးထားသော အကွက်များကို အစဉ်လိုက် နံပါတ် ပြန်ပေး
 * @param {Array} parcels @param {number|string} start @param {Array<number>|null} ids (null = အားလုံး)
 */
export function renumberParcels(parcels = [], start = 1, ids = null) {
  const sel = ids && ids.length ? new Set(ids.map(Number)) : null;
  let n = Math.max(0, Math.floor(Number(start) || 1) - 1);
  return parcels.map((p) => {
    if (sel && !sel.has(Number(p.id))) return p;
    n += 1;
    return { ...p, lot: String(n) };
  });
}

/**
 * 📌 Snapping — pixel အကွာအဝေး အတွင်း အနီးဆုံး အမှတ် (pure — projection ကို ပြင်ပမှ ပေးသည်)
 * @param {{x:number,y:number}} pt @param {Array<{latLng:any,p:{x:number,y:number}}>} candidates
 * @param {number} tolPx @returns {any|null}
 */
export function nearestWithin(pt, candidates = [], tolPx = 12) {
  let best = null;
  let bestD = tolPx;
  for (const c of candidates) {
    const d = Math.hypot(pt.x - c.p.x, pt.y - c.p.y);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best ? best.latLng : null;
}
