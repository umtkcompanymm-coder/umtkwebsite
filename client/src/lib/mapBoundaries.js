// မြို့နယ်/ခရိုင်/တိုင်း နယ်နိမိတ်မျဉ်းများ — OpenStreetMap Overpass API မှ ရယူသည်
// (အခမဲ့၊ API key မလို · boundary ကို relation["boundary"="administrative"] အဖြစ် OSM တွင် သိမ်းသည်)
// zoom ပေါ်မူတည်၍ အသေးစိတ်အဆင့် ရွေးသည် (မြေပုံ minZoom = 6 — မြန်မာတစ်နိုင်ငံလုံး + အနည်းငယ်):
//   zoom 7    → admin_level=2  (နိုင်ငံ နယ်စပ်)
//   zoom 8    → admin_level=4  (တိုင်း/ပြည်နယ်)
//   zoom 9    → admin_level=6  (ခရိုင်)
//   zoom ≥ 10 → admin_level=7  (မြို့နယ်)
// ရလဒ်ကို polyline segments အဖြစ် ပြန်ပေးသည် (boundary lines — fill မလို)

export function adminLevelForZoom(zoom) {
  if (zoom <= 7) return 2;
  if (zoom <= 8) return 4;
  if (zoom <= 9) return 6;
  return 7;
}

export const ADMIN_LABELS = {
  2: 'နိုင်ငံ',
  4: 'တိုင်း/ပြည်နယ်',
  6: 'ခရိုင်',
  7: 'မြို့နယ်',
};

// Overpass API — client မှ တိုက်ရိုက် ခေါ်သည် (external service · CORS ရှိသည်)
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

// ယခင် fetch ကို ပယ်ရန် (bbox ပြောင်းတိုင်း နောက်ဆုံးတစ်ခုသာ)
let abortCtrl = null;

// bbox — Leaflet L.LatLngBounds (swLat, swLng, neLat, neLng)
// return: [{ name, lines: [[[lat,lng],...], ...] }]
//
// မြင်ကွင်းကို level အလိုက် သတ်မှတ်ထားသော grid cell အထိ OUTWARD ဆန့် (floor SW / ceil NE)
// → fetch bbox က မြင်ကွင်းကို အမြဲ ဖုံးလွှမ်း၍ နမိုချက် ≤ half-cell pan က cache ပြန်သုံးနိုင်
// (Overpass ကို အခါခါ မခေါ်ရ — loading နည်း) · low zoom မှာ bbox ကြီးမရွယ် အောင် grid ကို level နဲ့ ချိန်
const LEVEL_GRID = { 2: 3.0, 4: 1.0, 6: 0.5, 7: 0.05 };

export function quantizeBounds(bounds, adminLevel) {
  const g = LEVEL_GRID[adminLevel] || 1.0;
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  return {
    south: Math.floor(sw.lat / g) * g,
    west: Math.floor(sw.lng / g) * g,
    north: Math.ceil(ne.lat / g) * g,
    east: Math.ceil(ne.lng / g) * g,
  };
}

// ရယူမှု အစီအစဉ် — (1) ကိုယ့် server ၏ static bundle (/api/boundaries) မှ ဦးစားပေး
// (ချက်ချင်း၊ Overpass မလို) · (2) bundle မရှိ/မအောင်ပါက ယခင် Overpass API (fallback)
async function fetchOverpass(q, adminLevel, signal) {
  // Overpass bbox — (south, west, north, east)
  const bbox = [q.south.toFixed(3), q.west.toFixed(3), q.north.toFixed(3), q.east.toFixed(3)].join(',');
  // out geom — relation အတွက် tags + member way geometry နှစ်ခုလုံး ပါလာသည်
  // (out tags geom က member geometry မပါ — KeyError ဖြစ်တတ်သည်)
  const query = `[out:json][timeout:25];relation["boundary"="administrative"]["admin_level"="${adminLevel}"](${bbox});out geom;`;
  const res = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
    signal,
  });
  if (!res.ok) throw new Error(`Overpass ${res.status}`);
  const data = await res.json();

  // မြန်မာစာ (name:my) ပါမှသာ ထည့်သည် — bbox သည် ထိုင်းစသည့် အိမ်နီးချင်း နယ်စပ်များပါ ဖုံးမိ၍
  // ၎င်းတို့၏ admin relations တွင် name:my မပါ (server bundle နှင့် တူညီသော စည်းမျဉ်း)
  const MYANMAR_SCRIPT = /[\u1000-\u109F]/;
  const out = [];
  for (const el of data.elements || []) {
    if (el.type !== 'relation' || !el.members) continue;
    const name = (el.tags && (el.tags['name:my'] || el.tags.name)) || '';
    if (!MYANMAR_SCRIPT.test(name)) continue;
    const lines = [];
    for (const m of el.members) {
      // out tags geom — member way အသီးသီး၏ geometry array ပါလာသည်
      if (m.geometry && m.geometry.length >= 2) {
        lines.push(m.geometry.map((g) => [g.lat, g.lon]));
      }
    }
    if (lines.length) {
      out.push({
        name,
        adminLevel,
        lines,
      });
    }
  }
  return out;
}

export async function fetchBoundaryLines(bounds, adminLevel) {
  const q = quantizeBounds(bounds, adminLevel);

  if (abortCtrl) abortCtrl.abort();
  abortCtrl = new AbortController();

  const bbox = [q.south.toFixed(3), q.west.toFixed(3), q.north.toFixed(3), q.east.toFixed(3)].join(',');

  // 1) ကိုယ့် server ရဲ့ static bundle — ချက်ချင်း · same-origin (CSP connect-src 'self')
  try {
    const res = await fetch(`/api/boundaries/${adminLevel}?bbox=${encodeURIComponent(bbox)}`, {
      signal: abortCtrl.signal,
    });
    if (res.ok) {
      const json = await res.json();
      const items = (json.items || []).map((it) => ({
        name: it.name || '',
        adminLevel,
        lines: it.geo || [],
      }));
      return items;
    }
    // 404 (bundle မရှိ) — အောက်က Overpass fallback သို့ ဆက်
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    // network error — Overpass fallback
  }

  // 2) fallback — Overpass (လိုအပ်မှသာ)
  return fetchOverpass(q, adminLevel, abortCtrl.signal);
}

// bbox ကို ပတ်၍ မရွှေ့လွှားရန် သိမ်းရန် — cache key
// quantize ထားသော grid cell ကို သုံးလို့ fetch bbox နှင့် အတိအကျ တူညီ (cache hit မှန်ရန်)
export function boundsKey(bounds, adminLevel) {
  const q = quantizeBounds(bounds, adminLevel);
  const r = (v) => v.toFixed(3);
  return `${adminLevel}|${r(q.south)},${r(q.west)},${r(q.north)},${r(q.east)}`;
}
