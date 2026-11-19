#!/usr/bin/env node
// ============================================================
//  📊 Load test — endpoint ၅ ခု × concurrency 10/50/100 (autocannon)
// ------------------------------------------------------------
//  သုံးပုံ:
//    cd server
//    node scripts/loadtest.mjs                        # http://127.0.0.1:3001 · 10s · 10,50,100
//    node scripts/loadtest.mjs --target https://…     # အခြား origin (သင့်ခွင့်ပြုချက်ဖြင့်သာ)
//    node scripts/loadtest.mjs --duration 15 --out docs/LOADTEST-RESULTS.md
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
const ONLY = arg('--only', '');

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

(async () => {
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
