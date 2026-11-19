#!/usr/bin/env node
// ============================================================
//  📊 Load test — endpoint ၅ ခု × concurrency 10/50/100 (autocannon)
// ------------------------------------------------------------
//  သုံးပုံ:
//    cd server
//    npm run loadtest                                 # http://127.0.0.1:3001 · 10s · 10,50,100
//    npm run loadtest -- --target https://… --duration 15 --out docs/LOADTEST-RESULTS.md
//    npm run loadtest:raw -- --path "/api/public/properties?page=1&limit=12" --concurrency 5 --duration 20
//
//  🔁 `--raw` mode — autocannon မပါဘဲ (dependency ၀) path တစ်ခုကို keep-alive ဖြင့်
//     ပတ်ပြီး **rps · p50 · p95 · p99 · max · status codes** ကို ထုတ်သည်။
//     VPS loopback HTTPS (cert သည် domain အတွက်၊ IP ဖြင့် ချိတ်) အတွက် `--host` ပေးရုံ:
//       npm run loadtest:raw -- --target https://127.0.0.1:443 --host umtkrealestate.com \
//         --path /api/public/properties?page=1&limit=12 --concurrency 5 --duration 20
//     (`--host` ပေးလျှင် SNI + Host header နှစ်ခုလုံး သုံးပြီး cert ကို မ စစ်တော့ — loopback သာ)
//
//  ⚠️ production ကို မရည်ရွယ်ဘဲ မ run ပါနှင့် — request ၁၀၀ တစ်ပြိုင်နက်သည်
//     အသုံးပြုသူ အမှန်၏ latency ကို ထိခိုက်နိုင်သည်။
//
//  တိုင်းတာချက်:
//    · TTFB (ms)  — request ပို့ပြီး response header ရသည့် အချိန် (autocannon `latency`)
//    · throughput — sec တစ်ခုလျှင် request (req/s) နှင့် byte/s
//    · errors     — non-2xx / timeout အရေအတွက်
// ============================================================

import autocannon from 'autocannon';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';

// ---------- args ----------
const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i > -1 && argv[i + 1] ? argv[i + 1] : dflt;
};
const TARGET = arg('--target', process.env.TARGET || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const DURATION = Number(arg('--duration', 10));
const LEVELS = String(arg('--concurrency', '10,50,100')).split(',').map((n) => Number(n.trim())).filter(Boolean);
const OUT = arg('--out', '');

// 🪟 Git Bash / MSYS က `/api/health` ကို Windows path အဖြစ် ပြောင်းတတ်သည်
// (ဥပမာ `C:/Users/…/resources/git/api/health`) — ထို အခြေအနေတွင် `/api/` နောက်ပိုင်းကိုသာ ယူသည်။
const normalizePathArg = (v) => {
  const s = String(v || '').trim();
  if (!s) return s;
  const i = s.lastIndexOf('/api/');
  return i > 0 && !s.startsWith('/api/') && !/^https?:/.test(s) ? s.slice(i) : s;
};
const ONLY = normalizePathArg(arg('--only', ''));

// ---------- raw mode args (--raw) ----------
const RAW = argv.includes('--raw');
const RAW_PATHS = String(arg('--path', '')).split(',').map((s) => normalizePathArg(s)).filter(Boolean);
const RAW_CONC = Math.max(1, Math.min(200, Number(arg('--concurrency', 5)) || 5));
const RAW_HOST = String(arg('--host', '')).trim();    // SNI + Host header (loopback HTTPS)
const RAW_INSECURE = argv.includes('--insecure') || !!RAW_HOST;

// ---------- target endpoints (အဓိက ၅ ခု) ----------
const ENDPOINTS = [
  { name: '/api/health', path: '/api/health', note: 'DB မ ပါ · baseline' },
  { name: '/api/public/summary', path: '/api/public/summary', note: 'aggregate · 60s cache' },
  { name: '/api/public/properties?limit=20', path: '/api/public/properties?limit=20', note: 'listing · 30s cache · heavy SQL' },
  { name: '/api/public/settings', path: '/api/public/settings', note: 'site settings · DB ဖတ်' },
  { name: '/api/public/agents', path: '/api/public/agents', note: 'agent list · **cache မရှိ**' },
];

const pad = (s, n) => String(s).padEnd(n);
const num = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : '-');

function runOne({ path: p }, connections) {
  return new Promise((resolve, reject) => {
    const inst = autocannon(
      {
        url: TARGET + p,
        connections,
        duration: DURATION,
        headers: { accept: 'application/json' },
        // keep-alive default (browser-like) — connection reuse ကို စစ်သည်
      },
      (err, result) => (err ? reject(err) : resolve(result))
    );
    process.stderr.write(`    … ${p} @ c=${connections}\r`);
    inst.on('error', reject);
  });
}

const rows = [];
const results = [];

// ============================================================
//  raw mode — node:http(s) keep-alive ဖြင့် path တစ်ခု/တစ်ခုစီ ပတ်
//  (ယနေ့ တိုင်းတာချက်များ: rps · p50/p95/p99 · max · status codes)
// ============================================================
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] : 0);
const r1 = (n) => Math.round(n * 100) / 100;

async function runRaw() {
  const u = new URL(TARGET);
  const secure = u.protocol === 'https:';
  const mod = secure ? https : http;
  const port = u.port || (secure ? 443 : 80);
  const paths = RAW_PATHS.length ? RAW_PATHS : ['/api/health'];
  const out = [];

  console.log(`\n🚀 Load test (raw) — ${TARGET}${RAW_HOST ? ' · host=' + RAW_HOST : ''}`);
  console.log(`   paths ${paths.length} · concurrency ${RAW_CONC} · ${DURATION}s စီ\n`);

  for (const p of paths) {
    const agent = new mod.Agent({ keepAlive: true, maxSockets: RAW_CONC });
    const lat = [];
    const codes = {};
    let errs = 0;
    let reqs = 0;
    const t0 = Date.now();
    const deadline = t0 + DURATION * 1000;

    const worker = async () => {
      while (Date.now() < deadline) {
        const s = process.hrtime.bigint();
        try {
          const code = await new Promise((resolve, reject) => {
            const req = mod.request({
              protocol: u.protocol,
              hostname: u.hostname,
              port,
              path: p,
              method: 'GET',
              headers: { accept: 'application/json', ...(RAW_HOST ? { host: RAW_HOST } : {}) },
              agent,
              ...(secure ? { servername: RAW_HOST || undefined, rejectUnauthorized: !RAW_INSECURE } : {}),
            }, (res) => {
              res.resume(); // body ကို ဖတ်ပစ်ပြီး socket ကို ပြန်ဝင်စေ (keep-alive)
              res.on('end', () => resolve(res.statusCode));
              res.on('error', reject);
            });
            req.on('error', reject);
            req.setTimeout(15_000, () => req.destroy(new Error('request timeout')));
            req.end();
          });
          lat.push(Number(process.hrtime.bigint() - s) / 1e6);
          codes[code] = (codes[code] || 0) + 1;
        } catch {
          errs++;
        }
        reqs++;
      }
    };

    await Promise.all(Array.from({ length: RAW_CONC }, worker));
    agent.destroy();

    const secs = (Date.now() - t0) / 1000;
    const sorted = lat.slice().sort((a, b) => a - b);
    const row = {
      path: p,
      secs: r1(secs),
      reqs,
      rps: Math.round(reqs / secs),
      codes,
      errors: errs,
      p50: r1(pct(sorted, 50)),
      p95: r1(pct(sorted, 95)),
      p99: r1(pct(sorted, 99)),
      max: r1(sorted.length ? sorted[sorted.length - 1] : 0),
    };
    out.push(row);
    console.log(JSON.stringify(row));
  }

  const md = [
    `### Load test (raw) — ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    '',
    `Target \`${TARGET}\`${RAW_HOST ? ' · Host ' + RAW_HOST : ''} · concurrency ${RAW_CONC} · ${DURATION}s/run · Node ${process.version}`,
    '',
    '| Path | RPS | p50 | p95 | p99 | max | Codes | Errors |',
    '|---|---|---|---|---|---|---|---|',
    ...out.map((r) => `| \`${r.path}\` | ${r.rps} | ${r.p50} ms | ${r.p95} ms | ${r.p99} ms | ${r.max} ms | ${Object.entries(r.codes).map(([k, v]) => k + '×' + v).join(' ') || '—'} | ${r.errors} |`),
    '',
  ].join('\n');
  console.log('\n' + md);

  if (OUT) {
    const outPath = path.resolve(OUT);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `# 📊 Load test (raw)\n\n${md}`);
    fs.writeFileSync(outPath.replace(/\.md$/, '') + '.json', JSON.stringify({ target: TARGET, host: RAW_HOST || null, concurrency: RAW_CONC, duration: DURATION, rows: out }, null, 2));
    console.log(`💾 ${outPath}`);
  }
}

(async () => {
  if (RAW) {
    await runRaw();
    return;
  }
  console.log(`\n🚀 Load test — ${TARGET}`);
  console.log(`   endpoints ${ENDPOINTS.length} · concurrency ${LEVELS.join('/')} · ${DURATION}s စီ`);
  console.log('   (local server ဖြစ်ရမည် — production ကို မ ထိပါ)\n');

  // `--only <path>` — ကိုက်ညီသော endpoint မရှိလျှင် တိတ်ဆိတ် မ ကျစေရ
  // (Git Bash က `/api/...` ကို Windows path အဖြစ် ပြောင်းတတ်သည် — quote လုပ်ပါ)
  const targets = ONLY ? ENDPOINTS.filter((e) => e.name.includes(ONLY)) : ENDPOINTS;
  if (!targets.length) {
    console.error(`❌ --only "${ONLY}" နှင့် ကိုက်သော endpoint မရှိ — ${ENDPOINTS.map((e) => e.name).join(' · ')}`);
    process.exit(1);
  }
  for (const ep of targets) {
    for (const c of LEVELS) {
      const r = await runOne(ep, c);
      const row = {
        endpoint: ep.name,
        note: ep.note,
        concurrency: c,
        rps: r.requests.average,
        total: r.requests.total,
        ttfb_avg: r.latency.average,
        ttfb_p50: r.latency.p50,
        ttfb_p99: r.latency.p99,
        ttfb_max: r.latency.max,
        bytes_sec: r.throughput.average,
        errors: r.errors + r.timeouts + r.non2xx,
        status: Object.entries(r.statusCodeCounts || {}).filter(([k]) => !/^2/.test(k)),
      };
      rows.push(row); results.push(row);
      console.log(
        `  ✓ ${pad(ep.name, 38)} c=${pad(c, 4)} ` +
        `${pad(num(row.rps, 0) + ' req/s', 12)} TTFB p50 ${pad(num(row.ttfb_p50) + 'ms', 8)} ` +
        `p99 ${pad(num(row.ttfb_p99) + 'ms', 8)} errors ${row.errors}`
      );
    }
  }

  // ---------- markdown ဇယား ----------
  const md = [
    `### Load test — ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    '',
    `Target \`${TARGET}\` · duration ${DURATION}s/run · autocannon 9 · Node ${process.version}`,
    '',
    '| Endpoint | Concurrency | Throughput (req/s) | TTFB p50 | TTFB p99 | TTFB max | Bytes/s | Errors |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| \`${r.endpoint}\` | ${r.concurrency} | ${num(r.rps, 0)} | ${num(r.ttfb_p50)} ms | ${num(r.ttfb_p99)} ms | ${num(r.ttfb_max)} ms | ${(r.bytes_sec / 1024).toFixed(0)} KB | ${r.errors} |`),
    '',
  ].join('\n');

  console.log('\n' + md);

  if (OUT) {
    const outPath = path.resolve(OUT);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const rawPath = outPath.replace(/\.md$/, '') + '.json';
    fs.writeFileSync(outPath, `# 📊 Load test ရလဒ်\n\n${md}\n> ⚠️ local server (${TARGET}) တွင် တိုင်းတာချက် — production မ ဟုတ်။\n`);
    fs.writeFileSync(rawPath, JSON.stringify({ target: TARGET, duration: DURATION, rows }, null, 2));
    console.log(`\n💾 ${outPath}\n💾 ${rawPath}`);
  }
})().catch((e) => {
  console.error('\n❌ load test ကျ:', e.message);
  process.exit(1);
});
