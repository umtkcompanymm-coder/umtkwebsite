// ============================================================
//  🖥️ Server system info — Super Admin dashboard ကတ်အတွက်
//
//  ပြန်ပေးသည့် အချက်အလက် —
//    · disk  — `fs.statfs` (kernel syscall · shell/`du` မခေါ်)
//    · RAM   — `os.totalmem/freemem` + app ၏ RSS (process.memoryUsage)
//    · run time — app (process.uptime) · server (os.uptime)
//    · project တည်နေရာ — repo root (server/ ၏ မိခင်) နှင့် cwd
//
//  ⚡ Performance —
//    ① **TTL cache** (default 10s · `SYSTEM_INFO_CACHE_MS` ဖြင့် ပြင်) — UI က
//       ၁၅ စက္ကန့်တိုင်း poll လုပ်လျှင် statfs ကို ၁၀ စက္ကန့်လျှင် တစ်ခါသာ run
//    ② **in-flight sharing** — တစ်ချိန်တည်း ခေါ်မှု များလျှင် promise တစ်ခုတည်းကို မျှဝေ
//       (cache ကုန်ချိန် တစ်ပြိုင်နက် ခေါ်လျှင် statfs ၁၀ ခါ ဖြစ်ခြင်းကို ကာကွယ်)
//    ③ `du`/`pm2 jlist`/shell လုံးဝ မခေါ် — ထို နည်းလမ်းများက စက္ကန့်များ ကြာနိုင်
//       (pm2 restart အရေအတွက်ကို syscall ဖြင့် ရနိုင် မရနိုင်သဖြင့် မပြပါ)
//    ④ ဖတ်ချက် အားလုံး constant-time syscall — request တိုင်း /proc walk မရှိ
// ============================================================
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';

const DEFAULT_CACHE_MS = 10_000;

/** TTL (ms) — ၁ စက္ကန့်အောက် မခွင့် (cache ကို အလွယ်တကူ ဖျက်လို့ မရစေရ) */
function cacheMs() {
  const n = Number(process.env.SYSTEM_INFO_CACHE_MS);
  return Number.isFinite(n) && n >= 1000 ? Math.round(n) : DEFAULT_CACHE_MS;
}

let cached = null;      // နောက်ဆုံး ရလဒ်
let cachedAt = 0;       // ရလဒ် သိမ်းချိန် (Date.now)
let inFlight = null;    // တစ်ချိန်တည်း ခေါ်မှု မျှဝေရန်

const num = (v) => (Number.isFinite(v) ? v : 0);
const pct = (used, total) => (total > 0 ? Math.round((used / total) * 1000) / 10 : 0);

/**
 * တစ် mount point ၏ disk သုံးမှု — `fs.statfs` (Node 18.15+)။
 * မရနိုင်/error ဖြစ်လျှင် `null` (ကတ်က "—" ပြ)။
 */
async function diskOf(target) {
  try {
    const s = await fsp.statfs(target);
    const total = num(s.blocks) * num(s.bsize);
    const free = num(s.bavail) * num(s.bsize);
    const used = Math.max(0, total - free);
    return { path: target, total, free, used, used_pct: pct(used, total) };
  } catch {
    return null;
  }
}

function projectRoots(cwd) {
  // server/ မှ run သည် — repo root က မိခင် folder။ `path.dirname` က root ဖြစ်လျှင် မပြောင်း (idempotent)
  const root = path.dirname(cwd);
  return { root: root && root !== cwd ? root : cwd, cwd };
}

async function collect() {
  const { root, cwd } = projectRoots(process.cwd());
  const totalMem = num(os.totalmem());
  const freeMem = num(os.freemem());
  const usedMem = Math.max(0, totalMem - freeMem);
  const mem = process.memoryUsage();

  // repo root ရှိသည့် disk ကို ဦးစား (project နှင့် တူညီသော filesystem) — မရလျှင် cwd
  const disk = (await diskOf(root)) || (await diskOf(cwd));

  const ttl = cacheMs();
  return {
    host: os.hostname(),
    platform: `${os.platform()} ${os.release()}`,
    arch: os.arch(),
    node: process.version,
    project: { root, cwd },
    app: {
      pid: process.pid,
      uptime_sec: Math.round(process.uptime()),
      rss: num(mem.rss),
      heap_used: num(mem.heapUsed),
    },
    system: {
      uptime_sec: Math.round(num(os.uptime())),
      cpus: Array.isArray(os.cpus()) ? os.cpus().length : 0,
      load_avg: os.loadavg().map((n) => Math.round(n * 100) / 100),
      mem: { total: totalMem, free: freeMem, used: usedMem, used_pct: pct(usedMem, totalMem) },
    },
    disk,
    cache_ms: ttl,
    generated_at: new Date().toISOString(),
  };
}

/**
 * Server metrics — TTL cache ဖြင့်။
 * @param {{ force?: boolean }} [opts] force = cache ကို ကျော် (UI ၏ "ပြန်စစ်မည်")
 * @returns {Promise<object>} `cached` field — ဤ ရလဒ် cache မှ လား မလား
 */
export async function getSystemInfo({ force = false } = {}) {
  const ttl = cacheMs();
  if (!force && cached && Date.now() - cachedAt < ttl) {
    return { ...cached, cached: true };
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const info = await collect();
      cached = info;
      cachedAt = Date.now();
      return { ...info, cached: false };
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/** စမ်းသပ်ရန် / config ပြောင်းပြီးနောက် cache ရှင်းရန် */
export function resetSystemInfoCache() {
  cached = null;
  cachedAt = 0;
  inFlight = null;
}
