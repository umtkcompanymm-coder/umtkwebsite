// ============================================================
//  📡 QGIS တင်သွင်းရေး — ပြန်စနိုင်သည့် (resumable) upload session
//
//  ပြဿနာ — QGIS export (zip ≤25MB · ဖိုဒါ ဖိုင် ရာထောင်) ကို တစ်ခါတည်း
//  multipart POST ဖြင့် တင်သည်။ အင်တာနက် ပြတ်ကျလျှင် **အစမှ ပြန်တင်**ရသည် —
//  80% ရောက်ပြီးမှ ပြတ်လျှင် ထို 80% လည်း ဆုံးရှုံးသည်။ ထို့အပြင် အကြိုပြ (dry=1)
//  ပြီးနောက် တကယ် သွင်းချိန်တွင်လည်း payload ကို **ဒုတိယအကြိမ်** ပြန်တင်ရသည်။
//
//  ဖြေရှင်း — session တစ်ခု ဖွင့်၍ **အပိုင်း (part) လိုက်** တင်သည်။
//   · zip  → ဖိုင်ကို PART_SIZE အပိုင်းများ ဖြတ်၍ တင်သည် (ကြီးသော zip ပါ resume ရ)
//   · ဖိုဒါ → ဖိုင် တစ်ခု = အပိုင်း တစ်ခု
//  အင်တာနက် ပြတ်လျှင် session က ဆာဗာပေါ်တွင် ကျန်နေသည် — client က
//  `GET /import/session/:id` ဖြင့် တင်ပြီးသား အပိုင်းများကို ဖတ်၍ **ကျန်သည့်
//  အပိုင်းများသာ** ပြန်တင်သည်။
//
//  ⚠️ ဒေတာ ဘေးကင်းရေး —
//   · ဖိုင်များကို `os.tmpdir()` အောက် session ဖိုဒါ တစ်ခုစီတွင်သာ ရေးသည် (client သို့
//     တစ်နေရာမှ ပြန်မပို့ · web-executable အဖြစ် serve မလုပ်)
//   · session တစ်ခုစီ၏ စုစုပေါင်း အရွယ်အစား/အပိုင်း အရေအတွက် တင်းကျပ်စွာ ကန့်သတ်
//   · TTL (30 မိနစ်) ကုန်လျှင် ဖိုဒါ အလိုအလျောက် ဖျက် · import တကယ် ပြီးလျှင် ချက်ချင်း ဖျက်
//   · manifest ကို disk (`manifest.json`) ပေါ်တွင်ပါ သိမ်းသည် — ဆာဗာ restart / PM2
//     worker ပြောင်းလဲချိန်တွင်လည်း တင်ထားပြီးသား အပိုင်းများ မပျောက် (Map က cache သာ)
// ============================================================
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

/** session သက်တမ်း — ပြတ်ကျပြီး ပြန်မလာလျှင် ဤအချိန်အထိ ပြန်စနိုင်သည် (en var ဖြင့် စမ်းနိုင်) */
export const SESSION_TTL_MS = Math.max(60_000, Number(process.env.QGIS_SESSION_TTL_MS) || 30 * 60 * 1000);
/** အပိုင်း တစ်ခု၏ အများဆုံး အရွယ်အစား (client က 4MB ဖြတ်သည် — နှစ်ဆ ခွင့်ပြု) */
export const MAX_PART_BYTES = 8 * 1024 * 1024;
/** session တစ်ခု၏ စုစုပေါင်း အများဆုံး အရွယ်အစား (zip 25MB · ဖိုဒါများ အတွက် လုံလောက်) */
export const MAX_SESSION_BYTES = 60 * 1024 * 1024;
/** session တစ်ခုတွင် အပိုင်း အများဆုံး အရေအတွက် (folder upload နှင့် တူ) */
export const MAX_PARTS = 3000;
/** အပိုင်း တစ်ခုတွင် ပါနိုင်သည့် ဖိုင် အရေအတွက် အများဆုံး (folder upload — request အရေအတွက် ချွေတာ) */
export const MAX_PART_FILES = 150;

export const IMPORT_TMP_ROOT = path.join(os.tmpdir(), 'umtk-qgis-import');
const ROOT = IMPORT_TMP_ROOT; // အတွင်းပိုင်း အသုံးပြုရန်

/** id → { id, kind, name, hash, parts[], receivedBytes, totalBytes, createdAt, expiresAt, dir, user } */
const sessions = new Map();
/** session တစ်ခုစီတွင် ဖြတ်လျှင် savePart များ တစ်ချိန်တည်း ရေးမိနိုင်သဖြင့် queue */
const queues = new Map();
/** disk manifest ရေးခြင်း queue — တစ်ချိန်တည်း ရေးမိ၍ ဖိုင်ပျက်ခြင်း ကာကွယ်ရန် */
const persistQueues = new Map();
/** session manifest ဖိုင်အမည် (session dir အတွင်း) — restart ပြီးနောက် ပြန်ဖတ်ရန် */
const MANIFEST_FILE = 'manifest.json';
/** session id ပုံစံ (openSession က ထုတ်ပေးသော base64url) — disk path traversal ကာကွယ်ရန် */
const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

export class ImportSessionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ImportSessionError';
    this.status = status;
  }
}

const isInt = (v) => Number.isInteger(v);
const bytesLabel = (n) => `${(n / (1024 * 1024)).toFixed(1)}MB`;

/** manifest ဖိုင်ကို ဖတ်သည် (JSON အကြမ်း) — id မမှန်/ဖိုင် မရှိ လျှင် null */
async function readManifestJson(idRaw) {
  const id = String(idRaw || '');
  if (!SESSION_ID_RE.test(id)) return null;
  try {
    const raw = await fs.readFile(path.join(ROOT, id, MANIFEST_FILE), 'utf8');
    const d = JSON.parse(raw);
    return d && d.id === id ? d : null;
  } catch {
    return null;
  }
}

/**
 * session ကို disk manifest အဖြစ် ရေးသည် (Map သာ cache — restart မှာ မှီခိုရာ)။
 * ⚠️ production တွင် instance ၂ ခု (`re-app` 3001 · `re-app@3002`) တပြိုင်နက် တက်သည်။
 * တူညီသည့် session ၏ request များက တစ်လှည့်စီ ရောက်နိုင်သဖြင့် ဟောင်းသော မိတ္တူက
 * ရေးလျှင် အခြားတစ်ခု သိမ်းပြီးသား အပိုင်းကို ပြန်ဖျက်မိနိုင်သည် ("အပိုင်း 1 ခု မတင်ရသေးပါ" 409)။
 * ထို့ကြောင့် disk ပေါ်ရှိ `received`/`stored` ကို **ပေါင်းပြီးမှ** ရေးသည် (union — လျော့မသွားစေရ)။
 */
async function writeManifest(s) {
  const dir = s.dir;
  await fs.mkdir(dir, { recursive: true });
  const disk = await readManifestJson(s.id).catch(() => null);
  const received = new Set(s.parts.filter((p) => p.received).map((p) => p.index));
  const stored = new Map(s.stored);
  for (const p of Array.isArray(disk?.parts) ? disk.parts : []) {
    const idx = Number(p?.index);
    if (Number.isInteger(idx) && idx >= 0 && idx < s.parts.length && p?.received) received.add(idx);
  }
  for (const pair of Array.isArray(disk?.stored) ? disk.stored : []) {
    const idx = Number(pair?.[0]);
    if (!Number.isInteger(idx) || idx < 0 || idx >= s.parts.length || stored.has(idx)) continue;
    const list = [];
    for (const e of Array.isArray(pair?.[1]) ? pair[1] : []) {
      const file = String(e?.file || '');
      if (!/^part-\d+(?:\/[^/\\]+)?$/.test(file)) continue;
      list.push({ originalname: String(e?.originalname || '').slice(0, 400), file });
    }
    if (list.length) stored.set(idx, list);
  }
  const receivedBytes = Math.max(Number(s.receivedBytes) || 0, Number(disk?.receivedBytes) || 0);
  // memory ကိုပါ ညှိ — နောက် request တွင် အမှန် အတိုင်း ဖြစ်ရန်
  for (const p of s.parts) if (received.has(p.index)) p.received = true;
  for (const [i, list] of stored) if (!s.stored.has(i)) s.stored.set(i, list);
  s.receivedBytes = receivedBytes;
  const data = {
    id: s.id,
    kind: s.kind,
    name: s.name,
    hash: s.hash,
    filesPerPart: s.filesPerPart || null,
    totalBytes: s.totalBytes,
    receivedBytes,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    parts: s.parts.map((p) => ({ index: p.index, name: p.name, size: p.size, received: received.has(p.index) })),
    stored: [...stored.entries()],
  };
  const tmp = path.join(dir, `.manifest-${process.pid}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(data));
  await fs.rename(tmp, path.join(dir, MANIFEST_FILE));
}

/**
 * 🔄 instance ၂ ခု တွင် မိတ္တူ (Map) က နောက်ကျနေနိုင်သည် — အပိုင်း မပြည့်သေးလျှင်
 * disk manifest မှ ဖတ်၍ `received`/`stored` ကို ပေါင်းသည်။ (commit တွင် "အပိုင်း မတင်ရသေးပါ"
 * 409 ဖြစ်ခဲ့သည့် အကြောင်းရင်း — 2026-12-14 production တိုင်ချက်)
 */
async function refreshFromDisk(s) {
  if (s.parts.every((p) => p.received)) return s;
  const d = await loadFromDisk(s.id).catch(() => null);
  if (!d) return s;
  let changed = false;
  for (const p of d.parts) {
    const cur = s.parts[p.index];
    if (cur && p.received && !cur.received) { cur.received = true; changed = true; }
  }
  for (const [idx, list] of d.stored) {
    if (!s.stored.has(idx)) { s.stored.set(idx, list); changed = true; }
  }
  if (changed) s.receivedBytes = Math.max(Number(s.receivedBytes) || 0, Number(d.receivedBytes) || 0);
  return s;
}

/** manifest ရေးခြင်းကို session အလိုက် queue (concurrent write မဖြစ်စေရ) */
function enqueuePersist(s) {
  const prev = persistQueues.get(s.id) || Promise.resolve();
  const next = prev.then(() => writeManifest(s), () => writeManifest(s));
  persistQueues.set(s.id, next.finally(() => { if (persistQueues.get(s.id) === next) persistQueues.delete(s.id); }));
  return next;
}

/** disk ပေါ်မှ session ကို ပြန်ဖတ် (restart/worker ပြောင်းပြီးနောက်) — မမှန်လျှင် null */
async function loadFromDisk(idRaw) {
  const id = String(idRaw || '');
  const d = await readManifestJson(id);
  if (!d) return null;
  try {
    if (d.kind !== 'zip' && d.kind !== 'files') return null;
    if (!Array.isArray(d.parts) || !d.parts.length || d.parts.length > MAX_PARTS) return null;
    const parts = d.parts.map((p, i) => ({
      index: i,
      name: String(p?.name ?? '').slice(0, 400),
      size: Number(p?.size),
      received: !!p?.received,
    }));
    if (parts.some((p) => !isInt(p.size) || p.size < 0)) return null;
    const stored = new Map();
    for (const pair of Array.isArray(d.stored) ? d.stored : []) {
      const idx = Number(pair?.[0]);
      if (!isInt(idx) || idx < 0 || idx >= parts.length) continue;
      const list = [];
      for (const e of Array.isArray(pair?.[1]) ? pair[1] : []) {
        const file = String(e?.file || '');
        // server က ထုတ်ပေးသော relative path သာ (`part-<i>` သို့ `part-<i>/<k>-<name>`) — traversal မထိ
        if (!/^part-\d+(?:\/[^/\\]+)?$/.test(file)) continue;
        list.push({ originalname: String(e?.originalname || '').slice(0, 400), file });
      }
      if (list.length) stored.set(idx, list);
    }
    return {
      id,
      dir: path.join(ROOT, id),
      user: null,
      kind: d.kind,
      name: String(d.name || '').slice(0, 300),
      hash: String(d.hash || '').slice(0, 128),
      parts,
      totalBytes: Number(d.totalBytes) || parts.reduce((n, p) => n + p.size, 0),
      stored,
      filesPerPart: d.filesPerPart || null,
      receivedBytes: Number(d.receivedBytes) || 0,
      createdAt: Number(d.createdAt) || Date.now(),
      expiresAt: Number(d.expiresAt) || 0,
    };
  } catch {
    return null;
  }
}

/** session ၏ အခြေအနေ (client မြင်ရမည့် ပုံစံ — ဖိုင် မပါ) */
function publicView(s) {
  const received = s.parts.filter((p) => p.received).map((p) => p.index);
  return {
    id: s.id,
    kind: s.kind,
    name: s.name,
    hash: s.hash,
    parts: s.parts.map((p) => ({ index: p.index, name: p.name, size: p.size, received: p.received })),
    received,
    receivedCount: received.length,
    partCount: s.parts.length,
    receivedBytes: s.receivedBytes,
    totalBytes: s.totalBytes,
    complete: received.length === s.parts.length,
    expiresAt: new Date(s.expiresAt).toISOString(),
    ttlMs: s.expiresAt - Date.now(),
  };
}

/** manifest မှန်/မမှန် စစ် (client က ပို့သည့် ဖိုင် စာရင်း — လုံခြုံရေး ကန့်သတ်ချက်များ အပါ) */
function validateManifest({ kind, name, hash, parts, filesPerPart }) {
  if (filesPerPart != null && (!isInt(Number(filesPerPart)) || Number(filesPerPart) < 1 || Number(filesPerPart) > MAX_PART_FILES)) {
    throw new ImportSessionError(`အပိုင်း တစ်ခုတွင် ဖိုင် ${MAX_PART_FILES} ခု ကျော် မထည့်ရပါ`, 400);
  }
  if (kind !== 'zip' && kind !== 'files') {
    throw new ImportSessionError('session အမျိုးအစား မမှန်ပါ (zip · files သာ)', 400);
  }
  if (!Array.isArray(parts) || !parts.length) {
    throw new ImportSessionError('တင်ရန် အပိုင်း မပါပါ', 400);
  }
  if (parts.length > MAX_PARTS) {
    throw new ImportSessionError(`ဖိုင် ${MAX_PARTS} ခု ကျော်နေသည် — QGIS export ဖိုဒါကို zip လုပ်ပါ`, 400);
  }
  let total = 0;
  parts.forEach((p, i) => {
    const size = Number(p?.size);
    const pname = String(p?.name ?? '');
    if (!isInt(size) || size < 0) throw new ImportSessionError(`အပိုင်း ${i + 1} ၏ အရွယ်အစား မမှန်ပါ`, 400);
    if (size > MAX_PART_BYTES) throw new ImportSessionError(`အပိုင်း ${i + 1} သည် ${bytesLabel(MAX_PART_BYTES)} ကျော်နေသည်`, 400);
    if (size === 0 && !pname) throw new ImportSessionError(`အပိုင်း ${i + 1} ဗလာ ဖြစ်နေသည်`, 400);
    total += size;
  });
  if (total > MAX_SESSION_BYTES) {
    throw new ImportSessionError(`တင်မည့် ပမာဏ ${bytesLabel(MAX_SESSION_BYTES)} ကျော်နေသည် — zip လုပ်ပါ`, 400);
  }
  return {
    kind,
    name: String(name || '').slice(0, 300),
    hash: String(hash || '').slice(0, 128),
    parts: parts.map((p, i) => ({
      index: i,
      name: String(p?.name ?? '').slice(0, 400),
      size: Number(p.size),
      received: false,
    })),
    totalBytes: total,
  };
}

/**
 * session အသစ် ဖွင့် — ဖိုဒါ (disk) ဖန်တီး၍ manifest ကို မှတ်ထားသည်။
 * @param {{ kind: 'zip'|'files', name?: string, hash?: string, parts: Array<{name: string, size: number}> }} manifest
 */
export async function openSession(manifest, user = null) {
  cleanupExpired();
  const m = validateManifest(manifest || {});
  const id = crypto.randomBytes(18).toString('base64url');
  const dir = path.join(ROOT, id);
  await fs.mkdir(dir, { recursive: true });
  const s = {
    id, dir, user,
    ...m,
    // အပိုင်း တစ်ခုစီတွင် တကယ် သိမ်းထားသည့် ဖိုင်များ — `files` kind တွင် နှိုင်းရ path များ လိုသည်
    stored: new Map(),
    filesPerPart: Number(m.filesPerPart || 0) || null,
    receivedBytes: 0,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  sessions.set(id, s);
  // disk ပေါ်တွင်ပါ သိမ်းသည် — restart/worker ပြောင်းချိန် Map ပျောက်လည်း ပြန်ဖတ်နိုင်ရန်
  await enqueuePersist(s).catch(() => {});
  return publicView(s);
}

/** session ရှာ — မရှိ/TTL ကုန် ဖျက်ပြီးလျှင် 410 Gone (Map မရှိလျှင် disk manifest မှ ပြန်ဖတ်) */
async function mustGetAsync(id) {
  const rawId = String(id || '');
  let s = sessions.get(rawId);
  if (s) {
    await refreshFromDisk(s); // 🔀 အခြား instance က သိမ်းထားသည့် အပိုင်းကို ပါ သိ စေရ
  } else {
    s = await loadFromDisk(rawId);
    if (s) {
      // disk ပေါ်ရှိ TTL ကုန်ပြီးဖြစ်လျှင် ပြန်မသုံးပါ (သန့်ရှင်းရေး sweeper က ဖျက်မည်)
      if (Date.now() > s.expiresAt) {
        throw new ImportSessionError('session သက်တမ်း ကုန်သွားပါ — ဖိုင်ကို ပြန်ရွေးပါ', 410);
      }
      sessions.set(s.id, s);
    }
  }
  if (!s) throw new ImportSessionError('တင်နေသည့် session မတွေ့ပါ (သက်တမ်း ကုန်သွားနိုင်သည်) — ဖိုင်ကို ပြန်ရွေးပါ', 410);
  if (Date.now() > s.expiresAt) {
    closeSession(s.id).catch(() => {});
    throw new ImportSessionError('session သက်တမ်း ကုန်သွားပါ — ဖိုင်ကို ပြန်ရွေးပါ', 410);
  }
  s.expiresAt = Date.now() + SESSION_TTL_MS; // အသုံးပြုနေသမျှ သက်တမ်း ဆွဲဆန့်
  return s;
}

/** တစ်ချိန်တည်း ရေးမှု မထိခိုက်စေရန် part တစ်ခုစီကို queue ဖြင့် ရေးသည် */
function withQueue(s, index, fn) {
  const key = `${s.id}:${index}`;
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(key, next.finally(() => { if (queues.get(key) === next) queues.delete(key); }));
  return next;
}

/** ဖိုင်နာမည် (နှိုင်းရ path) ကို disk ပေါ် ဘေးကင်းစွာ သိမ်းရန် ပြင်သည် */
const safeSeg = (name, fallback) => {
  const base = String(name || '').split(/[\\/]/).filter(Boolean).pop() || fallback;
  // ⚠️ disk ပေါ် ရေးသည့် အမည်တွင် path separator / NUL / control မပါစေရ
  // (မြန်မာ ဖိုင်နာမည် ဖြစ်လျှင် အစားထိုးခံရသည် — မူရင်း နှိုင်းရ path ကို `stored` တွင် မှတ်ထားသည်)
  return base.replace(/[^0-9A-Za-z._-]+/g, '_').slice(0, 120) || fallback;
};

/**
 * အပိုင်း တစ်ခု သိမ်း — အရွယ်အစား manifest နှင့် **အတိအကျ** ကိုက်ရမည် (မကိုက်လျှင် ငြင်း)။
 * ထို ကန့်သတ်ချက်သည် resume တွင် မှားယွင်းသည့် session ကို ပြန်မသုံးမိစေရန် ဒုတိယ အလွှာ ဖြစ်သည်
 * (zip အပိုင်း → `chunk` · ဖိုဒါ အပိုင်း → `files` အစုအဝေး)။
 *
 * @param {string} id session id
 * @param {number} index အပိုင်း အညွှန်း
 * @param {{ chunk?: {buffer: Buffer, originalname?: string}|null, files?: Array<{buffer: Buffer, originalname: string}> }} payload
 */
export async function savePart(id, index, payload = {}) {
  const s = await mustGetAsync(id);
  const i = Number(index);
  if (!isInt(i) || i < 0 || i >= s.parts.length) {
    throw new ImportSessionError('အပိုင်း အညွှန်း မမှန်ပါ', 400);
  }
  const part = s.parts[i];
  const chunk = payload.chunk || null;
  const files = payload.files || [];
  if (s.kind === 'zip' && !chunk) throw new ImportSessionError('zip အပိုင်း မပါပါ — ဖိုင်ကို ပြန်တင်ပါ', 400);
  if (s.kind === 'files' && !files.length) throw new ImportSessionError('ဖိုင် အပိုင်း မပါပါ — ပြန်တင်ပါ', 400);
  const buffers = chunk ? [Buffer.from(chunk.buffer || [])] : files.map((f) => Buffer.from(f.buffer || []));
  const got = buffers.reduce((n, b) => n + b.length, 0);
  if (got !== part.size) {
    throw new ImportSessionError(
      `အပိုင်း ${i + 1} ၏ အရွယ်အစား မကိုက်ပါ (လိုသည် ${part.size} · ရသည် ${got}) — ဖိုင်ကို ပြန်ရွေးပါ`,
      400
    );
  }
  return withQueue(s, i, async () => {
    const stored = [];
    if (chunk) {
      const file = `part-${i}`;
      await fs.writeFile(path.join(s.dir, file), buffers[0]);
      stored.push({ originalname: String(chunk.originalname || part.name || file), file });
    } else {
      const sub = path.join(s.dir, `part-${i}`);
      await fs.mkdir(sub, { recursive: true });
      for (let k = 0; k < files.length; k++) {
        const file = path.join(`part-${i}`, `${k}-${safeSeg(files[k].originalname, `f${k}`)}`);
        await fs.writeFile(path.join(s.dir, file), buffers[k]);
        // နှိုင်းရ path ကို မှတ်ထား — parse လုပ်ရာ (qgis2web_…/layers/…js) တွင် လိုသည်
        stored.push({ originalname: String(files[k].originalname || `f${k}`), file });
      }
    }
    s.stored.set(i, stored);
    if (!part.received) {
      part.received = true;
      s.receivedBytes += got;
    }
    await enqueuePersist(s).catch(() => {});
    return publicView(s);
  });
}

/** session အခြေအနေ — client က ပြန်စချိန်တွင် တင်ပြီးသား အပိုင်းများ သိရန် (disk fallback ပါ) */
export async function statusOf(id) {
  const s = await mustGetAsync(id);
  await enqueuePersist(s).catch(() => {}); // sliding TTL ကို disk manifest တွင် သိမ်းသည်
  return publicView(s);
}

/**
 * တင်ပြီးသား အပိုင်းများကို ပြန်စု၍ import လမ်းကြောင်း (parse) အတွက် ပြင်သည်။
 * @returns {Promise<{ kind: 'zip'|'files', zip: {originalname: string, buffer: Buffer}|null,
 *                     loose: Array<{originalname: string, buffer: Buffer}> }>}
 */
export async function assemble(id) {
  const s = await mustGetAsync(id);
  const missing = s.parts.filter((p) => !p.received);
  if (missing.length) {
    throw new ImportSessionError(
      `အပိုင်း ${missing.length} ခု မတင်ရသေးပါ — ပြန်စပါ (တင်ပြီးသား ${s.parts.length - missing.length}/${s.parts.length})`,
      409
    );
  }
  if (s.kind === 'zip') {
    const buffers = [];
    for (const p of s.parts) buffers.push(await fs.readFile(path.join(s.dir, `part-${p.index}`)));
    const name = /\.zip$/i.test(s.name) ? s.name : `${s.name || 'qgis2web_export'}.zip`;
    return { kind: 'zip', zip: { originalname: name, buffer: Buffer.concat(buffers) }, loose: [] };
  }
  const loose = [];
  for (const p of s.parts) {
    for (const f of s.stored.get(p.index) || []) {
      loose.push({ originalname: f.originalname, buffer: await fs.readFile(path.join(s.dir, f.file)) });
    }
  }
  return { kind: 'files', zip: null, loose };
}

/** session ဖျက် (ဖိုင်များပါ) — import ပြီး/ပယ်လျှင် ချက်ချင်း ခေါ်သည် */
export async function closeSession(id) {
  const rawId = String(id || '');
  const known = sessions.get(rawId);
  let diskSession = null;
  if (!known && SESSION_ID_RE.test(rawId)) diskSession = await loadFromDisk(rawId).catch(() => null);
  const s = known || diskSession;
  if (!s) return false;
  sessions.delete(rawId);
  // ⚠️ Windows တွင် ဖိုင် lock ကြောင့် ဖျက်မရနိုင်သေးလျှင် မကျစေရ (TTL cleanup က ထပ်ဖျက်မည်)
  const dir = s.dir;
  if (!dir) return false;
  persistQueues.delete(rawId);
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  return true;
}

/** TTL ကုန်သွားသည့် session များကို ရှင်းလင်း (cron မလို — route တိုင်း + interval မှ ခေါ်) */
export function cleanupExpired() {
  const now = Date.now();
  let n = 0;
  for (const s of [...sessions.values()]) {
    if (now > s.expiresAt) { sessions.delete(s.id); n++; fs.rm(s.dir, { recursive: true, force: true }).catch(() => {}); }
  }
  return n;
}

/** စမ်းသပ်ရေး/ပုံစံပြအတွက် — လက်ရှိ session အရေအတွက် */
export function sessionCount() {
  return sessions.size;
}

/**
 * Crash/restart ကြောင့် **ကွက်ကျန်ခဲ့သော** session ဖိုဒါများကို ရှင်းသည် (boot ချိန် တစ်ကြိမ်)။
 * ⚠️ `sessions` Map သည် in-memory ဖြစ်သဖြင့် restart ပြီးနောက် disk ပေါ်ရှိ session ဖိုဒါများကို
 * မည်သည့် session မှ မကိုးကားတော့ပါ — သို့သော် `cleanupExpired()` က Map ကိုသာ ကြည့်သဖြင့်
 * ၎င်းတို့ disk ပေါ်တွင် ထာဝရ ကျန်နေမည် (ဖိုင်ကြီးများ · upload အပိုင်းများ)။
 * ဤ function က **TTL ၏ ၂ ဆ** (၁ နာရီ) ထက် ဟောင်းသော ဖိုဒါများကိုသာ ဖျက်သည် —
 * အသက်ရှင်နေသော session သည် TTL (၃၀ မိနစ်) အတွင်း အမြဲ ရှိသဖြင့် မထိပါ။
 * (ဤဖိုဒါသည် client တင်လိုက်သည့် အပိုင်းများ၏ **staging** သာ — ဒေတာ အစစ်သည် DB (`plot_layers`) ထဲ ရောက်သည်။)
 */
export async function sweepOrphanedSessions() {
  const cutoff = Date.now() - SESSION_TTL_MS * 2;
  let removed = 0;
  let names = [];
  try {
    names = await fs.readdir(ROOT);
  } catch {
    return { removed: 0, root: ROOT }; // ဖိုဒါ မရှိသေး — session မဖွင့်ဖူး
  }
  for (const name of names) {
    const p = path.join(ROOT, name);
    try {
      const st = await fs.stat(p);
      if (!st.isDirectory() || st.mtimeMs >= cutoff) continue; // အသက်ရှင်နေဆဲ ဖြစ်နိုင်
      await fs.rm(p, { recursive: true, force: true });
      removed++;
    } catch { /* best-effort — ဖျက်လို့မရလျှင် ကျော် */ }
  }
  return { removed, root: ROOT };
}

// TTL cleanup — ၅ မိနစ်တိုင်း (`unref` ဖြင့် server ပိတ်လျှင် process ကို မချုပ်ထား)
const timer = setInterval(() => { try { cleanupExpired(); } catch { /* တိတ်ဆိတ် */ } }, 5 * 60 * 1000);
if (typeof timer.unref === 'function') timer.unref();
