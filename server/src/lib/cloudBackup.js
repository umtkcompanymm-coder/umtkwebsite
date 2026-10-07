// Cloud Backup — backup ဖိုင်ကို Telegram channel / MEGA cloud သို့ ပို့ခြင်း
// (Google Cloud Console / OAuth Client ID မလို — Telegram bot token နှင့် MEGA account သာ လို)
//
// ဆက်တင် (settings ဇယား — admin သာ မြင် · public သို့ မပေါက်):
//   tg_enabled '0'|'1'  ·  tg_token (bot token)  ·  tg_chat_id (channel/chat id)
//   mega_enabled '0'|'1'  ·  mega_email  ·  mega_password  ·  mega_folder
//   cloud_status — JSON { telegram: {ok,at,error}, mega: {...} } — နောက်ဆုံး ရလဒ်
import fs from 'fs';
import { Readable } from 'stream';
import { query, q1 } from '../db.js';
import { Storage } from 'megajs';
// 🔐 M-5 — settings ထဲ စာဝှက်ထားသော tg_token / mega_password ဖြည်ရန်
import { decryptSecretsInPlace } from './secretCrypto.js';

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

export async function uploadTelegram(token, chatId, buf, filename) {
  const form = new FormData();
  // full backup (ZIP) အတွက် application/zip · သာမန် JSON backup အတွက် application/json
  const mime = String(filename || '').endsWith('.zip') ? 'application/zip' : 'application/json';
  form.append('chat_id', String(chatId));
  form.append('document', new Blob([buf], { type: mime }), filename);
  const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60000),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.description || `Telegram HTTP ${res.status}`);
  return data;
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

export async function uploadMega(cfg, buf, filename) {
  const storage = await megaStorage(cfg);
  // ✅ session reuse — upload ပြီးရင် storage ကို မပိတ်တော့ (နောက်တစ်ခါ ပြန်သုံးမယ်)
  const folder = await ensureMegaFolder(storage, cfg.mega_folder || 'umtk-backups');
  // ⚠️ megajs ရဲ့ upload(opt, source) — folder ကို options.target အဖြစ် ပေးရမည်
  const up = storage.upload({ name: filename, size: buf.length, target: folder });
  await new Promise((resolve, reject) => {
    // ⚠️ fix (2026-10-04) — megajs သည် stream chunk များကို **နေရာတွင်တင် (in-place)** စာဝှက်သည်။
    // caller ၏ buffer ကို တိုက်ရိုက် pipe လုပ်လျှင် ထို buffer ပျက်သွားသည် → backup ZIP ကို
    // browser သို့ ပြန်ပို့သော `/api/backup/create-download` ၏ ဖိုင် ပျက်သည်
    // (စစ်ဆေးချက် — pushCloudContent အပြီး first4: 504b0304 → ciphertext · MEGA ပိတ်လျှင် မပျက်)။
    // ထို့ကြောင့် မိတ္တူ (copy) ဖြင့်သာ pipe လုပ်သည် — caller ၏ buffer လုံခြုံသည်။
    Readable.from([Buffer.from(buf)]).pipe(up);
    up.once('error', reject);
    up.once('complete', resolve);
  });
}

// ---------------- Cloud သို့ ပို့ခြင်း (core) ----------------
// ဖွင့်ထားသော service (Telegram/MEGA) များသို့ buffer upload — မအောင်လျှင်လည်း
// caller (backup ဖန်တီးခြင်း) မပျက်စေရ (errors ကို cloud_status ထဲ မှတ်သည်)
export async function pushCloudContent(buf, filename) {
  let cfg;
  try { cfg = await cloudConfig(); } catch (e) { console.error('[cloud-backup] config read failed:', e.message); return; }

  let prev = {};
  try { prev = JSON.parse(cfg.cloud_status || '{}'); } catch { prev = {}; }
  const status = { ...prev };

  if (cfg.tg_enabled === '1' && cfg.tg_token && cfg.tg_chat_id) {
    try {
      await uploadTelegram(cfg.tg_token, cfg.tg_chat_id, buf, filename);
      status.telegram = { ok: true, at: new Date().toISOString(), error: '' };
    } catch (e) {
      status.telegram = { ok: false, at: new Date().toISOString(), error: String(e.message || e).slice(0, 300) };
      console.error('[cloud-backup] telegram upload failed:', e.message);
    }
  }

  if (cfg.mega_enabled === '1' && cfg.mega_email && cfg.mega_password) {
    try {
      await uploadMega(cfg, buf, filename);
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
export async function pushBackup(filePath, filename) {
  const buf = fs.readFileSync(filePath);
  return pushCloudContent(buf, filename);
}
