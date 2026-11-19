// ============================================================
//  ⚙️ CPU pool — CPU-bound အလုပ်များကို worker_threads သို့ ရွှေ့သည်
// ------------------------------------------------------------
//  ဘာကာလဲ — Puppeteer PDF render · ExcelJS xlsx build/write · pdf-lib watermark ·
//  sharp thumbnail/strip composite တို့သည် **main event loop** ပေါ်တွင် မိနစ်ပိုင်း/စက္ကန့်ပိုင်း
//  ရပ်နေစေသည်။ ထို အချိန်အတွင်း API request အားလုံး (health, login, listing) စောင့်နေရသည် —
//  ဤ pool က ထို အလုပ်များကို သီးခြား thread သို့ ပို့၍ loop ကို လွတ်စေသည်။
//
//  သုံးပုံ (caller က ဤ module ကို ခေါ်ရုံ) —
//    if (cpuPoolEnabled()) return runTask('pdf.file', { html, footer, outPath, pdf });
//    /* မ ရနိုင်လျှင် (dev / CPU_POOL=0) — ကိုယ်တိုင် inline run */
//
//  ပတ်ဝန်းကျင် ချိန်ညှိချက် —
//    · CPU_POOL=0            — pool ပိတ် (အားလုံး inline — ယခင် အပြုအမူအတိုင်း)
//    · CPU_POOL_SIZE         — worker အရေအတွက် (default 2 · max 4)
//    · CPU_WORKER_IDLE_MS    — အလုပ် မရှိသော worker ကို ရပ်ချိန် (default 5 မိနစ် · 0 = မ ရပ်)
//    · CPU_TASK_TIMEOUT_MS   — task တစ်ခု အများဆုံး ကြာချိန် (default 3 မိနစ်)
//
//  ⚠️ worker #0 ကို **ပင်ထား** (idle ဖြစ်လည် မ ရပ်) — Chrome warm browser က ထို thread တွင်
//  ရှိသဖြင့် ပထမဆုံး PDF export ပြန် နှေးမသွားစေရ။ ကျန် worker များက idle ဖြစ်လျှင် ရပ်၍
//  memory (Chrome ~200MB) ပြန်လွတ်သည်။
//
//  တစ်ချိန်တည်း ကန့်သတ်ချက် — PDF/render task များကို **တစ်ခုချင်း** သာ လုပ်သည်
//  (Chrome instance ၂ ခု တစ်ပြိုင်နက် မ ဖွင့်စေရ — 1500M MemoryMax ကို မ ကျော်စေရန်)။
// ============================================================
import { Worker, isMainThread } from 'node:worker_threads';

const WORKER_URL = new URL('../workers/cpuWorker.js', import.meta.url);

const intEnv = (key, dflt) => {
  const n = parseInt(process.env[key] || '', 10);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
};

const SIZE = Math.max(1, Math.min(4, intEnv('CPU_POOL_SIZE', 2)));
const IDLE_MS = intEnv('CPU_WORKER_IDLE_MS', 5 * 60 * 1000);
const TIMEOUT_MS = Math.max(10 * 1000, intEnv('CPU_TASK_TIMEOUT_MS', 3 * 60 * 1000));
const ENABLED = process.env.CPU_POOL !== '0';

// 🔢 PDF/Chrome တစ်ချိန်တည်း အလုပ် အရေအတွက် — ယခင် ၁ ခုချင်း (serialize) ဖြစ်သဖြင့်
// PDF ၅ ခုက ၄.၅–၉.၂s တစ်ခုချင်း စောင့်ရသည်။ `CPU_PDF_PARALLEL` ဖြင့် ချိန်နိုင်သည် (1 … min(4, CPU_POOL_SIZE))။
// ⚠️ Chrome instance တစ်ခုစီ ~200–300MB — MemoryMax (1.5G) နှင့် တွဲစစ်ရမည်။
const PDF_PARALLEL = Math.max(1, Math.min(Math.min(4, SIZE), intEnv('CPU_PDF_PARALLEL', 1)));
const TYPE_LIMIT = {
  'pdf.file': PDF_PARALLEL,
  'pdf.buffer': PDF_PARALLEL,
  'render.png': PDF_PARALLEL,
  'pdf.watermark': 1, // pdf-lib (Chrome မ ပါ) — memory ကြီး၍ တစ်ခုချင်း
};
const limitFor = (type) => TYPE_LIMIT[type] || SIZE;

const workers = []; // { w, job, pinned, idleTimer, dead }
const queue = []; // { id, type, payload, resolve, reject, timer }
const running = new Map(); // type → count
let seq = 0;
let shuttingDown = false;

/** pool အသုံးပြုနိုင်/မနိုင် — caller က မ ရနိုင်လျှင် inline လုပ်ရန် ဤအချက်ကို စစ်ရမည် */
export function cpuPoolEnabled() {
  return ENABLED && isMainThread;
}

function bump(type, delta) {
  const n = (running.get(type) || 0) + delta;
  if (n <= 0) running.delete(type);
  else running.set(type, n);
}

function spawnWorker() {
  const w = new Worker(WORKER_URL);
  // pinned = Chrome warm browser ကိုင်ထားသည့် worker (တစ်ခုသာ) — ရှိပြီးသားဆိုလျှင် အသစ် မ ပင်ထားရ
  const rec = { w, job: null, pinned: !workers.some((r) => r.pinned), idleTimer: null, dead: false };
  // worker က process ကို ချုပ်ထားမ နေစေရ (shutdown ပြီးလျှင် / test ပြီးလျှင် process ကိုယ်တိုင် ထွက်နိုင်ရမည်)
  w.unref();
  w.on('message', (msg) => onMessage(rec, msg));
  w.on('error', (err) => failWorker(rec, err));
  w.on('exit', (code) => {
    if (!rec.dead && code !== 0) failWorker(rec, new Error('worker exit ' + code));
  });
  workers.push(rec);
  return rec;
}

function onMessage(rec, msg) {
  const job = rec.job;
  if (!job || msg.id !== job.id) return; // ကျန်ခဲ့သော ပြန်စာ — လျစ်လျူရှု
  clearTimeout(job.timer);
  rec.job = null;
  bump(job.type, -1);
  if (msg.ok) {
    job.resolve(msg.buf
      ? Buffer.from(msg.buf.buffer, msg.buf.byteOffset, msg.buf.byteLength)
      : msg.value);
  } else {
    job.reject(new Error(msg.error || 'cpu task failed'));
  }
  armIdle(rec);
  pump();
}

/** worker ကို pool မှ ဖယ်၍ ရပ်သည် (idempotent — error/idle/shutdown အားလုံး ဤတစ်နေရာတည်း) */
function retire(rec) {
  if (rec.dead) return;
  rec.dead = true;
  clearTimeout(rec.idleTimer);
  const i = workers.indexOf(rec);
  if (i > -1) workers.splice(i, 1);
  // listener ဖျက်ပြီးမှ ရပ်သည် — မဖျက်လျှင် message port က process ကို ချုပ်ထားနေတတ်သည်
  // (test / SIGTERM ပြီးနောက် process ကိုယ်တိုင် မ ထွက်နိုင်တော့)
  rec.w.removeAllListeners();
  return rec.w.terminate().catch(() => {});
}

function failWorker(rec, err) {
  if (rec.dead) return;
  if (rec.job) {
    clearTimeout(rec.job.timer);
    bump(rec.job.type, -1);
    rec.job.reject(err instanceof Error ? err : new Error(String(err)));
    rec.job = null;
  }
  retire(rec);
  pump(); // အလုပ်ကျန်များကို worker အသစ် ဖြင့် ဆက်လုပ်
}

function armIdle(rec) {
  clearTimeout(rec.idleTimer);
  if (rec.pinned || IDLE_MS === 0 || shuttingDown) return;
  rec.idleTimer = setTimeout(() => {
    if (!rec.job) retire(rec);
  }, IDLE_MS);
  rec.idleTimer.unref?.();
}

function freeWorker() {
  const idle = workers.find((r) => !r.dead && !r.job);
  if (idle) return idle;
  if (workers.length < SIZE) return spawnWorker();
  return null;
}

function pump() {
  if (shuttingDown) return;
  for (let i = 0; i < queue.length; i++) {
    const job = queue[i];
    if ((running.get(job.type) || 0) >= limitFor(job.type)) continue;
    const rec = freeWorker();
    if (!rec) return; // worker အားလုံး မ လွတ် — နောက်တစ်ချိန်
    queue.splice(i, 1);
    i--;
    clearTimeout(rec.idleTimer);
    rec.job = job;
    bump(job.type, 1);
    job.timer = setTimeout(() => {
      // ရပ်နေသော task (Chrome hang / ကြီးလွန်းသော xlsx) — worker ကို ရပ်၍ ပြန် spawn
      failWorker(rec, new Error(`cpu task "${job.type}" timeout (${TIMEOUT_MS}ms)`));
    }, TIMEOUT_MS);
    job.timer.unref?.();
    rec.w.postMessage({ id: job.id, type: job.type, payload: job.payload });
  }
}

/**
 * CPU task ကို worker သို့ ပို့သည်။
 * @param {string} type — worker registry ထဲက အမည် ('pdf.file' · 'xlsx.buffer' …)
 * @param {object} payload — structured-clone လုပ်နိုင်သော data (Buffer ပါ ရသည်)
 * @returns {Promise<any>} — task ၏ ရလဒ် (Buffer ဖြစ်လျှင် Buffer)
 */
export function runTask(type, payload = {}) {
  if (!ENABLED || !isMainThread) {
    return Promise.reject(new Error('cpuPool: disabled (CPU_POOL=0) သို့မဟုတ် worker thread အတွင်း'));
  }
  return new Promise((resolve, reject) => {
    queue.push({ id: ++seq, type, payload, resolve, reject, timer: null });
    pump();
  });
}

/** ops/monitoring — /api/health တွင် ပြသည် */
export function cpuPoolStats() {
  return {
    enabled: ENABLED,
    workers: workers.filter((r) => !r.dead).length,
    size: SIZE,
    busy: workers.filter((r) => r.job).length,
    queued: queue.length,
    running: Object.fromEntries(running),
    limits: { pdf: PDF_PARALLEL }, // ops — PDF တစ်ချိန်တည်း ကန့်သတ်ချက် မြင်ရန်
  };
}

/**
 * worker တစ်ခုကို "Chrome/browser ကို ပိတ်ပြီး ရပ်" ဟု မှာပြီး ack (သို့) timeout အထိ စောင့်သည်။
 * ⚠️ `terminate()` တစ်ခုတည်းဖြင့် Chrome child process က orphan ဖြစ်ကျန်သည် —
 * ထို့ကြောင့် ရပ်မည့် worker တိုင်းကို အရင် ဤ message ပို့ရသည်။
 */
function askWorkerClose(rec, ms = 3000) {
  if (rec.dead || !rec.w) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const id = ++seq;
    const fin = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      rec.w.off?.('message', onMsg);
      resolve();
    };
    const onMsg = (m) => { if (m && m.id === id) fin(); };
    const timer = setTimeout(fin, ms);
    rec.w.on?.('message', onMsg);
    rec.w.once?.('exit', fin);
    try {
      rec.w.postMessage({ id, type: 'cpu.shutdown', payload: {} });
    } catch {
      fin();
    }
  });
}

/** graceful shutdown — SIGTERM တွင် လက်ရှိ task များ ပြီးဆုံးရန် ခဏ စောင့်ပြီး ရပ်သည် */
export async function shutdownCpuPool({ waitMs = 10000 } = {}) {
  shuttingDown = true;
  const started = Date.now();
  while (workers.some((r) => r.job) && Date.now() - started < waitMs) {
    await new Promise((r) => setTimeout(r, 100));
  }
  for (const job of queue.splice(0)) {
    clearTimeout(job.timer);
    job.reject(new Error('cpuPool: shutting down'));
  }
  // Chrome ကို worker အတွင်းမှ ပိတ်စေ (ack/timeout) — ပြီးမှ terminate လုပ်သည်
  await Promise.all(workers.map((r) => askWorkerClose(r, 3000)));
  // snapshot ယူရမည် — retire() က workers ထဲမှ ဖယ်သဖြင့် တိုက်ရိုက် map လုပ်လျှင် အချို့ worker ကျန်ခဲ့မည်
  await Promise.all(workers.splice(0).map((r) => retire(r)));
}
