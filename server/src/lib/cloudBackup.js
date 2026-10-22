// Cloud Backup — backup ဖိုင်ကို Telegram channel / MEGA cloud သို့ ပို့ခြင်း
// (Google Cloud Console / OAuth Client ID မလို — Telegram bot token နှင့် MEGA account သာ လို)
//
// ဆက်တင် (settings ဇယား — admin သာ မြင် · public သို့ မပေါက်):
//   tg_enabled '0'|'1'  ·  tg_token (bot token)  ·  tg_chat_id (channel/chat id)
//   mega_enabled '0'|'1'  ·  mega_email  ·  mega_password  ·  mega_folder
//   cloud_status — JSON { telegram: {ok,at,error}, mega: {...} } — နောက်ဆုံး ရလဒ်
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pipeline } from 'stream/promises';
import { query, q1 } from '../db.js';
import { Storage } from 'megajs';
// 🔐 M-5 — settings ထဲ စာဝှက်ထားသော tg_token / mega_password ဖြည်ရန်
import { decryptSecretsInPlace } from './secretCrypto.js';

// ⚠️ public Telegram Bot API ၏ sendDocument ကန့်သတ်ချက် (50 MB)။
// ဤထက် ကြီးသော ဖိုင်ကို ပို့လျှင် အမြဲ "Request Entity Too Large" ဖြင့် ကျသည် —
// ထို့ကြောင့် မပို့မီ စစ်သည် (အလကား RAM/bandwidth မကုန်စေရ — OOM ကာကွယ်ချက်)။
// local Bot API server (telegram-bot-api --local) သုံးလျှင် 2 GB အထိ ရသည် — ထိုအခါ ဤတန်ဖိုး တင်ပါ။
const TELEGRAM_MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
// ✂️ ကန့်သတ်ချက် ကျော်သော ဖိုင်များကို အပိုင်း ခွဲပို့သည် — အပိုင်း တစ်ခုစီကို 49 MB ထား၍
// 50 MB ကန့်သတ်ချက် အောက် ခိုင်မာစွာ ရှိနေစေရန် ၁ MB အနားသတ် ချန်ထားသည်။
const TELEGRAM_PART_BYTES = 49 * 1024 * 1024;
// အပိုင်း အရေအတွက် အများဆုံး (~4.9 GB) — မရပ်တန့်ဘဲ ပို့နေခြင်း မဖြစ်စေရ
const TELEGRAM_MAX_PARTS = 100;
const mb = (n) => (n / (1024 * 1024)).toFixed(1);

const CFG_KEYS = [
  'tg_enabled', 'tg_token', 'tg_chat_id',
  'mega_enabled', 'mega_email', 'mega_password', 'mega_folder',
  'cloud_status',
];

export async function cloudConfig() {
  const cfg = {
    tg_enabled: '0', tg_token: '', tg_chat_id: '',
    mega_enabled: '0', mega_email: '', mega_password: '', mega_folder: 'umtk-backups',
    cloud_status: '',
  };
  try {
    const rows = await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [CFG_KEYS]);
    for (const r of rows.rows) cfg[r.key] = r.value;
  } catch { /* settings table missing / startup race — defaults */ }
  // 🔐 M-5 — စာဝှက်ထားလျှင် ပြန်ဖြည် (legacy plaintext မထိ)
  decryptSecretsInPlace(cfg);
  return cfg;
}

// ဖွင့်ထားပြီး ပြည့်စုံသော cloud destination ရှိသလား (auto-backup run ရန်/မရန် စစ်ရန်)
export function hasCloudDestination(cfg) {
  return (cfg.tg_enabled === '1' && cfg.tg_token && cfg.tg_chat_id)
    || (cfg.mega_enabled === '1' && cfg.mega_email && cfg.mega_password);
}

const setSetting = (key, value) =>
  q1(`INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value]);

// ---------------- Telegram (Bot API — sendMessage / sendDocument) ----------------
export async function sendTelegramMessage(token, chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: String(chatId), text }),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.description || `Telegram HTTP ${res.status}`);
  return data;
}

// ⚠️ ယခင် ဗားရှင်းသည် ဖိုင် buffer တစ်ခုလုံးကို `new Blob([buf])` ဖြင့် RAM ထဲ ထပ်ကူးခဲ့သည်
// (761 MB ဖိုင် → 761 MB ထပ်ပို)။ ယခု — `fs.openAsBlob()` ၏ file-backed Blob သုံး၍
// undici က ဖိုင်မှ တိုက်ရိုက် stream ဖြင့် ပို့သဖြင့် RAM အသုံး နည်းသည်။
export async function uploadTelegramFile(token, chatId, filePath, filename, caption = '') {
  const form = new FormData();
  // full backup (ZIP) အတွက် application/zip · သာမန် JSON backup အတွက် application/json
  // (အပိုင်း အမည်က `file.zip.part01of16` ဖြစ်သဖြင့် `.zip` ပါမပါ စစ်သည် — icon မှန်‌စေရ)
  const mime = String(filename || '').includes('.zip') ? 'application/zip' : 'application/json';
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', String(caption).slice(0, 1000));
  form.append('document', await fs.openAsBlob(filePath, { type: mime }), filename);
  const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
    method: 'POST',
    body: form,
    // 50 MB အထိ တင်ရန် 60 စက္ကန့် မလုံငံနိုင် — ၅ မိနစ် (upload ရပ်နေလျှင် timeout ဖြင့် ပြတ်ရန်)
    signal: AbortSignal.timeout(300000),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.description || `Telegram HTTP ${res.status}`);
  return data;
}

// ✂️ ဖိုင်၏ `start`–`end` အပိုင်းကို temp ဖိုင် တစ်ခုအဖြစ် ရေး (stream — RAM ထဲ မ ဖတ်ရ)
// ⚠️ ဖိုင် တစ်ခုလုံးကို အပိုင်း အားလုံး တစ်ပြိုင်နက် မခွဲပါ — တစ်ချိန်လျှင် အပိုင်း တစ်ခု (49 MB)
// သာ disk ပေါ် ရှိ၍ backup temp ဖိုင်နှင့် တွဲပြီး disk မ ပြည့်စေရ။
async function writeFileSlice(filePath, start, end, destPath) {
  await pipeline(fs.createReadStream(filePath, { start, end: end - 1 }), fs.createWriteStream(destPath));
  return end - start;
}

// ဖိုင်ကို `maxBytes` အပိုင်း အားလုံး အဖြစ် ခွဲပြီး ပြန်ပေးသည် (ခေါ်သူက ရှင်းရမည်) —
// upload လုပ်ငန်းစဉ်တွင် ဤ function ကို မ သုံးပါ (တစ်ချိန်လျှင် တစ်ပိုင်းသာ ရေး၍ ပို့သည်)
export async function splitFileToParts(filePath, maxBytes) {
  const { size } = await fs.promises.stat(filePath);
  const parts = [];
  for (let start = 0, i = 1; start < size; start += maxBytes, i += 1) {
    const end = Math.min(start + maxBytes, size);
    const p = path.join(os.tmpdir(), `umtk-tgpart-${process.pid}-${Date.now()}-${i}.bin`);
    parts.push({ path: p, size: await writeFileSlice(filePath, start, end, p) });
  }
  return parts;
}

// အပိုင်း အမည် — အစီအစဉ် မှန်၍ ပြန်ပေါင်းရလွယ်စေရ (`file.zip.part01of16`)
// (PC တွင် `cat "file.zip.part"* > file.zip` ဖြင့် ပြန်ပေါင်းနိုင်သည်)
export function telegramPartName(filename, index, total) {
  const width = Math.max(2, String(total).length);
  const pad = (n) => String(n).padStart(width, '0');
  return `${filename}.part${pad(index)}of${pad(total)}`;
}

// 📨 ဖိုင်တစ်ခုကို Telegram သို့ ပို့ — ကန့်သတ်ချက် ကျော်လျှင် အပိုင်း ခွဲ၍ အစီအစဉ် လိုက် ပို့သည်။
// ပြန်ပေးချက် — `{ parts, size }` · မအောင်မြင်လျှင် throw (ဘယ် အပိုင်း ကျသည်ကို ပြ)
export async function uploadTelegramDocument(token, chatId, filePath, filename, {
  maxBytes = TELEGRAM_MAX_DOCUMENT_BYTES,
  partBytes = TELEGRAM_PART_BYTES,
  maxParts = TELEGRAM_MAX_PARTS,
} = {}) {
  const { size } = await fs.promises.stat(filePath);
  if (size <= maxBytes) {
    await uploadTelegramFile(token, chatId, filePath, filename);
    return { parts: 1, size };
  }

  const total = Math.ceil(size / partBytes);
  if (total > maxParts) {
    throw new Error(`ဖိုင် ${mb(size)} MB — အပိုင်း ${total} ခု လိုသည် (အများဆုံး ${maxParts}) · MEGA သို့မဟုတ် local Bot API server သုံးပါ`);
  }

  // အသိပေး စာ (best-effort) — ဘယ်လို ပြန်ပေါင်းရမည် ကို channel ထဲ မှတ်ထားရန်
  try {
    await sendTelegramMessage(token, chatId,
      `📦 ${filename} — ${mb(size)} MB\nTelegram Bot API ကန့်သတ်ချက် 50 MB ကြောင့် အပိုင်း ${total} ခု ဖြင့် ပို့သည်။\nပြန်ပေါင်းရန် — အပိုင်း အားလုံး download ပြီး 7-Zip (သို့) terminal တွင် cat "${filename}.part"* > "${filename}"`);
  } catch { /* စာ မပို့နိုင်လည်း ဖိုင် ပို့မှုကို မ ရပ်ရ */ }

  // တစ်ပိုင်း ရေး → ပို့ → ဖျက် → နောက်တစ်ပိုင်း (disk ပေါ် တစ်ချိန်လျှင် ၄၉ MB သာ)
  for (let i = 0; i < total; i += 1) {
    const start = i * partBytes;
    const end = Math.min(start + partBytes, size);
    const name = telegramPartName(filename, i + 1, total);
    const partPath = path.join(os.tmpdir(), `umtk-tgpart-${process.pid}-${Date.now()}-${i + 1}.bin`);
    try {
      const partSize = await writeFileSlice(filePath, start, end, partPath);
      await uploadTelegramFile(token, chatId, partPath, name, `📦 ${name} · ${mb(partSize)} MB`);
    } catch (e) {
      throw new Error(`အပိုင်း ${i + 1}/${total} မအောင်ပါ — ${e.message || e}`);
    } finally {
      // ✅ ပို့ပြီး/မအောင် ဖြစ်ပါစေ ထို အပိုင်း temp ဖိုင် ချက်ချင်း ဖျက်
      try { fs.unlinkSync(partPath); } catch {}
    }
  }
  return { parts: total, size };
}

// ---------------- MEGA (megajs — account email+password ဖြင့်) ----------------
// mega.nz ချိတ်ဆက်မှုကို timeout ထည့်ထားသည် — network နှေးရင် "ဘာမှမဖြစ်သလို" ရစ်နေမည့်အစား
// 🔄 Session reuse — Storage instance ကို cache ထားပြီး ပြန်သုံးသည်
//    ဒါမှ MEGA က 'suspicious login' ဆိုပြီး temp lock မလုပ်ပါ
let _megaStorage = null;
let _megaStorageKey = '';
let _megaReady = null;

async function megaStorage(cfg, timeoutMs = 30000) {
  if (!cfg.mega_email || !cfg.mega_password) throw new Error('MEGA email + password မဖြည့်ရသေးပါ');
  const key = `${cfg.mega_email}:${cfg.mega_password.slice(0, 4)}`;
  // session ရှိပြီး credentials မပြောင်းရင် ပြန်သုံး
  if (_megaStorage && _megaStorageKey === key && _megaReady) {
    try {
      const storage = await Promise.race([_megaReady, new Promise((_, rej) =>
        setTimeout(() => rej(new Error('MEGA cache timeout')), timeoutMs))]);
      // storage.ready အောင်မြင်ပြီး api ရှိရင် session ကောင်းနေတယ်
      // ⚠️ fix — `close()` ဖြစ်ပြီးသား session (status = 'closed') ကို ပြန်မပေးရ။
      // megajs က upload/find/filter/navigate ခေါ်တိုင်း status !== 'ready' ဆိုလျှင်
      // "storage is not ready" ဖြင့် throw လုပ်သည် (cache stale ဖြစ်နေလျှင် upload အားလုံး ကျ)
      if (storage && storage.status === 'ready' && storage.api && !storage.api.bad) return storage;
    } catch { /* stale — reconnect */ }
  }
  // အသစ်ဖန်တီး
  const storage = new Storage({ email: cfg.mega_email, password: cfg.mega_password, keepalive: true });
  // 🔴 fix — timeout timer ကို ရပ်ရန် handle သိမ်းထားသည်။
  // မရပ်လျှင် — ချိတ်ဆက်မှု **အောင်မြင်ပြီး စက္ကန့် ၃၀** အကြာတွင် timer က `storage.close()` ကို
  // ခေါ်လိုက်သည် → cache ထဲရှိ session သေ → နောက် backup upload အားလုံး
  // `storage is not ready` ဖြင့် ကျ (MEGA စမ်းသပ် ခလုတ် ✅ ပြနေပင်မဲ့ upload မရခဲ့သည့် အကြောင်းရင်း)
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { storage.close(); } catch {}
      reject(new Error(`MEGA ချိတ်ဆက်မှု အချိန်ကုန်သည် (${Math.round(timeoutMs / 1000)} စက္ကန့်) — network/အကောင့် စစ်ပါ`));
    }, timeoutMs);
  });
  try {
    const ready = Promise.race([storage.ready, timeout]);
    _megaStorage = storage;
    _megaStorageKey = key;
    _megaReady = ready;
    const connected = await ready;
    clearTimeout(timer); // ✅ ချိတ်ဆက်ပြီးပါက timer ရပ် (session ကို အသက်ရှင်စေရန်)
    return connected;
  } catch (e) {
    clearTimeout(timer);
    try { storage.close(); } catch {}
    _megaStorage = null;
    _megaReady = null;
    throw e;
  }
}

// Server shutdown တွင် MEGA session ကို ပိတ်ရန်
export function closeMega() {
  if (_megaStorage) { try { _megaStorage.close(); } catch {} _megaStorage = null; _megaReady = null; _megaStorageKey = ''; }
}
// Settings ပြောင်းလျှင် cache ရှင်း (credentials အသစ်ဖြင့် ပြန်ချိတ်ရန်)
export function resetMegaCache() { _megaStorage = null; _megaReady = null; _megaStorageKey = ''; }

async function ensureMegaFolder(storage, name) {
  let folder = storage.root;
  for (const part of String(name || '').split('/').filter(Boolean)) {
    const child = (folder.children || []).find((c) => c.directory && c.name === part);
    folder = child || (await storage.mkdir({ name: part }, folder));
  }
  return folder;
}

export async function testMega(cfg) {
  // ✅ cache ကို မပိတ်ပါနဲ့ — upload တွေက ဒီ session ကိုပဲ ဆက်သုံးမယ်
  const storage = await megaStorage(cfg);
  await ensureMegaFolder(storage, cfg.mega_folder || 'umtk-backups');
  return true;
}

export async function uploadMegaFile(cfg, filePath, filename, size) {
  const storage = await megaStorage(cfg);
  // ✅ session reuse — upload ပြီးရင် storage ကို မပိတ်တော့ (နောက်တစ်ခါ ပြန်သုံးမယ်)
  const folder = await ensureMegaFolder(storage, cfg.mega_folder || 'umtk-backups');
  // ⚠️ megajs ရဲ့ upload(opt, source) — folder ကို options.target အဖြစ် ပေးရမည်
  const up = storage.upload({ name: filename, size, target: folder });
  await new Promise((resolve, reject) => {
    // ⚠️ megajs သည် stream chunk များကို **နေရာတွင်တင် (in-place)** စာဝှက်သည်။
    // ယခင် ကုဒ်သည် ခေါ်သူ၏ buffer ကို တိုက်ရိုက် pipe လုပ်လျှင် ထို buffer ပျက်သွားသဖြင့်
    // `Buffer.from(buf)` ဖြင့် မိတ္တူ ကူးခဲ့ရသည် (761 MB ဖိုင် → 761 MB ထပ်ပို RAM → OOM အကြောင်းရင်း တစ်ခု)။
    // ယခု — ဖိုင်မှ stream ဖြင့် ဖတ်သဖြင့် chunk တစ်ခုချင်းကို အသစ် buffer အဖြစ် ရသည် —
    // ခေါ်သူ၏ မူရင်းဖိုင် မထိခိုက်တော့သဖြင့် မိတ္တူ ကူးရန် မလိုတော့ပါ။
    const rs = fs.createReadStream(filePath);
    rs.once('error', reject);
    rs.pipe(up);
    up.once('error', reject);
    up.once('complete', resolve);
  });
}

// ---------------- Cloud သို့ ပို့ခြင်း (core) ----------------
// ဖွင့်ထားသော service (Telegram/MEGA) များသို့ buffer upload — မအောင်လျှင်လည်း
// caller (backup ဖန်တီးခြင်း) မပျက်စေရ (errors ကို cloud_status ထဲ မှတ်သည်)
export async function pushCloudFile(filePath, filename, size = null) {
  let cfg;
  try { cfg = await cloudConfig(); } catch (e) { console.error('[cloud-backup] config read failed:', e.message); return; }

  // size ပေးမထားလျှင် ဖိုင်မှ တိုက်ရိုက် တိုင်းသည် (RAM ထဲ ဖတ်ရန် မလိုပါ)
  let bytes = size;
  if (bytes === null || bytes === undefined) {
    try { bytes = fs.statSync(filePath).size; } catch { bytes = 0; }
  }

  let prev = {};
  try { prev = JSON.parse(cfg.cloud_status || '{}'); } catch { prev = {}; }
  const status = { ...prev };

  if (cfg.tg_enabled === '1' && cfg.tg_token && cfg.tg_chat_id) {
    try {
      // 50 MB ကျော်လျှင် uploadTelegramDocument ကိုယ်တိုင် အပိုင်း ခွဲပို့သည် (ယခင် — လုံးဝ မ ပို့ဘဲ ကျ)
      const sent = await uploadTelegramDocument(cfg.tg_token, cfg.tg_chat_id, filePath, filename);
      status.telegram = { ok: true, at: new Date().toISOString(), parts: sent.parts, size: sent.size, error: '' };
    } catch (e) {
      status.telegram = { ok: false, at: new Date().toISOString(), error: String(e.message || e).slice(0, 300) };
      console.error('[cloud-backup] telegram upload failed:', e.message);
    }
  }

  if (cfg.mega_enabled === '1' && cfg.mega_email && cfg.mega_password) {
    try {
      await uploadMegaFile(cfg, filePath, filename, bytes);
      status.mega = { ok: true, at: new Date().toISOString(), error: '' };
    } catch (e) {
      status.mega = { ok: false, at: new Date().toISOString(), error: String(e.message || e).slice(0, 300) };
      console.error('[cloud-backup] mega upload failed:', e.message);
    }
  }

  try {
    await setSetting('cloud_status', JSON.stringify(status));
  } catch (e) { console.error('[cloud-backup] status save failed:', e.message); }
}

// ---------------- Local backup ဖိုင်မှ ပို့ရန် (manual backup — createBackup မှ ခေါ်) ----------------
// (ယခင် ကုဒ်သည် `fs.readFileSync` ဖြင့် ဖိုင်တစ်ခုလုံးကို RAM ထဲ ဖတ်ခဲ့သည် — ယခု ဖိုင်မှ တိုက်ရိုက်)
export async function pushBackup(filePath, filename) {
  return pushCloudFile(filePath, filename);
}
