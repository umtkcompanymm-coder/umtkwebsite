// ============================================================
//  🧷 အသုံးပြုသူ ကိုယ်တိုင် မြေပုံပေါ် မှတ်တိုင် (pin) ထိုးခြင်း — ဒေတာ အပိုင်း
// ------------------------------------------------------------
//  ဤ module သည် **pure** ဖြစ်သည် (leaflet/React မ ပါ) — သိမ်းဆည်းမှုကို localStorage
//  ဖြင့် ပြုလုပ်သည်။ မှတ်တိုင်များသည် ဤစက်တွင်သာ ရှိသည် (အကောင့်/ဆာဗာ မ လို)။
//  ကို အတည်ပြုချက် အလုံးစုံကို ဤနေရာတွင် ထားသဖြင့် စမ်းသပ်ရ လွယ်သည်
//  (`mapPins.test.js`) — component က Leaflet နှင့် ချိတ်ရုံသာ။
// ============================================================

/** localStorage key */
export const PINS_KEY = 'umtk:map-pins';
/** တစ်စက်တွင် သိမ်းနိုင်သည့် အများဆုံး မှတ်တိုင် */
export const MAX_PINS = 50;
/** မှတ်တိုင် နာမည် အရှည် ကန့်သတ် */
export const MAX_LABEL = 60;

const DEFAULT_LABEL = 'မှတ်တိုင်';

const store = (s) => s || (typeof localStorage !== 'undefined' ? localStorage : null);

/** မမှန်သော (lat/lng မ ရှိ · အပိုင်းအခြား ကျော် · id မ ရှိ) entry ကို ဖယ်ရန် */
export function sanitizePin(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  if (!id) return null;
  const label = String(raw.label ?? '').trim().slice(0, MAX_LABEL) || DEFAULT_LABEL;
  const at = Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0;
  return { id, lat, lng, label, at };
}

/** သိမ်းထားသော မှတ်တိုင်များ (မမှန်သော entry/JSON ကို တိတ်တဆိတ် ကျော်) */
export function loadPins(s) {
  const st = store(s);
  if (!st) return [];
  try {
    const raw = JSON.parse(st.getItem(PINS_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.map(sanitizePin).filter(Boolean).slice(-MAX_PINS);
  } catch {
    return [];
  }
}

/** သိမ်းသည် — quota/private mode ဖြစ်လျှင် မ ကျစေရ (UI က state ဖြင့် ဆက်အလုပ်လုပ်) */
export function savePins(pins, s) {
  const st = store(s);
  if (!st) return false;
  try {
    const clean = (Array.isArray(pins) ? pins : []).map(sanitizePin).filter(Boolean).slice(-MAX_PINS);
    st.setItem(PINS_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

/** မှတ်တိုင် အသစ် ထည့် — မမှန်လျှင် မူလ array ကိုသာ ပြန် (reference တူ ⇒ ခေါ်သူ သိနိုင်) */
export function addPin(pins, lat, lng, label, now = Date.now()) {
  const list = Array.isArray(pins) ? pins : [];
  const pin = sanitizePin({
    id: `p${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    lat, lng, label, at: now,
  });
  if (!pin) return list;
  return [...list, pin].slice(-MAX_PINS);
}

/** နာမည် ပြင် (ဗလာ ဖြစ်လျှင် မူလ နာမည် ပြန်) */
export function updatePinLabel(pins, id, label) {
  const list = Array.isArray(pins) ? pins : [];
  const next = String(label ?? '').trim().slice(0, MAX_LABEL);
  return list.map((p) => (p.id === id ? { ...p, label: next || DEFAULT_LABEL } : p));
}

/** မှတ်တိုင် တစ်ခု ဖျက် */
export function removePin(pins, id) {
  return (Array.isArray(pins) ? pins : []).filter((p) => p.id !== id);
}

/** နောက် နာမည် — `မှတ်တိုင် 1`, `မှတ်တိုင် 2`, … (ထပ်နေလျှင် ကျော်) */
export function nextPinLabel(pins, prefix = DEFAULT_LABEL) {
  const list = Array.isArray(pins) ? pins : [];
  const used = new Set(list.map((p) => p.label));
  let n = list.length + 1;
  while (used.has(`${prefix} ${n}`)) n += 1;
  return `${prefix} ${n}`;
}

/** ကိုဩဒိနိတ် ဖတ်ရလွယ်စွာ (၅ ဒသမ) */
export function formatCoords(lat, lng) {
  return `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
}
