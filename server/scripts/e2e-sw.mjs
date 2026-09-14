// Service-worker v5 real-browser verification:
// 1. SW registers and activates (version v5)
// 2. Asset bucket `re-assets-<indexHash>` is created after load
// 3. Old/stale buckets get pruned when a new index hash appears
// 4. Navigation is network-only (index.html never in cache)
import puppeteer from 'puppeteer';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3100';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getCaches(browser) {
  const page = await browser.newPage();
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await sleep(1500); // give SW time to claim + cache
  const state = await page.evaluate(async () => {
    const keys = await caches.keys();
    const detail = {};
    for (const k of keys) {
      const c = await caches.open(k);
      detail[k] = (await c.keys()).length;
    }
    return { keys, detail, hasSW: !!navigator.serviceWorker.controller };
  });
  await page.close();
  return state;
}

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
}

const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const swMsgs = [];
  page.on('console', (m) => { const t = m.text(); if (t.includes('service worker') || t.includes('sw')) swMsgs.push(t); });

  // First load — SW registers
  await page.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 30000 });
  // wait until SW is active AND controlling the page, then reload so its
  // fetch handler actually serves (and buckets) the assets
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
      });
    }
  });
  await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
  await sleep(2500);

  const swState = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    const swUrl = regs[0]?.active?.scriptURL || null;
    const keys = await caches.keys();
    return { regs: regs.length, swUrl, keys };
  });
  const here = dirname(fileURLToPath(import.meta.url));

  check('SW registered & active', swState.regs > 0 && !!swState.swUrl, swState.swUrl || 'none');
  const swSrc = swState.swUrl ? await (await fetch(swState.swUrl)).text() : '';
  check('SW is v5 (hardened)', /service worker v5/.test(swSrc));
  const currentBucket = swState.keys.find((k) => k.startsWith('re-assets-'));
  check('SW cache-buckets assets (re-assets-)', !!currentBucket, swState.keys.join(', '));
  check('SW icons cache v5 present', swState.keys.includes('re-app-v5'));

  // index.html must NOT be cached (network-only navigation)
  const hasIndex = await page.evaluate(async (base) => {
    for (const k of await caches.keys()) {
      const c = await caches.open(k);
      const reqs = await c.keys();
      if (reqs.some((r) => r.url.includes('/index.html') || r.url.endsWith(base + '/'))) return true;
    }
    return false;
  }, BASE);
  check('index.html never cached (network-only nav)', !hasIndex);

  // Deploy simulation: a new deploy serves index.html with a NEW index chunk hash.
  // The SW must prune the old asset bucket so old chunks can never be re-served.
  const distIndex = resolve(here, '../../client/dist/index.html');
  const original = readFileSync(distIndex, 'utf8');
  const fakeIndex = original.replace(/index-[A-Za-z0-9_-]+\.js/, 'index-FAKEHASH.js');
  if (fakeIndex === original) throw new Error('could not rewrite index.html hash');
  writeFileSync(distIndex, fakeIndex);
  try {
    await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
    await sleep(2500);
  } finally {
    writeFileSync(distIndex, original); // restore immediately
  }
  const after = await page.evaluate(async () => (await caches.keys()));
  check('Deploy: old asset bucket pruned on new hash', currentBucket ? !after.includes(currentBucket) : false, 'keys now: ' + after.join(', '));
  check('Deploy: new bucket created, current retained', after.some((k) => k.startsWith('re-assets-') && k !== currentBucket), after.join(', '));
  check('Deploy: only icons + asset buckets remain (no legacy caches)', after.every((k) => k === 're-app-v5' || k.startsWith('re-assets-')), after.join(', '));

  console.log('\n=== SW E2E:', results.every((r) => r.ok) ? 'ALL PASS' : results.filter((r) => !r.ok).map((r) => r.name).join('; '), '===');
} finally {
  await browser.close();
}
