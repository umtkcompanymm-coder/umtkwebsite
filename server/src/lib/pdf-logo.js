// ============================================================
//  PDF / logo resolution — images.js နှင့် pdf-html.js နှစ်ခုလုံး လိုအပ်သည်
// ------------------------------------------------------------
//  ဘာကြောင့် ခွဲ — 2026-12-02 တွင် `images.js` က `pdf-html.js` ကို dynamic import
//  (Chrome SVG render) လုပ်ပြီး `pdf-html.js` က `images.js` မှ `logoForPdf` ကို
//  static import လုပ်သဖြင့် **circular dependency** ဖြစ်နေခဲ့သည်။ helper များကို
//  ဤနေရာ တစ်ခုတည်းသို့ ရွှေ့သဖြင့် နှစ်ဖက်လုံး ဤဖိုင်ကိုသာ မှီသည် (cycle ကုန်)။
// ============================================================
import sharp from 'sharp';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { query } from '../db.js';
import { UPLOAD_DIR } from './paths.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Built-in UMTK logo — Admin က logo မတင်ရသေးလျှင် ဒါကို fallback အဖြစ် သုံးသည်
const DEFAULT_LOGO_PATH = path.resolve(__dirname, '../../../client/public/icons/umtk-logo.svg');

// disk မှာ ဖိုင်မရှိတော့ပါက — DB ထဲက base64 (logo_data) မှ ပြန်ဆောက်သည်
// (`logo` URL နှင့် ဖိုင်နာမည် ကိုက်ညီမှသာ — အခြား logo အဟောင်းကို မှား မယူစေရ)
async function readLogoFromDb(filename) {
  try {
    const rows = (await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [['logo', 'logo_data']])).rows;
    const kv = {};
    for (const r of rows) kv[r.key] = r.value;
    if (!kv.logo_data || !kv.logo || !kv.logo.endsWith('/' + filename)) return null;
    const buf = Buffer.from(kv.logo_data, 'base64');
    if (!buf.length) return null;
    // best-effort — disk သို့ ပြန်ရေးသည် (နောက်တစ်ကြိမ် မြန်ရန်)
    try {
      fs.mkdirSync(path.join(UPLOAD_DIR, 'brand'), { recursive: true });
      fs.writeFileSync(path.join(UPLOAD_DIR, 'brand', filename), buf);
    } catch {}
    return buf;
  } catch {
    return null;
  }
}

const MIN_LOGO_DIM = 8;

// DB ထဲက နောက်ဆုံး တင်ထားသည့် logo (logo_data base64) — URL ဖြင့် ဖြေ၍မရလျှင် အသုံးပြုသည်။
// DB ချိတ်မရ/တန်ဖိုးမရှိလျှင် null (caller က fallback ဆက်သွားနိုင်ရန် — throw မလုပ်ပါ)
async function logoDataFromDb() {
  try {
    const row = await query(`SELECT value FROM settings WHERE key = 'logo_data'`);
    const b64 = row?.rows?.[0]?.value;
    if (!b64) return null;
    const buf = Buffer.from(b64, 'base64');
    return buf.length ? buf : null;
  } catch {
    return null;
  }
}

async function pngFromLogo(input) {
  if (!input) return null;
  try {
    const img = sharp(input, { density: 600 });
    const meta = await img.metadata();
    if (!meta.width || !meta.height) return null;
    if (Math.min(meta.width, meta.height) < MIN_LOGO_DIM) return null;
    return await img.png().toBuffer();
  } catch {
    return null; // logo အဖြစ် ဖတ်မရသော ဖိုင် — နောက်လမ်းသို့ ဆက်ဆင်း
  }
}

/**
 * PDF ထဲ ထည့်ရန် logo ကို ရှာသည် — **website/Admin UI တွင် မြင်ရသည့် logo အတိအကျ** ဖြစ်စေရန်
 * `getLogoBuffer()` (ဓာတ်ပုံ watermark) နှင့် တူညီသော လမ်းများကို ဖြေသည် — ကွာခြားချက်မှာ
 * ဤနေရာတွင် **Admin ရွေးထားသည့် `logo` URL ကို ဦးစားပေး**သည် (`getLogoBuffer()` သည် DB
 * `logo_data` ကို ရှေးဦးစွာ ယူသည်)။ URL ကို ဖြေ၍မရမှသာ DB သို့ ကျသည် —
 *
 *   ① settings `logo` = `/uploads/brand/<file>` (Admin upload) → disk ဖိုင် → မရှိလျှင် DB `logo_data`
 *   ② settings `logo` = `/icons/<file>` (client/public/icons — built-in icon, ဥပမာ `/icons/umtk-logo.png`)
 *   ③ တစ်ခြား URL (သို့) ဖိုင်မရှိတော့လျှင် — DB `logo_data` (admin တင်ထားသည့် ပုံ ဆက်ရှိနေသည်)
 *   ④ နောက်ဆုံး — built-in UMTK logo (SVG → PNG)
 *
 * မပြင်မီက ① တစ်ခုတည်းကိုသာ လက်ခံသဖြင့် `/icons/umtk-logo.png` ကဲ့သို့ built-in icon URL
 * (Admin UI ၏ မူလ တန်ဖိုး) ဖြစ်နေလျှင် တိတ်တဆိတ် ④ (အစိမ်းရောင် built-in badge — မတူသော အမှတ်တံဆိပ်)
 * သို့ ကျသွားခဲ့သည် — website တွင် logo မှန်၊ PDF တွင် မှား ဖြစ်နေခဲ့သည်။
 *
 * @param {string|null} logoUrl — settings `logo` တန်ဖိုး
 * @returns {Promise<Buffer|null>} — PNG buffer (PDF ထဲ embed လုပ်ရန်) သို့မဟုတ် null
 */
export async function logoForPdf(logoUrl) {
  const url = String(logoUrl || '');

  // ① Admin upload — /uploads/brand/<file>
  const up = /^\/uploads\/brand\/([^/]+)$/.exec(url);
  if (up) {
    const p = path.join(UPLOAD_DIR, 'brand', up[1]);
    if (fs.existsSync(p)) {
      const png = await pngFromLogo(fs.readFileSync(p));
      if (png) return png;
    }
    const dbBuf = await readLogoFromDb(up[1]);
    if (dbBuf) {
      const png = await pngFromLogo(dbBuf);
      if (png) return png;
    }
  }

  // ② built-in client icon — /icons/<file> → client/public/icons/<file>
  const ic = /^\/icons\/([^/]+)$/.exec(url);
  if (ic) {
    const p = path.resolve(__dirname, '../../../client/public/icons', ic[1]);
    if (fs.existsSync(p)) {
      const png = await pngFromLogo(fs.readFileSync(p));
      if (png) return png;
    }
  }

  // ③ URL က မရ/တစ်ခြား prefix ဖြစ်နေလျှင် — DB logo_data (admin တင်ထားသည့် ပုံ)
  const dbPng = await pngFromLogo(await logoDataFromDb());
  if (dbPng) return dbPng;

  // ④ Fallback — Admin က logo မတင်ရသေးလျှင် built-in UMTK logo (SVG → PNG) ကို သုံးသည်
  // (report PDF / manual PDF / property PDF — အားလုံးတွင် logo ပါဝင်စေရန်)
  if (fs.existsSync(DEFAULT_LOGO_PATH)) {
    return await pngFromLogo(fs.readFileSync(DEFAULT_LOGO_PATH));
  }
  return null;
}
