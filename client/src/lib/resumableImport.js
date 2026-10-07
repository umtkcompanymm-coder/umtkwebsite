// ============================================================
//  📡 QGIS တင်သွင်းရေး — ပြန်စနိုင်သည့် (resumable) တင်ပို့မှု
//
//  ပြဿနာ — QGIS export (zip ≤25MB) ကို တစ်ခါတည်း တင်နေစဉ် အင်တာနက် ပြတ်ကျလျှင်
//  ဖိုင် တစ်ခုလုံး ပြန်တင်ရသည် (80% ရောက်ပြီးမှ ပြတ်လျှင်လည်း ထို 80% ဆုံးရှုံး)။
//
//  ဖြေရှင်း — ဖိုင်ကို **အပိုင်း (part) များ** ဖြတ်၍ တင်သည်။ ဆာဗာ (server/lib/importSessions.js)
//  က တင်ပြီးသား အပိုင်းများကို session တစ်ခုအောက်တွင် သိမ်းထားသည်။ ပြတ်ကျလျှင် —
//   ① အပိုင်း တစ်ခုစီကို retry (backoff) ဖြင့် အလိုအလျောက် ပြန်စမ်း (blip များအတွက်)
//   ② မရနိုင်သေးလျှင် session ကို မီးလင်းထား၍ "ပြန်စမည်" ခလုတ်ဖြင့် **ကျန်သည့် အပိုင်းများသာ** တင်
//   ③ အကြိုပြ (dry) ပြီးနောက် တကယ် သွင်းချိန်တွင် **ပြန်မတင်** — ဆာဗာပေါ်က အပိုင်းများကိုသာ စုသည်
//
//  ⚠️ zip ဖိုင်ကို အပိုင်း 4MB ဖြတ်သဖြင့် အပိုင်း အရေအတွက် အနည်းငယ်သာ (≤7) — request
//  အရေအတွက် မများ။ ဖိုဒါ တင်ခြင်းတွင်လည်း ဖိုင် ≤150 ခု = အပိုင်း တစ်ခု (relative path များ အတိုင်း)။
// ============================================================
import { api } from '../api.js';

/** zip အပိုင်း တစ်ခု၏ အရွယ်အစား (server ၏ MAX_PART_BYTES = 8MB ထက် ငယ်ရမည်) */
export const PART_SIZE = 4 * 1024 * 1024;
/** ဖိုဒါ တင်ခြင်း — အပိုင်း တစ်ခုတွင် ဖိုင် အများဆုံး (server နှင့် တူရမည်) */
export const MAX_FILES_PER_PART = 150;
/** server ကန့်သတ် — အပိုင်း တစ်ခု၏ အများဆုံး bytes */
export const MAX_PART_BYTES = 8 * 1024 * 1024;
/** အပိုင်း တစ်ခုအတွက် အလိုအလျောက် ကြိုးစားမှု အရေအတွက် (ပထမ ကြိုးစားမှု အပါ) */
export const MAX_ATTEMPTS = 3;
/** retry ကြားထား အချိန် (ms) — ကြိုးစားမှု ၂ ခုမြောက်/၃ ခုမြောက် မတိုင်မီ */
export const RETRY_DELAYS = [1000, 3000];
/** 🧪 စမ်းသပ်ရေး — retry ကြားထား အချိန် ကို လျှော့နိုင်ရန် (စမ်းသပ်မှုများ စက္ကန့်များစွာ မစောင့်ရ)
 *  ⚠️ ထုတ်လုပ်ရေး ကုဒ်မှ မခေါ်ပါ — စမ်းသပ်မှုများသာ သုံးသည် */
let retryPlan = [...RETRY_DELAYS];
export function setRetryDelaysForTest(list) {
  retryPlan = Array.isArray(list) ? [...list] : [...RETRY_DELAYS];
}
/** localStorage key — page ပြန်ဖွင့်သည့် အခါမှာလည်း session ကို မှတ်မိစေရ */
export const LS_KEY = 'umtk.qgisImportSession';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fileOf = (v) => (v && typeof v === 'object' ? v : null);

/**
 * တင်ရန် ဖိုင်များ → manifest + အပိုင်း စာရင်း။
 * `parts` သည် QgisImportPanel ၏ ပုံစံ — `[[field, File, filename?]]`:
 *  · zip တစ်လုံးတည်း (`[['file', File]]`) → 4MB အပိုင်းများ
 *  · ဖိုဒါ ဖိုင်များ (`[['files', File, 'layers/x.js']]`) → ဖိုင် ≤150 ခု အစုအဝေး
 *
 * @param {Array<[string, File, string?]>} parts
 * @returns {{ kind: 'zip'|'files', name: string, hash: string, size: number,
 *             parts: Array<{name: string, size: number}>, items: Array<object> }}
 */
export function buildManifest(parts) {
  const list = (parts || []).filter((p) => Array.isArray(p) && fileOf(p[1]));
  if (!list.length) throw new Error('တင်ရန် ဖိုင် မတွေ့ပါ');

  const single = list.length === 1 && list[0][0] === 'file' ? list[0][1] : null;
  if (single) {
    const size = Number(single.size) || 0;
    const count = Math.max(1, Math.ceil(size / PART_SIZE));
    const items = [];
    for (let i = 0; i < count; i++) {
      const start = i * PART_SIZE;
      const end = Math.min(size, start + PART_SIZE);
      items.push({
        index: i,
        field: 'chunk',
        name: `${single.name || 'export.zip'} #${i + 1}/${count}`,
        size: end - start,
        blob: single.slice(start, end),
      });
    }
    return {
      kind: 'zip',
      name: single.name || 'export.zip',
      // resume စစ်ဆေးရန် အမှတ်အသား — နာမည်+အရွယ်အစား တူသည့် ဖိုင် ဟုတ်/မဟုတ်
      hash: `${single.name || 'export.zip'}:${size}`,
      size,
      parts: items.map((it) => ({ name: it.name, size: it.size })),
      items,
    };
  }

  // ဖိုဒါ — အပိုင်း အစုအဝေးများ (ဖိုင် အရေအတွက်/အရွယ်အစား ကန့်သတ်ချက်အလိုက်)
  const items = [];
  let cur = null;
  const paths = [];
  for (const [field, file, relPath] of list) {
    const p = String(relPath || file.name || '');
    if (field !== 'files') continue;
    if (Number(file.size) > MAX_PART_BYTES) {
      throw new Error(`${p} — ဖိုင် တစ်ခုချင်း ${Math.round(MAX_PART_BYTES / 1024 / 1024)}MB ကျော်နေသည် · zip လုပ်၍ တင်ပါ`);
    }
    if (!cur || cur.blobs.length >= MAX_FILES_PER_PART || cur.size + file.size > MAX_PART_BYTES) {
      cur = { index: items.length, field: 'files', name: '', size: 0, blobs: [], paths: [] };
      items.push(cur);
    }
    cur.blobs.push({ blob: file, name: p });
    cur.paths.push(p);
    cur.size += Number(file.size) || 0;
    paths.push(`${p}:${file.size}`);
  }
  if (!items.length) throw new Error('တင်ရန် ဖိုင် မတွေ့ပါ');
  for (const it of items) {
    const root = String(it.paths[0] || '').split('/')[0];
    it.name = `${root} · ${it.paths.length} ဖိုင်`;
  }
  const root = String(list[0][2] || list[0][1].name || '').split('/')[0];
  const size = items.reduce((n, it) => n + it.size, 0);
  return {
    kind: 'files',
    name: root,
    // ⚠️ ဖိုင် စာရင်း (path+size) ကို hash အဖြစ် — resume တွင် တူညီသည့် ဖိုဒါ ဟုတ်ကြောင်း စစ်ရန်
    hash: `${root}:${paths.length}:${size}:${paths.join(',').length}`,
    size,
    parts: items.map((it) => ({ name: it.name, size: it.size })),
    items,
  };
}

/** session အသစ် ဖွင့် (manifest ကို ဆာဗာသို့ ပို့) */
export async function openImportSession(manifest) {
  const res = await api.post('/api/plots/import/session', {
    kind: manifest.kind,
    name: manifest.name,
    hash: manifest.hash,
    parts: manifest.parts,
  });
  return res?.session || null;
}

/**
 * session အခြေအနေ — ရှိ/မရှိ။
 * ⚠️ 404/410 (session မရှိ/သက်တမ်းကုန်) ကို null အဖြစ် ပြန်သည် — အမှား မပစ် (အသစ် ပြန်စရုံ)
 */
export async function fetchSession(id) {
  if (!id) return null;
  try {
    const res = await api.get(`/api/plots/import/session/${encodeURIComponent(id)}`);
    return res?.session || null;
  } catch (e) {
    if (e?.status === 404 || e?.status === 410) return null;
    throw e;
  }
}

/** session ပယ် (ဖိုင်များ ဖျက်) — user က ဖိုင်ပြောင်း/ဖျက်လျှင် */
export async function cancelImportSession(id) {
  if (!id) return false;
  try {
    await api.del(`/api/plots/import/session/${encodeURIComponent(id)}`);
    return true;
  } catch {
    return false;
  }
}

/** အပိုင်း တစ်ခု တင် (zip အပိုင်း → `chunk` · ဖိုဒါ အစု → `files`) */
export async function sendPart(sessionId, item, onProgress) {
  const fields = item.field === 'chunk'
    ? { chunk: { blob: item.blob, size: item.size } }
    : { files: item.blobs };
  return api.uploadFields(
    `/api/plots/import/session/${encodeURIComponent(sessionId)}/part/${item.index}`,
    fields,
    onProgress
  );
}

/** တင်ပြီးသား အပိုင်းများကို စု၍ import (dry=1 → အကြိုပြ · မဟုတ်လျှင် တကယ် သွင်း) */
export async function commitImportSession(sessionId, { dry = false, styleFrom, zoomFrom } = {}) {
  const body = { styleFrom, zoomFrom };
  if (dry) body.dry = '1';
  return api.post(`/api/plots/import/session/${encodeURIComponent(sessionId)}/commit`, body, dry ? { skipGuard: true } : {});
}

/**
 * ကျန်သည့် အပိုင်းများကို တင် — အပိုင်း တိုင်း retry (backoff) ဖြင့်။
 * ⚠️ အမှား ပစ်မည် မဟုတ် — မအောင်မြင်လျှင် ရလဒ်ဖြင့် ပြန်သည် (UI က ပြန်စနိုင်ရန်
 *    session id နှင့် တင်ပြီးသား အပိုင်းများကို ဆက်ကိုင်)။
 *
 * @param {{ sessionId: string, manifest: object, received?: number[], onProgress?: Function,
 *           onAttempt?: Function, attempts?: number, delay?: Function }} opts
 * @returns {Promise<{ ok: boolean, received: number[], sent: number, error?: Error,
 *                     expired?: boolean, message?: string }>}
 */
export async function pushParts({ sessionId, manifest, received = [], onProgress, onAttempt, attempts = MAX_ATTEMPTS, delay = sleep }) {
  const done = new Set(received);
  const totalBytes = manifest.size || manifest.items.reduce((n, it) => n + it.size, 0);
  // တင်ပြီးသား အပိုင်းများ၏ bytes — resume တွင် % သည် မှန်ရမည် (အစမှ ပြန်မစတော့သဖြင့်)
  let bytesUploaded = manifest.items.reduce((n, it) => (done.has(it.index) ? n + it.size : n), 0);
  const partCount = manifest.items.length;
  let sent = 0;
  const report = (loaded, current) => onProgress?.({
    loaded,
    total: totalBytes,
    pct: totalBytes ? Math.min(99, Math.round((loaded / totalBytes) * 100)) : 0,
    part: current || done.size,
    parts: partCount,
  });
  report(bytesUploaded);

  for (const item of manifest.items) {
    if (done.has(item.index)) continue;
    let lastError = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await sendPart(sessionId, item, ({ loaded }) => report(Math.min(totalBytes, bytesUploaded + (Number(loaded) || 0)), done.size + 1));
        done.add(item.index);
        sent++;
        bytesUploaded += item.size;
        lastError = null;
        report(bytesUploaded);
        break;
      } catch (e) {
        lastError = e;
        // ⚠️ အမှား အမျိုးအစား ခွဲသည် —
        //   · network (ဆက်သွယ်မှု ပြတ်) / 5xx → retry နှင့် ထိုက်
        //   · 400/409 (အပိုင်း အရွယ်အစား မကိုက် စသည်) → ထပ်စမ်းလည်း မထူးပါ
        //   · 401/403 → ခွင့်ပြုချက် — ရပ်ပြီး session မဖျက် (ပြန်စနိုင်)
        const retryable = e?.network === true || (e?.status >= 500 && e?.status < 600) || e?.status == null;
        if (!retryable) {
          return { ok: false, received: [...done], sent, error: e, expired: e?.status === 410, message: e?.message, bytes: bytesUploaded };
        }
        if (attempt < attempts) {
          const waitMs = retryPlan[Math.min(attempt - 1, Math.max(0, retryPlan.length - 1))] ?? 0;
          onAttempt?.({ attempt: attempt + 1, attempts, waitMs, itemIndex: item.index });
          await delay(waitMs);
        }
      }
    }
    if (lastError) {
      return {
        ok: false,
        received: [...done],
        sent,
        bytes: bytesUploaded,
        error: lastError,
        // 410 = session သက်တမ်းကုန် — ထိုအခါ အစမှ ပြန်စရမည် (UI က ခွဲပြသည်)
        expired: lastError?.status === 410,
        message: lastError?.message,
      };
    }
  }
  onProgress?.({ loaded: totalBytes, total: totalBytes, pct: 100, part: partCount, parts: partCount });
  return { ok: true, received: [...done], sent, bytes: bytesUploaded };
}

/** session ကို localStorage တွင် မှတ် — page ပြန်ဖွင့်လျှင် (ဖိုင်ကို ပြန်ရွေးသည့်အခါ) ဆက်ရန် */
export function rememberSession(entry) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ ...entry, at: Date.now() }));
  } catch { /* private mode/storage ပြည့် — မမှတ်လည်း ရ */ }
}

/** မှတ်ထားသည့် session — manifest နှင့် ကိုက်လျှင်သာ ပြန်သည် (မကိုက်လျှင် ဖျက်) */
export function recallSession(manifest) {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved?.id) return null;
    const same = saved.kind === manifest.kind && saved.hash === manifest.hash;
    if (!same) { localStorage.removeItem(LS_KEY); return null; }
    return saved;
  } catch {
    return null;
  }
}

/** မှတ်ထားသည့် session ကို ဖျက် (import ပြီး/ပယ်ပြီး) */
export function forgetSession() {
  try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
}
