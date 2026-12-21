import fs from 'fs';

import path from 'path';

import { Writable } from 'stream';

import crypto from 'crypto';

import { ZipWriter, ZipReader, BlobReader, Uint8ArrayWriter, TextReader, configure } from '@zip.js/zip.js/index-native.js';

configure({ useWebWorkers: false });

import { query as dbQuery } from '../db.js';

import { UPLOAD_DIR } from './paths.js';

import { newTempPath } from './tempArtifacts.js';

let TABLES = [];

let computeBackupIntegrityFn = null;

let queryFn = dbQuery;

export function configureBackupCreate({ tables, computeBackupIntegrity, query } = {}) {
  if (Array.isArray(tables)) TABLES = tables;
  if (typeof computeBackupIntegrity === 'function') computeBackupIntegrityFn = computeBackupIntegrity;
  if (typeof query === 'function') queryFn = query;
}

function computeBackupIntegrity(data) {
  if (typeof computeBackupIntegrityFn === 'function') return computeBackupIntegrityFn(data);
  return null;
}

// (rel = uploads/ နှင့် ဆက်စပ်သော လမ်းကြောင်း · thumbnails (thumb-*.webp) ပါ ပါဝင်သည်)

export function collectUploadFiles() {

  const out = [];

  if (!fs.existsSync(UPLOAD_DIR)) return out;

  const walk = (dir, rel) => {

    let entries = [];

    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }

    for (const e of entries) {

      const abs = path.join(dir, e.name);

      const r = rel ? `${rel}/${e.name}` : e.name;

      if (e.isDirectory()) walk(abs, r);

      else if (e.isFile()) {

        let size = 0;

        try { size = fs.statSync(abs).size; } catch {}

        out.push({ rel: `uploads/${r}`, abs, size });

      }

    }

  };

  walk(UPLOAD_DIR, '');

  return out;

}



// Full backup ZIP တည်ဆောက်ခြင်း — ⚠️ temp **ဖိုင်သို့ stream ရေးသည်** (RAM ထဲ လုံးဝ မဆောက်) —

// 1) DB dump (ဇယား ၂၁ ခုလုံး — activity_logs အပါအဝင်) → backup.json

// 2) uploads/ အောက်ရှိ ဖိုင်အစစ်အားလုံး (photo/video/document/brand) → uploads/…

// 3) manifest.json (အသေးစိတ်) → ZIP ထဲ ထည့်

// 4) password ပေးထားလျှင် WinZIP AES-256 ဖြင့် ကာကွယ် (zip.js) — မပေးလျှင် ကာကွယ်မှုမရှိ

//

// 🚨 OOM ကာကွယ်ချက် (2026-10-14) — ယခင် အကောင်အထည်ဖော်မှုသည် ZIP တစ်ခုလုံးကို

// `Uint8ArrayWriter` ဖြင့် RAM ထဲ ဆောက်ပြီး `Buffer.from(uint8)` ဖြင့် ထပ်ကူး၊ Telegram ပို့ရန်

// `new Blob([buf])` ဖြင့် နောက်တစ်ကြိမ် ထပ်ကူးခဲ့သည်။ media 752 MB ရှိသော server တွင်

// peak ~3.5 GB ဖြစ်၍ kernel OOM killer က process ကို သတ်ခဲ့သည် (2026-10-14 — ၅ ကြိမ်)။

// ယခု — ZIP ကို `Writable.toWeb(fs.createWriteStream(...))` သို့ တိုက်ရိုက် stream ရေးပြီး

// ဖိုင်တစ်ခုချင်းကို `fs.openAsBlob()` ၏ file-backed Blob အဖြစ် chunk အလိုက် ဖတ်သည် —

// ထို့ကြောင့် RAM အသုံးသည် media အရွယ်အစားနှင့် မတိုးတော့ပါ။

// ဖိုင်သည် `lib/tempArtifacts.js` ၏ `umtk-tmp` ဖိုဒါ (mode 0700 — client စာရွက်စာတမ်းများ ပါနိုင်သဖြင့်)

// ထဲတွင် ခေတ္တ ရှိပြီး caller က အသုံးပြုပြီးချင်း ဖျက်သည် — `server/backups/` ထဲ လုံးဝ မဝင်ပါ (cloud-first မူ မပြောင်း)။

// crash/ကွက်ကျန်ခဲ့လျှင်လည်း temp sweeper က အလိုအလျောက် ရှင်းသည်။

export async function buildFullZipFile({ note = '', password = '', nameToken = null, attemptAt = null } = {}) {

  // 🔐 Package B — fail-closed: backup encryption is mandatory. Never create or
  // stream an unencrypted full backup, even when the key/password is missing.
  if (!String(password || '').trim()) {
    const err = new Error('Backup encryption is required, but no ZIP password is available');
    err.status = 503;
    throw err;
  }
  // The stamp MUST be derived from the immutable persisted attempt timestamp,
  // not the wall clock, so retries/restarts after a crash produce the exact
  // same filename. Falls back to the current clock only when no attempt
  // timestamp is supplied (manual /create path).
  const stampSource = attemptAt ? new Date(attemptAt) : new Date();
  const stamp = Number.isNaN(stampSource.getTime())
    ? new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
    : stampSource.toISOString().replace(/[:T]/g, '-').slice(0, 19);
  // Derive a collision-resistant (>=128-bit) token from the stable logical
  // attempt identity so the remote MEGA object cannot be confused with an
  // unrelated file that happens to share the same timestamp and size.
  let tokenSuffix = '';
  if (nameToken) {
    try { tokenSuffix = '_' + crypto.createHash('sha256').update(String(nameToken)).digest('hex').slice(0, 32); } catch { tokenSuffix = ''; }
  }
  const filename = nameToken
    ? `full-backup_${stamp}_${tokenSuffix.slice(1)}.zip`
    : `full-backup_${stamp}.zip`;

  const data = {};

  for (const t of TABLES) {

    // 📦 backup သည် ဇယား **အားလုံး** လိုသည် (LIMIT ထည့်လျှင် backup မ ပြည့် · restore တွင် ဒေတာ ပျောက်)

    const rows = await queryFn(`SELECT * FROM ${t} /* arch:full-scan */`);

    data[t] = rows.rows;

  }

  const files = collectUploadFiles();

  const created_at = new Date().toISOString();

  // 🗂️ ဖန်တီးထားသော ZIP သည် `umtk-tmp` ထဲတွင်သာ ခဏ ရှိပြီး upload ပြီးချင်း ဖျက်သည်

  // (ဖိုင် အမည်တွင် pid + ms + random ပါသဖြင့် backup ၂ ခု တစ်ပြိုင်နက် run လျှင်လည်း မတိုက်မိ)

  const tmpPath = newTempPath('.zip', 'full-backup');

  const zipWriter = new ZipWriter(Writable.toWeb(fs.createWriteStream(tmpPath, { mode: 0o600 })), password ? { password } : {});

  try {

    const integrity = computeBackupIntegrity(data);

    await zipWriter.add('backup.json', new TextReader(JSON.stringify({ app: 're-app', version: 1, created_at, note, data, ...(integrity ? { integrity: { algorithm: 'hmac-sha256', digest: integrity } } : {}) }, null, 1)));

    await zipWriter.add('manifest.json', new TextReader(JSON.stringify({

      app: 're-app', type: 'full', created_at, note, encrypted: !!password,

      tables: TABLES.length, media_files: files.length, media_bytes: files.reduce((n, f) => n + f.size, 0),

    }, null, 1)));

    for (const f of files) {

      try {

        // BlobReader + openAsBlob — ဖိုင်တစ်ခုလုံးကို RAM ထဲ မဖတ်တော့ပါ (chunk အလိုက် ဆွဲသည်)

        await zipWriter.add(f.rel, new BlobReader(await fs.openAsBlob(f.abs)));

      } catch { /* ဖိုင် ပျောက်နေလျှင် ကျော် */ }

    }

    await zipWriter.close();

  } catch (e) {

    try { fs.unlinkSync(tmpPath); } catch {}

    throw e;

  }

  return { path: tmpPath, filename, size: fs.statSync(tmpPath).size, media_files: files.length, encrypted: !!password };

}
