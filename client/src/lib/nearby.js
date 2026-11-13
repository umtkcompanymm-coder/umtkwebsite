// ============================================================
//  📍 မှတ်တိုင် အနီးရှိ အိမ်ခြံမြေ — အကွာအဝေး တွက်ချက်ခြင်း (pure · မြေပုံ/DB မလို)
// ------------------------------------------------------------
//  အသုံးပြုသူ ထိုးထားသည့် မှတ်တိုင် (latitude/longitude) နှင့် အိမ်ခြံမြေ တစ်ခုချင်းစီ၏
//  အကွာအဝေးကို Haversine ဖြင့် တွက်၍ အနီးဆုံး အစဉ်အတိုင်း ပြန်ပေးသည်။
// ============================================================

export const NEARBY_RADIUS_KM = 3; // ပုံသေ ရှာသည့် အကွာအဝေး
export const NEARBY_LIMIT = 8; // စာရင်း တွင် ပြမည့် အများဆုံး အရေအတွက်

/** ကိုဩဒိနိတ် နှစ်ခုကြား အကွာအဝေး (ကီလိုမီတာ) — Haversine */
export function distanceKm(lat1, lng1, lat2, lng2) {
  const a = Number(lat1);
  const b = Number(lng1);
  const c = Number(lat2);
  const d = Number(lng2);
  if (![a, b, c, d].every((v) => Number.isFinite(v))) return null;
  const R = 6371; // ကမ္ဘာ အချင်းဝက် (km)
  const rad = Math.PI / 180;
  const dLat = (c - a) * rad;
  const dLng = (d - b) * rad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** အိမ်ခြံမြေ တစ်ခု၏ ကိုဩဒိနိတ် — မမှန်/မရှိလျှင် null */
export function coordsOf(p) {
  // ⚠ `null` ကို Number() ဖြင့် ပြောင်းလျှင် 0 ဖြစ်သွားသဖြင့် တကယ့် ကိုဩဒိနိတ် နှင့် မ ခွဲခြားနိုင်
  const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
  const lat = num(p?.latitude);
  const lng = num(p?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (!lat && !lng) return null; // (0,0) — ဒေတာ မ ပြည့်သူ
  return { lat, lng };
}

/**
 * မှတ်တိုင် တစ်ခု အနီးရှိ အိမ်ခြံမြေများ — အနီးဆုံး အစဉ်အတိုင်း။
 * @param {{lat:number, lng:number}} pin
 * @param {Array<object>} items အိမ်ခြံမြေ စာရင်း (latitude/longitude ပါသူများ)
 * @returns {{ items: Array<{ p:object, km:number }>, total:number, radiusKm:number }}
 */
export function nearbyOf(pin, items, { radiusKm = NEARBY_RADIUS_KM, limit = NEARBY_LIMIT } = {}) {
  const lat = Number(pin?.lat);
  const lng = Number(pin?.lng);
  const out = [];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { items: [], total: 0, radiusKm };
  for (const p of items || []) {
    const c = coordsOf(p);
    if (!c) continue;
    const km = distanceKm(lat, lng, c.lat, c.lng);
    if (km == null || km > radiusKm) continue;
    out.push({ p, km });
  }
  out.sort((a, b) => a.km - b.km);
  return { items: out.slice(0, limit), total: out.length, radiusKm };
}

/** အကွာအဝေး ဖတ်ရလွယ်စွာ — 1 km အောက် မီတာ */
export function formatKm(km) {
  if (km == null || !Number.isFinite(km)) return '';
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}
