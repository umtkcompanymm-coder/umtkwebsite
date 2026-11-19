#!/usr/bin/env node
// ============================================================
//  📤 Authenticated export latency — route level (xlsx / PDF / photo)
// ------------------------------------------------------------
//  ဘာအတွက် — `/api/reports/export*` · `/api/properties/export` · `/api/clients/export`
//  · `/api/public/download-photo/…` တို့ကို **တကယ့် server ပေါ်** ခေါ်၍
//  TTFB (first byte) · total · size · status ကို မှတ်သည်။
//
//  🔑 Auth — route များသည် `requireAuth` (+ `requirePerm(...)`) ဖြစ်သဖြင့် session လိုသည်:
//    · `--token-file <path>` — JWT ကို Bearer ဖြင့် ပို့ (CSRF မ လို · cookie မ လို)
//        server ပေါ်တွင်: `node scripts/session-token.mjs --username <user> --ttl 15` ဖြင့် ထုတ်
//        (ထို script က token ကို file ထဲ 0600 ဖြင့် ရေးသည် — screen/log တွင် မ ပြ)
//    · `--cookie-file <path>` — `Cookie:` header တန်ဖိုး တစ်ကြောင်း (browser မှ ကူးယူ)
//    · တစ်ခုမှ မပေးလျှင် — **public** endpoint များသာ တိုင်းမည် (ကျန် 401 ပြမည်)
//
//  သုံးပုံ:
//    node scripts/export-latency.mjs --base https://umtkrealestate.com
//    node scripts/export-latency.mjs --base https://umtkrealestate.com \
//      --token-file /root/.export-token --repeat 5 --out ../docs/EXPORT-LATENCY.md
//    node scripts/export-latency.mjs --base https://umtkrealestate.com \
//      --photo zz-photo.jpg --only photo --repeat 3
//
//  ⚠️ rate limits — `/api/reports/export/pdf` 5/မိနစ် · `/export-data` 10/မိနစ်
//     · `download-photo` 30/မိနစ်။ `--repeat` ကို ထို ကန့်သတ်ချက်အောက် ထားပါ။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i > -1 && argv[i + 1] ? argv[i + 1] : dflt;
};

const BASE = arg('--base', process.env.BASE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const REPEAT = Math.max(1, Math.min(30, Number(arg('--repeat', 3)) || 3));
const ONLY = arg('--only', '');
const OUT = arg('--out', '');
let PHOTO = arg('--photo', '');
const PHOTO_AUTO = PHOTO === 'auto'; // ပထမဆုံး ဓာတ်ပုံပါ စာရင်းမှ filename ကို ကိုယ်တိုင် ရှာ
const TOKEN_FILE = arg('--token-file', '');
const COOKIE_FILE = arg('--cookie-file', '');

const bearer = TOKEN_FILE ? fs.readFileSync(TOKEN_FILE, 'utf8').trim() : '';

// `--photo auto` — public listing မှ ဓာတ်ပုံ တစ်ခု၏ filename ကို ယူ (download-photo တိုင်းရန်)
async function resolvePhoto() {
  if (!PHOTO_AUTO) return PHOTO;
  const body = await new Promise((resolve) => {
    const u = new URL(BASE);
    const secure = u.protocol === 'https:';
    const mod = secure ? https : http;
    const req = mod.request({ protocol: u.protocol, hostname: u.hostname, port: u.port || (secure ? 443 : 80), path: '/api/public/properties?page=1&limit=24', method: 'GET', headers: { accept: 'application/json' } }, (res) => {
      let s = '';
      res.on('data', (c) => { s += c; });
      res.on('end', () => resolve(s));
    });
    req.on('error', () => resolve(''));
    req.setTimeout(15_000, () => req.destroy(new Error('timeout')));
    req.end();
  });
  try {
    const items = JSON.parse(body).items || [];
    for (const p of items) {
      const first = (p.photos || [])[0];
      if (first) return String(first).split('?')[0].split('/').filter(Boolean).pop();
    }
  } catch {}
  return '';
}
const cookie = COOKIE_FILE ? fs.readFileSync(COOKIE_FILE, 'utf8').trim() : '';

const ENDPOINTS = [
  { id: 'reports-xlsx', path: '/api/reports/export?tab=transactions', perm: 'reports.view', limit: 'none', expect: 'xlsx' },
  { id: 'reports-xlsx-props', path: '/api/reports/export?tab=properties', perm: 'reports.view', limit: 'none', expect: 'xlsx' },
  { id: 'reports-pdf', path: '/api/reports/export/pdf?tab=transactions', perm: 'reports.view', limit: '5/min', expect: 'pdf' },
  { id: 'reports-data', path: '/api/reports/export-data?tab=transactions', perm: 'reports.view', limit: '10/min', expect: 'json' },
  { id: 'properties-xlsx', path: '/api/properties/export', perm: 'properties.export', limit: 'none', expect: 'xlsx' },
  { id: 'clients-xlsx', path: '/api/clients/export', perm: 'clients.export', limit: 'none', expect: 'xlsx' },
  ...(PHOTO ? [{ id: 'photo', path: `/api/public/download-photo/${encodeURIComponent(PHOTO)}`, perm: 'public', limit: '30/min', expect: 'image' }] : []),
];

const pct = (a, p) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)] : 0);
const r2 = (n) => Math.round(n * 100) / 100;

function requestOnce(p) {
  const u = new URL(BASE);
  const secure = u.protocol === 'https:';
  const mod = secure ? https : http;
  const headers = { accept: '*/*' };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (cookie) headers.cookie = cookie;
  return new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    let ttfb = 0;
    let bytes = 0;
    const req = mod.request(
      { protocol: u.protocol, hostname: u.hostname, port: u.port || (secure ? 443 : 80), path: p, method: 'GET', headers },
      (res) => {
        ttfb = Number(process.hrtime.bigint() - t0) / 1e6;
        res.on('data', (c) => { bytes += c.length; });
        res.on('end', () => resolve({
          status: res.statusCode, ttfb: r2(ttfb), total: r2(Number(process.hrtime.bigint() - t0) / 1e6), bytes,
        }));
        res.on('error', (e) => resolve({ status: 0, error: e.message, ttfb: r2(ttfb), total: 0, bytes: 0 }));
      }
    );
    req.on('error', (e) => resolve({ status: 0, error: e.message, ttfb: 0, total: 0, bytes: 0 }));
    req.setTimeout(120_000, () => req.destroy(new Error('timeout 120s')));
    req.end();
  });
}

(async () => {
  if (PHOTO_AUTO) {
    PHOTO = await resolvePhoto();
    const stale = ENDPOINTS.findIndex((e) => e.id === 'photo');
    if (stale > -1) ENDPOINTS.splice(stale, 1);
    if (PHOTO) ENDPOINTS.push({ id: 'photo', path: `/api/public/download-photo/${encodeURIComponent(PHOTO)}`, perm: 'public', limit: '30/min', expect: 'image' });
    else console.warn('⚠️ --photo auto: ဓာတ်ပုံပါ စာရင်း မ တွေ့ — photo endpoint ကို ကျော်မည်');
  }
  const targets = (ONLY ? ENDPOINTS.filter((e) => e.id === ONLY) : ENDPOINTS).filter((e) => e.id !== 'photo' || PHOTO);
  if (!targets.length) {
    console.error(`❌ --only "${ONLY}" နှင့် ကိုက်သော endpoint မရှိ — ${ENDPOINTS.map((e) => e.id).join(' · ')}`);
    process.exit(1);
  }
  console.log(`\n📤 export latency — ${BASE}`);
  console.log(`   auth: ${bearer ? 'Bearer (token-file)' : cookie ? 'Cookie (cookie-file)' : 'မရှိ — public သာ'}`);
  console.log(`   repeat ${REPEAT} · endpoints ${targets.length}\n`);

  const rows = [];
  for (const ep of targets) {
    const runs = [];
    for (let i = 0; i < REPEAT; i++) {
      const r = await requestOnce(ep.path);
      runs.push(r);
      const mark = r.status === 200 ? 'ok' : r.status === 401 ? 'no-auth' : r.status === 429 ? 'rate-limited' : `http-${r.status}`;
      console.log(`  · ${ep.id.padEnd(18)} #${i + 1} status=${r.status} (${mark}) total=${r.total}ms ttfb=${r.ttfb}ms ${(r.bytes / 1024).toFixed(1)}KB`);
    }
    const ok = runs.filter((r) => r.status === 200);
    const row = {
      endpoint: ep.id,
      path: ep.path,
      perm: ep.perm,
      limit: ep.limit,
      runs: runs.map((r) => r.status).join(','),
      p50: r2(pct(ok.map((r) => r.total), 50)),
      p95: r2(pct(ok.map((r) => r.total), 95)),
      ttfb_p50: r2(pct(ok.map((r) => r.ttfb), 50)),
      kb: ok.length ? +(ok[0].bytes / 1024).toFixed(1) : 0,
      ok: ok.length,
    };
    rows.push(row);
  }

  const md = [
    `### Export latency (route level) — ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    `Base \`${BASE}\` · auth ${bearer ? 'Bearer' : cookie ? 'Cookie' : 'none (public only)'} · repeat ${REPEAT}`,
    '',
    '| Endpoint | Path | Permission | Limit | Status runs | p50 | p95 | TTFB p50 | Size |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.endpoint} | \`${r.path}\` | ${r.perm} | ${r.limit} | ${r.runs} | ${r.ok ? r.p50 + ' ms' : '—'} | ${r.ok ? r.p95 + ' ms' : '—'} | ${r.ok ? r.ttfb_p50 + ' ms' : '—'} | ${r.kb ? r.kb + ' KB' : '—'} |`),
    '',
  ].join('\n');
  console.log('\n' + md);

  if (OUT) {
    const outPath = path.resolve(OUT);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `# 📤 Export latency\n\n${md}`);
    fs.writeFileSync(outPath.replace(/\.md$/, '') + '.json', JSON.stringify({ base: BASE, repeat: REPEAT, auth: bearer ? 'bearer' : cookie ? 'cookie' : 'none', rows }, null, 2));
    console.log(`💾 ${outPath}`);
  }
})();
