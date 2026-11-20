// ============================================================
//  🖥️ Server system info — Super Admin dashboard ကတ်အတွက်
//
//  ပြန်ပေးသည့် အချက်အလက် —
//    · disk  — `fs.statfs` (kernel syscall · shell/`du` မခေါ်)
//    · RAM   — `os.totalmem/freemem` + app ၏ RSS (process.memoryUsage)
//    · run time — app (process.uptime) · server (os.uptime) · **systemd service active time** (2026-11-20)
//    · restart — `re-app.service` ၏ နောက်ဆုံး တက် (restart) ချိန် (`ActiveEnterTimestamp` မှ)
//    · project တည်နေရာ — repo root (server/ ၏ မိခင်) နှင့် cwd
//
//  ⚡ Performance —
//    ① **TTL cache** (default 10s · `SYSTEM_INFO_CACHE_MS` ဖြင့် ပြင်) — UI က
//       ၁၅ စက္ကန့်တိုင်း poll လုပ်လျှင် statfs ကို ၁၀ စက္ကန့်လျှင် တစ်ခါသာ run
//    ② **in-flight sharing** — တစ်ချိန်တည်း ခေါ်မှု များလျှင် promise တစ်ခုတည်းကို မျှဝေ
//       (cache ကုန်ချိန် တစ်ပြိုင်နက် ခေါ်လျှင် statfs ၁၀ ခါ ဖြစ်ခြင်းကို ကာကွယ်)
//    ③ `du`/`pm2 jlist`/shell လုံးဝ မခေါ် — ထို နည်းလမ်းများက စက္ကန့်များ ကြာနိုင်
//    ④ ဖတ်ချက် အားလုံး constant-time syscall — request တိုင်း /proc walk မရှိ
//    ⑤ **`systemctl show` တစ်ခုတည်း** — 10s cache အတွင်း တစ်ခါသာ (execFile · shell မ ဖွင့် ·
//       timeout 1.5s)။ systemd မ ရှိသည့် (Windows dev) ပတ်ဝန်းကျင်တွင် `service: null` — ကတ်က
//       process uptime ကို ဆက်ပြ (အမှား မ တက်)
// ============================================================
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DEFAULT_CACHE_MS = 10_000;

/** ကြည့်မည့် systemd unit — `re-app.service` (env ဖြင့် ပြင်နိုင်) */
const SERVICE_NAME = process.env.SYSTEMD_SERVICE || 're-app';
const SERVICE_PROPS = ['ActiveState', 'SubState', 'ActiveEnterTimestamp', 'ActiveEnterTimestampMonotonic', 'NRestarts'];

/** `systemctl show` ၏ `key=value` output → object (blank/မမှန် လိုင်း ချန်) */
export function parseServiceShow(stdout) {
  const out = {};
  for (const line of String(stdout || '').split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

/**
 * service active time + နောက်ဆုံး restart ချိန် — **monotonic clock** ဖြင့် တွက်
 * (`ActiveEnterTimestamp` စာသားကို locale အလိုက် parse လုပ်ခြင်း မ ရှိ — အမှား မတက်စေရ)။
 * pure function — guard test က တိုက်ရိုက် ခေါ်စမ်းသည်။
 *
 * @param {Record<string,string>} props `systemctl show` ရလဒ်
 * @param {{ uptimeSec?: number, nowMs?: number }} [ctx] machine uptime (/proc/uptime) နှင့် လက်ရှိ အချိန်
 */
export function serviceTiming(props, { uptimeSec, nowMs = Date.now() } = {}) {
  const state = props.ActiveState || null;
  const monoUs = Number(props.ActiveEnterTimestampMonotonic);
  const restarts = Number(props.NRestarts);
  const hasMono = Number.isFinite(monoUs) && monoUs > 0 && Number.isFinite(uptimeSec);
  const uptimeSecRounded = hasMono ? Math.max(0, Math.round(uptimeSec - monoUs / 1e6)) : null;
  return {
    name: SERVICE_NAME,
    state,
    active: state === 'active',
    uptime_sec: uptimeSecRounded,
    last_restart_at: uptimeSecRounded == null ? null : new Date(nowMs - uptimeSecRounded * 1000).toISOString(),
    restarts: Number.isFinite(restarts) ? restarts : null,
  };
}

/** `re-app.service` ၏ အခြေအနေ — systemd မ ရှိ/error လျှင် null */
async function serviceInfo() {
  try {
    const [upRaw, show] = await Promise.all([
      fsp.readFile('/proc/uptime', 'utf8'),
      execFileAsync('/bin/systemctl', ['show', SERVICE_NAME, `--property=${SERVICE_PROPS.join(',')}`, '--no-pager'], {
        timeout: 1500,
        windowsHide: true,
      }),
    ]);
    const uptimeSec = Number.parseFloat(String(upRaw).split(' ')[0]);
    return serviceTiming(parseServiceShow(show.stdout), { uptimeSec });
  } catch {
    return null;
  }
}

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

  const service = await serviceInfo();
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
      // systemd `re-app.service` ၏ active time + နောက်ဆုံး restart ချိန် (မ ရလျှင် null)
      service,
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
