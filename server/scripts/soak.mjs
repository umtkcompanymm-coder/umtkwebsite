#!/usr/bin/env node
// ============================================================
//  🕰️ Soak test — နာရီကြာ sustained load (memory leak · latency drift စစ်)
// ------------------------------------------------------------
//  ယခင် ဤ script သည် VPS ၏ `/tmp/soak.mjs` (ephemeral) တွင်သာ ရှိသဖြင့်
//  server ပြန်တက်/ရှင်းလင်းလျှင် ပျောက်သွားသည် (2026-11-19 §11 ၏ ရလဒ်ကို
//  ပြန်မတိုင်းနိုင်တော့)။ ယခု repo ထဲ ထည့်ပြီး npm script ချိတ်ထားသည် —
//  **§11 တွင် သုံးခဲ့သည့် bucket ပုံစံအတိအကျ** (`t · reqs · rps · errors · p50 · p95 ·
//  p99 · memMiB · nodeRssMiB`) ကို JSONL အဖြစ် ထုတ်သည် ⇒ ရလဒ်ဟောင်းနှင့် တိုက်ရိုက် ယှဉ်နိုင်။
//
//  သုံးပုံ:
//    cd server
//    npm run soak                                    # 1800s · c=5 · /api/public/properties?page=1&limit=12
//    npm run soak -- --secs 300 --concurrency 5 --path "/api/public/properties?page=1&limit=12"
//    SOAK_SECS=60 npm run soak -- --interval 10      # env ဖြင့်လည် ရ
//
//  VPS loopback HTTPS (cert သည် domain အတွက်၊ IP ဖြင့် ချိတ်) —
//    npm run soak -- --target https://127.0.0.1:443 --host umtkrealestate.com \
//      --path "/api/public/properties?page=1&limit=12" --secs 1800 --out ../docs/SOAK-$(date +%F).jsonl
//  (`--host` ပေးလျှင် SNI + Host header နှစ်ခုလုံး သုံးပြီး cert ကို မ စစ်တော့ — loopback သာ)
//
//  flag များ (env က flag ကို ဦးမခံ — flag ရှိလျှင် flag သာ) —
//    --target <url>        TARGET          မ default http://127.0.0.1:3001
//    --path <p1,p2>        SOAK_PATH       မ default /api/public/properties?page=1&limit=12
//    --concurrency <n>     SOAK_CONCURRENCY မ default 5 (အများဆုံး 500)
//    --secs <n>            SOAK_SECS       မ default 1800 (--duration လည် ရ)
//    --interval <n>        SOAK_INTERVAL   bucket ကြား စက္ကန့် · default 30
//    --out <file>          SOAK_OUT        bucket တစ်ကြောင်း = JSONL တစ်လိုင်း (append)
//    --host <name>         SOAK_HOST       loopback HTTPS ၏ SNI + Host header
//    --token <bearer>      SOAK_TOKEN      export/PDF အတွက် session token (Authorization: Bearer)
//    --cookie <str>        SOAK_COOKIE     တစ်နည်း — `re_session=…` cookie ကို တိုက်ရိုက်
//    --export <p1,p2>      SOAK_EXPORT     auth လိုသည့် path (xlsx · pdf) — ကော်မာ = စာရင်း
//    --export-every <n>    SOAK_EXPORT_EVERY  public request n ခုလျှင် export ၁ ခု · default 3000
//                                         (PDF route က 5/min rate limit ရှိ ⇒ နိမ့်နိမ့် ထားရမည်)
//    --service <unit>      SOAK_SERVICE    memory ဖတ်မည့် systemd unit · default re-app
//    --cgroup <path>       SOAK_CGROUP     `memory.current` ကို တိုက်ရိုက် ပေးရန် (auto-detect ကို ကျော်)
//    --insecure                            cert မ စစ် (--host ပါလျှင် အလိုအလျောက်)
//
//  တိုင်းတာချက် —
//    · rps · p50/p95/p99 — **bucket တစ်ခုအတွင်း** သာ (cumulative မ ဟုတ် ⇒ drift ကို မြင်ရ)
//    · memMiB      — `re-app.service` cgroup ၏ `memory.current` (page cache ပါ ရော)
//    · nodeRssMiB  — MainPID ၏ `/proc/<pid>/status` VmRSS (systemd မ ရှိလျှင် null)
//    · systemd မ ရှိသည့် စက်တွင် memory ကွက်လပ်များ `-` ဖြစ်သည် — load ပိုင်း ဆက် run
//
//  🧾 authenticated export/PDF ရောခြင်း (`--export` + `--token`) —
//     public path များသာ ဖြစ်လျှင် CPU worker (xlsx/pdf) နှင့် Chrome လမ်းကြောင်းကို
//     လုံးဝ မ စစ်ဖြစ် (§11 ၏ ကန့်သတ်ချက်)။ ထို လမ်းကြောင်းကို နိမ့်သော အချိုးဖြင့် ရောသည် —
//       npm run soak -- --token "$TOKEN" \
//         --export "/api/reports/export?tab=properties,/api/reports/export/pdf?tab=properties" \
//         --export-every 3000 --secs 1800
//     (`curl` စသည်ဖြင့် token ကို ယူနိုင် — log/chat တွင် မ ပြပါ။)
//
//  ⚠️ production ကို မရည်ရွယ်ဘဲ မ run ပါနှင့် — မိနစ်ပိုင်း/နာရီပိုင်း load သည်
//     အသုံးပြုသူ အမှန်၏ latency ကို ထိခိုက်နိုင်သည် (ညအချိန်/နှိမ့် concurrency သုံးပါ)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const execFileAsync = promisify(execFile);

// ---------- args ----------
const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i > -1 && argv[i + 1] ? argv[i + 1] : dflt;
};
const hasFlag = (name) => argv.includes(name);

// 🪟 Git Bash / MSYS က `/api/health` ကို Windows path အဖြစ် ပြောင်းတတ်သည်
// (loadtest.mjs ၏ `normalizePathArg` နှင့် တူညီသော ကာကွယ်မှု — `/api/` နောက်ပိုင်းကိုသာ ယူ)
const normalizePathArg = (v) => {
  const s = String(v || '').trim();
  if (!s) return s;
  const i = s.lastIndexOf('/api/');
  return i > 0 && !s.startsWith('/api/') && !/^https?:/.test(s) ? s.slice(i) : s;
};

const TARGET = String(arg('--target', process.env.TARGET || 'http://127.0.0.1:3001')).replace(/\/+$/, '');
const HOST = String(arg('--host', process.env.SOAK_HOST || '')).trim();
const PATHS = String(arg('--path', process.env.SOAK_PATH || '/api/public/properties?page=1&limit=12'))
  .split(',')
  .map(normalizePathArg)
  .filter(Boolean);
const CONC = Math.max(1, Math.min(500, Number(arg('--concurrency', process.env.SOAK_CONCURRENCY || 5)) || 5));
const SECS = Math.max(1, Number(arg('--secs', arg('--duration', process.env.SOAK_SECS || 1800))) || 1800);
const INTERVAL = Math.max(1, Number(arg('--interval', process.env.SOAK_INTERVAL || 30)) || 30);
const OUT = String(arg('--out', process.env.SOAK_OUT || ''));
const INSECURE = hasFlag('--insecure') || !!HOST;
const SERVICE = String(arg('--service', process.env.SOAK_SERVICE || 're-app')).trim();
const CGROUP = String(arg('--cgroup', process.env.SOAK_CGROUP || '')).trim();

// ---------- authenticated mix (export / PDF) ----------
const TOKEN = String(arg('--token', process.env.SOAK_TOKEN || '')).trim();
const COOKIE = String(arg('--cookie', process.env.SOAK_COOKIE || '')).trim();
const EXPORT_PATHS = String(arg('--export', process.env.SOAK_EXPORT || ''))
  .split(',')
  .map(normalizePathArg)
  .filter(Boolean);
const EXPORT_EVERY = Math.max(1, Number(arg('--export-every', process.env.SOAK_EXPORT_EVERY || 3000)) || 3000);
const AUTH_HEADERS = {
  ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
  ...(COOKIE ? { cookie: COOKIE } : {}),
};

// ---------- helpers ----------
const pct = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] : 0;
const r1 = (n) => Math.round(n * 100) / 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (s, n) => String(s).padStart(n);
const num = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : '-');

// ---------- memory (cgroup + node RSS) ----------
const CGROUP_CANDIDATES = () => [
  `/sys/fs/cgroup/system.slice/${SERVICE}.service/memory.current`,
  `/sys/fs/cgroup/memory/system.slice/${SERVICE}.service/memory.current`,
];

/** cgroup ၏ လက်ရှိ memory (MiB) — မ ရလျှင် null */
async function cgroupMiB() {
  for (const f of (CGROUP ? [CGROUP] : CGROUP_CANDIDATES())) {
    try {
      const raw = String(await fs.promises.readFile(f, 'utf8')).trim();
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) return Math.round(n / 1048576);
    } catch { /* ဖိုင် မ ရှိ — နောက်တစ်ခု စမ်း */ }
  }
  try {
    const { stdout } = await execFileAsync('systemctl', ['show', SERVICE, '--property=MemoryCurrent', '--value'], { timeout: 2000 });
    const n = Number(String(stdout).trim());
    return Number.isFinite(n) && n > 0 ? Math.round(n / 1048576) : null;
  } catch {
    return null;   // systemd မ ရှိ (dev/Windows)
  }
}

async function mainPid() {
  try {
    const { stdout } = await execFileAsync('systemctl', ['show', SERVICE, '--property=MainPID', '--value'], { timeout: 2000 });
    const n = Number(String(stdout).trim());
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** app (node) ၏ RSS (MiB) — MainPID ကို /proc မှ ဖတ် */
async function nodeRssMiB() {
  const pid = await mainPid();
  if (!pid) return null;
  try {
    const s = await fs.promises.readFile(`/proc/${pid}/status`, 'utf8');
    const m = /VmRSS:\s+(\d+)\s+kB/.exec(s);
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch {
    return null;
  }
}

// ---------- HTTP load ----------
const u = new URL(TARGET);
const secure = u.protocol === 'https:';
const mod = secure ? https : http;
const port = u.port || (secure ? 443 : 80);

let stopping = false;
let deadline = Date.now() + SECS * 1000;

/** bucket အတွင်း စုထားသည့် latency (request တိုင်း push · bucket ပြီးလျှင် slice) */
const latAll = [];
let latCursor = 0;
let reqs = 0;          // bucket counters
let errors = 0;
const totals = { reqs: 0, errors: 0, codes: {} };
const countError = () => { errors++; totals.errors++; };
// export mix ကို တိုင်းရန် (bucket key များကို မ ပြောင်း — §11 jsonl နှင့် တိုက်စစ်နိုင်ရန်)
let seq = 0;           // request စုစုပေါင်း အစဉ်
let mixIdx = 0;
let mixReq = 0;
let mixErr = 0;

function once(agent, p, auth = false) {
  return new Promise((resolve, reject) => {
    const req = mod.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port,
        path: p,
        method: 'GET',
        headers: { accept: 'application/json', ...(HOST ? { host: HOST } : {}), ...(auth ? AUTH_HEADERS : {}) },
        agent,
        ...(secure ? { servername: HOST || undefined, rejectUnauthorized: !INSECURE } : {}),
      },
      (res) => {
        res.resume();                       // body ဖတ်ပစ်ပြီး socket ကို ပြန်ဝင်စေ (keep-alive)
        res.on('end', () => resolve(res.statusCode));
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    // export/PDF က xlsx/pdf worker + Chrome ဖြစ်သဖြင့် ပိုကြာ — 30s
    req.setTimeout(auth ? 30_000 : 15_000, () => req.destroy(new Error('request timeout')));
    req.end();
  });
}

async function worker(agent, idx) {
  let i = idx;
  while (!stopping && Date.now() < deadline) {
    // 🧾 export ကို နိမ့်သော အချိုးဖြင့် ရော — public request n ခုလျှင် ၁ ခု
    seq++;
    const isExport = EXPORT_PATHS.length > 0 && seq % EXPORT_EVERY === 0;
    const p = isExport ? EXPORT_PATHS[mixIdx++ % EXPORT_PATHS.length] : PATHS[i++ % PATHS.length];
    const s = process.hrtime.bigint();
    if (isExport) mixReq++;
    try {
      const code = await once(agent, p, isExport);
      latAll.push(Number(process.hrtime.bigint() - s) / 1e6);
      totals.codes[code] = (totals.codes[code] || 0) + 1;
      if (code < 200 || code >= 300) {
        countError();                                // non-2xx = error (429/500 စသည်)
        if (isExport) mixErr++;
      }
    } catch {
      countError();                                  // socket error / timeout
      if (isExport) mixErr++;
    }
    reqs++;
    totals.reqs++;
  }
}

// ---------- output ----------
let outStream = null;
const buckets = [];

function openOut() {
  if (!OUT) return;
  const p = path.resolve(OUT);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  outStream = fs.createWriteStream(p, { flags: 'a' });   // append — run တစ်ခုကို မဖျက်စေရ
  console.log(`💾 JSONL → ${p}`);
}

function writeBucket(b) {
  const line = JSON.stringify(b);
  if (outStream) outStream.write(line + '\n');
  console.log(
    `   t=${pad(b.t, 5)}s  reqs ${pad(b.reqs, 7)}  rps ${pad(b.rps, 4)}  ` +
    `p50 ${pad(num(b.p50), 7)}  p95 ${pad(num(b.p95), 7)}  p99 ${pad(num(b.p99), 7)}  ` +
    `err ${pad(b.errors, 3)}  mem ${pad(b.memMiB ?? '-', 5)} MiB  rss ${pad(b.nodeRssMiB ?? '-', 5)} MiB`
  );
}

// ---------- sampler ----------
async function snapshot(bucketSecs, tSecs) {
  const slice = latAll.slice(latCursor);
  latCursor = latAll.length;
  const sorted = slice.slice().sort((a, b) => a - b);
  const secs = Math.max(1, bucketSecs);
  const b = {
    // `t` = run စတင်ချိန်မှ ကုန်ဆုံးသည့် စက္ကန့် (§11 ၏ 30/60/…/1770 ပုံစံအတိုင်း)
    t: Math.round(tSecs),
    reqs,
    rps: Math.round(reqs / secs),
    errors,
    p50: r1(pct(sorted, 50)),
    p95: r1(pct(sorted, 95)),
    p99: r1(pct(sorted, 99)),
    memMiB: await cgroupMiB(),
    nodeRssMiB: await nodeRssMiB(),
  };
  reqs = 0;
  errors = 0;
  buckets.push(b);
  writeBucket(b);
  return b;
}

// ---------- summary ----------
function summarize(secs) {
  if (!buckets.length) return;
  const rps = buckets.map((b) => b.rps);
  const p95 = buckets.map((b) => b.p95);
  const mem = buckets.map((b) => b.memMiB).filter((n) => Number.isFinite(n));
  const rss = buckets.map((b) => b.nodeRssMiB).filter((n) => Number.isFinite(n));
  const span = (arr) => (arr.length ? { min: Math.min(...arr), max: Math.max(...arr) } : null);
  const memSpan = span(mem);
  const rssSpan = span(rss);
  const codes = Object.entries(totals.codes).map(([k, v]) => `${k}×${v}`).join(' ') || '—';

  console.log('\n=== SOAK summary ===');
  console.log(`   target ${TARGET}${HOST ? ' · host=' + HOST : ''} · paths ${PATHS.join(', ')}`);
  console.log(`   duration ${Math.round(secs)}s · concurrency ${CONC} · bucket ${INTERVAL}s · bucket ${buckets.length} ခု`);
  console.log(`   request ${totals.reqs.toLocaleString('en-US')} · error ${totals.errors} · codes ${codes}`);
  console.log(`   rps ${Math.min(...rps)}–${Math.max(...rps)} · p95 ${num(Math.min(...p95))}–${num(Math.max(...p95))} ms`);
  if (memSpan) console.log(`   cgroup mem ${memSpan.min}–${memSpan.max} MiB (Δ ${memSpan.max - memSpan.min})`);
  else console.log('   cgroup mem — (systemd မ ရှိ · မ တိုင်းနိုင်)');
  if (rssSpan) console.log(`   node RSS ${rssSpan.min}–${rssSpan.max} MiB (Δ ${rssSpan.max - rssSpan.min})`);
  else console.log('   node RSS — (မ တိုင်းနိုင်)');

  // leak အကြမ်းဖျင်း — ပထမ/နောက်ဆုံး ၂ မိနစ်ခန့် (bucket ၄ ခု) ကို ယှဉ်
  const edge = Math.min(4, Math.floor(buckets.length / 2));
  if (edge >= 1 && rssSpan) {
    const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const first = avg(buckets.slice(0, edge).map((b) => b.nodeRssMiB).filter(Number.isFinite));
    const last = avg(buckets.slice(-edge).map((b) => b.nodeRssMiB).filter(Number.isFinite));
    if (Number.isFinite(first) && Number.isFinite(last)) {
      console.log(`   RSS drift ${num(first)} → ${num(last)} MiB (${last - first >= 0 ? '+' : ''}${num(last - first)})`);
    }
  }
  if (EXPORT_PATHS.length) {
    console.log(`   export mix ${mixReq} ခု (1/${EXPORT_EVERY}) · error ${mixErr} · ${EXPORT_PATHS.join(' , ')}`);
  }
  if (totals.errors > 0) console.log('   ⚠️ error ရှိသည် — latency ရလဒ်ကို မယုံပါနှင့်');
}

// ---------- main ----------
(async () => {
  openOut();
  console.log(`\n🕰️ Soak test — ${TARGET}${HOST ? ' · host=' + HOST : ''}`);
  console.log(`   paths ${PATHS.join(' · ')}`);
  if (EXPORT_PATHS.length) console.log(`   export mix ${EXPORT_PATHS.join(' · ')} (1/${EXPORT_EVERY})${TOKEN || COOKIE ? '' : '  ⚠️ token/cookie မ ပါ — 401 ဖြစ်မည်'}`);
  console.log(`   concurrency ${CONC} · ${SECS}s · bucket ${INTERVAL}s\n`);

  const agent = new mod.Agent({ keepAlive: true, maxSockets: CONC });
  const t0 = Date.now();
  deadline = t0 + SECS * 1000;

  const onStop = () => {
    if (stopping) return;
    stopping = true;
    console.log('\n⏹  ရပ်လိုက်သည် — summary ထုတ်နေသည်…');
  };
  process.on('SIGINT', onStop);
  process.on('SIGTERM', onStop);

  const workers = Promise.all(Array.from({ length: CONC }, (_, i) => worker(agent, i)));

  let last = t0;
  while (!stopping && Date.now() < deadline) {
    await sleep(Math.min(INTERVAL * 1000, Math.max(0, deadline - Date.now())));
    const now = Date.now();
    if (now - last < 1000) break;           // ကျန် < ၁ စက္ကန့် ဖြစ်လျှင် bucket မ ဖန်တီးရ
    await snapshot((now - last) / 1000, (now - t0) / 1000);
    last = now;
  }

  stopping = true;
  await Promise.race([workers, sleep(16_000)]);   // in-flight request ကို ခဏ စောင့်
  agent.destroy();
  if (Date.now() - last >= 1000 && reqs > 0) await snapshot((Date.now() - last) / 1000, (Date.now() - t0) / 1000);

  summarize((Date.now() - t0) / 1000);
  if (outStream) await new Promise((r) => outStream.end(r));
})().catch((e) => {
  console.error('\n❌ soak test ကျ:', e.message);
  process.exit(1);
});
