// ============================================================
//  📁 ဖိုင်/ဖိုဒါ တည်နေရာ — env ဖြင့် ပြောင်းနိုင်သည် (B5 · shared storage)
// ------------------------------------------------------------
//  ပြဿနာ (2026-11-28 အထိ): `uploads/` တည်နေရာကို ဖိုင် ၃ ခုတွင် **hardcode**
//  ထားခဲ့သည် — `middleware/upload.js` (`../../uploads`) · `index.js`
//  (`../uploads`) · `routes/public.js` (`../../uploads`) — ထို့ကြောင့်
//  `UPLOAD_DIR` env ထားလျှင်လည်း (`routes/ai.js` ကသာ ဖတ်ခဲ့သည်) ဖိုင်
//  တင်သည့်နေရာ · ဖတ်သည့်နေရာ · `/uploads` static နေရာ သုံးခု ကွဲသွားသည်။
//
//  ယခု — တစ်နေရာတည်းမှ ဆုံးဖြတ်သည်။ instance ၂ ခု (3001 + 3002) ဖွင့်ရန်
//  `uploads/` ကို **shared volume/NFS** သို့ ရွှေ့ပြီး နှစ်ခုလုံးတွင်
//  `UPLOAD_DIR=/mnt/shared/uploads` (သို့ ရွှေ့ထားသည့် လမ်း) ထားရုံပါ။
//
//  ⚠️ `UPLOAD_DIR` ကို **တစ်ခုတည်းသော instance** တွင် ပြောင်းလျှင်လည်း ရသည် —
//  ရွှေ့ပြီးသား ဖိုင်များကို လက်ဖြင့် copy လုပ်ရမည် (runbook တွင် ရေးထားသည်)။
// ============================================================
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** `server/` ဖိုဒါ (default `uploads/` သည် ဤအောက်တွင်) */
export const SERVER_ROOT = path.resolve(__dirname, '../..');

/**
 * `UPLOAD_DIR` ကို ဖြေရှင်းသည် — မ ထားလျှင် `server/uploads` (ယခင်အတိုင်း)။
 * နှိုင်းရ လမ်း (`uploads` · `../shared/uploads`) ကို **cwd** အပေါ် ဆက်တွဲသည်
 * (`npm start` ကို `server/` မှ run သဖြင့် ယခင် အပြုအမူ မ ပြောင်း)။
 * @param {Record<string,string|undefined>} [env]
 * @param {string} [cwd]
 */
export function resolveUploadDir(env = process.env, cwd = process.cwd()) {
  const raw = String(env.UPLOAD_DIR || '').trim();
  if (!raw) return path.join(SERVER_ROOT, 'uploads');
  return path.resolve(cwd, raw);
}

/** တစ်ကြိမ်တည်း တွက်ပြီး module အားလုံး ရှယ်သုံးသည့် တန်ဖိုး */
export const UPLOAD_DIR = resolveUploadDir();

/** uploads/<kind> ဖိုဒါများ ရှိကြောင်း သေချာစေရန် */
export const UPLOAD_KINDS = ['photo', 'video', 'document'];
export function ensureUploadDir(dir = UPLOAD_DIR) {
  fs.mkdirSync(dir, { recursive: true });
  for (const k of UPLOAD_KINDS) fs.mkdirSync(path.join(dir, k), { recursive: true });
  return dir;
}

/**
 * ယာယီ ဖိုင် (backup ZIP · xlsx · PDF ကြားခံ) တည်နေရာ။
 * default — `os.tmpdir()/umtk-tmp` (per-instance ဖြစ်ခြင်း မှန်သည် — ဖိုင်က
 * request တစ်ခုအတွင်းသာ ရှိသည်) · `TEMP_DIR` ဖြင့် ပြောင်းနိုင်သည်။
 * @param {Record<string,string|undefined>} [env]
 * @param {string} [cwd]
 * @param {string} [fallback] — `os.tmpdir()` ကဲ့သို့ default
 */
export function resolveTempDir(env = process.env, cwd = process.cwd(), fallback = '') {
  const raw = String(env.TEMP_DIR || '').trim();
  if (!raw) return fallback || path.join(SERVER_ROOT, 'tmp');
  return path.resolve(cwd, raw);
}
