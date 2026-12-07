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
//  ⏱️ export request အတွင်း ဖြစ်လျှင် `queue` (worker လွတ်သည်အထိ စောင့်) နှင့်
//  `cpu` (worker က တကယ် လုပ်ချိန်) ကို `exportTiming` သို့ ပို့သည် ⇒ Server-Timing header။
//
//  ⚠️ worker #0 ကို **ပင်ထား** (idle ဖြစ်လည် မ ရပ်) — Chrome warm browser က ထို thread တွင်
//  ရှိသဖြင့် ပထမဆုံး PDF export ပြန် နှေးမသွားစေရ။ ကျန် worker များက idle ဖြစ်လျှင် ရပ်၍
//  memory (Chrome ~200MB) ပြန်လွတ်သည်။
//
//  တစ်ချိန်တည်း ကန့်သတ်ချက် — PDF/render task များကို **တစ်ခုချင်း** သာ လုပ်သည်
//  (Chrome instance ၂ ခု တစ်ပြိုင်နက် မ ဖွင့်စေရ — 1500M MemoryMax ကို မ ကျော်စေရန်)။
// ============================================================
import { Worker, isMainThread } from 'node:worker_threads';
import fs from 'node:fs';
import { addPhaseTo, currentTiming } from './exportTiming.js';

const WORKER_URL = new URL('../workers/cpuWorker.js', import.meta.url);

const intEnv = (key, dflt) => {
  const n = parseInt(process.env[key] || '', 10);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
};

const SIZE = Math.max(1, Math.min(4, intEnv('CPU_POOL_SIZE', 2)));
const IDLE_MS = intEnv('CPU_WORKER_IDLE_MS', 5 * 60 * 1000);
const TIMEOUT_MS = Math.max(10 * 1000, intEnv('CPU_TASK_TIMEOUT_MS', 3 * 60 * 1000));
const ENABLED = process.env.CPU_POOL !== '0';

// 🧠 Memory-aware gate — Chrome (PDF/screenshot) အလုပ်တစ်ခု စတင်မည်ဆိုလျှင် cgroup memory.current
// သည် ကန့်သတ်တန်ဖိုး (default 900MB) အောက် ရှိမှ စေသည်။ MemoryHigh (1.2G) ကို ထိတိုင်း kernel က
// reclaim လုပ်ရသဖြင့် export နှေးသွားခြင်း ကို ကာကွယ်ရန်။ `CPU_MEMORY_HIGH_MB=0` ဖြင့် ပိတ်နိုင်သည်။
// ⚠️ ထိားရှိလျှင် အလုပ်ကို ၂၅၀ms တစ်ခါ ပြန်စစ်; ကန့်သတ်ချိန် အထိ မ ကျလျှင် memory အလွန်နိမ့်သော
// အခြေအနေ (cgroup မဖတ်နိုင်) တွင် deadlock မ ဖြစ်စေရန် — ၅ မိနစ် စောင့်ပြီးနောက် ဆက်ခွင့်ပြုသည်။
const MEM_CGROUP = process.env.CPU_MEM_CGROUP_PATH
  || '/sys/fs/cgroup/system.slice/re-app.service/memory.current';
const MEM_STAT = process.env.CPU_MEM_STAT_PATH
  || MEM_CGROUP.replace(/memory\.current$/, 'memory.stat');
const MEM_GATE_MB = intEnv('CPU_MEMORY_HIGH_MB', 900);
const MEM_GATE_MAX_WAIT_MS = intEnv('CPU_MEMORY_MAX_WAIT_MS', 5 * 60 * 1000);
// test/ops အတွက် — gate ကို လက်ရှိ process ထဲတွင် ချိန်နိုင်သည် (default: env တန်ဖိုးများ)
let memGateMb = MEM_GATE_MB;
let memGateMaxWaitMs = MEM_GATE_MAX_WAIT_MS;
let memReader = null; // null → cgroup ဖိုင် ဖတ်

const CHROME_TYPES = new Set(['pdf.file', 'pdf.buffer', 'render.png']);
const memWaits = new Map(); // job.id → ပထမဆုံး စောင့်ခဲ့သည့် အချိန်
let memGateHits = 0;

/**
 * Gate အတွက် **anon** memory (MB) — process က တကယ် ကိုင်ထားသည့် memory။
 * ⚠️ `memory.current` သည် **page cache** ပါ ပါသဖြင့် (backup/sweeper ဖတ်ခြင်း စသည်) kernel က reclaim
 * လုပ်နိုင်သည့် cache ကြောင့် gate က အလကား ဆိုင်းတတ်သည်။ ထို့ကြောင့် `memory.stat` ၏ `anon` ကို သုံးသည်။
 * မဖတ်နိုင်လျှင် `memory.current` သို့ ပြန်ကျသည်; နှစ်ခုလုံး မ ရလျှင် 0 (gate ကျော်)။
 */
function cgroupMemMb() {
  if (memReader) return memReader();
  try {
    if (MEM_STAT) {
      const stat = fs.readFileSync(MEM_STAT, 'utf8');
      const m = stat.match(/^anon\s+(\d+)/m);
      if (m) return Math.round(Number(m[1]) / 1048576);
    }
  } catch { /* အောက်တွင် current ကို စမ်းမည် */ }
  try {
    return Math.round(Number(fs.readFileSync(MEM_CGROUP, 'utf8').trim()) / 1048576);
  } catch {
    // 🧪 cgroup ဖိုင် မ ရှိ/မဖတ်နိုင် (CI · dev · cgroup v1) — "0MB" ဟု မဆိုနိုင်
    return null;
  }
}

/** cgroup တစ်ခုလုံး (page cache ပါ) — ops မြင်ရန် */
function cgroupTotalMb() {
  try {
    return Math.round(Number(fs.readFileSync(MEM_CGROUP, 'utf8').trim()) / 1048576);
  } catch { return 0; }
}

/** စမ်းသပ်ရန်/ops အတွက် gate ကို ချိန်သည် (production တွင် မ ခေါ်) */
export function _setMemGate({ mb, maxWaitMs, reader } = {}) {
  if (mb !== undefined) memGateMb = mb;
  if (maxWaitMs !== undefined) memGateMaxWaitMs = maxWaitMs;
  if (reader !== undefined) memReader = reader;
}

/** Chrome အလုပ် စတင်နိုင်မလား — ကန့်သတ်တန်ဖိုး အောက် ရှိမှ true (0 = gate ပိတ်) */
function memAllows(job) {
  if (!memGateMb || !CHROME_TYPES.has(job.type)) return true;
  const now = Date.now();
  if (!memWaits.has(job.id)) memWaits.set(job.id, now);
  const cur = cgroupMemMb();
  // တိုင်းတာမှု မ ရှိလျှင် မ တားရ — ယခင် `cur` 0 ကို "memory များ" ဟု မှားယူပြီး
  // CI/dev တွင် Chrome task တိုင်း ၅ မိနစ် စောင့်ခဲ့သည် (PDF test 601s → job timeout)
  if (cur === null) return true;
  if (cur < memGateMb) return true;
  if (now - memWaits.get(job.id) > memGateMaxWaitMs) return true; // deadlock မ ဖြစ်စေရ
  memGateHits++;
  return false;
}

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
let memoryRetry = null;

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
  // ⏱️ export phase — queue = ဤ worker လွတ်သည်အထိ စောင့်ချိန် · cpu = worker ကိုယ်တိုင်
  // တိုင်းသည့် handler ကြာချိန် (main thread ၏ JS အလုပ်ကို မ ပါဝင်)
  // ⚠️ worker message callback တွင် ALS store မ ပါ — job နှင့်အတူ ယူထားသည့် timing ကို သုံးရသည်
  if (job.timing && job.enqueuedAt != null && job.postedAt != null) {
    addPhaseTo(job.timing, 'queue', job.postedAt - job.enqueuedAt);
    addPhaseTo(job.timing, 'cpu', msg.ms != null ? msg.ms : performance.now() - job.postedAt);
  }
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
  rec.idleTimer = setTimeout(async () => {
    if (rec.job || rec.dead || rec.retiring) return;
    // 🐘 Chrome က worker thread အတွင်းတွင် ရှိသည် — `terminate()` ချက်ချင်းလုပ်လျှင် Chrome child process
    // က orphan ဖြစ်ကျန်ပြီး (~220MB/ခု) ရေရှည်တွင် memory စုပုံသည်။ shutdown လမ်းကြောင်းလိုပင်
    // terminate မတိုင်မီ browser ကို ပိတ်စေသည်။
    rec.retiring = true;
    try { await askWorkerClose(rec, 3000); } catch { /* မ ဖြေလျှင် ဆက်သတ်မည် */ }
    retire(rec);
  }, IDLE_MS);
  rec.idleTimer.unref?.();
}

function freeWorker() {
  // ရပ်ရန် ပြင်ဆင်နေသော worker ကို အလုပ်အသစ် မ ပေးရ (browser ပိတ်နေစဉ် သတ်ခံရမည်)
  const idle = workers.find((r) => !r.dead && !r.job && !r.retiring);
  if (idle) return idle;
  if (workers.length < SIZE) return spawnWorker();
  return null;
}

function pump() {
  if (shuttingDown) return;
  for (let i = 0; i < queue.length; i++) {
    const job = queue[i];
    if ((running.get(job.type) || 0) >= limitFor(job.type)) continue;
    if (!memAllows(job)) {
      // memory ကျသည်အထိ ခဏစောင့်ပြီး ပြန်စမ်း (timer unref — process မ ဆွဲ)
      if (!memoryRetry) {
        memoryRetry = setTimeout(() => { memoryRetry = null; pump(); }, 250);
        memoryRetry.unref?.();
      }
      continue;
    }
    const rec = freeWorker();
    if (!rec) return; // worker အားလုံး မ လွတ် — နောက်တစ်ချိန်
    queue.splice(i, 1);
    i--;
    memWaits.delete(job.id);
    clearTimeout(rec.idleTimer);
    rec.job = job;
    bump(job.type, 1);
    job.timer = setTimeout(() => {
      // ရပ်နေသော task (Chrome hang / ကြီးလွန်းသော xlsx) — worker ကို ရပ်၍ ပြန် spawn
      failWorker(rec, new Error(`cpu task "${job.type}" timeout (${TIMEOUT_MS}ms)`));
    }, TIMEOUT_MS);
    job.timer.unref?.();
    job.postedAt = performance.now();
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
    queue.push({
      id: ++seq, type, payload, resolve, reject, timer: null,
      enqueuedAt: performance.now(), postedAt: null, timing: currentTiming(),
    });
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
    memMb: cgroupMemMb() ?? 0, // gate အခြေခံ anon memory (MB) — မဖတ်နိုင်လျှင် 0 (gate မ တား)
    memTotalMb: cgroupTotalMb(), // cgroup တစ်ခုလုံး (page cache ပါ)
    memGateMb, // Chrome အလုပ် စတင်ခွင့်ပြုသည့် ကန့်သတ် (0 = ပိတ်)
    memGateHits, // gate ကြောင့် စောင့်ခဲ့သည့် အကြိမ်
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

/**
 * worker များ၏ Chrome **ကို ပိတ်** သည် — worker thread ကိုယ်တိုင်ကို မ ရပ်ပါ (lazy ြပန်ဖွင့်နိုင်ရန်)။
 *
 * ဘာကြောင့် လိုအပ် — Chrome (~200–300 MB) က worker thread ထဲတွင် ရှိသဖြင့် main thread က
 * တိုက်ရိုက် မ ပိတ်နိုင်။ `PDF_IDLE_MS` idle timeout က ဤ function ကို ခေါ်သည်။
 *
 * ⚠️ `shutdownCpuPool()` နှင့် **မ တူ** — ထိုဟာက `shuttingDown = true` ဖြစ်ပြီး pool ကို
 * ပြန်မ သုံးနိုင်တော့ပါ (SIGTERM အပြီးသတ်)။ ဤဟာက worker များကို ရှင်သန်ထားပြီး
 * browser သာ ပိတ်သည် — နောက် task တွင် `getBrowser()` က အသစ် lazy ဖွင့်သည်။
 * အလုပ် လုပ်နေသော worker (`rec.job`) ကို မ ထိ — task ကို လယ်ခိုင်း ဖျက်မည်။
 * @returns {Promise<{workers: number}>} browser ပိတ်ခိုင်းလိုက်သည့် worker အရေအတွက်
 */
export async function closeWorkerBrowsers({ waitMs = 4000 } = {}) {
  if (shuttingDown) return { workers: 0 };
  const idleWorkers = workers.filter((r) => !r.dead && !r.retiring && !r.job);
  // worker က ကိုယ်တိုင် browser ပိတ်ပြီးမှ ack ပြန်သည် (Chrome orphan မ ကျန်စေရ)
  await Promise.all(idleWorkers.map((r) => askWorkerClose(r, waitMs)));
  return { workers: idleWorkers.length };
}
