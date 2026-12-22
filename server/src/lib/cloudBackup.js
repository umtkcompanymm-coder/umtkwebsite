// Cloud Backup — backup ဖိုင်ကို Telegram channel / MEGA cloud သို့ ပို့ခြင်း
// (Google Cloud Console / OAuth Client ID မလို — Telegram bot token နှင့် MEGA account သာ လို)
//
// ဆက်တင် (settings ဇယား — admin သာ မြင် · public သို့ မပေါက်):
//   tg_enabled '0'|'1'  ·  tg_token (bot token)  ·  tg_chat_id (channel/chat id)
//   mega_enabled '0'|'1'  ·  mega_email  ·  mega_password  ·  mega_folder
//   cloud_status — JSON { telegram: {ok,at,error}, mega: {...} } — နောက်ဆုံး ရလဒ်
import fs from 'fs';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
import { pipeline } from 'stream/promises';
import { query, q1, createStandaloneClient } from '../db.js';
import { Storage } from 'megajs';
import {
  resolveTelegramMtprotoConfig,
  assertTelegramMtprotoConfig,
  createDefaultTelegramMtprotoClientFactory,
  sendBackupDocument as sendMtprotoBackupDocument,
  normalizeTelegramError,
  getClientFactory,
} from './telegramMtproto.js';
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

export const CLOUD_OUTCOME = {
  CLOUD_PENDING: 'cloud_pending',
  CLOUD_SUCCESS: 'cloud_success',
  PARTIAL_CLOUD_SUCCESS: 'partial_cloud_success',
  ALL_CLOUD_FAILED: 'all_cloud_failed',
  NO_CLOUD_DESTINATION: 'no_cloud_destination',
  CLOUD_AMBIGUOUS: 'cloud_ambiguous',
};

export const CLOUD_STATUS_ADVISORY_LOCK_KEY = 9137421; // fixed key for cloud_status row
export const CLOUD_RECONCILE_ADVISORY_LOCK_KEY = 9137422; // fixed key for cloud claim/status reconciliation
const CLAIM_LEASE_MS = 10 * 60 * 1000;
// Process-instance identity prefix so shutdown only releases claims owned by this instance.
export const CLOUD_OWNER_INSTANCE_ID = `${process.pid}:${crypto.randomUUID()}`;
const activeProviderOperations = new Set();

// 🔒 Advisory lock helpers use a dedicated standalone client. Pooled `query()`
// may return a different connection for each statement, so a session lock taken
// with `query()` is not reliably held or released on the same session. A
// transaction-scoped advisory lock on one dedicated connection is released
// automatically on COMMIT/ROLLBACK or connection loss.
async function withStandaloneAdvisoryTransactionLock(key, fn) {
  const client = createStandaloneClient();
  await client.connect();
  let committed = false;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [String(key)]);
    const result = await fn(client);
    await client.query('COMMIT');
    committed = true;
    return result;
  } catch (e) {
    if (!committed) {
      try { await client.query('ROLLBACK'); } catch {}
    }
    throw e;
  } finally {
    try { await client.end(); } catch {}
  }
}

async function withCloudStatusLock(fn) {
  return withStandaloneAdvisoryTransactionLock(CLOUD_STATUS_ADVISORY_LOCK_KEY, fn);
}

async function withCloudReconcileLock(fn) {
  return withStandaloneAdvisoryTransactionLock(CLOUD_RECONCILE_ADVISORY_LOCK_KEY, fn);
}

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

function attachAmbiguity(error, ambiguous, code) {
  const err = error instanceof Error ? error : new Error(String(error));
  err.ambiguous = ambiguous === true;
  if (code) err.code = err.code || code;
  return err;
}

function telegramMtprotoSecrets(cfg = {}) {
  return [cfg?.tg_token, cfg?.telegram_bot_token, process.env.TELEGRAM_BOT_TOKEN, cfg?.telegram_api_hash, process.env.TELEGRAM_API_HASH, process.env.TELEGRAM_MT_PROTO_SESSION].filter(Boolean);
}

function getTelegramMtprotoFactory() {
  // Test hook: injected factory wins.
  const injected = getClientFactory();
  if (injected) return injected;
  return createDefaultTelegramMtprotoClientFactory();
}

async function uploadTelegramDocumentMtproto(cfg, filePath, filename, {
  randomId,
  attemptId,
  idempotencyKey,
  maxRecoveryAttempts = 2,
} = {}) {
  if (process.env.CLOUD_UPLOAD_COUNT_FILE) {
    try { fs.appendFileSync(process.env.CLOUD_UPLOAD_COUNT_FILE, JSON.stringify({ dest: 'telegram', pid: process.pid, transport: 'mtproto', at: new Date().toISOString() }) + '\n'); } catch {}
  }
  if (process.env.CLOUD_UPLOAD_NOOP === '1') {
    return { parts: 1, size: 0, transport: 'mtproto', random_id: randomId == null ? null : String(randomId) };
  }
  let resolved;
  try { resolved = assertTelegramMtprotoConfig(cfg); }
  catch (e) {
    const err = normalizeTelegramError(e, telegramMtprotoSecrets(cfg));
    err.ambiguous = false;
    err.code = err.code || 'MTProtoConfigInvalid';
    throw err;
  }
  const secrets = telegramMtprotoSecrets({ ...cfg, ...resolved, apiHash: resolved.apiHash, botToken: resolved.botToken });
  let size;
  try { ({ size } = await fs.promises.stat(filePath)); } catch (e) { throw attachAmbiguity(normalizeTelegramError(e, secrets), false, 'LOCAL_STAT_FAILED'); }

  const rid = typeof randomId === 'bigint' ? randomId : BigInt(String(randomId));
  const factory = getTelegramMtprotoFactory();
  let client = null;
  try {
    client = await factory(resolved);
    if (!client) {
      const err = new Error('MTProto client factory returned no client');
      err.code = 'MTProtoNotConfigured';
      throw err;
    }
    await client.ensureAuthorized?.(resolved);

    const result = await sendMtprotoBackupDocument(client, {
      peer: resolved.peer,
      filePath,
      filename,
      randomId: rid,
      mimeType: String(filename || '').includes('.zip') ? 'application/zip' : 'application/json',
      size,
    });

    if (result.ok) {
      return { parts: 1, size, transport: 'mtproto', random_id: rid.toString(), message_id: result.messageId ?? null };
    }

    // Ambiguous or duplicate: bounded recovery, never resend with a new random_id.
    if (result.ambiguous || result.duplicate) {
      for (let i = 0; i < maxRecoveryAttempts; i += 1) {
        const recovered = await client.recoverMessageId?.({ peer: resolved.peer, randomId: rid });
        const messageId = recovered?.messageId ?? null;
        if (messageId !== null && messageId !== undefined) {
          return { parts: 1, size, transport: 'mtproto', random_id: rid.toString(), message_id: messageId, recovered: true };
        }
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
      }
      const err = normalizeTelegramError(result.error || new Error('ambiguous_mtproto_send'), secrets);
      err.ambiguous = true;
      err.code = err.code || (result.duplicate ? 'RANDOM_ID_DUPLICATE' : 'MTProtoAmbiguous');
      throw err;
    }

    const err = normalizeTelegramError(result.error || new Error('mtproto_send_failed'), secrets);
    err.ambiguous = result.ambiguous === true;
    throw err;
  } catch (e) {
    const err = normalizeTelegramError(e, secrets);
    if (e?.ambiguous === true) err.ambiguous = true;
    if (e?.code && !err.code) err.code = e.code;
    // Network/timeout/duplicate are ambiguous; config errors are not.
    if (err.code === 'MTProtoConfigInvalid' || err.code === 'MTProtoNotConfigured' || err.code === 'MTProtoNotEnabled') {
      err.ambiguous = false;
    }
    throw err;
  } finally {
    try { await client?.disconnect?.(); } catch {}
  }
}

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

  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: 'POST',
      body: form,
      // 50 MB အထိ တင်ရန် 60 စက္ကန့် မလုံငံနိုင် — ၅ မိနစ် (upload ရပ်နေလျှင် timeout ဖြင့် ပြတ်ရန်)
      signal: AbortSignal.timeout(300000),
    });
  } catch (e) {
    // Request was sent but no definite provider answer arrived. Telegram may
    // have accepted the document before the connection/timeout failed.
    throw attachAmbiguity(new Error(e?.message || e), true, 'TELEGRAM_NETWORK_AMBIGUOUS');
  }

  let data;
  try {
    data = await res.json();
  } catch (e) {
    throw attachAmbiguity(new Error(`Telegram response unreadable: ${e?.message || e}`), true, 'TELEGRAM_RESPONSE_AMBIGUOUS');
  }
  if (!data.ok) {
    const ambiguous = Number(res.status) >= 500;
    throw attachAmbiguity(new Error(data.description || `Telegram HTTP ${res.status}`), ambiguous);
  }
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
// (PC တွင် `cat \"file.zip.part\"* > file.zip` ဖြင့် ပြန်ပေါင်းနိုင်သည်)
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
  if (process.env.CLOUD_UPLOAD_COUNT_FILE) {
    try { fs.appendFileSync(process.env.CLOUD_UPLOAD_COUNT_FILE, JSON.stringify({ dest: 'telegram', pid: process.pid, at: new Date().toISOString() }) + '\n'); } catch {}
  }
  if (process.env.CLOUD_UPLOAD_NOOP === '1') {
    return { parts: 1, size: 0 };
  }
  let size;
  try {
    ({ size } = await fs.promises.stat(filePath));
  } catch (e) {
    throw attachAmbiguity(e, false, 'LOCAL_STAT_FAILED');
  }
  if (size <= maxBytes) {
    await uploadTelegramFile(token, chatId, filePath, filename);
    return { parts: 1, size };
  }

  const total = Math.ceil(size / partBytes);
  if (total > maxParts) {
    throw attachAmbiguity(new Error(`ဖိုင် ${mb(size)} MB — အပိုင်း ${total} ခု လိုသည် (အများဆုံး ${maxParts}) · MEGA သို့မဟုတ် local Bot API server သုံးပါ`), false);
  }

  // အသိပေး စာ (best-effort) — ဘယ်လို ပြန်ပေါင်းရမည် ကို channel ထဲ မှတ်ထားရန်
  try {
    await sendTelegramMessage(token, chatId,
      `📦 ${filename} — ${mb(size)} MB\nTelegram Bot API ကန့်သတ်ချက် 50 MB ကြောင့် အပိုင်း ${total} ခု ဖြင့် ပို့သည်။\nပြန်ပေါင်းရန် — အပိုင်း အားလုံး download ပြီး 7-Zip (သို့) terminal တွင် cat \"${filename}.part\"* > \"${filename}\"`);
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
      const wrapped = new Error(`အပိုင်း ${i + 1}/${total} မအောင်ပါ — ${e.message || e}`);
      // If an earlier part was accepted, the remote upload is now partial and
      // must not be treated as an upload that never happened.
      throw attachAmbiguity(wrapped, i > 0 || e?.ambiguous === true);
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

// MEGA provider reconciliation: find a committed remote file by planned name/size.
// MEGA has no idempotency key, but uploaded files are listable in the target folder.
export async function findMegaFile(cfg, filename, size) {
  if (!cfg.mega_email || !cfg.mega_password) return null;
  let storage;
  let folder;
  try {
    storage = await megaStorage(cfg);
    folder = await ensureMegaFolder(storage, cfg.mega_folder || 'umtk-backups');
    try { await folder.loadAttributes(); } catch {}
  } catch {
    return null;
  }
  const matches = (folder.children || []).filter((c) => c && !c.directory && c.name === filename);
  // A single unambiguous remote object is required. If more than one object
  // shares the planned name, the lookup is ambiguous and must not promote any
  // of them to a completed backup (false-positive protection).
  if (matches.length !== 1) return null;
  const child = matches[0];
  const remoteSize = Number(child.size);
  if (Number.isFinite(Number(size)) && Number(size) > 0 && Number.isFinite(remoteSize) && remoteSize !== Number(size)) {
    return null;
  }
  return { filename: child.name, size: Number.isFinite(remoteSize) ? remoteSize : null, node_id: child.nodeId || null, match_count: matches.length };
}

export async function testMega(cfg) {
  // ✅ cache ကို မပိတ်ပါနဲ့ — upload တွေက ဒီ session ကိုပဲ ဆက်သုံးမယ်
  const storage = await megaStorage(cfg);
  await ensureMegaFolder(storage, cfg.mega_folder || 'umtk-backups');
  return true;
}

export async function uploadMegaFile(cfg, filePath, filename, size) {
  if (process.env.CLOUD_UPLOAD_COUNT_FILE) {
    try { fs.appendFileSync(process.env.CLOUD_UPLOAD_COUNT_FILE, JSON.stringify({ dest: 'mega', pid: process.pid, at: new Date().toISOString() }) + '\n'); } catch {}
  }
  if (process.env.CLOUD_UPLOAD_NOOP === '1') {
    return;
  }
  let storage;
  let folder;
  try {
    storage = await megaStorage(cfg);
    // ✅ session reuse — upload ပြီးရင် storage ကို မပိတ်တော့ (နောက်တစ်ခါ ပြန်သုံးမယ်)
    folder = await ensureMegaFolder(storage, cfg.mega_folder || 'umtk-backups');
  } catch (e) {
    // Connection/auth/folder setup failed before any file upload started.
    throw attachAmbiguity(e, false, 'MEGA_PREUPLOAD');
  }
  let up;
  try {
    // ⚠️ megajs ရဲ့ upload(opt, source) — folder ကို options.target အဖြစ် ပေးရမည်
    up = storage.upload({ name: filename, size, target: folder });
  } catch (e) {
    throw attachAmbiguity(e, false, 'MEGA_UPLOAD_INIT');
  }
  await new Promise((resolve, reject) => {
    // ⚠️ megajs သည် stream chunk များကို **နေရာတွင်တင် (in-place)** စာဝှက်သည်။
    // ယခင် ကုဒ်သည် ခေါ်သူ၏ buffer ကို တိုက်ရိုက် pipe လုပ်လျှင် ထို buffer ပျက်သွားသဖြင့်
    // `Buffer.from(buf)` ဖြင့် မိတ္တူ ကူးခဲ့ရသည် (761 MB ဖိုင် → 761 MB ထပ်ပို RAM → OOM အကြောင်းရင်း တစ်ခု)။
    // ယခု — ဖိုင်မှ stream ဖြင့် ဖတ်သဖြင့် chunk တစ်ခုချင်းကို အသစ် buffer အဖြစ် ရသည် —
    // ခေါ်သူ၏ မူရင်းဖိုင် မထိခိုက်တော့သဖြင့် မိတ္တူ ကူးရန် မလိုတော့ပါ။
    const rs = fs.createReadStream(filePath);
    rs.once('error', (e) => reject(attachAmbiguity(e, false, 'MEGA_LOCAL_READ')));
    rs.pipe(up);
    up.once('error', (e) => reject(attachAmbiguity(e, true, 'MEGA_UPLOAD_AMBIGUOUS')));
    up.once('complete', resolve);
  });
}

// ---------------- Cloud သို့ ပို့ခြင်း (core) ----------------
// ဖွင့်ထားသော service (Telegram/MEGA) များသို့ buffer upload — မအောင်လျှင်လည်း
// caller (backup ဖန်တီးခြင်း) မပျက်စေရ (errors ကို cloud_status ထဲ မှတ်သည်)
function safeErrorText(error) {
  return String(error?.message || error || '').slice(0, 300);
}

function toIso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function parseJsonSafe(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return null; }
}

function providerEntry(configured, status) {
  if (!configured) return { configured: false, status: 'not_configured', ok: false, at: null, error: '' };
  return { configured: true, status, ok: false, at: null, error: '' };
}

function cleanProvider(entry) {
  const out = {
    configured: !!entry?.configured,
    status: entry?.status || (entry?.configured ? 'failed' : 'not_configured'),
    ok: entry?.status === 'success' || (entry?.status !== 'unknown' && entry?.ok === true),
    at: entry?.at || null,
    error: entry?.error || '',
  };
  if (Number.isInteger(entry?.parts)) out.parts = entry.parts;
  if (Number.isFinite(entry?.size)) out.size = entry.size;
  if (entry?.transport) out.transport = entry.transport;
  if (entry?.message_id !== undefined && entry?.message_id !== null) out.message_id = entry.message_id;
  if (entry?.random_id) out.random_id = entry.random_id;
  return out;
}

function buildProgressPlan({ backupId, attemptId, attemptAt, filename, size, telegramConfigured, megaConfigured, telegramRandomId = null }) {
  return {
    kind: 'cloud_backup_progress',
    version: 1,
    backup_id: backupId ?? null,
    attempt_id: attemptId,
    attempt_at: attemptAt,
    telegram_random_id: telegramRandomId === null || telegramRandomId === undefined
      ? null : String(telegramRandomId),
    plan: {
      filename: filename || null,
      size: Number.isFinite(Number(size)) ? Number(size) : null,
      destinations: { telegram: !!telegramConfigured, mega: !!megaConfigured },
    },
    providers: {
      telegram: providerEntry(!!telegramConfigured, 'pending'),
      mega: providerEntry(!!megaConfigured, 'pending'),
    },
  };
}

function deriveFinalFromProviders(base, providers, persisted = false) {
  const tg = providers?.telegram || providerEntry(false, 'not_configured');
  const mg = providers?.mega || providerEntry(false, 'not_configured');
  const check = (entry) => {
    if (!entry?.configured) return 'not_configured';
    if (entry.status === 'success') return 'success';
    if (entry.status === 'failed') return 'failed';
    if (entry.status === 'unknown') return 'unknown';
    return 'nonterminal';
  };
  const tgState = check(tg);
  const mgState = check(mg);
  if (!tg.configured && !mg.configured) {
    const aggregate = CLOUD_OUTCOME.NO_CLOUD_DESTINATION;
    const telegram = cleanProvider(tg);
    const mega = cleanProvider(mg);
    return {
      status: { version: 2, backup_id: base.backup_id ?? null, attempt_id: base.attempt_id, attempt_at: base.attempt_at, telegram, mega, aggregate },
      result: { backup_id: base.backup_id ?? null, attempt_id: base.attempt_id, attempt_at: base.attempt_at, aggregate, persisted, telegram, mega },
    };
  }
  if (tgState === 'nonterminal' || mgState === 'nonterminal') return null;
  const aggregate = aggregateCloudOutcome({
    telegramConfigured: !!tg.configured,
    telegramOk: tgState === 'success',
    megaConfigured: !!mg.configured,
    megaOk: mgState === 'success',
    telegramUnknown: tgState === 'unknown',
    megaUnknown: mgState === 'unknown',
  });
  const telegram = cleanProvider(tg);
  const mega = cleanProvider(mg);
  return {
    status: { version: 2, backup_id: base.backup_id ?? null, attempt_id: base.attempt_id, attempt_at: base.attempt_at, telegram, mega, aggregate },
    result: { backup_id: base.backup_id ?? null, attempt_id: base.attempt_id, attempt_at: base.attempt_at, aggregate, persisted, telegram, mega },
  };
}

function deriveFinalFromProgress(progress, persisted = false) {
  if (!progress || progress.kind !== 'cloud_backup_progress') return null;
  return deriveFinalFromProviders({
    backup_id: progress.backup_id ?? null,
    attempt_id: progress.attempt_id,
    attempt_at: progress.attempt_at,
  }, progress.providers, persisted);
}

// An ambiguous claim whose final provider evidence was stored but whose status
// persistence failed keeps { telegram, mega } entries without a progress plan.
// Reconcile only when the stored aggregate is ambiguous and the attempt matches
// the claim row, so raw/skipped results cannot be promoted accidentally.
function deriveFinalFromStoredResult(stored, row) {
  if (!stored || !stored.attempt_id) return null;
  if (!statusMatchesAttempt(stored, row)) return null;
  if (stored.kind === 'cloud_backup_progress') return deriveFinalFromProgress(stored);
  if (stored.aggregate !== CLOUD_OUTCOME.CLOUD_AMBIGUOUS) return null;
  if (!stored.telegram && !stored.mega) return null;
  return deriveFinalFromProviders({
    backup_id: stored.backup_id ?? null,
    attempt_id: stored.attempt_id,
    attempt_at: stored.attempt_at,
  }, { telegram: stored.telegram, mega: stored.mega }, false);
}

function deriveFinalFromPersistedStatus(normalized) {
  if (!normalized) return null;
  return deriveFinalFromProviders({
    backup_id: normalized.backup_id ?? null,
    attempt_id: normalized.attempt_id,
    attempt_at: normalized.attempt_at,
  }, { telegram: normalized.telegram, mega: normalized.mega }, true);
}

function statusMatchesAttempt(normalized, row) {
  if (!normalized || !row) return false;
  if (!normalized.attempt_id || String(normalized.attempt_id) !== String(row.attempt_id)) return false;
  const a = normalized.backup_id;
  const b = row.backup_id;
  if (a !== null && a !== undefined && b !== null && b !== undefined && String(a) !== String(b)) return false;
  return true;
}

function skippedClaimResult({ backupId, attemptId, attemptAt, aggregate, reason, error, deduplicated = true }) {
  const status = aggregate === CLOUD_OUTCOME.CLOUD_AMBIGUOUS ? 'unknown' : 'skipped';
  const providerError = error || reason;
  return {
    backup_id: backupId ?? null, attempt_id: attemptId, attempt_at: attemptAt,
    aggregate, persisted: false, deduplicated,
    ...(reason ? { skipped_reason: reason } : {}),
    ...(error ? { error } : {}),
    telegram: { configured: false, status, ok: false, at: null, error: providerError },
    mega: { configured: false, status, ok: false, at: null, error: providerError },
  };
}

export async function pushCloudFile(filePath, filename, size = null, options = {}) {
  const backupId = options.backupId ?? null;
  const suppliedKey = options.idempotencyKey && String(options.idempotencyKey).trim()
    ? String(options.idempotencyKey).trim() : null;
  const suppliedAttemptId = options.attemptId && String(options.attemptId).trim()
    ? String(options.attemptId).trim() : null;
  const initialAttemptId = suppliedAttemptId || suppliedKey || crypto.randomUUID();
  const idempotencyKey = suppliedKey || initialAttemptId;
  const initialAttemptAt = options.attemptAt || new Date().toISOString();

  let claim = await acquireCloudBackupClaim(idempotencyKey, initialAttemptId, backupId);

  // Recovery after a crash/ambiguous claim: reconcile durable evidence (and
  // MEGA folder presence when applicable) before deciding whether retry is safe.
  if (!claim.acquired && claim.reason === 'ambiguous') {
    await reconcileCloudBackupClaims({ lookupMega: options.lookupMega || findMegaFile });
    const refreshed = await getCloudBackupClaim(idempotencyKey);
    if (refreshed?.status === 'completed' && refreshed.result_json) {
      const prev = parseJsonSafe(refreshed.result_json);
      if (prev) return { ...prev, persisted: prev.persisted ?? true, deduplicated: true, reconciled: true };
      return skippedClaimResult({
        backupId, attemptId: initialAttemptId, attemptAt: initialAttemptAt,
        aggregate: CLOUD_OUTCOME.CLOUD_AMBIGUOUS, reason: 'ambiguous', error: 'completed_claim_unreadable',
      });
    }
    if (refreshed?.status === 'failed' || refreshed?.status === 'expired') {
      claim = await acquireCloudBackupClaim(idempotencyKey, initialAttemptId, backupId);
    } else if (refreshed?.status === 'ambiguous') {
      return skippedClaimResult({
        backupId, attemptId: initialAttemptId, attemptAt: initialAttemptAt,
        aggregate: CLOUD_OUTCOME.CLOUD_AMBIGUOUS, reason: 'ambiguous', error: 'ambiguous_provider_outcome',
      });
    }
  }

  if (claim.reason === 'conflicting-identity' || claim.reason === 'conflicting-attempt') {
    return skippedClaimResult({
      backupId, attemptId: initialAttemptId, attemptAt: initialAttemptAt,
      aggregate: CLOUD_OUTCOME.CLOUD_AMBIGUOUS, reason: claim.reason, error: claim.reason,
    });
  }

  if (!claim.acquired) {
    if (claim.reason === 'already-completed' && claim.claim?.result_json) {
      const prev = parseJsonSafe(claim.claim.result_json);
      if (prev) return { ...prev, persisted: prev.persisted ?? true, deduplicated: true };
      return skippedClaimResult({
        backupId, attemptId: initialAttemptId, attemptAt: initialAttemptAt,
        aggregate: CLOUD_OUTCOME.CLOUD_AMBIGUOUS, reason: 'already-completed', error: 'completed_claim_unreadable',
      });
    }
    if (claim.reason === 'in-progress') {
      return skippedClaimResult({
        backupId, attemptId: initialAttemptId, attemptAt: initialAttemptAt,
        aggregate: CLOUD_OUTCOME.CLOUD_PENDING, reason: 'in-progress', error: 'duplicate_in_progress',
      });
    }
    if (claim.reason === 'ambiguous') {
      return skippedClaimResult({
        backupId, attemptId: initialAttemptId, attemptAt: initialAttemptAt,
        aggregate: CLOUD_OUTCOME.CLOUD_AMBIGUOUS, reason: 'ambiguous', error: 'ambiguous_provider_outcome',
      });
    }
    console.error('[cloud-backup] claim not acquired, upload blocked:', claim.reason);
    return skippedClaimResult({
      backupId, attemptId: initialAttemptId, attemptAt: initialAttemptAt,
      aggregate: CLOUD_OUTCOME.ALL_CLOUD_FAILED, reason: claim.reason,
      error: 'claim_not_acquired:' + claim.reason, deduplicated: false,
    });
  }

  const ownerToken = claim.ownerToken || null;
  // Keep the logical attempt identity stable for every retry of the same key.
  const attemptId = claim.claim?.attempt_id || initialAttemptId;
  const attemptAt = toIso(claim.claim?.attempt_at) || initialAttemptAt;

  // Durable Telegram random_id: resolve (reuse persisted or generate+persist)
  // before any provider call, so the same logical attempt keeps one ID across
  // retries/restarts/workers. Persisted as BigInt; best-effort, fail-safe.
  let telegramRandomId = null;
  try { telegramRandomId = await resolveTelegramRandomId(idempotencyKey); } catch { telegramRandomId = null; }

  let ownershipLost = false;
  let renewalFailures = 0;
  let leaseTimer = null;
  const startLeaseTimer = () => {
    if (leaseTimer) return;
    leaseTimer = setInterval(async () => {
      try {
        const r = await renewCloudBackupClaim(idempotencyKey, ownerToken);
        if (r.ownershipLost) {
          ownershipLost = true;
          console.error('[cloud-backup] ownership lost during upload for key', idempotencyKey);
          clearInterval(leaseTimer); leaseTimer = null;
        }
        renewalFailures = 0;
      } catch (e) {
        renewalFailures++;
        console.error('[cloud-backup] lease renewal failed (attempt ' + renewalFailures + '):', e.message);
        if (renewalFailures >= 3) {
          console.error('[cloud-backup] lease renewal failed 3 times, ownership may be lost');
          ownershipLost = true;
          clearInterval(leaseTimer); leaseTimer = null;
        }
      }
    }, 3 * 60 * 1000);
    leaseTimer.unref?.();
  };

  try {
    let cfg;
    try { cfg = await cloudConfig(); } catch (e) {
      console.error('[cloud-backup] config read failed:', e.message);
      const failResult = {
        backup_id: backupId, attempt_id: attemptId, attempt_at: attemptAt,
        aggregate: CLOUD_OUTCOME.ALL_CLOUD_FAILED, persisted: false,
        telegram: { configured: false, status: 'failed', ok: false, at: attemptAt, error: safeErrorText(e) },
        mega: { configured: false, status: 'failed', ok: false, at: attemptAt, error: safeErrorText(e) },
      };
      await updateCloudBackupClaim(idempotencyKey, 'failed', failResult, safeErrorText(e), ownerToken);
      return failResult;
    }

    let bytes = size;
    if (bytes === null || bytes === undefined) {
      try { bytes = fs.statSync(filePath).size; } catch { bytes = 0; }
    }

    // Determine the selected Telegram transport before provider-specific checks.
    // MTProto is selected explicitly; it must not depend on the legacy Bot API
    // tg_enabled flag. Bot API remains the default when MTProto is not selected.
    const mtprotoConfig = resolveTelegramMtprotoConfig(cfg);
    const telegramConfigured = mtprotoConfig.enabled === true || (cfg.tg_enabled === '1' && !!cfg.tg_token && !!cfg.tg_chat_id);
    const megaConfigured = cfg.mega_enabled === '1' && !!cfg.mega_email && !!cfg.mega_password;

    const status = {
      version: 2,
      backup_id: backupId,
      attempt_id: attemptId,
      attempt_at: attemptAt,
      telegram: {
        configured: telegramConfigured,
        status: telegramConfigured ? 'pending' : 'not_configured',
        ok: false, at: null, error: '',
      },
      mega: {
        configured: megaConfigured,
        status: megaConfigured ? 'pending' : 'not_configured',
        ok: false, at: null, error: '',
      },
      aggregate: telegramConfigured || megaConfigured
        ? CLOUD_OUTCOME.CLOUD_PENDING : CLOUD_OUTCOME.NO_CLOUD_DESTINATION,
    };

    const pendingPersisted = await persistCloudStatus(status);
    if (!pendingPersisted) {
      console.error('[cloud-backup] pending status was not persisted; cloud upload not started for attempt', attemptId);
      const pendingFail = {
        backup_id: backupId, attempt_id: attemptId, attempt_at: attemptAt,
        aggregate: status.aggregate, persisted: false,
        telegram: status.telegram, mega: status.mega,
      };
      const upd = await updateCloudBackupClaim(idempotencyKey, 'failed', pendingFail, 'pending_status_not_persisted', ownerToken);
      if (upd.ownershipLost) ownershipLost = true;
      return ownershipLost ? { ...pendingFail, ownership_lost: true } : pendingFail;
    }

    const progress = buildProgressPlan({
      backupId, attemptId, attemptAt, filename, size: bytes,
      telegramConfigured, megaConfigured, telegramRandomId,
    });

    // Durable "upload may have started" transition before any provider call.
    activeProviderOperations.add(idempotencyKey);
    const started = await updateCloudBackupClaim(idempotencyKey, 'uploading', progress, null, ownerToken);
    if (started.ownershipLost) ownershipLost = true;
    if (!started.updated || ownershipLost) {
      const fail = {
        backup_id: backupId, attempt_id: attemptId, attempt_at: attemptAt,
        aggregate: CLOUD_OUTCOME.ALL_CLOUD_FAILED, persisted: false,
        error: ownershipLost ? 'ownership_lost' : 'claim_update_failed',
        skipped_reason: ownershipLost ? 'ownership-lost' : 'claim-update-failed',
        telegram: { configured: false, status: 'skipped', ok: false, at: null, error: 'claim_update_failed' },
        mega: { configured: false, status: 'skipped', ok: false, at: null, error: 'claim_update_failed' },
      };
      return ownershipLost ? { ...fail, ownership_lost: true } : fail;
    }
    startLeaseTimer();

    const updateProviderProgress = async (providerName, entry) => {
      status[providerName] = entry;
      progress.providers[providerName] = entry;
      if (ownershipLost) return false;
      const upd = await updateCloudBackupClaim(idempotencyKey, 'uploading', progress, null, ownerToken);
      if (upd.ownershipLost) ownershipLost = true;
      return !!upd.updated && !ownershipLost;
    };

    if (telegramConfigured) {
      status.telegram = { configured: true, status: 'uploading', ok: false, at: null, error: '' };
      progress.providers.telegram = status.telegram;
      if (!ownershipLost) {
        const begun = await updateCloudBackupClaim(idempotencyKey, 'uploading', progress, null, ownerToken);
        if (begun.ownershipLost) ownershipLost = true;
        if (!begun.updated) {
          status.telegram = { configured: true, status: 'failed', ok: false, at: new Date().toISOString(), error: 'claim_progress_not_persisted' };
          progress.providers.telegram = status.telegram;
        }
      }
      if (!ownershipLost && progress.providers.telegram.status === 'uploading') {
        const at = new Date().toISOString();
        try {
          let sent;
          // Fail closed on invalid MTProto configuration before any Bot API or
          // upload attempt. This check runs even when legacy tg_enabled is false.
          if (mtprotoConfig.enabled) {
            try { assertTelegramMtprotoConfig(cfg); }
            catch (e) {
              const err = normalizeTelegramError(e, telegramMtprotoSecrets(cfg));
              err.ambiguous = false;
              err.code = err.code || 'MTProtoConfigInvalid';
              throw err;
            }
          }
          if (mtprotoConfig.enabled) {
            if (telegramRandomId === null || telegramRandomId === undefined) {
              const err = new Error('Telegram MTProto random_id is not available for this attempt');
              err.code = 'TelegramRandomIdMissing';
              err.ambiguous = false;
              throw err;
            }
            sent = await uploadTelegramDocumentMtproto(cfg, filePath, filename, {
              randomId: telegramRandomId, attemptId, idempotencyKey,
            });
          } else if (typeof options.uploaders?.telegram === 'function') {
            sent = await options.uploaders.telegram({
              token: cfg.tg_token, chatId: cfg.tg_chat_id, filePath, filename, attemptId, idempotencyKey,
            });
          } else {
            sent = await uploadTelegramDocument(cfg.tg_token, cfg.tg_chat_id, filePath, filename);
          }
          const successEntry = {
            configured: true, status: 'success', ok: true, at, error: '',
            ...(Number.isInteger(sent?.parts) ? { parts: sent.parts } : {}),
            ...(Number.isFinite(sent?.size) ? { size: sent.size } : {}),
            ...(sent?.transport ? { transport: sent.transport } : {}),
            ...(sent?.message_id !== undefined && sent?.message_id !== null ? { message_id: sent.message_id } : {}),
            ...(sent?.random_id ? { random_id: sent.random_id } : {}),
          };
          const okPersist = await updateProviderProgress('telegram', successEntry);
          if (!okPersist && !ownershipLost) {
            console.error('[cloud-backup] telegram provider result could not be durably recorded');
          }
        } catch (e) {
          const ambiguous = e?.ambiguous !== false;
          status.telegram = ambiguous
            ? { configured: true, status: 'unknown', ok: false, at, error: safeErrorText(e) }
            : { configured: true, status: 'failed', ok: false, at, error: safeErrorText(e) };
          console.error(ambiguous
            ? '[cloud-backup] telegram upload outcome ambiguous:'
            : '[cloud-backup] telegram upload failed definitely:', e.message);
          progress.providers.telegram = status.telegram;
          if (!ownershipLost) {
            const upd = await updateCloudBackupClaim(idempotencyKey, 'uploading', progress, null, ownerToken);
            if (upd.ownershipLost) ownershipLost = true;
          }
        }
      }
    }

    if (megaConfigured && !ownershipLost) {
      status.mega = { configured: true, status: 'uploading', ok: false, at: null, error: '' };
      progress.providers.mega = status.mega;
      const begun = await updateCloudBackupClaim(idempotencyKey, 'uploading', progress, null, ownerToken);
      if (begun.ownershipLost) ownershipLost = true;
      if (!begun.updated) {
        status.mega = { configured: true, status: 'failed', ok: false, at: new Date().toISOString(), error: 'claim_progress_not_persisted' };
        progress.providers.mega = status.mega;
      }
      if (!ownershipLost && progress.providers.mega.status === 'uploading') {
        const at = new Date().toISOString();
        try {
          if (typeof options.uploaders?.mega === 'function') {
            await options.uploaders.mega({
              cfg, filePath, filename, size: bytes, attemptId, idempotencyKey,
            });
          } else {
            await uploadMegaFile(cfg, filePath, filename, bytes);
          }
          const successEntry = { configured: true, status: 'success', ok: true, at, error: '' };
          const okPersist = await updateProviderProgress('mega', successEntry);
          if (!okPersist && !ownershipLost) {
            console.error('[cloud-backup] mega provider result could not be durably recorded');
          }
        } catch (e) {
          const ambiguous = e?.ambiguous !== false;
          status.mega = ambiguous
            ? { configured: true, status: 'unknown', ok: false, at, error: safeErrorText(e) }
            : { configured: true, status: 'failed', ok: false, at, error: safeErrorText(e) };
          console.error(ambiguous
            ? '[cloud-backup] mega upload outcome ambiguous:'
            : '[cloud-backup] mega upload failed definitely:', e.message);
          progress.providers.mega = status.mega;
          if (!ownershipLost) {
            const upd = await updateCloudBackupClaim(idempotencyKey, 'uploading', progress, null, ownerToken);
            if (upd.ownershipLost) ownershipLost = true;
          }
        }
      }
    } else if (megaConfigured && ownershipLost) {
      status.mega = { configured: true, status: 'unknown', ok: false, at: new Date().toISOString(), error: 'ownership_lost_before_provider' };
      progress.providers.mega = status.mega;
    }

    status.aggregate = aggregateCloudOutcome({
      telegramConfigured, telegramOk: status.telegram.ok,
      megaConfigured, megaOk: status.mega.ok,
      telegramUnknown: status.telegram.status === 'unknown',
      megaUnknown: status.mega.status === 'unknown',
    });

    const nowCompleted = new Date().toISOString();
    if (ownershipLost) {
      const finalResult = {
        backup_id: backupId, attempt_id: attemptId, attempt_at: attemptAt,
        aggregate: status.aggregate, persisted: false,
        telegram: cleanProvider(status.telegram), mega: cleanProvider(status.mega),
        ownership_lost: true,
      };
      return finalResult;
    }

    const persisted = await persistCloudStatus(status);
    // A remote upload followed by failed durable status persistence is ambiguous,
    // not successful: the local claim/result cannot prove completion.
    let finalAggregate = status.aggregate;
    if (!persisted && (status.telegram?.status === 'success' || status.mega?.status === 'success')) {
      finalAggregate = CLOUD_OUTCOME.CLOUD_AMBIGUOUS;
      status.aggregate = finalAggregate;
    }
    const finalResult = {
      backup_id: backupId, attempt_id: attemptId, attempt_at: attemptAt,
      aggregate: finalAggregate, persisted,
      telegram: cleanProvider(status.telegram), mega: cleanProvider(status.mega),
    };

    const claimStatus = (status.aggregate === CLOUD_OUTCOME.CLOUD_SUCCESS || status.aggregate === CLOUD_OUTCOME.PARTIAL_CLOUD_SUCCESS)
      ? 'completed'
      : status.aggregate === CLOUD_OUTCOME.CLOUD_AMBIGUOUS
        ? 'ambiguous'
        : 'failed';
    const claimError = claimStatus === 'failed'
      ? 'all_cloud_destinations_failed'
      : claimStatus === 'ambiguous'
        ? (status.telegram.status === 'unknown' ? status.telegram.error : status.mega.error) || 'ambiguous_provider_outcome'
        : null;
    const upd = await updateCloudBackupClaim(idempotencyKey, claimStatus, finalResult, claimError, ownerToken, nowCompleted);
    if (upd && upd.ownershipLost) {
      ownershipLost = true;
      console.error('[cloud-backup] ownership lost during final completion for key', idempotencyKey);
    }

    if (ownershipLost) {
      return { ...finalResult, persisted: false, ownership_lost: true };
    }
    return finalResult;
  } catch (e) {
    console.error('[cloud-backup] unexpected error during upload:', e.message);
    throw e;
  } finally {
    activeProviderOperations.delete(idempotencyKey);
    if (leaseTimer) clearInterval(leaseTimer);
  }
}


// ---------------- Local backup ဖိုင်မှ ပို့ရန် (manual backup — createBackup မှ ခေါ်) ----------------
// (ယခင် ကုဒ်သည် `fs.readFileSync` ဖြင့် ဖိုင်တစ်ခုလုံးကို RAM ထဲ ဖတ်ခဲ့သည် — ယခု ဖိုင်မှ တိုက်ရိုက်)
export async function pushBackup(filePath, filename, options = {}) {
  return pushCloudFile(filePath, filename, null, options);
}

export function normalizeCloudStatus(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const tg = raw.telegram && typeof raw.telegram === 'object' ? raw.telegram : {};
  const mg = raw.mega && typeof raw.mega === 'object' ? raw.mega : {};
  const tgConfigured = typeof tg.configured === 'boolean'
    ? tg.configured : !!(tg.ok !== undefined || tg.at || tg.error !== undefined);
  const mgConfigured = typeof mg.configured === 'boolean'
    ? mg.configured : !!(mg.ok !== undefined || mg.at || mg.error !== undefined);
  const tgStatusRaw = tg.status || (tgConfigured ? ((tg.ok === true) ? 'success' : 'failed') : 'not_configured');
  const mgStatusRaw = mg.status || (mgConfigured ? ((mg.ok === true) ? 'success' : 'failed') : 'not_configured');
  const isUnknown = (s) => s === 'unknown' || s === 'ambiguous';
  const tgUnknown = isUnknown(tgStatusRaw);
  const mgUnknown = isUnknown(mgStatusRaw);
  const tgOk = !tgUnknown && (tg.status === 'success' || tg.ok === true);
  const mgOk = !mgUnknown && (mg.status === 'success' || mg.ok === true);
  let aggregate = raw.aggregate;
  if (!aggregate) {
    if ((tgConfigured && tgUnknown) || (mgConfigured && mgUnknown)) {
      aggregate = CLOUD_OUTCOME.CLOUD_AMBIGUOUS;
    } else {
      const configured = [tgConfigured, mgConfigured];
      const successes = [tgOk && tgConfigured, mgOk && mgConfigured];
      if (!configured.some(Boolean)) aggregate = CLOUD_OUTCOME.NO_CLOUD_DESTINATION;
      else if (configured.some(Boolean) && successes.some(Boolean)) aggregate = CLOUD_OUTCOME.PARTIAL_CLOUD_SUCCESS;
      else if (configured.some(Boolean)) aggregate = CLOUD_OUTCOME.ALL_CLOUD_FAILED;
      else aggregate = CLOUD_OUTCOME.NO_CLOUD_DESTINATION;
      if (configured.every(Boolean) && successes.every(Boolean) && configured.some(Boolean)) aggregate = CLOUD_OUTCOME.CLOUD_SUCCESS;
    }
  }
  return {
    version: raw.version || 1,
    backup_id: raw.backup_id ?? null,
    attempt_id: raw.attempt_id ?? null,
    attempt_at: raw.attempt_at || tg.at || mg.at || null,
    aggregate,
    telegram: {
      configured: tgConfigured,
      status: tgStatusRaw,
      ok: tgOk, at: tg.at || null, error: tg.error || '',
      ...(Number.isInteger(tg.parts) ? { parts: tg.parts } : {}),
      ...(Number.isFinite(tg.size) ? { size: tg.size } : {}),
    },
    mega: {
      configured: mgConfigured,
      status: mgStatusRaw,
      ok: mgOk, at: mg.at || null, error: mg.error || '',
    },
  };
}

export function isPendingRegistration(status) {
  const destinations = [status?.telegram, status?.mega];
  const hasFinalSignal = destinations.some((destination) => {
    if (!destination || typeof destination !== 'object') return false;
    return destination.status === 'success'
      || destination.status === 'failed'
      || destination.status === 'unknown'
      || Boolean(destination.at);
  });
  return !hasFinalSignal;
}

export async function readPersistedCloudStatus() {
  try {
    const cfg = await cloudConfig();
    return JSON.parse(cfg.cloud_status || 'null');
  } catch {
    return null;
  }
}

async function readCloudStatusRowWithClient(client) {
  try {
    const res = await client.query("SELECT value FROM settings WHERE key = 'cloud_status'");
    const raw = res.rows?.[0]?.value || 'null';
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function writeCloudStatusWithClient(client, status) {
  await client.query(
    "INSERT INTO settings (key, value) VALUES ('cloud_status', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [JSON.stringify(status)]
  );
}

export async function persistCloudStatus(status) {
  const attemptId = status?.attempt_id;
  if (typeof attemptId !== 'string' || attemptId.trim() === '') {
    console.error('[cloud-backup] persistCloudStatus rejected: missing or empty attempt_id');
    return false;
  }
  status.attempt_id = attemptId.trim();
  const MAX_RETRIES = 3;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const result = await withCloudStatusLock(async (client) => {
        const current = await readCloudStatusRowWithClient(client);
        const currentNormalized = normalizeCloudStatus(current);
        const currentAt = currentNormalized?.attempt_at || null;
        const nextAt = status?.attempt_at || null;
        const currentId = String(currentNormalized?.attempt_id || '');
        const nextId = String(status?.attempt_id || '');
        const incomingIsPending = isPendingRegistration(status);

        let skip = false;
        if (currentAt && nextAt && nextAt < currentAt) skip = true;
        else if (currentAt && nextAt && nextAt === currentAt) {
          if (nextId === '' || currentId === '' || nextId !== currentId) skip = true;
        } else if (incomingIsPending === false) {
          if (currentId !== '' && nextId !== currentId) skip = true;
        }

        if (skip) {
          console.log('[cloud-backup] skipped stale cloud status write for attempt', status?.attempt_id || status?.backup_id || status?.attempt_at);
          return false;
        }
        await writeCloudStatusWithClient(client, status);
        return true;
      });
      return result;
    } catch (e) {
      console.error('[cloud-backup] status save failed (attempt ' + attempt + '):', e.message);
      if (attempt < MAX_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
      }
    }
  }
  return false;
}

export function aggregateCloudOutcome({
  telegramConfigured, telegramOk, megaConfigured, megaOk,
  telegramUnknown = false, megaUnknown = false,
}) {
  if (!telegramConfigured && !megaConfigured) return CLOUD_OUTCOME.NO_CLOUD_DESTINATION;
  if ((telegramConfigured && telegramUnknown) || (megaConfigured && megaUnknown)) {
    return CLOUD_OUTCOME.CLOUD_AMBIGUOUS;
  }
  const configuredResults = [];
  if (telegramConfigured) configuredResults.push(telegramOk);
  if (megaConfigured) configuredResults.push(megaOk);
  if (configuredResults.every(Boolean)) return CLOUD_OUTCOME.CLOUD_SUCCESS;
  if (configuredResults.some(Boolean)) return CLOUD_OUTCOME.PARTIAL_CLOUD_SUCCESS;
  return CLOUD_OUTCOME.ALL_CLOUD_FAILED;
}

export async function recordCloudBackupPending({ backupId = null, attemptId = null, attemptAt = null } = {}) {
  const resolvedAttemptId = attemptId || crypto.randomUUID();
  const resolvedAttemptAt = attemptAt || new Date().toISOString();
  let cfg;
  try { cfg = await cloudConfig(); } catch (e) {
    console.error('[cloud-backup] config read failed:', e.message);
    cfg = { tg_enabled: '0', tg_token: '', tg_chat_id: '', mega_enabled: '0', mega_email: '', mega_password: '' };
  }
  const telegramConfigured = cfg.tg_enabled === '1' && !!cfg.tg_token && !!cfg.tg_chat_id;
  const megaConfigured = cfg.mega_enabled === '1' && !!cfg.mega_email && !!cfg.mega_password;
  const status = {
    version: 2,
    backup_id: backupId,
    attempt_id: resolvedAttemptId,
    attempt_at: resolvedAttemptAt,
    telegram: {
      configured: telegramConfigured,
      status: telegramConfigured ? 'pending' : 'not_configured',
      ok: false, at: null, error: '',
    },
    mega: {
      configured: megaConfigured,
      status: megaConfigured ? 'pending' : 'not_configured',
      ok: false, at: null, error: '',
    },
    aggregate: telegramConfigured || megaConfigured
      ? CLOUD_OUTCOME.CLOUD_PENDING : CLOUD_OUTCOME.NO_CLOUD_DESTINATION,
  };
  const persisted = await persistCloudStatus(status);
  return {
    backup_id: backupId,
    attempt_id: resolvedAttemptId,
    attempt_at: resolvedAttemptAt,
    aggregate: status.aggregate,
    persisted,
    telegram: status.telegram,
    mega: status.mega,
  };
}

async function finalizeReconciledClaim(row, derived) {
  const aggregate = derived.result.aggregate;
  if (aggregate === CLOUD_OUTCOME.CLOUD_AMBIGUOUS) {
    await q1(
      "UPDATE cloud_backup_attempts SET status = 'ambiguous', error_text = COALESCE(NULLIF(error_text, ''), 'ambiguous_provider_outcome'), updated_at = now() WHERE idempotency_key = $1 AND status IN ('claimed', 'uploading', 'ambiguous')",
      [row.idempotency_key]
    );
    return;
  }
  const claimStatus = (aggregate === CLOUD_OUTCOME.CLOUD_SUCCESS || aggregate === CLOUD_OUTCOME.PARTIAL_CLOUD_SUCCESS)
    ? 'completed' : 'failed';
  const persisted = await persistCloudStatus(derived.status).catch(() => false);
  const finalResult = { ...derived.result, persisted };
  await q1(
    `UPDATE cloud_backup_attempts
        SET status = $2, result_json = $3, error_text = $4, updated_at = now(),
            upload_completed_at = COALESCE(upload_completed_at, now()),
            lease_expires_at = now() + interval '10 minutes'
      WHERE idempotency_key = $1
        AND status IN ('claimed', 'uploading', 'ambiguous')`,
    [row.idempotency_key, claimStatus, JSON.stringify(finalResult), claimStatus === 'failed' ? 'all_cloud_destinations_failed' : null]
  );
}

async function tryRecoverWithMegaLookup(row, progress, lookupMega) {
  if (!progress || progress.kind !== 'cloud_backup_progress') return null;
  const plan = progress.plan;
  const providers = progress.providers;
  if (!plan || !providers) return null;

  const tg = providers.telegram || providerEntry(false, 'not_configured');
  const mg = providers.mega || providerEntry(false, 'not_configured');
  const definite = (entry) => entry.status === 'success' || entry.status === 'failed';

  // Telegram Bot API has no reliable history/lookup API. Only explicitly
  // recorded success/definite failure can be used; unknown/pending blocks.
  if (tg.configured && !definite(tg)) return null;

  if (!mg.configured || definite(mg)) {
    return deriveFinalFromProgress(progress);
  }

  if (typeof lookupMega !== 'function') return null;
  if (!plan.filename) return null;
  let cfg;
  try { cfg = await cloudConfig(); } catch { return null; }
  if (cfg.mega_enabled !== '1' || !cfg.mega_email || !cfg.mega_password) return null;

  let found = null;
  try { found = await lookupMega(cfg, plan.filename, plan.size); } catch { found = null; }
  if (!found) return null;

  const recoveredProviders = {
    ...providers,
    mega: {
      configured: true,
      status: 'success',
      ok: true,
      at: new Date().toISOString(),
      error: '',
      ...(Number.isFinite(Number(found.size)) ? { size: Number(found.size) } : {}),
    },
  };
  const recoveredProgress = { ...progress, providers: recoveredProviders };
  return deriveFinalFromProgress(recoveredProgress);
}

export async function reconcileCloudBackupClaims({ lookupMega = findMegaFile } = {}) {
  try {
    return await withCloudReconcileLock(async () => {
      // Promote expired in-flight claims only when durable evidence proves the
      // outcome. An expired 'uploading' claim is ambiguous, never a safe retry,
      // because the provider may have accepted the upload before the crash.
      const active = await query(
        "SELECT * FROM cloud_backup_attempts WHERE status IN ('claimed', 'uploading', 'ambiguous') ORDER BY updated_at ASC"
      );
      const persisted = await readPersistedCloudStatus().catch(() => null);
      const normalized = normalizeCloudStatus(persisted);
      const now = new Date();

      for (const row of (active?.rows || [])) {
        const leaseExpired = new Date(row.lease_expires_at) < now;
        const progress = parseJsonSafe(row.result_json);

        if (row.status === 'claimed') {
          if (!leaseExpired) continue;
          await q1(
            "UPDATE cloud_backup_attempts SET status = 'expired', updated_at = now() WHERE idempotency_key = $1 AND status = 'claimed' AND lease_expires_at < now()",
            [row.idempotency_key]
          );
          continue;
        }

        if (row.status === 'ambiguous' || leaseExpired) {
          let derived = null;
          if (statusMatchesAttempt(normalized, row)) {
            derived = deriveFinalFromPersistedStatus(normalized);
          }
          if (!derived) {
            derived = deriveFinalFromStoredResult(progress, row);
          }
          if (!derived) {
            derived = await tryRecoverWithMegaLookup(row, progress, lookupMega);
          }
          if (derived) {
            await finalizeReconciledClaim(row, derived);
          } else if (row.status === 'uploading' && leaseExpired) {
            await q1(
              "UPDATE cloud_backup_attempts SET status = 'ambiguous', error_text = COALESCE(NULLIF(error_text, ''), 'lease_expired_during_upload'), updated_at = now() WHERE idempotency_key = $1 AND status = 'uploading' AND lease_expires_at < now()",
              [row.idempotency_key]
            );
          }
        }
      }
      return true;
    });
  } catch (e) {
    console.error('[cloud-backup] reconciliation failed:', e.message);
    return false;
  }
}

export async function reconcileCloudBackupStatus() {
  try {
    return await withCloudReconcileLock(async () => {
      const completedClaims = await query(
        "SELECT * FROM cloud_backup_attempts WHERE status = 'completed' AND result_json IS NOT NULL ORDER BY updated_at DESC LIMIT 20"
      );
      if (!completedClaims || !completedClaims.rows || completedClaims.rows.length === 0) return true;
      for (const claim of completedClaims.rows) {
        const result = parseJsonSafe(claim.result_json);
        if (!result || !result.attempt_id) continue;
        const status = {
          version: 2,
          backup_id: result.backup_id ?? claim.backup_id ?? null,
          attempt_id: result.attempt_id,
          attempt_at: result.attempt_at || toIso(claim.attempt_at),
          aggregate: result.aggregate,
          telegram: result.telegram,
          mega: result.mega,
        };
        if (!status.aggregate || !status.telegram || !status.mega) continue;
        const persisted = await persistCloudStatus(status);
        if (persisted) {
          await q1(
            "UPDATE cloud_backup_attempts SET result_json = $2, updated_at = now() WHERE idempotency_key = $1 AND status = 'completed'",
            [claim.idempotency_key, JSON.stringify({ ...result, persisted: true })]
          );
          break;
        }
      }
      return true;
    });
  } catch (e) {
    console.error('[cloud-backup] status reconciliation failed:', e.message);
    return false;
  }
}

const CLAIM_LEASE_MS_EXPORTED = CLAIM_LEASE_MS;

export async function acquireCloudBackupClaim(idempotencyKey, attemptId, backupId = null) {
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '') {
    return { acquired: false, reason: 'missing-key', claim: null, ownerToken: null };
  }
  const key = idempotencyKey.trim();
  const now = new Date();
  const leaseExpires = new Date(now.getTime() + CLAIM_LEASE_MS);
  const ownerToken = `${CLOUD_OWNER_INSTANCE_ID}:${crypto.randomUUID()}`;

  try {
    const inserted = await q1(
      "INSERT INTO cloud_backup_attempts (idempotency_key, attempt_id, backup_id, status, attempt_at, lease_expires_at, owner_token) VALUES ($1, $2, $3, 'claimed', $4, $5, $6) ON CONFLICT (idempotency_key) DO NOTHING RETURNING *",
      [key, attemptId, backupId, now.toISOString(), leaseExpires.toISOString(), ownerToken]
    );

    if (inserted) {
      return { acquired: true, reason: 'new-claim', claim: inserted, ownerToken };
    }

    const existing = await q1(
      'SELECT * FROM cloud_backup_attempts WHERE idempotency_key = $1',
      [key]
    );
    if (!existing) {
      return { acquired: false, reason: 'lookup-failed', claim: null, ownerToken: null };
    }

    if (backupId !== null && existing.backup_id !== null && String(existing.backup_id) !== String(backupId)) {
      return { acquired: false, reason: 'conflicting-identity', claim: existing, ownerToken: null };
    }

    const status = existing.status;
    const leaseExpired = new Date(existing.lease_expires_at) < now;

    if (status === 'completed') {
      return { acquired: false, reason: 'already-completed', claim: existing, ownerToken: null };
    }

    if (status === 'ambiguous') {
      return { acquired: false, reason: 'ambiguous', claim: existing, ownerToken: null };
    }

    if (status === 'claimed' || status === 'uploading') {
      if (!leaseExpired) {
        return { acquired: false, reason: 'in-progress', claim: existing, ownerToken: null };
      }
      if (String(existing.attempt_id) !== String(attemptId)) {
        return { acquired: false, reason: 'conflicting-attempt', claim: existing, ownerToken: null };
      }
      if (status === 'uploading') {
        // Provider upload may already have succeeded before the crash. Do not
        // allow another worker to start a duplicate upload; mark ambiguous and
        // let durable evidence/provider lookup decide.
        const updated = await q1(
          `UPDATE cloud_backup_attempts
              SET status = 'ambiguous', error_text = COALESCE(NULLIF(error_text, ''), 'lease_expired_during_upload'), updated_at = now()
            WHERE idempotency_key = $1
              AND status = 'uploading'
              AND lease_expires_at < now()
            RETURNING *`,
          [key]
        );
        return { acquired: false, reason: 'ambiguous', claim: updated || existing, ownerToken: null };
      }
      // Expired 'claimed' means no provider upload was started (uploading is
      // recorded durably before every provider call). Safe atomic takeover.
      const updated = await q1(
        `UPDATE cloud_backup_attempts
            SET status = 'claimed', lease_expires_at = $2, updated_at = now(),
                error_text = NULL, owner_token = $3, upload_completed_at = NULL
          WHERE idempotency_key = $1
            AND attempt_id = $4
            AND status = 'claimed'
            AND lease_expires_at < now()
          RETURNING *`,
        [key, leaseExpires.toISOString(), ownerToken, String(existing.attempt_id)]
      );
      if (!updated) {
        return { acquired: false, reason: 'lost-race', claim: existing, ownerToken: null };
      }
      return { acquired: true, reason: 'stale-recovered', claim: updated, ownerToken };
    }

    if (status === 'failed' || status === 'expired') {
      // Retry keeps the same logical attempt identity (attempt_id/attempt_at).
      const updated = await q1(
        `UPDATE cloud_backup_attempts
            SET status = 'claimed', lease_expires_at = $2, updated_at = now(),
                error_text = NULL, result_json = NULL, owner_token = $3, upload_completed_at = NULL
          WHERE idempotency_key = $1
            AND status IN ('failed', 'expired')
          RETURNING *`,
        [key, leaseExpires.toISOString(), ownerToken]
      );
      if (!updated) {
        return { acquired: false, reason: 'lost-race', claim: existing, ownerToken: null };
      }
      return { acquired: true, reason: 'retry-after-failure', claim: updated, ownerToken };
    }

    if (existing.owner_token === null || existing.owner_token === undefined) {
      const updated = await q1(
        "UPDATE cloud_backup_attempts SET status = 'claimed', lease_expires_at = $2, updated_at = now(), error_text = NULL, owner_token = $3 WHERE idempotency_key = $1 AND (owner_token IS NULL) RETURNING *",
        [key, leaseExpires.toISOString(), ownerToken]
      );
      if (updated) {
        return { acquired: true, reason: 'legacy-takeover', claim: updated, ownerToken };
      }
    }

    return { acquired: false, reason: 'unknown-status', claim: existing, ownerToken: null };
  } catch (e) {
    console.error('[cloud-backup] claim acquisition failed:', e.message);
    return { acquired: false, reason: 'error', claim: null, ownerToken: null, error: e.message };
  }
}

export async function updateCloudBackupClaim(idempotencyKey, status, result = null, errorText = null, ownerToken = null, uploadCompletedAt = null) {
  if (!idempotencyKey) return { updated: false, ownershipLost: false };
  try {
    const now = new Date();
    const leaseExpires = new Date(now.getTime() + CLAIM_LEASE_MS);
    const whereClause = ownerToken
      ? "WHERE idempotency_key = $1 AND owner_token = $6 AND status IN ('claimed', 'uploading', 'ambiguous')"
      : 'WHERE idempotency_key = $1';
    const params = ownerToken
      ? [idempotencyKey, status, result ? JSON.stringify(result) : null, errorText, leaseExpires.toISOString(), ownerToken]
      : [idempotencyKey, status, result ? JSON.stringify(result) : null, errorText, leaseExpires.toISOString()];
    const extraSet = uploadCompletedAt ? ', upload_completed_at = $' + (params.length + 1) : '';
    if (uploadCompletedAt) params.push(uploadCompletedAt);
    const updated = await q1(
      'UPDATE cloud_backup_attempts SET status = $2, result_json = $3, error_text = $4, lease_expires_at = $5, updated_at = now()' + extraSet + ' ' + whereClause + ' RETURNING *',
      params
    );
    if (!updated && ownerToken) {
      console.warn('[cloud-backup] claim update lost ownership for key', idempotencyKey);
      return { updated: false, ownershipLost: true };
    }
    return { updated: !!updated, ownershipLost: false };
  } catch (e) {
    console.error('[cloud-backup] claim update failed:', e.message);
    return { updated: false, ownershipLost: false, error: e.message };
  }
}

export async function releaseIdleOwnedCloudClaims() {
  const summary = { released: 0, retained: 0, failed: 0, errors: [] };
  try {
    const rows = await query(
      "SELECT idempotency_key, status, owner_token FROM cloud_backup_attempts WHERE owner_token LIKE $1 AND status IN ('claimed', 'uploading', 'ambiguous')",
      [`${CLOUD_OWNER_INSTANCE_ID}:%`]
    );
    for (const row of rows?.rows || []) {
      if (row.status !== 'claimed' || activeProviderOperations.has(row.idempotency_key)) {
        // Uploading/ambiguous/in-flight work is retained for lease expiry and reconciliation.
        summary.retained += 1;
        continue;
      }
      const deleted = await q1(
        "DELETE FROM cloud_backup_attempts WHERE idempotency_key = $1 AND owner_token = $2 AND status = 'claimed' RETURNING idempotency_key",
        [row.idempotency_key, row.owner_token]
      );
      if (deleted) summary.released += 1;
      else summary.retained += 1;
    }
  } catch (e) {
    summary.failed += 1;
    summary.errors.push(e?.message || String(e));
    console.error('[cloud-backup] idle claim release failed:', e?.message || e);
  }
  return summary;
}

export async function renewCloudBackupClaim(idempotencyKey, ownerToken, leaseMs = CLAIM_LEASE_MS_EXPORTED) {
  if (!idempotencyKey || !ownerToken) return { renewed: false, ownershipLost: true };
  try {
    const now = new Date();
    const leaseExpires = new Date(now.getTime() + leaseMs);
    const updated = await q1(
      "UPDATE cloud_backup_attempts SET lease_expires_at = $3, updated_at = now() WHERE idempotency_key = $1 AND owner_token = $2 AND status IN ('claimed', 'uploading') RETURNING *",
      [idempotencyKey, ownerToken, leaseExpires.toISOString()]
    );
    if (updated) return { renewed: true, ownershipLost: false, claim: updated };
    const existing = await q1('SELECT status, owner_token FROM cloud_backup_attempts WHERE idempotency_key = $1', [idempotencyKey]);
    if (!existing) return { renewed: false, ownershipLost: true };
    if (existing.owner_token === ownerToken) return { renewed: false, ownershipLost: false };
    return { renewed: false, ownershipLost: true };
  } catch (e) {
    console.error('[cloud-backup] claim renewal failed:', e.message);
    return { renewed: false, ownershipLost: false, error: e.message };
  }
}

// Generate a cryptographically random 64-bit Telegram random_id as BigInt.
// Never routed through an unsafe JavaScript Number.
export function generateTelegramRandomId() {
  const buf = crypto.randomBytes(8);
  // Interpret as unsigned 64-bit, then mask the high bit to keep it within
  // signed BIGINT range (PostgreSQL BIGINT is signed). Still ~63 bits of entropy.
  let v = BigInt('0x' + buf.toString('hex'));
  v = v & ((BigInt(1) << BigInt(63)) - BigInt(1));
  if (v === BigInt(0)) v = BigInt(1);
  return v;
}

export async function getTelegramRandomId(idempotencyKey) {
  if (!idempotencyKey) return null;
  try {
    const row = await q1(
      'SELECT telegram_random_id::text AS telegram_random_id FROM cloud_backup_attempts WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    if (!row || row.telegram_random_id === null || row.telegram_random_id === undefined) return null;
    return BigInt(row.telegram_random_id);
  } catch (e) {
    console.error('[cloud-backup] telegram random_id lookup failed:', e.message);
    return null;
  }
}

export async function persistTelegramRandomId(idempotencyKey, randomId) {
  if (!idempotencyKey || randomId === null || randomId === undefined) return false;
  const value = typeof randomId === 'bigint' ? randomId : BigInt(randomId);
  try {
    // Only set when not already present, so a retry never overwrites the
    // original ID (uniqueness + immutability).
    await query(
      'UPDATE cloud_backup_attempts SET telegram_random_id = COALESCE(telegram_random_id, $2), updated_at = now() WHERE idempotency_key = $1',
      [idempotencyKey, value.toString()]
    );
    return true;
  } catch (e) {
    console.error('[cloud-backup] telegram random_id persist failed:', e.message);
    return false;
  }
}

export async function resolveTelegramRandomId(idempotencyKey) {
  // Reuse the persisted ID if present; otherwise generate and persist a new one.
  const existing = await getTelegramRandomId(idempotencyKey);
  if (existing !== null) return existing;
  const generated = generateTelegramRandomId();
  await persistTelegramRandomId(idempotencyKey, generated);
  // Re-read to honor any concurrent writer's value (uniqueness).
  const reconciled = await getTelegramRandomId(idempotencyKey);
  return reconciled !== null ? reconciled : generated;
}

export async function getCloudBackupClaim(idempotencyKey) {
  if (!idempotencyKey) return null;
  try {
    const row = await q1(
      'SELECT * FROM cloud_backup_attempts WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    if (row) {
      try {
        const ridRow = await q1(
          'SELECT telegram_random_id::text AS rid FROM cloud_backup_attempts WHERE idempotency_key = $1',
          [idempotencyKey]
        );
        if (ridRow && ridRow.rid !== null && ridRow.rid !== undefined) row.telegram_random_id = ridRow.rid;
      } catch {}
    }
    return row || null;
  } catch (e) {
    console.error('[cloud-backup] claim lookup failed:', e.message);
    return null;
  }
}

export async function getCloudBackupStatus({ backupId = null } = {}) {
  const normalizedBackupId = backupId === undefined || backupId === null || backupId === ''
    ? null : String(backupId);
  const raw = await readPersistedCloudStatus();
  const status = normalizeCloudStatus(raw);
  if (!status) return null;
  if (normalizedBackupId !== null && String(status.backup_id) !== normalizedBackupId) return null;
  return status;
}
