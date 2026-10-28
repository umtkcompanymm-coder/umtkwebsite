// ============================================================
//  🪶 Plot layer (QGIS import) — coordinate ကို 5 ဒသမ (~1.1 m) သို့ ပြန်ချုံ့ (backfill)
//
//  ဘာကြောင့် — 2026-10-28 မတိုင်မီ တင်ခဲ့သော layer များသည် QGIS export မှ လာသည့်
//  **7–9 ဒသမ** (mm အဆင့်) coordinate ဖြင့် သိမ်းထားသည် — မြေကွက် နယ်နိမိတ်အတွက်
//  မလိုအပ်သလို payload/DB ကို အလကား ကြီးစေသည်။ တိုင်းတာချက် (northdagon-0):
//  517 KB → 488 KB (gzip 58 → 51 KB)။
//
//  ဘာ ပြင်သည် — feature တစ်ခုချင်း၏ geometry ကို `cleanGeometry(…, 5)` ဖြင့်
//  ပြန်ချုံ့ (ထပ်နေသော အစက် ဖယ် · ring ပြန်ပိတ်) · bbox ကို ချုံ့ပြီး coordinate မှ
//  ပြန်တွက် · `content_hash` အသစ် (client cache ပျက်ပြီး ဖိုင်အသစ် ဆွဲမည်)။
//  **properties ကို မထိ** · geometry မပါ/polygon မဟုတ်သော feature ကို အတိုင်း ထား။
//
//  အသုံးပြုပုံ (server/ ထဲမှ):
//    npm run plots:requantize                    — စစ်ရုံ (dry-run · DB မ ပြင် · exit 0)
//    npm run plots:requantize -- --apply         — ချုံ့၍ သိမ်း (backup အလိုအလျောက်)
//    npm run plots:requantize -- --set=northdagon-0 --apply
//    npm run plots:requantize -- --apply --backup=/tmp/plot-layers.json
//
//  ⚠️ `--apply` သည် **ဒေတာ ပြင်**သည် — မပြင်မီ backup ဖိုင် (default
//     `server/backups/plot-layers-requantize-<time>.json`) အလိုအလျောက် ရေးသည်။
//     ပြန်လိုလျှင် ထို ဖိုင်ထဲက `geojson`/`bbox`/`content_hash` ကို တစ်ခုချင်းUPDATE ပြန်လုပ်။
//  ⚠️ Server သည် layer ဒေတာကို 30 s cache လုပ်သည် — apply ပြီး 30 s အတွင်း
//     အလိုအလျောက် သစ်လာမည် (ချက်ချင်း လိုလျှင် `pm2 restart re-app`)။
//  ⚠️ နောက်တစ်ကြိမ် ပြန်ပြေးလျှင် ဘာမ မထိ (idempotent — ချုံ့ပြီးသား layer ကို ကျော်)။
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { query, pool } from '../src/db.js';
import { cleanGeometry, bboxOf, COORD_DIGITS } from '../src/lib/qgisExport.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_BACKUP_DIR = path.join(HERE, '..', 'backups');

const argValue = (name) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};

/**
 * FeatureCollection တစ်ခုကို ပြန်ချုံ့သည် (pure — DB မ ထိ · test လုပ်နိုင်)။
 *
 * @param {object} geojson — `{ type, features: [...] }`
 * @param {number} digits — ဒဿမ နေရာ (ပုံသေ COORD_DIGITS = 5)
 * @returns {{ collection: object, features: number, changed: number, beforeBytes: number, afterBytes: number }}
 *   `changed` = geometry တကယ် ပြောင်းသွားသည့် feature အရေအတွက် (0 = ချုံ့ပြီးသား)
 */
export function requantizeCollection(geojson, digits = COORD_DIGITS) {
  const features = Array.isArray(geojson?.features) ? geojson.features : [];
  const beforeBytes = JSON.stringify({ type: 'FeatureCollection', features }).length;

  const out = [];
  let changed = 0;
  for (const f of features) {
    if (!f || typeof f !== 'object') continue;
    const geo = cleanGeometry(f.geometry, digits);
    if (!geo) { out.push(f); continue; } // polygon မဟုတ်/မမှန် — အတိုင်း ထား
    if (JSON.stringify(geo) !== JSON.stringify(f.geometry)) changed++;
    out.push({ ...f, geometry: geo });
  }

  const collection = { ...(geojson && typeof geojson === 'object' ? geojson : {}), type: 'FeatureCollection', features: out };
  return {
    collection,
    features: out.length,
    changed,
    beforeBytes,
    afterBytes: JSON.stringify(collection).length,
  };
}

/** Import လမ်းကြောင်း (parseQgisExport) နှင့် တူညီသော content hash — sha1 ၏ ပထမ ၁၀ လုံး */
export function layerHash(collection) {
  return crypto
    .createHash('sha1')
    .update(JSON.stringify({ type: 'FeatureCollection', features: collection.features || [] }))
    .digest('hex')
    .slice(0, 10);
}

const kb = (n) => (n / 1024).toFixed(1);
const pct = (before, after) => (before ? `−${(((before - after) / before) * 100).toFixed(1)}%` : '—');

async function main() {
  const APPLY = process.argv.includes('--apply');
  const onlySet = argValue('set');
  const backupPath = argValue('backup');

  const { rows } = await query(
    `SELECT set_id, geojson, bbox, content_hash, feature_count
       FROM plot_layers
      ${onlySet ? 'WHERE set_id = $1' : ''}
      ORDER BY kind, set_id`,
    onlySet ? [onlySet] : [],
  );

  if (!rows.length) {
    console.log('\nℹ️  ဤစစ်ချက်နှင့် ကိုက်ညီသော plot layer မရှိပါ။\n');
    return;
  }

  const plans = [];
  for (const row of rows) {
    const plan = requantizeCollection(row.geojson);
    plans.push({ row, ...plan, hash: layerHash(plan.collection), bbox: bboxOf(plan.collection.features) });
  }

  const todo = plans.filter((p) => p.changed > 0);
  const done = plans.length - todo.length;

  console.log('\n🪶 Plot layers — coordinate 5 ဒသမ (~1.1 m) သို့ ပြန်ချုံ့');
  console.log(`   layer ${plans.length} ခု · ချုံ့ရန် ${todo.length} · ချုံ့ပြီးသား/မလို ${done}\n`);

  for (const p of plans) {
    const label = p.changed > 0 ? '⚙️ ' : '✅';
    const sizeNote = p.changed > 0
      ? `${kb(p.beforeBytes)} KB → ${kb(p.afterBytes)} KB (${pct(p.beforeBytes, p.afterBytes)})`
      : `${kb(p.afterBytes)} KB`;
    console.log(
      `   ${label} ${p.row.set_id.padEnd(24)} feature ${String(p.features).padStart(6)}` +
      ` · ချုံ့ ${String(p.changed).padStart(6)} · ${sizeNote}`,
    );
  }

  if (!todo.length) {
    console.log('\n✅ အားလုံး 5 ဒသမ ဖြစ်ပြီးသား — လုပ်စရာ မရှိပါ။\n');
    return;
  }

  const totalBefore = todo.reduce((s, p) => s + p.beforeBytes, 0);
  const totalAfter = todo.reduce((s, p) => s + p.afterBytes, 0);
  console.log(`\n   စုစုပေါင်း: ${kb(totalBefore)} KB → ${kb(totalAfter)} KB (${pct(totalBefore, totalAfter)})`);

  // 📁 backup — ဒေတာ မပြင်မီ မူရင်း row များကို ဖိုင်ထဲ ရေးသည် (ပြန်လိုလျှင် ဤဖိုင်မှ ပြန်)
  const outPath = backupPath
    ? path.resolve(backupPath)
    : path.join(DEFAULT_BACKUP_DIR, `plot-layers-requantize-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);

  if (!APPLY) {
    console.log('\nℹ️  dry-run — DB ဘာမှ မပြင်ရသေးပါ။');
    console.log('   တကယ် ချုံ့သိမ်းရန်: npm run plots:requantize -- --apply');
    console.log(`   (backup ဖိုင် ရေးမည့် နေရာ: ${path.relative(path.join(HERE, '..', '..'), outPath)})`);
    console.log(`   ⚠️ server cache 30 စက္ကန့် — ချက်ချင်း လိုလျှင် pm2 restart re-app\n`);
    return;
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({
    table: 'plot_layers',
    createdAt: new Date().toISOString(),
    digits: COORD_DIGITS,
    rows: todo.map((p) => ({
      set_id: p.row.set_id,
      bbox: p.row.bbox,
      content_hash: p.row.content_hash,
      feature_count: p.row.feature_count,
      geojson: p.row.geojson,
    })),
  }, null, 2));
  console.log(`\n💾 backup → ${outPath}`);

  const client = await pool.connect();
  let written = 0;
  try {
    await client.query('BEGIN');
    for (const p of todo) {
      await client.query(
        `UPDATE plot_layers
            SET geojson = $1::jsonb,
                bbox = $2::jsonb,
                content_hash = $3,
                feature_count = $4,
                updated_at = now()
          WHERE set_id = $5`,
        [JSON.stringify(p.collection), JSON.stringify(p.bbox), p.hash, p.features, p.row.set_id],
      );
      written++;
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(`\n❌ ကျသည် — ROLLBACK လုပ်ပြီး (DB မပြောင်း): ${e.message}`);
    console.error(`   backup ဖိုင်: ${outPath}\n`);
    process.exitCode = 1;
    return;
  } finally {
    client.release();
  }

  console.log(`\n✅ ${written} layer ကို ပြန်ချုံ့၍ သိမ်းပြီး (content_hash အသစ် — client cache သစ်လာမည်)။`);
  console.log('   ⚠️ server cache 30 s — ချက်ချင်း လိုလျှင်: pm2 restart re-app\n');
}

// script ကို တိုက်ရိုက် run သည့်အခါသာ main() — import လုပ်လျှင် (test) မလုပ်
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main()
    .catch((e) => {
      console.error(`\n❌ ${e.message}\n`);
      process.exitCode = 1;
    })
    .finally(() => pool?.end?.().catch(() => {}));
}
