// ============================================================
//  🗺 QGIS (qgis2web) အကွက် polygons → App မှတ်တမ်း  `npm run qgis:plots`
// ------------------------------------------------------------
//  ဘာလုပ်ပေးသလဲ — QGIS တွင် ဆွဲထားသည့် အကွက် (plot) များကို GeoJSON အဖြစ် ဖတ်ပြီး
//  အိမ်ခြံမြေ စာရင်း (properties.polygon) ထဲ သွင်းပေးသည် — ဖောင်တွင် လက်ဖြင့်
//  ပြန်ဆွဲရန် မလို။ ဧရိယာများ (ဧက · စတုရန်းပေ · စတုရန်းမီတာ) ကိုပါ တွက်သိမ်းသည်
//  (`applyPolygonAreas` နှင့် တူညီ — src/lib/area.js)။
//
//  အသုံးပြုပုံ (Usage) — cd server
//    npm run qgis:plots                                  # inspect (default) — export ထဲ ဘာပါလဲ
//    npm run qgis:plots -- match                          # စာရင်း ↔ အကွက် ဘယ်လို တွဲမလဲ (ဘာမှ မ ရေး)
//    npm run qgis:plots -- match --max-meters=150          # အနီးဆုံး တွဲမှု အကွာအဝေး ကန့်
//    npm run qgis:plots -- apply                          # dry-run — ဘာကိုမှ မ ရေး (default)
//    npm run qgis:plots -- apply --apply                  # တကယ် ရေး (backup ဖိုင် အရင် သိမ်း)
//    npm run qgis:plots -- apply --apply --overwrite       # ရှိပြီးသား polygon ကိုပါ အစားထိုး
//    npm run qgis:plots -- apply --apply --only=UMTK-0186  # စာရင်း ရွေးပြီး သာ
//    npm run qgis:plots -- apply --apply --code=UMTK-0186 --plot=773   # အကွက် တိုက်ရိုက် သတ်မှတ်
//    npm run qgis:plots -- export --out=plots.geojson      # GeoJSON အဖြစ် ထုတ်
//    npm run qgis:plots -- inspect --src=C:/path/to/export # export folder/ဖိုင် ညွှန်း
//
//  လုံခြုံရေး — default dry-run · `--apply` ဖြင့်သာ ရေး · ရေးမည့် row အားလုံး၏ **မူရင်း**
//  polygon/ဧရိယာ တန်ဖိုးများကို `data/qgis-plot-apply-<ts>.json` ထဲ သိမ်းသည် ·
//  `--restore=<file>` ဖြင့် ပြန်လှန်နိုင် · transaction အတွင်း ရေး · idempotent။
// ============================================================
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import {
  extractGeoJson, matchPropertyToPlot, normalizeLotNo, plotsFromGeoJson, toAppPolygon,
} from '../src/lib/qgisPlots.js';

const DATA_DIR = path.join(import.meta.dirname, '..', 'data');

const argv = process.argv.slice(2);
const SUB = (argv.find((a) => !a.startsWith('--')) || 'inspect').toLowerCase();
const flag = (name, fallback = null) => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const eq = hit.indexOf('=');
  return eq < 0 ? true : hit.slice(eq + 1);
};
const APPLY = Boolean(flag('apply'));
const OVERWRITE = Boolean(flag('overwrite'));
const AS_JSON = Boolean(flag('json'));
const RESTORE = flag('restore', null);
const MAX_METERS = Number(flag('max-meters', 300)) || 300;
const ONLY = String(flag('only', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
const CODE = flag('code', null);
const PLOT_NO = flag('plot', null) === null ? null : normalizeLotNo(flag('plot'));
const OUT = flag('out', null);
const FILL = String(flag('fill', '#16a34a'));

// ---------- source resolution ----------
/** %TEMP%/qgis2web ထဲက နောက်ဆုံး export ကို ရှာသည် (--src မပေးလျှင်) */
function newestQgisExport() {
  const base = path.join(process.env.TEMP || process.env.TMP || '/tmp', 'qgis2web');
  if (!fs.existsSync(base)) return null;
  const dirs = fs.readdirSync(base)
    .map((d) => ({ d, p: path.join(base, d) }))
    .filter((x) => fs.statSync(x.p).isDirectory() && fs.existsSync(path.join(x.p, 'index.html')))
    .sort((a, b) => fs.statSync(b.p).mtimeMs - fs.statSync(a.p).mtimeMs);
  return dirs.length ? dirs[0].p : null;
}

const SRC = String(flag('src', '') || '') || newestQgisExport();
if (!SRC) {
  console.error('❌ QGIS export မတွေ့ပါ — `--src=<folder|file.geojson>` ဖြင့် ညွှန်းပါ');
  process.exit(1);
}

/** src (folder သို့ file) → { layerName, plots } စာရင်း */
function loadLayers(src) {
  const st = fs.statSync(src);
  const files = st.isDirectory()
    ? fs.readdirSync(path.join(src, 'layers')).filter((f) => f.endsWith('.js')).map((f) => path.join(src, 'layers', f))
    : [src];
  if (st.isDirectory() && !fs.existsSync(path.join(src, 'layers'))) {
    console.error(`❌ layers/ folder မတွေ့ပါ: ${src}`);
    process.exit(1);
  }
  const out = [];
  for (const f of files) {
    const gj = extractGeoJson(fs.readFileSync(f, 'utf8'));
    if (!gj) continue; // layers.js ကဲ့သို့ FeatureCollection မပါသော ဖိုင်
    const plots = plotsFromGeoJson(gj, { areaFill: FILL });
    if (plots.length) out.push({ layer: path.basename(f, '.js'), plots });
  }
  return out;
}

const layers = loadLayers(SRC);
const allFeatures = layers.flatMap((l) => l.plots);
if (!allFeatures.length) {
  console.error(`❌ အကွက် (polygon) မတွေ့ပါ: ${SRC}`);
  process.exit(1);
}
// ⚠️ အကွက် **အမှတ် (Plot_No) မပါသော** polygon များကို တွဲမှုအတွက် မသုံးရ —
// ဥပမာ ရပ်ကွက် နယ်နိမိတ် (Wards) ကဲ့သို့ ဧရိယာ ကြီးသည့် polygon သည်
// "point-in-polygon" ဖြင့် စာရင်း အားလုံးကို သူ့ဘက်ဆွဲသွားမည် (မှားတွဲခြင်း)။
const allPlots = allFeatures.filter((p) => p.plotNo);
const boundaries = allFeatures.filter((p) => !p.plotNo);
if (!allPlots.length) {
  console.error(`❌ အကွက်အမှတ် (Plot_No) ပါသည့် အကွက် မတွေ့ပါ: ${SRC}`);
  process.exit(1);
}

const num = (n, d = 2) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d }));

// ---------- DB ----------
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false });
await client.connect();

const props = (await client.query(
  `SELECT id, code, title, lot_no, township, ward_village, latitude, longitude,
          area_value, area_unit, polygon, polygon_area_acres, polygon_area_sqft, polygon_area_sqm,
          area_computed, area_computed_unit, is_active
   FROM properties ORDER BY id`
)).rows;

/** Key အစီအစဉ် မခွဲဘဲ နှိုင်းယှဉ်နိုင်ရန် — nested key များကို စာလုံးအလိုက် sort လုပ်သည်
 *  (postgres jsonb သည် key အစီအစဉ်ကို ပြန်စီသဖြင့် JSON.stringify တိုက်ရိုက် မကိုက်) */
function stableStringify(v) {
  const norm = (x) => {
    if (Array.isArray(x)) return x.map(norm);
    if (x && typeof x === 'object') {
      return Object.keys(x).sort().reduce((a, k) => { a[k] = norm(x[k]); return a; }, {});
    }
    return x;
  };
  return JSON.stringify(norm(v) ?? null);
}

// ---------- RESTORE ----------
if (RESTORE) {
  const file = path.isAbsolute(String(RESTORE)) ? String(RESTORE) : path.join(DATA_DIR, path.basename(String(RESTORE)));
  if (!fs.existsSync(file)) {
    console.error(`❌ backup ဖိုင် မတွေ့ပါ: ${file}`);
    process.exit(1);
  }
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = Array.isArray(backup?.rows) ? backup.rows : [];
  let restored = 0;
  let skipped = 0;
  await client.query('BEGIN');
  try {
    for (const r of rows) {
      const cur = await client.query('SELECT polygon FROM properties WHERE id = $1', [r.id]);
      if (!cur.rows.length) { skipped++; continue; }
      // အခြားသူ ပြောင်းထားလျှင် မထိ (our written polygon နှင့် တူမှသာ ပြန်လှန်)
      if (stableStringify(cur.rows[0].polygon) !== stableStringify(r.to)) { skipped++; continue; }
      await client.query(
        `UPDATE properties SET polygon=$1, polygon_area_acres=$2, polygon_area_sqft=$3,
           polygon_area_sqm=$4, area_computed=$5, area_computed_unit=$6 WHERE id=$7`,
        [r.from.polygon, r.from.polygon_area_acres, r.from.polygon_area_sqft,
          r.from.polygon_area_sqm, r.from.area_computed, r.from.area_computed_unit, r.id]
      );
      restored++;
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
  console.log(`♻️  ပြန်ထည့်ပြီး — ${restored} row · ကျော်လိုက် ${skipped}`);
  await client.end();
  process.exit(0);
}

const matches = props.map((p) => ({ p, m: matchPropertyToPlot(p, allPlots, { maxMeters: MAX_METERS }) }));

// ---------- EXPORT ----------
if (OUT) {
  const gj = {
    type: 'FeatureCollection',
    features: allPlots.map((pl) => ({
      type: 'Feature',
      properties: { Plot_No: pl.plotNo, acres: Number(pl.acres.toFixed(6)), sqft: Math.round(pl.sqft) },
      geometry: { type: 'Polygon', coordinates: [pl.ring] },
    })),
  };
  const outPath = path.isAbsolute(String(OUT)) ? String(OUT) : path.join(process.cwd(), String(OUT));
  fs.writeFileSync(outPath, JSON.stringify(gj));
  console.log(`✅ GeoJSON ထုတ်ပြီး — ${gj.features.length} အကွက် · ${outPath}`);
  await client.end();
  process.exit(0);
}

// ---------- REPORT / APPLY ----------
const target = CODE
  ? props.filter((p) => String(p.code).toLowerCase() === String(CODE).toLowerCase())
  : matches.filter(({ p, m }) => m && (OVERWRITE || !p.polygon)).map(({ p }) => p);

/** ဤစာရင်းအတွက် အကွက် — --plot ပေးထားလျှင် ထို အကွက် · မဟုတ်လျှင် အလိုအလျောက် တွဲ */
function planFor(p) {
  if (PLOT_NO) {
    const hit = allPlots.find((pl) => pl.plotNo === PLOT_NO);
    return hit ? { plot: hit, reason: 'explicit', distance: null } : null;
  }
  return matchPropertyToPlot(p, allPlots, { maxMeters: MAX_METERS });
}

const plans = target
  .filter((p) => !ONLY.length || ONLY.some((c) => String(c).toLowerCase() === String(p.code).toLowerCase()))
  .map((p) => {
    const m = planFor(p);
    if (!m) return { p, skip: 'match မရှိ' };
    const gj = toAppPolygon(m.plot, FILL);
    return { p, plot: m.plot, reason: m.reason, distance: m.distance, to: gj };
  });

const ready = plans.filter((x) => x.to);
const unmatched = plans.filter((x) => !x.to);

if (SUB === 'inspect' || AS_JSON) {
  const sum = {
    src: SRC,
    layers: layers.map((l) => ({
      layer: l.layer,
      plots: l.plots.filter((p) => p.plotNo).length,
      boundaries: l.plots.filter((p) => !p.plotNo).length,
    })),
    plots: allPlots.length,
    boundaries: boundaries.length,
    plotNoRange: (() => {
      const nums = allPlots.map((p) => Number(p.plotNo)).filter((n) => Number.isFinite(n));
      return nums.length ? [Math.min(...nums), Math.max(...nums)] : null;
    })(),
    areaSqm: [Math.min(...allPlots.map((p) => p.sqm)), Math.max(...allPlots.map((p) => p.sqm))].map((n) => Number(n.toFixed(1))),
    properties: props.length,
    matched: matches.filter((x) => x.m).length,
    alreadyHavePolygon: props.filter((p) => p.polygon).length,
  };
  if (AS_JSON) {
    console.log(JSON.stringify({ summary: sum, plans, unmatched: unmatched.map((x) => x.p.code) }, null, 2));
  } else {
    console.log(`\n🗺 QGIS အကွက် စစ်ဆေးချက် — ${SRC}`);
    for (const l of sum.layers) {
      console.log(`   · layer ${l.layer}: အကွက် ${l.plots} ကွက်${l.boundaries ? ` + နယ်နိမိတ် ${l.boundaries} (တွဲမှုအတွက် မသုံး)` : ''}`);
    }
    console.log(`   အကွက် စုစုပေါင်း: ${sum.plots} · အကွက်အမှတ် ${sum.plotNoRange?.[0]}–${sum.plotNoRange?.[1]}`);
    console.log(`   အကွက် အကျယ်: ${sum.areaSqm[0]} – ${sum.areaSqm[1]} စတုရန်းမီတာ (${num(sum.areaSqm[1] / 4046.86, 3)} ဧက အထိ)`);
    console.log(`   စာရင်း: ${sum.properties} row · အလိုအလျောက် တွဲနိုင် ${sum.matched} · polygon ရှိပြီးသား ${sum.alreadyHavePolygon}`);
    const byReason = {};
    for (const x of matches) if (x.m) byReason[x.m.reason] = (byReason[x.m.reason] || 0) + 1;
    for (const [r, n] of Object.entries(byReason)) console.log(`     · ${r}: ${n}`);
  }
} else {
  const mode = APPLY && SUB === 'apply' ? '🖊  APPLY — တကယ် ရေးမည်' : '🔍 dry-run — ဘာကိုမှ မ ရေး (--apply ဖြင့် တကယ် ရေး)';
  console.log(`\n🗺 QGIS အကွက် → စာရင်း တွဲခြင်း — ${mode}`);
  console.log(`   အကွက် ${allPlots.length} · စာရင်း ${props.length} · တွဲမည့် row ${ready.length}` + (unmatched.length ? ` · မတွဲနိုင်သည့် ${unmatched.length}` : ''));
  if (ready.length) {
    console.log(`\n   ${'code'.padEnd(13)}${'အကွက်အမှတ်'.padEnd(12)}${'နည်းလမ်း'.padEnd(11)}${'အကွာအဝေး'.padEnd(11)}ဧရိယာ (ဧက)`);
    console.log(`   ${'─'.repeat(78)}`);
    for (const x of ready.slice(0, 40)) {
      console.log(`   ${String(x.p.code).padEnd(13)}${String(x.plot.plotNo).padEnd(12)}${String(x.reason).padEnd(11)}${(x.distance ? Math.round(x.distance) + ' m' : '—').padEnd(11)}${num(x.plot.acres, 3)}`);
    }
    if (ready.length > 40) console.log(`   … အခြား ${ready.length - 40} row (--json ဖြင့် အားလုံး ကြည့်နိုင်)`);
  }
  if (unmatched.length) {
    console.log(`\n   🔎 တွဲမရ — ${unmatched.map((x) => x.p.code).slice(0, 12).join(', ')}${unmatched.length > 12 ? ' …' : ''}`);
    console.log('      (lot_no မရှိ · နေရာမှတ် မရှိ · သို့ အကွက်နှင့် ကွာလွန်း — --max-meters တိုးပါ သို့ --plot=<no> ဖြင့် ကိုယ်တိုင် သတ်မှတ်ပါ)');
  }
  if (!APPLY && SUB === 'apply') console.log('\n   👉 တကယ် ရေးရန်:  npm run qgis:plots -- apply --apply\n');
  else if (SUB === 'match') console.log('\n   👉 တကယ် ရေးရန်:  npm run qgis:plots -- apply --apply\n');
}

if (!(APPLY && SUB === 'apply') || !ready.length) {
  await client.end();
  process.exit(0);
}

// ---------- WRITE ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
const backupFile = path.join(DATA_DIR, `qgis-plot-apply-${Date.now()}.json`);
fs.writeFileSync(backupFile, JSON.stringify({
  createdAt: new Date().toISOString(),
  src: SRC,
  note: 'qgis:plots — မူရင်း polygon/ဧရိယာ တန်ဖိုးများ (--restore ဖြင့် ပြန်ထည့်နိုင်)',
  rows: ready.map((x) => ({
    id: x.p.id, code: x.p.code,
    from: {
      polygon: x.p.polygon, polygon_area_acres: x.p.polygon_area_acres,
      polygon_area_sqft: x.p.polygon_area_sqft, polygon_area_sqm: x.p.polygon_area_sqm,
      area_computed: x.p.area_computed, area_computed_unit: x.p.area_computed_unit,
    },
    to: x.to,
    plot: x.plot.plotNo, reason: x.reason,
  })),
}, null, 2));

let written = 0;
await client.query('BEGIN');
try {
  for (const x of ready) {
    // ဧရိယာ — app ၏ area.js တွက်ချက်မှုအတိုင်း (applyPolygonAreas နှင့် တူညီ)
    const c = { acres: x.plot.acres, sqft: x.plot.sqft, sqm: x.plot.sqm };
    await client.query(
      `UPDATE properties SET polygon=$1, polygon_area_acres=$2, polygon_area_sqft=$3,
         polygon_area_sqm=$4, area_computed=$5, area_computed_unit='acres' WHERE id=$6`,
      [JSON.stringify(x.to), Number(c.acres.toFixed(6)), Math.round(c.sqft), Math.round(c.sqm), Number(c.acres.toFixed(6)), x.p.id]
    );
    written++;
  }
  await client.query('COMMIT');
} catch (e) {
  await client.query('ROLLBACK');
  console.error(`❌ မအောင်မြင်ပါ (rollback — ဒေတာ မပြောင်း): ${e.message}`);
  await client.end();
  process.exit(1);
}

console.log(`\n✅ သွင်းပြီး — ${written} row (polygon + ဧရိယာ ၃ မျိုး)`);
console.log(`   💾 backup: ${path.relative(process.cwd(), backupFile)}`);
console.log('   ↻ ပြန်စစ်ရန်:  npm run qgis:plots -- inspect\n');
await client.end();
