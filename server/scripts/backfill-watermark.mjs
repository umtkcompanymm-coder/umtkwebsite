// One-time backfill — watermark feature မတိုင်ခင် တင်ထားသော ဓာတ်ပုံဟောင်းများကိုပါ
// Company Logo watermark ထည့်ပေးသည် (upload လုပ်တိုင်း watermark ပါဝင်လာသော
// အသစ်များနှင့် တစ်ပြေးညီ ဖြစ်စေရန်)။
//
//   • Idempotent — လုပ်ပြီးသား filename များကို settings ('watermark_backfill')
//     တွင် မှတ်ထားသောကြောင့် ထပ်ခါ run လျှင် ကျန်ပုံများကိုသာ ထပ်လုပ်သည်
//   • --force ထည့်၍ run လျှင် marker ကို မကြည့်ဘဲ အားလုံး ပြန်လုပ်သည်
//   • Watermark ပြီးနောက် — DB base64 (property_media.data) နှင့် WebP thumbnail
//     ကိုပါ ပြန်လည် ထုတ်ပေးသည် (နေရာတိုင်း တူညီသော ပုံ ရရန်)
//   • Disk ပျောက်နေသော်လည်း DB base64 ရှိလျှင် — base64 မှ ပြန်ဆောက်၍ လုပ်သည်
//
// Usage: cd server && node scripts/backfill-watermark.mjs [--force]
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { query, q1, pool } from '../src/db.js';
import { UPLOAD_DIR, MAX_DB_PROPERTY_PHOTO } from '../src/middleware/upload.js';
import { applyPhotoWatermark, getLogoBuffer, makePhotoThumb } from '../src/lib/images.js';

dotenv.config();

const PHOTO_DIR = path.join(UPLOAD_DIR, 'photo');
const FORCE = process.argv.includes('--force');
// SVG/vector နှင့် မှန်ကန်သော ဓာတ်ပုံမဟုတ်သည့် format များကို မထိပါ
const RASTER_RE = /\.(jpe?g|png|gif|webp|bmp|avif|tiff?)$/i;

async function getDone() {
  try {
    const r = await q1(`SELECT value FROM settings WHERE key = 'watermark_backfill'`);
    const arr = r ? JSON.parse(r.value || '[]') : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}
async function saveDone(set) {
  await q1(
    `INSERT INTO settings (key, value) VALUES ('watermark_backfill', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify([...set])]
  );
}

async function main() {
  console.log('🔍 Watermark backfill — scanning property photos…');
  const logoBuf = await getLogoBuffer();
  if (!logoBuf) {
    console.error('❌ Brand logo မတွေ့ပါ — ဆက်တင်တွင် logo တင်ထားမှသာ ရနိုင်သည်');
    process.exit(1);
  }
  // ဆက်တင်တွင် watermark ပိတ်ထားလျှင် — --force မပါလျှင် မလုပ်ပါ (ဆက်တင်နှင့် ဆန့်ကျင်မည့် လုပ်ဆောင်ချက်)
  if (!FORCE) {
    const wmRow = await q1(`SELECT value FROM settings WHERE key = 'photo_watermark'`);
    if (wmRow && wmRow.value === '0') {
      console.error('⛔ ဆက်တင်တွင် ဓာတ်ပုံ watermark ပိတ်ထားသည် — ဖွင့်ပြီးမှ run ပါ (သို့မဟုတ် --force သုံးပါ)');
      process.exit(1);
    }
  }
  const done = await getDone();
  const rows = (await query(`SELECT id, filename, data FROM property_media WHERE kind = 'photo' ORDER BY id`)).rows;
  console.log(`   Photo rows: ${rows.length} · logo: ${Math.round(logoBuf.length / 1024)} KB · already marked: ${done.size}${FORCE ? ' · --force (marker မကြည့်)' : ''}`);

  let processed = 0; let skipped = 0; let failed = 0;
  for (const row of rows) {
    const name = row.filename;
    const filePath = path.join(PHOTO_DIR, name);
    if (!FORCE && done.has(name)) { skipped++; continue; }
    if (!RASTER_RE.test(name)) { skipped++; console.log(`   ⏭  ${name} — vector/non-photo (skip)`); continue; }

    let buf = null;
    if (fs.existsSync(filePath)) buf = fs.readFileSync(filePath);
    else if (row.data) buf = Buffer.from(row.data, 'base64');
    if (!buf || !buf.length) { failed++; console.log(`   ⚠  ${name} — ဖိုင်ရော DB base64 ပါ မရှိ (skip)`); continue; }

    // disk မရှိလျှင် DB base64 မှ ပြန်ဆောက်ပြီး လုပ်သည် (Render ephemeral disk အတွက်)
    let ok;
    if (fs.existsSync(filePath)) {
      ok = await applyPhotoWatermark(filePath, logoBuf);
    } else {
      try {
        fs.mkdirSync(PHOTO_DIR, { recursive: true });
        fs.writeFileSync(filePath, buf);
        ok = await applyPhotoWatermark(filePath, logoBuf);
      } catch {
        ok = false;
      }
    }
    if (!ok) { failed++; console.log(`   ❌  ${name} — watermark လုပ်မရ (sharp/format)`); continue; }

    // DB base64 + thumbnail ကိုပါ ပြန်ထုတ်ပေးသည် — နေရာတိုင်း တူညီရန်
    try {
      const nb = fs.readFileSync(filePath);
      await q1(`UPDATE property_media SET data = $1 WHERE id = $2`,
        [nb.length <= MAX_DB_PROPERTY_PHOTO ? nb.toString('base64') : '', row.id]);
      const thumbPath = path.join(PHOTO_DIR, `thumb-${name}.webp`);
      try { if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath); } catch {}
      await makePhotoThumb(filePath, name);
    } catch (e) {
      console.log(`   ⚠  ${name} — watermark ရပြီးသား ဖြစ်သော်လည်း DB/thumb ပြန်ထုတ်ရာတွင် အမှား: ${e.message}`);
    }
    done.add(name);
    processed++;
    console.log(`   ✅  ${name} — watermarked (${Math.round(buf.length / 1024)} KB → ${Math.round(fs.statSync(filePath).size / 1024)} KB)`);
  }

  await saveDone(done);
  await pool.end();
  console.log(`\n📊 ပြီးပါပြီ — processed: ${processed} · skipped: ${skipped} · failed: ${failed}`);
  console.log('💡 ထပ်မံ run လျှင် ကျန်ပုံများကိုသာ ထပ်လုပ်မည် (idempotent)');
}

main().catch((e) => {
  console.error('❌ Backfill error:', e.message);
  process.exit(1);
});
