#!/usr/bin/env node
// ============================================================
//  lh:median — noise-robust mobile performance measurement
//  Run:  cd server && npm run lh:median        (server must be up)
//
//  Why: Lighthouse scores on this dev machine swing run-to-run
//  because of background load (~27 Chrome tabs + dev stack).
//  Instead of trusting a single run, this launches a FRESH
//  Chrome (puppeteer) per run — no service worker / HTTP-cache
//  contamination between runs — and reports the MEDIAN of N runs
//  for TBT / LCP / CLS / FCP / perf, plus the min–max band.
//
//  Env (all optional):
//    LH_MEDIAN_URL     URL to audit           (default http://localhost:3001/)
//    LH_MEDIAN_RUNS    number of runs        (default 5)
//    CHROME_PATH       Chrome executable     (auto-detected if unset)
// ============================================================
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer';
import lighthouse from 'lighthouse';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TARGET_URL = process.env.LH_MEDIAN_URL || 'http://localhost:3001/';
const RUNS = Math.max(1, Number(process.env.LH_MEDIAN_RUNS || 5));
const OUT_FILE = path.resolve(__dirname, '../../lighthouse/report-mobile-median.json');

// Lighthouse mobile preset equivalents (simulated 4G + 4× CPU, 412×823 @1.75 DPR)
const FLAGS = {
  output: 'json',
  onlyCategories: ['performance'],
  formFactor: 'mobile',
  screenEmulation: { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false },
  throttling: { rttMs: 150, throughputKbps: 1638.4, cpuSlowdownMultiplier: 4 },
  throttlingMethod: 'simulate',
  maxWaitForLoad: 45000,
  logLevel: 'error',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Resolve a Chrome executable: puppeteer's bundled browser first, then the system Chrome. */
async function getExecutablePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  try {
    const p = puppeteer.executablePath();
    if (fs.existsSync(p)) return p;
  } catch { /* fall through */ }
  const { getChromePath } = await import('chrome-launcher');
  return getChromePath();
}

const METRICS = ['performance', 'fcp', 'lcp', 'tbt', 'cls', 'tti', 'si'];

/** One run: fresh Chrome (puppeteer) → Lighthouse (Node API on its port) → close. Retries flakes. */
async function runOnce(attempts = 3) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let browser;
    try {
      browser = await puppeteer.launch({
        executablePath: await getExecutablePath(),
        headless: true,
        args: ['--no-sandbox', '--disable-gpu'],
      });
      const port = new URL(browser.wsEndpoint()).port;
      const { lhr } = await lighthouse(TARGET_URL, { ...FLAGS, port });
      if (!lhr || lhr.runtimeError) {
        const code = lhr?.runtimeError?.code;
        console.warn(`   attempt ${attempt}: runtimeError ${code || 'unknown'}`);
        if (code !== 'NO_NAVSTART') return null;
        await sleep(2000);
        continue;
      }
      return {
        performance: lhr.categories.performance.score,
        fcp: lhr.audits['first-contentful-paint'].numericValue / 1000,
        lcp: lhr.audits['largest-contentful-paint'].numericValue / 1000,
        tbt: lhr.audits['total-blocking-time'].numericValue,
        cls: lhr.audits['cumulative-layout-shift'].numericValue,
        tti: lhr.audits['interactive'].numericValue / 1000,
        si: lhr.audits['speed-index'].numericValue / 1000,
      };
    } catch (e) {
      console.warn(`   attempt ${attempt} threw: ${(e?.message || e).slice(0, 120)}`);
      await sleep(2000);
    } finally {
      if (browser) { try { await browser.close(); } catch { /* Windows EPERM on temp-profile cleanup */ } }
    }
  }
  return null;
}

const median = (arr) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const fmt = (v) => (v == null ? '—' : Number(v).toFixed(2));

async function run() {
  console.log(`\n📏 lh:median — ${RUNS} runs of ${TARGET_URL} (mobile, simulated 4G + 4× CPU)\n`);
  const runs = [];
  let failed = 0;
  for (let i = 1; i <= RUNS; i++) {
    process.stdout.write(`   run ${i}/${RUNS} … `);
    const m = await runOnce();
    if (!m) { failed++; console.log('FAILED'); continue; }
    runs.push(m);
    console.log(`perf ${(m.performance * 100).toFixed(0)} · TBT ${m.tbt.toFixed(0)}ms · LCP ${m.lcp.toFixed(1)}s · CLS ${m.cls}`);
    await sleep(1500); // let the machine settle between runs
  }

  if (runs.length < Math.max(3, Math.ceil(RUNS / 2))) {
    console.error(`\n❌ Only ${runs.length}/${RUNS} runs succeeded — cannot compute a reliable median.`);
    process.exit(1);
  }

  const result = {
    url: TARGET_URL,
    runs: RUNS,
    succeeded: runs.length,
    failed,
    preset: 'mobile (simulated 4G + 4× CPU, 412×823 @1.75)',
    fetchedAt: new Date().toISOString(),
    lighthouseVersion: '13.4.1',
    perRun: runs.map((m, i) => ({ run: i + 1, ...m })),
    median: Object.fromEntries(METRICS.map((k) => [k, median(runs.map((r) => r[k]))])),
    min: Object.fromEntries(METRICS.map((k) => [k, Math.min(...runs.map((r) => r[k]))])),
    max: Object.fromEntries(METRICS.map((k) => [k, Math.max(...runs.map((r) => r[k]))])),
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(result, null, 2));

  console.log('\n═══════════════ Median (noise-robust) ═══════════════');
  console.log('   metric        median     min–max');
  console.log('   ───────────────────────────────────────────');
  console.log(`   performance   ${(result.median.performance * 100).toFixed(0)}       ${(result.min.performance * 100).toFixed(0)}–${(result.max.performance * 100).toFixed(0)}`);
  console.log(`   TBT           ${result.median.tbt.toFixed(0)}ms      ${result.min.tbt.toFixed(0)}–${result.max.tbt.toFixed(0)}ms`);
  console.log(`   LCP           ${result.median.lcp.toFixed(2)}s      ${result.min.lcp.toFixed(2)}–${result.max.lcp.toFixed(2)}s`);
  console.log(`   FCP           ${result.median.fcp.toFixed(2)}s      ${result.min.fcp.toFixed(2)}–${result.max.fcp.toFixed(2)}s`);
  console.log(`   TTI           ${result.median.tti.toFixed(2)}s      ${result.min.tti.toFixed(2)}–${result.max.tti.toFixed(2)}s`);
  console.log(`   CLS           ${result.median.cls.toFixed(3)}      ${result.min.cls.toFixed(3)}–${result.max.cls.toFixed(3)}`);
  console.log('\nJSON →', OUT_FILE);
  process.exit(0);
}

run().catch((e) => { console.error('lh:median crashed:', e); process.exit(1); });
