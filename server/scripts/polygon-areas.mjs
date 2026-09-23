// ============================================================
//  📐 သိမ်းထားပြီးသား မြေပုံဧရိယာ ပြန်တွက်  `npm run polygon:areas`
// ------------------------------------------------------------
//  ဘာကြောင့် လိုသလဲ — `src/lib/area.js` ၏ ringAreaM2 သည် x/y ကို လွဲ၍ (x=lat · y=lng)
//  တွက်ခဲ့သဖြင့် `properties.polygon_area_acres/sqft/sqm` သည် **~၉ ဆ သေး** ခဲ့သည်
//  (2026-09-23 တွင် ပြင်ပြီး — `test/area.test.js` က ကာ)။ polygon ရှိပြီးသား row များ၏
//  တန်ဖိုးများကို **polygon မှ ပြန်တွက်** ရန် ဤ script။
//
//  အသုံးပြုပုံ (Usage) — cd server
//    npm run polygon:areas                # dry-run — ဘယ် row ကွာနေလဲ ပြရုံ (default)
//    npm run polygon:areas -- --apply     # တကယ် ရေး (backup ဖိုင် အရင် သိမ်း)
//    npm run polygon:areas -- --json      # machine-readable
//    npm run polygon:areas -- --restore=data/polygon-areas-<ts>.json
//
//  လုံခြုံရေး — default dry-run · transaction · backup/restore · idempotent
//  (ပြန်တွက်ပြီးသား row သည် ပြန်လည် run လျှင် ဘာမှ မ ပြောင်း)။
//  ⚠️ `polygon` (ဆွဲထားသည့် ပုံ) ကို **မထိ** — ဧရိယာ ၃ ကော်လံသာ ရေးသည်။
// ============================================================
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { computePolygonAreas } from '../src/lib/area.js';

const DATA_DIR = path.join(import.meta.dirname, '..', 'data');
const argv = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const eq = hit.indexOf('=');
  return eq < 0 ? true : hit.slice(eq + 1);
};
const APPLY = Boolean(flag('apply'));
const AS_JSON = Boolean(flag('json'));
const RESTORE = flag('restore', null);
const TOL = 0.0005; // လက်ရှိ တန်ဖိုးနှင့် ဤအထက် ကွာလျှင် "ကွာသည်" ဟု မှတ် (ဧက)

const num = (n) => (n === null || n === undefined ? null : Number(n));
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false });
await client.connect();

if (RESTORE) {
  const file = path.isAbsolute(String(RESTORE)) ? String(RESTORE) : path.join(DATA_DIR, path.basename(String(RESTORE)));
  if (!fs.existsSync(file)) {
    console.error(`❌ backup ဖိုင် မတွေ့ပါ: ${file}`);
    process.exit(1);
  }
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'))?.rows || [];
  let restored = 0;
  let skipped = 0;
  await client.query('BEGIN');
  try {
    for (const r of rows) {
      const cur = await client.query('SELECT polygon_area_acres FROM properties WHERE id=$1', [r.id]);
      if (!cur.rows.length) { skipped++; continue; }
      // အခြားသူ/အခြား script က ထပ်ပြင်ထားလျှင် မထိ — ကျွန်ုပ်တို့ ရေးခဲ့သည့် တန်ဖိုးနှင့် တူမှသာ
      if (num(cur.rows[0].polygon_area_acres) === num(r.to.polygon_area_acres)) {
        await client.query(
          'UPDATE properties SET polygon_area_acres=$1, polygon_area_sqft=$2, polygon_area_sqm=$3, area_computed=$4, area_computed_unit=$5 WHERE id=$6',
          [r.from.polygon_area_acres, r.from.polygon_area_sqft, r.from.polygon_area_sqm, r.from.area_computed, r.from.area_computed_unit, r.id]
        );
        restored++;
      } else skipped++;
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

const rows = (await client.query(
  `SELECT id, code, polygon, polygon_area_acres, polygon_area_sqft, polygon_area_sqm,
          area_computed, area_computed_unit
   FROM properties WHERE polygon IS NOT NULL ORDER BY id`
)).rows;

const plans = [];
for (const r of rows) {
  let gj = r.polygon;
  if (typeof gj === 'string') { try { gj = JSON.parse(gj); } catch { gj = null; } }
  if (!gj) continue;
  const c = computePolygonAreas(gj);
  const next = {
    polygon_area_acres: Number(c.acres.toFixed(6)),
    polygon_area_sqft: Math.round(c.sqft),
    polygon_area_sqm: Math.round(c.sqm),
  };
  const cur = {
    polygon_area_acres: num(r.polygon_area_acres),
    polygon_area_sqft: num(r.polygon_area_sqft),
    polygon_area_sqm: num(r.polygon_area_sqm),
  };
  const diff = cur.polygon_area_acres === null ? null
    : Math.abs(cur.polygon_area_acres - next.polygon_area_acres);
  const changed = cur.polygon_area_acres === null
    || diff > TOL
    || cur.polygon_area_sqft !== next.polygon_area_sqft
    || cur.polygon_area_sqm !== next.polygon_area_sqm;
  plans.push({ row: r, cur, next, changed, ratio: cur.polygon_area_acres ? next.polygon_area_acres / cur.polygon_area_acres : null });
}

const toFix = plans.filter((p) => p.changed);
const sum = { total: plans.length, changed: toFix.length };

if (AS_JSON) {
  console.log(JSON.stringify({ apply: APPLY, ...sum, rows: toFix }, null, 2));
} else {
  const mode = APPLY ? '🖊  APPLY — တကယ် ရေး' : '🔍 dry-run — ဘာကိုမှ မ ပြောင်း (--apply ဖြင့် တကယ် ရေး)';
  console.log(`\n📐 မြေပုံဧရိယာ ပြန်တွက်စစ် — ${mode}`);
  console.log(`   polygon ရှိသည့် စာရင်း ${sum.total} row · ပြင်ရန် ${sum.changed}`);
  if (toFix.length) {
    console.log(`\n   ${'code'.padEnd(13)}${'လက်ရှိ (ဧက)'.padEnd(16)}${'မှန်ကန် (ဧက)'.padEnd(16)}အချိုး`);
    console.log(`   ${'─'.repeat(62)}`);
    for (const p of toFix.slice(0, 30)) {
      const ratio = p.ratio && Number.isFinite(p.ratio) ? `${p.ratio.toFixed(2)}×` : '—';
      console.log(`   ${String(p.row.code).padEnd(13)}${String(p.cur.polygon_area_acres ?? '—').padEnd(16)}${String(p.next.polygon_area_acres).padEnd(16)}${ratio}`);
    }
    if (toFix.length > 30) console.log(`   … အခြား ${toFix.length - 30} row (--json)`);
  } else {
    console.log('\n   ✅ ပြင်ရန် မရှိပါ — ဧရိယာ အားလုံး မှန်နေသည်\n');
  }
  if (!APPLY && toFix.length) console.log('\n   👉 တကယ် ရေးရန်:  npm run polygon:areas -- --apply\n');
}

if (!APPLY || !toFix.length) {
  await client.end();
  process.exit(0);
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const backupFile = path.join(DATA_DIR, `polygon-areas-${Date.now()}.json`);
fs.writeFileSync(backupFile, JSON.stringify({
  createdAt: new Date().toISOString(),
  note: 'polygon:areas — မူရင်း ဧရိယာ တန်ဖိုးများ (--restore ဖြင့် ပြန်ထည့်နိုင်)',
  rows: toFix.map((p) => ({
    id: p.row.id, code: p.row.code,
    from: {
      polygon_area_acres: p.cur.polygon_area_acres, polygon_area_sqft: p.cur.polygon_area_sqft,
      polygon_area_sqm: p.cur.polygon_area_sqm, area_computed: p.row.area_computed, area_computed_unit: p.row.area_computed_unit,
    },
    to: p.next,
  })),
}, null, 2));

let written = 0;
await client.query('BEGIN');
try {
  for (const p of toFix) {
    await client.query(
      `UPDATE properties SET polygon_area_acres=$1, polygon_area_sqft=$2, polygon_area_sqm=$3,
         area_computed=$4, area_computed_unit='acres' WHERE id=$5`,
      [p.next.polygon_area_acres, p.next.polygon_area_sqft, p.next.polygon_area_sqm, p.next.polygon_area_acres, p.row.id]
    );
    written++;
  }
  await client.query('COMMIT');
} catch (e) {
  await client.query('ROLLBACK');
  console.error(`❌ မအောင်မြင်ပါ (rollback): ${e.message}`);
  await client.end();
  process.exit(1);
}

console.log(`\n✅ ပြန်တွက်ပြီး — ${written} row (polygon ကို မထိ · ဧရိယာ ၃ ကော်လံသာ)`);
console.log(`   💾 backup: ${path.relative(process.cwd(), backupFile)}`);
console.log('   ↻ ပြန်စစ်ရန်:  npm run polygon:areas\n');
await client.end();
