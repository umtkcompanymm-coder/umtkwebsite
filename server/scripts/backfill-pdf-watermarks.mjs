/**
 * Backfill PDF Watermarks — ရှိပြီးသား PDF ဖိုင်များအားလုံးကို
 * Visible + Steganographic watermark ထပ်ထည့်ရန်
 *
 * Usage: node scripts/backfill-pdf-watermarks.mjs
 * Dry run: node scripts/backfill-pdf-watermarks.mjs --dry-run
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { query, q1 } from '../src/db.js';
import { getLogoBuffer, applyPdfWatermark } from '../src/lib/images.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.join(__dirname, '../../uploads');
const DRY_RUN = process.argv.includes('--dry-run');

// DB data column မှ disk ပေါ်သို့ ပြန်ရေး
function restoreFromDb(filename, kind, data) {
  const dir = path.join(UPLOAD_DIR, kind);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
  return filePath;
}

async function main() {
  console.log('========================================');
  console.log(' PDF Watermark Backfill Script');
  console.log(DRY_RUN ? ' Mode: DRY RUN (no changes)' : ' Mode: LIVE');
  console.log('========================================\n');

  // 1) property_media PDFs (data column ရှိ — DB ကနေ ပြန်ဆွဲနိုင်)
  const propPdfs = await query(
    `SELECT id, property_id, kind, filename, original_name, data
     FROM property_media
     WHERE kind = 'document' AND original_name ILIKE '%.pdf'
     ORDER BY id ASC`
  );

  // 2) knowledge_files PDFs (data column မရှိ — disk ပေါ်မှာပဲ ရှိရမယ်)
  const knowPdfs = await query(
    `SELECT id, knowledge_id, kind, filename, original_name
     FROM knowledge_files
     WHERE kind = 'document' AND original_name ILIKE '%.pdf'
     ORDER BY id ASC`
  );

  const allPdfs = [
    ...propPdfs.rows.map(r => ({ ...r, source: 'property_media', hasData: !!r.data })),
    ...knowPdfs.rows.map(r => ({ ...r, source: 'knowledge_files', hasData: false })),
  ];
  console.log(`Found ${allPdfs.length} PDF files to process\n`);

  if (!allPdfs.length) {
    console.log('No PDFs found. Exiting.');
    process.exit(0);
  }

  // 3) Get logo + company name
  const logoBuf = await getLogoBuffer();
  const brandRow = await q1(`SELECT value FROM settings WHERE key = 'company_name'`);
  const companyName = brandRow?.value || '';
  console.log(`Company: ${companyName || '(none)'}`);
  console.log(`Logo: ${logoBuf ? 'found' : 'not found'}\n`);

  let success = 0, skipped = 0, failed = 0;

  for (const pdf of allPdfs) {
    const label = `[${pdf.source}] ${pdf.original_name} (id=${pdf.id})`;
    let filePath = path.join(UPLOAD_DIR, pdf.kind, pdf.filename);

    // Disk ပေါ်မှာ မရှိရင် DB data ကနေ ပြန်ဆွဲ
    if (!fs.existsSync(filePath)) {
      if (pdf.hasData) {
        if (DRY_RUN) {
          console.log(`DRY-RESTORE ${label} — from DB data`);
          success++;
          continue;
        }
        try {
          filePath = restoreFromDb(pdf.filename, pdf.kind, pdf.data);
          console.log(`RESTORE ${label} — from DB`);
        } catch (e) {
          console.error(`ERROR ${label} — DB restore failed: ${e.message}`);
          failed++;
          continue;
        }
      } else {
        console.log(`SKIP  ${label} — no file on disk, no DB data`);
        skipped++;
        continue;
      }
    }

    if (DRY_RUN) {
      console.log(`DRY   ${label}`);
      success++;
      continue;
    }

    try {
      const result = await applyPdfWatermark(filePath, logoBuf, companyName);
      if (result) {
        console.log(`OK    ${label}`);
        success++;
      } else {
        console.log(`FAIL  ${label} — watermark returned false`);
        failed++;
      }
    } catch (e) {
      console.error(`ERROR ${label} — ${e.message}`);
      failed++;
    }
  }

  console.log('\n========================================');
  console.log(`Done: ${success} success, ${skipped} skipped, ${failed} failed`);
  console.log('========================================');
  process.exit(0);
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
