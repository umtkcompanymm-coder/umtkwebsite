#!/usr/bin/env node
// ============================================================
//  lh:ci — CI Lighthouse runner with score thresholds
//  Run:  cd server && npm run lh:ci        (server must be up)
//
//  Audits the public pages (home + properties + contact + login
//  + an auto-discovered property detail page), enforces minimum
//  category scores, and writes JSON reports to ../lighthouse/ci/.
//  Exit code 1 → at least one score below threshold (CI fails).
//
//  Env (all optional):
//    LH_CI_URL        base URL to audit           (default http://localhost:3001)
//    LH_CI_PRESET     "desktop" (default) | "mobile"
//    LH_PERF_MIN      performance threshold        (default 0.90)
//    LH_A11Y_MIN      accessibility threshold      (default 0.95)
//    LH_BP_MIN        best-practices threshold     (default 0.95)
//    LH_SEO_MIN       seo threshold                (default 0.95)
//    LH_CI_PAGES      comma-separated extra paths  (default: /,/properties,/contact,/login + detail)
//    CHROME_PATH      Chrome executable (auto-detected if unset)
// ============================================================
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.LH_CI_URL || 'http://localhost:3001').replace(/\/+$/, '');
const PRESET = process.env.LH_CI_PRESET || 'desktop';
const OUT_DIR = path.resolve(__dirname, '../../lighthouse/ci');

const THRESHOLDS = {
  performance: parseFloat(process.env.LH_PERF_MIN ?? '0.90'),
  accessibility: parseFloat(process.env.LH_A11Y_MIN ?? '0.95'),
  'best-practices': parseFloat(process.env.LH_BP_MIN ?? '0.95'),
  seo: parseFloat(process.env.LH_SEO_MIN ?? '0.95'),
};
const CATS = Object.keys(THRESHOLDS);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Resolve the pages to audit: default public pages + a real property detail URL. */
async function resolvePages() {
  const explicit = (process.env.LH_CI_PAGES || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const pages = explicit.length
    ? explicit
    : ['/', '/properties', '/contact', '/login'];

  // Auto-discover one property detail page (needs seeded data — the CI workflow runs npm run seed)
  if (!pages.some((p) => p.includes('/properties/') && p !== '/properties')) {
    try {
      const res = await fetch(`${BASE}/api/public/properties?limit=1`);
      const data = await res.json();
      const id = data?.items?.[0]?.id;
      if (id) pages.push(`/properties/${id}`);
      else console.warn('⚠  no active property found — property detail page skipped');
    } catch (e) {
      console.warn('⚠  could not discover property detail page:', e.message);
    }
  }
  return pages;
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const pages = await resolvePages();

  const chrome = await launch({
    chromePath: process.env.CHROME_PATH || undefined,
    chromeFlags: ['--headless', '--no-sandbox', '--disable-gpu'],
  });

  // ⚠ preset flag ကို Lighthouse 13 Node API က ဆိတ်ကွယ် ignore လုပ်သည် (desktop ဖြစ်မသွား) —
  // formFactor/screenEmulation/throttling ကို တိုက်ရိုက် သတ်မှတ်ရမည် (CLI --preset နှင့် တူညီသော ရလဒ်)
  const flags = {
    port: chrome.port,
    output: 'json',
    onlyCategories: CATS,
    formFactor: PRESET,
    screenEmulation: PRESET === 'desktop'
      ? { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false }
      : { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false },
    throttlingMethod: PRESET === 'desktop' ? 'provided' : 'simulate',
    throttling: PRESET === 'desktop'
      ? { rttMs: 40, throughputKbps: 10240, cpuSlowdownMultiplier: 1 }
      : { rttMs: 150, throughputKbps: 1638.4, cpuSlowdownMultiplier: 4, requestLatencyMs: 562.5, downloadThroughputKbps: 1474.56, uploadThroughputKbps: 675 },
    logLevel: 'error',
    maxWaitForLoad: 45000,
  };

  const failures = [];
  const summary = [];
  try {
    for (const page of pages) {
      const url = BASE + page;
      console.log(`\n🔍 Auditing ${url} (${PRESET})…`);
      let lhr;
      try {
        const result = await lighthouse(url, flags, null);
        lhr = result?.lhr;
      } catch (e) {
        console.error('   run failed:', e.message);
        failures.push({ page, error: e.message });
        continue;
      }
      if (!lhr) {
        failures.push({ page, error: 'no report produced' });
        continue;
      }

      const slug = (page === '/' ? 'home' : page.replace(/^\//, '').replace(/[\/]+/g, '-')) || 'root';
      fs.writeFileSync(path.join(OUT_DIR, `${slug}.report.json`), JSON.stringify(lhr, null, 2));

      const row = { page, ...Object.fromEntries(CATS.map((c) => [c, +(lhr.categories?.[c]?.score ?? -1).toFixed(2)])) };
      summary.push(row);
      console.log('   ' + CATS.map((c) => `${c}: ${row[c]}`).join('  ·  '));

      for (const c of CATS) {
        const score = lhr.categories?.[c]?.score ?? -1;
        if (score < THRESHOLDS[c]) {
          failures.push({ page, category: c, score: +score.toFixed(2), min: THRESHOLDS[c] });
        }
      }
    }
  } finally {
    try { await chrome.kill(); } catch { /* Windows EPERM on temp-profile cleanup — ignore */ }
  }

  console.log('\n═══════════════ Summary ═══════════════');
  if (summary.length) console.table(summary);
  console.log('Reports →', OUT_DIR);

  if (failures.length) {
    console.error('\n❌ FAILED (below threshold):');
    for (const f of failures) console.error('   ' + JSON.stringify(f));
    process.exit(1);
  }
  console.log('\n✅ All scores meet thresholds');
  process.exit(0);
}

run().catch((e) => { console.error('lh:ci crashed:', e); process.exit(1); });
