#!/usr/bin/env node
// ဖြစ် — Myanmar နယ်နိမိတ်မျဉ်းများကို OpenStreetMap Overpass မှ ရယူ၍
// တစ်ကြိမ်တည်း simplify လုပ်ပြီး server/data/boundaries/level{N}.json အဖြစ်
// static bundle ရေးသည်။ ဒီ bundle ကို server route (/api/boundaries/:level) က
// bbox-filter ဖြင့် အမြန်ကျွေးသည် — client က နှေးသော Overpass API ကို
// ထပ်မခေါ်ရတော့ပါ။
//
// Usage:
//   node scripts/export-boundaries.mjs <level>                 # Overpass မှ တိုက်ရိုက် (level 4/6)
//   node scripts/export-boundaries.mjs <level> --from-json <f> # ယခင် Overpass response ဖိုင်မှ (rate-limit ရှောင်ရန်)
//   node scripts/export-boundaries.mjs 7 --tiles <deg>         # level 7 — bbox ကို tile ခွဲ၍ ဆွဲယူ (လေးလံသော မြို့နယ် ဒေတာ)
//                                                             # ကြီးမားသော တစ်ခါတည်း query ကို Overpass က ဖြတ်ချတတ်လို့
//                                                             # — tile တစ်ခုချင်းစီ အလိုက် fetch + relation id ဖြင့် ပေါင်းသည်
//
// level: 4 (တိုင်း/ပြည်နယ်) · 6 (ခရိုင်) · 7 (မြို့နယ်)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, '../data/boundaries');
// Overpass mirror အများ — main ပြတ်လျှင် နောက်တစ်ခုသို့ အလိုအလျောက် ပြောင်းသည်
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
  'https://overpass.openstreetmap.ru/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.nchc.org.tw/api/interpreter',
];
// Overpass ၏ Apache က node default User-Agent ကို 406 ဖြင့် ပယ်တတ်သည် — ကိုယ်ပိုင် UA ထည့်ရန်
const UA = 'UMTK-RealEstate/1.0 (boundary export; contact: admin@umtk.local)';
// Myanmar + အနီးတစ်ဝိုက် bounding box (south, west, north, east)
const MM_BBOX = '9,92,29,102';
const [BB_S, BB_W, BB_N, BB_E] = MM_BBOX.split(',').map(Number);

// Simplify — ပွိုင့်တွေကို ~400m (0.004°) အတွင်း ချုံး + 3 ဒသမ ဝိုင်း
// level 7 (မြို့နယ်) — နယ်နိမိတ် သေးငယ်လို့ ပိုမိုတိကျရန် 0.002° (~220m)
const MIN_STEP = { 4: 0.004, 6: 0.004, 7: 0.002 };
function simplifyLine(pts, level) {
  const step = MIN_STEP[level] ?? 0.004;
  const out = [];
  let prev = null;
  for (const [la, lo] of pts) {
    const lat = Math.round(la * 1000) / 1000;
    const lon = Math.round(lo * 1000) / 1000;
    if (prev && Math.hypot(lat - prev[0], lon - prev[1]) < step) continue;
    out.push([lat, lon]);
    prev = [lat, lon];
  }
  return out;
}

function overpassQuery(adminLevel, bbox = MM_BBOX) {
  return `[out:json][timeout:120];relation["boundary"="administrative"]["admin_level"="${adminLevel}"](${bbox});out geom;`;
}

// Overpass က transient error (406/429/504 — rate limit / busy) သို့မဟုတ် network ပြတ်တတ်သည် —
// mirror တစ်ခုစီကို retry + backoff ဖြင့် ခံနိုင်ရည်ရှိအောင် လုပ်သည်
async function fetchFromOverpass(adminLevel, bbox = MM_BBOX) {
  let lastErr = null;
  for (const url of OVERPASS_URLS) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
          body: `data=${encodeURIComponent(overpassQuery(adminLevel, bbox))}`,
        });
        if (res.ok) return res.json();
        lastErr = new Error(`Overpass ${res.status} (${url})`);
        console.log(`  ⏳ ${url} → ${res.status} — retry ${attempt}/3 in ${attempt * 4}s`);
      } catch (e) {
        lastErr = e;
        console.log(`  ⏳ ${url} → network error (${e.message || e}) — retry ${attempt}/3`);
      }
      await new Promise((r) => setTimeout(r, attempt * 4000));
    }
  }
  throw lastErr || new Error('Overpass unreachable');
}

// bbox (south,west,north,east) ကို tileDeg × tileDeg အကွက်များ ခွဲသည် —
// level 7 ကဲ့သို့ လေးလံသော ဒေတာကို တစ်ခွက်ချင်းစီ ဆွဲ၍ relation id ဖြင့် ပေါင်းရန်
function *tilesFor(bbox, tileDeg) {
  const [s, w, n, e] = bbox.split(',').map(Number);
  for (let lat = s; lat < n; lat += tileDeg) {
    const latN = Math.min(n, lat + tileDeg);
    for (let lng = w; lng < e; lng += tileDeg) {
      const lngE = Math.min(e, lng + tileDeg);
      yield { key: `${lat.toFixed(1)}_${lng.toFixed(1)}`, bbox: `${lat},${lng},${latN},${lngE}` };
    }
  }
}

// tile တစ်ခုချင်းစီ fetch — rate-limit မဖြစ်ရန် ကြားတွင် ခဏစောင့်သည် ·
// relation id တူသော ဒုတိယပွား (tile နယ်စပ်တွင် ထပ်နေသော) ကို ရှင်းသည်။
// ရလဒ်ကို TILE_CACHE_DIR အောက်တွင် သိမ်း၍ ပြတ်တောက်လျှင် ရှိပြီးသား tile များ ပြန်မဆွဲဘဲ ဆက်လုပ်နိုင်
const TILE_CACHE_DIR = path.join(OUT_DIR, '.tile-cache');

async function fetchFromOverpassTiled(adminLevel, tileDeg) {
  fs.mkdirSync(TILE_CACHE_DIR, { recursive: true });
  const byId = new Map();
  const cacheFiles = [];
  let done = 0;
  let skipped = 0;
  for (const tile of tilesFor(MM_BBOX, tileDeg)) {
    const cacheFile = path.join(TILE_CACHE_DIR, `level${adminLevel}-${tile.key}.json`);
    let json;
    if (fs.existsSync(cacheFile)) {
      json = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      skipped += 1;
    } else {
      json = await fetchFromOverpass(adminLevel, tile.bbox);
      fs.writeFileSync(cacheFile, JSON.stringify(json));
      cacheFiles.push(cacheFile);
      await new Promise((r) => setTimeout(r, 1100)); // politeness — Overpass rate limit
    }
    for (const el of json.elements || []) {
      if (el.type === 'relation' && el.members && !byId.has(el.id)) byId.set(el.id, el);
    }
    done += 1;
    console.log(`  tile ${done}/${tile.bbox} — ${(json.elements || []).length} rels, unique ${byId.size} (${skipped} cached)`);
  }
  console.log(`  done — ${byId.size} unique relations (${cacheFiles.length} newly fetched, ${skipped} cached)`);
  return { elements: [...byId.values()] };
}

// Myanmar script (U+1000–U+109F) — မြန်မာနယ်နိမိတ်များသာ ထည့်ရန်။
// bbox (9,92,29,102) သည် ထိုင်း/အိန္ဒိယ/တရုတ်/ဘင်္ဂလားဒေ့ရှ် အစွန်းများပါ ဖုံးမိသည် —
// ၎င်းတို့၏ admin relations တွင် name:my မပါ၍ ဤ filter က မြန်မာတစ်နိုင်ငံတည်း ဖြစ်စေသည်။
const MYANMAR_SCRIPT = /[\u1000-\u109F]/;

function buildBundle(overpassJson, adminLevel) {
  const out = [];
  let totalPoints = 0;
  for (const el of overpassJson.elements || []) {
    if (el.type !== 'relation' || !el.members) continue;
    const name = (el.tags && (el.tags['name:my'] || el.tags.name)) || '';
    if (!MYANMAR_SCRIPT.test(name)) continue; // မြန်မာမဟုတ်သော နယ်နိမိတ် မထည့်
    const lines = [];
    for (const m of el.members) {
      if (m.geometry && m.geometry.length >= 2) {
        const s = simplifyLine(m.geometry.map((g) => [g.lat, g.lon]), adminLevel);
        if (s.length >= 2) lines.push(s);
      }
    }
    if (lines.length) {
      totalPoints += lines.reduce((a, l) => a + l.length, 0);
      out.push({ name, geo: lines });
    }
  }
  return { out, totalPoints };
}

// နိုင်ငံ နယ်စပ် (level 2) — Overpass ၏ admin_level=2 + out geom query သည် ကြီးလွန်း၍
// 500/timeout ဖြစ်တတ်သည်။ Nominatim (polygon_geojson=1 — site CSP တွင် ခွင့်ပြုပြီး)
// မှ Myanmar country outline ကို တိုက်ရိုက်ယူ၍ bundle format သို့ ပြောင်းသည်။
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

async function fetchCountryOutline() {
  const res = await fetch(
    `${NOMINATIM_URL}?q=Myanmar&format=jsonv2&polygon_geojson=1&limit=1`,
    { headers: { 'User-Agent': UA } },
  );
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const results = await res.json();
  const geo = results[0] && results[0].geojson;
  if (!geo) throw new Error('Nominatim: no Myanmar geojson');
  const members = [];
  for (const poly of geo.coordinates || []) {
    members.push({ geometry: poly[0].map(([lng, lat]) => [lat, lng]) });
  }
  return { elements: [{ type: 'relation', tags: { 'name:my': 'မြန်မာနိုင်ငံ' }, members }] };
}

async function main() {
  const level = process.argv[2];
  const fromJsonIdx = process.argv.indexOf('--from-json');
  const tilesIdx = process.argv.indexOf('--tiles');
  if (!['2', '4', '6', '7'].includes(level)) {
    console.error('Usage: node scripts/export-boundaries.mjs <2|4|6|7> [--from-json <file>] | [--tiles <deg>]');
    process.exit(1);
  }
  let raw;
  if (fromJsonIdx !== -1) {
    const file = process.argv[fromJsonIdx + 1];
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    console.log(`Reading Overpass response from ${file}`);
  } else if (level === '2') {
    console.log('Fetching Myanmar country outline from Nominatim (polygon_geojson=1) …');
    raw = await fetchCountryOutline();
  } else if (tilesIdx !== -1) {
    const tileDeg = Math.max(0.5, parseFloat(process.argv[tilesIdx + 1]) || 2);
    console.log(`Fetching admin_level=${level} from Overpass — tiled (${tileDeg}°) …`);
    raw = await fetchFromOverpassTiled(level, tileDeg);
  } else {
    console.log(`Fetching admin_level=${level} from Overpass (${MM_BBOX}) …`);
    raw = await fetchFromOverpass(level);
  }
  const { out, totalPoints } = buildBundle(raw, level);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const target = path.join(OUT_DIR, `level${level}.json`);
  const json = JSON.stringify(out);
  fs.writeFileSync(target, json);
  const mb = (json.length / 1048576).toFixed(2);
  console.log(`✅ level${level}: ${out.length} relations · ${totalPoints} points · ${mb} MB → ${path.relative(path.join(__dirname, '..'), target)}`);
}

main().catch((e) => {
  console.error('❌ Export failed:', e.message);
  process.exit(1);
});
