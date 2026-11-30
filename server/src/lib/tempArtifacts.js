// ============================================================
// 🗂️ Temp artifacts — ဖန်တီးထားသော ဖိုင်များအားလုံး (backup ZIP · PDF · report · restore upload)
//    ကို **disk** ပေါ်တွင်သာ ခဏ ထားပြီး အသုံးပြုပြီးချင်း ဖျက်သည်။
// ------------------------------------------------------------
//  ရည်ရွယ်ချက် (2026-10-14 — production OOM ဖြစ်ပြီးနောက်):
//   ① app သည် RAM ပေါ်တွင် "အလုပ်လုပ်ရန်" သာ သုံးရမည် — ဖန်တီးထားသော **data** ကို
//      RAM ထဲ စုမထားရ (ဖိုင်ကြီးများကို disk မှတစ်ဆင့် stream လုပ်သည်)။
//   ② ဖိုင်တစ်ခု ဖန်တီးတိုင်း **အသုံးပြုပြီးချင်း ဖျက်သည်** (backup ကို cloud သို့ ပို့ပြီးချင်း၊
//      PDF/report ကို client သို့ ပို့ပြီးချင်း)။
//   ③ crash/ကွက်ကျန်ခဲ့သော ဖိုင်များကို sweeper က အလိုအလျောက် ရှင်းသည် —
//      **သတ်မှတ်ထားသော temp folder အတွင်းကိုသာ** ထိသည် (uploads/ သို့ DB ကို လုံးဝ မထိ)။
//
//  ⚠️ ဤ module သည် `UPLOAD_DIR` (user တင်ထားသော ပုံ/ဗီဒီယို/စာရွက် — DB က ကိုးကားထားသည်)
//     ကို **လုံးဝ မထိပါ**။ ဤနေရာမှ ဖျက်သည့် အရာများသည် ပြန်ဖန်တီးလို့ရသော ဖိုင်များ သာ ဖြစ်သည်။
// ============================================================
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveTempDir } from './paths.js';

/** ဖန်တီးထားသော ဖိုင်များအားလုံး ဝင်သည့် တစ်ခုတည်းသော ဖိုဒါ (default `os.tmpdir()/umtk-tmp` · `TEMP_DIR` env ဖြင့် ပြောင်းနိုင်) */
export const TEMP_ROOT = resolveTempDir(process.env, process.cwd(), path.join(os.tmpdir(), 'umtk-tmp'));

/** ဖိုဒါရှိကြောင်း သေချာစေ (mode 0700 — backup/client စာရွက်များ ပါနိုင်သဖြင့် အခြားသူ မဖတ်နိုင်ရ) */
export function ensureTempRoot() {
  try { fs.mkdirSync(TEMP_ROOT, { recursive: true, mode: 0o700 }); } catch { /* ရှိပြီးသား / ခွင့်ပြုချက် */ }
  return TEMP_ROOT;
}

/** ထူးခြားသော temp လမ်းကြောင်း တစ်ခု (ဖိုင်ကို မဖန်တီးသေး — caller က ရေးမည်) */
export function newTempPath(ext = '', tag = 'tmp') {
  ensureTempRoot();
  const rand = crypto.randomBytes(6).toString('hex');
  return path.join(TEMP_ROOT, `${tag}-${process.pid}-${Date.now()}-${rand}${ext}`);
}

/** best-effort ဖျက်ခြင်း — မအောင်လျှင်လည်း မပေါက်စေရ */
export function safeUnlink(p) {
  if (!p) return;
  try { fs.unlinkSync(p); } catch { /* မရှိတော့ / ဖျက်လို့မရ — sweeper က နောက်မှ ရှင်းမည် */ }
}

/** ဖိုဒါအပါအဝင် best-effort ဖျက်ခြင်း (restore temp များအတွက်) */
export function safeRm(p) {
  if (!p) return;
  try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best-effort */ }
}

/**
 * ဖိုင်၏ ထိပ်ပိုင်း n byte ကို disk မှ ဖတ်သည် (RAM ထဲ ဖိုင်တစ်ခုလုံး မဖတ်)။
 * magic-byte စစ်ရန် သုံးသည် (multer diskStorage တွင် `file.buffer` မရှိတော့သဖြင့်)။
 * @returns {Buffer}
 */
export function readHeadBytes(filePath, n = 16) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(n);
    const read = fs.readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, read);
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

/**
 * ဖိုင်တစ်ခုကို response သို့ stream ဖြင့် ပို့ပြီး **အမြဲ ဖျက်သည်** (အောင်သည်/ကျသည်ပါစေ၊
 * client က ကြားဖြတ် ရပ်လျှင်ပါ)။
 */
export async function streamFileAndDelete(res, filePath, { filename = null, contentType = null } = {}) {
  try {
    const size = fs.statSync(filePath).size;
    if (contentType) res.setHeader('Content-Type', contentType);
    if (filename) res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(size)); // header တန်ဖိုးသည် string ဖြစ်ရမည်
    await new Promise((resolve) => {
      const rs = fs.createReadStream(filePath);
      rs.once('error', () => { try { res.destroy(); } catch { /* ignore */ } resolve(); });
      res.once('close', () => { rs.destroy(); resolve(); });
      rs.once('end', resolve);
      rs.pipe(res);
    });
  } finally {
    safeUnlink(filePath);
  }
}

/**
 * ကွက်ကျန်ခဲ့သော temp ဖိုင်များကို ရှင်းသည်။
 * ⚠️ `TEMP_ROOT` အတွင်းနှင့် အဟောင်း code က os.tmpdir() တွင် ထားခဲ့သော `full-backup_*` ဖိုင်များကိုသာ
 * ထိသည် — uploads/ · DB · /opt/realestate-backups တို့ကို လုံးဝ မထိပါ။
 */
export async function sweepTempArtifacts({ maxAgeMs = 6 * 60 * 60 * 1000, log = false } = {}) {
  const cutoff = Date.now() - maxAgeMs;
  let removed = 0;
  const roots = [ensureTempRoot()];

  for (const root of roots) {
    let names = [];
    try { names = fs.readdirSync(root); } catch { continue; }
    for (const name of names) {
      const p = path.join(root, name);
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (!st.isDirectory() && st.size === 0 && st.mtimeMs >= cutoff) continue;
      if (st.mtimeMs >= cutoff) continue; // လက်ရှိ အသုံးပြုနေဆဲ ဖြစ်နိုင်
      try {
        if (st.isDirectory()) fs.rmSync(p, { recursive: true, force: true });
        else fs.unlinkSync(p);
        removed++;
      } catch { /* best-effort */ }
    }
  }

  // အဟောင်း code က os.tmpdir() တွင် ထားခဲ့သည့် full-backup temp (.part) များ
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      if (!name.startsWith('full-backup_')) continue;
      const p = path.join(os.tmpdir(), name);
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (!st.isFile() || st.mtimeMs >= cutoff) continue;
      try { fs.unlinkSync(p); removed++; } catch { /* best-effort */ }
    }
  } catch { /* os.tmpdir() ဖတ်လို့မရ */ }

  if (log && removed) console.log(`[temp] swept ${removed} stale artifact(s)`);
  return { removed, root: TEMP_ROOT };
}

let sweepTimer = null;

/**
 * boot ချိန်တွင် တစ်ကြိမ် + နောက်ပိုင်း အချိန်မှန် ရှင်းရန် (server ကို အသက်မရှင်စေရန် unref)
 *
 * @param {object} [opts]
 * @param {(fn: Function) => Function} [opts.wrap] — boot ချိန် run နှင့် timer tick တိုင်းကို
 *        ပတ်ပေးသည် (index.js က scheduler leader-lock ဖြင့် ပတ်ရန် ပေးသည် ·
 *        instance ၂ ခု ဖွင့်လျှင် sweep က တစ်ခုတည်း run စေရ)
 */
export function startTempSweeper({ intervalMs = 3 * 60 * 60 * 1000, maxAgeMs = 6 * 60 * 60 * 1000, wrap = null } = {}) {
  const sweep = () => sweepTempArtifacts({ maxAgeMs, log: true });
  const run = wrap ? wrap(sweep) : sweep;
  run().catch(() => {});
  if (sweepTimer) clearInterval(sweepTimer);
  sweepTimer = setInterval(() => { run().catch(() => {}); }, intervalMs);
  sweepTimer.unref?.();
  return sweepTimer;
}
