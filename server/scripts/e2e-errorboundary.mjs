// E2E regression — ErrorBoundary auto-reload (deploy simulation)
//
// Real deploy အတိုင်း လုပ်ပြသည်:
//   1) Build v1 → server ဖွင့် → login → /app (tab ၏ index သည် v1)
//   2) Rebuild v2 (dist ပြောင်း — ဟောင်း MarketWatch chunk မရှိတော့) — server ကို မပြန်စဘဲ
//      (index.html mtime-cache fix ကြောင့် fresh index ကျွေးသည်)
//   3) SPA click MarketWatch → v1 index က ဟောင်းနေသော chunk ဆွဲ → 404 → ErrorBoundary
//      → auto-reload (guard မရှိ) → fresh index v2 → chunk အသစ် → page ပြန်ကောင်း
//   4) Rebuild v3 → ထပ်ချိုး → SPA click → guard (eb-auto-reloaded) ရှိပြီးသား
//      → ထပ် reload မလုပ်ဘဲ "အသစ်ပြန်ဖွင့်ရန်" ခလုတ်ပါ screen ပြသည်
//
// Run:  cd server && node scripts/e2e-errorboundary.mjs   (client build ~10-15s + tests)
import { spawn, execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT = join(__dirname, '..', '..', 'client');
const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildClient(label) {
  console.log(`[build] ${label} …`);
  const out = execSync('npx vite build --mode production', { cwd: CLIENT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const line = out.split('\n').reverse().find((l) => l.includes('built in'));
  console.log(`[build] ${label} done — ${(line || '').trim()}`);
}

function marketWatchChunk() {
  const dir = join(CLIENT, 'dist', 'assets');
  if (!existsSync(dir)) return null;
  const f = readdirSync(dir).find((n) => /^MarketWatch-[A-Za-z0-9_-]+\.js$/.test(n));
  return f ? join(dir, f) : null;
}

// deploy တိုင်း source ပြောင်းသကဲ့သို့ — MarketWatch.jsx တွင် console.log marker ထည့်လျှင်
// (minifier က comment ဖျက်သောကြောင့်) chunk hash ပြောင်းသည်
const MARKET_WATCH_SRC = join(CLIENT, 'src', 'pages', 'admin', 'MarketWatch.jsx');
let originalMarketWatch = null;
function touchSource(tag) {
  if (originalMarketWatch === null) originalMarketWatch = readFileSync(MARKET_WATCH_SRC, 'utf8'); // မူရင်း bytes ကို တစ်ခါသာ သိမ်း
  // tag ကို string ထဲ ထည့်သည် (comment ကို minifier ဖျက်သောကြောင့် — code ကွဲမှ hash ကွဲမည်)
  writeFileSync(MARKET_WATCH_SRC, originalMarketWatch + `\nconsole.log("[eb-e2e-build-${tag}");\n`);
}
function untouchSource() {
  if (originalMarketWatch !== null) writeFileSync(MARKET_WATCH_SRC, originalMarketWatch); // အတိအကျ ပြန်ထား
}

function pass(name) { console.log(`  ✅ ${name}`); }
function fail(name, extra = '') { console.log(`  ❌ ${name} ${extra}`); process.exitCode = 1; }

let server = null;
async function startServer() {
  server = spawn('node', ['src/index.js'], {
    cwd: __dirname,
    // DOTENV_NO_OVERRIDE — .env က PORT ကို လွှမ်းမိုးမည် မဟုတ် (ဤ script က PORT ကို ကိုယ်တိုင် ရွေးသည်)
    env: { ...process.env, PORT: String(PORT), DOTENV_NO_OVERRIDE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => process.env.EB_DEBUG && process.stdout.write(`[server] ${d}`));
  server.stderr.on('data', (d) => process.env.EB_DEBUG && process.stderr.write(`[server] ${d}`));
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error('server did not start');
}

let browser = null;
async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2', timeout: 60000 });
  await page.waitForSelector('input[autocomplete="username"]', { timeout: 20000 }).catch(async () => {
    console.error('[login] selector missing — url:', page.url(), 'body:', (await page.evaluate(() => document.body.innerText.slice(0, 200))) || 'EMPTY');
  });
  await page.type('input[autocomplete="username"]', 'admin');
  await page.type('input[autocomplete="current-password"]', 'Admin@123');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 60000 }).catch(() => null),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForFunction(() => location.pathname === '/app' || location.pathname.startsWith('/app/'), { timeout: 30000 });
}

function spaLinks(page) {
  return page.evaluate(() => {
    const a = document.querySelector('a[href="/app/ads"]'); // ကြော်ငြာမှတ်တမ်း (MarketWatch page)
    if (a) { a.click(); return 'clicked'; }
    return 'no-link';
  });
}

const state = (page) => page.evaluate(() => ({
  h1: document.querySelector('main h1') ? document.querySelector('main h1').textContent.trim().slice(0, 40) : '',
  h3: document.querySelector('h3') ? document.querySelector('h3').textContent.trim() : '',
  hasRetry: [...document.querySelectorAll('button')].some((b) => b.textContent.includes('အသစ်ပြန်ဖွင့်ရန်')),
  url: location.pathname,
}));

try {
  buildClient('v1');
  await startServer();
  console.log(`[server] up on ${BASE}`);

  const { default: puppeteer } = await import('puppeteer');
  browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  const consoleErrs = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrs.push(m.text().slice(0, 140)); });
  page.on('pageerror', (e) => consoleErrs.push('PAGEERROR: ' + e.message.slice(0, 140)));
  const chunkResponses = [];
  page.on('response', (r) => { if (r.url().includes('MarketWatch-')) chunkResponses.push(`${r.status()} ${r.request().resourceType()} ${r.url().split('/').pop()}`); });

  await login(page);
  console.log('[flow] logged in — dashboard loaded (tab holds v1 index)');
  const chunkV1 = marketWatchChunk();
  if (!chunkV1) throw new Error('no MarketWatch chunk after v1 build');
  console.log('[flow] v1 MarketWatch chunk:', chunkV1.split('assets')[1]);

  // ---- Scenario 1: deploy v2 → old chunk 404 → auto-reload → recover ----
  touchSource('v2');
  buildClient('v2');
  const chunkV2 = marketWatchChunk();
  console.log('[flow] v2 MarketWatch chunk:', chunkV2.split('assets')[1], '(old one gone)');
  if (!chunkV2) throw new Error('no MarketWatch chunk after v2 build');

  consoleErrs.length = 0;
  await spaLinks(page); // SPA navigate with v1 index → requests v1 chunk → 404
  await sleep(500);
  await page.waitForFunction(() => (document.querySelector('main h1') || document.querySelector('h3')), { timeout: 30000 });
  await sleep(1200); // allow auto-reload + render
  const s1 = await state(page);
  const reloadHappened = consoleErrs.some((t) => /dynamically imported|Loading chunk/i.test(t));
  if (s1.h1.includes('ကြော်ငြာမှတ်တမ်း') || s1.h1.includes('Market')) {
    pass(`Scenario 1 — auto-reload ပြီး MarketWatch page ပြန်ကောင်း (h1: "${s1.h1}")`);
    if (reloadHappened) pass('Scenario 1 — chunk error ဖြစ်ခဲ့ပြီး reload လုပ်ခဲ့သည် (console မှာ မြင်ရ)');
    else fail('Scenario 1 — chunk error console တွင် မတွေ့ (ဖြစ်စဉ်မမှန်)');
  } else {
    fail(`Scenario 1 — page ပြန်မကောင်း: ${JSON.stringify(s1)}`, `console: ${consoleErrs.slice(0, 3).join(' | ')}`);
  }

  // ---- Scenario 2: deploy v3 → guard (eb-auto-reloaded) → screen with button, no reload loop ----
  touchSource('v3');
  buildClient('v3');
  const chunkV3 = marketWatchChunk();
  console.log('[flow] v3 MarketWatch chunk:', chunkV3.split('assets')[1], '(v2 one gone)');

  consoleErrs.length = 0;
  chunkResponses.length = 0;
  // MarketWatch page ပေါ်တွင် ရောက်နေပြီးသားဖြစ်၍ — ထိုလင့်ကို ထပ်နှိပ်လျှင် re-navigate မဖြစ် (chunk ပြန်မဆွဲ)။
  // အရင် Dashboard သို့ ရွှေ့ပြီးမှ ပြန်လာရမည်
  await page.evaluate(() => { const a = document.querySelector('a[href="/app"]'); if (a) a.click(); });
  await sleep(1200);
  // (၁) HTTP cache (maxAge 7d) က v2 chunk ကို ပြန်ကျွေးနေသောကြောင့် ပိတ် · (၂) SW cache ကိုလည်း ရှင်း —
  // ဒါမှ v2 chunk ကို network မှ 404 ရပြီး guard-screen ဖြစ်စဉ် စမ်းလို့ရမည်
  await page.setCacheEnabled(false);
  await page.evaluate(() => (('caches' in window) ? caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))).catch(() => null) : null)).catch(() => null);
  await spaLinks(page); // tab now holds v2 index → requests v2 chunk → 404 → guard set → screen
  await sleep(500);
  await page.waitForFunction(() => document.querySelector('h3'), { timeout: 30000 });
  await sleep(2500); // if it wrongly auto-reloaded again, it would have navigated by now
  const s2 = await state(page);
  if (s2.h3.includes('အသစ်ပြန်ဖွင့်ရန် လိုပါသည်') && s2.hasRetry) {
    pass('Scenario 2 — guard အလုပ်လုပ်သည် — reload loop မဖြစ်၊ ခလုတ်ပါ screen ပြသည်');
  } else {
    fail(`Scenario 2 — ${JSON.stringify(s2)}`, `console: ${consoleErrs.slice(0, 3).join(' | ')}`);
  }

  await browser.close();
} catch (e) {
  console.error('[e2e] ERROR:', e.message);
  if (browser) await browser.close().catch(() => null);
  process.exitCode = 1;
} finally {
  if (server) server.kill();
  untouchSource(); // source ကို မူလအတိုင်း ပြန် (marker ဖျက်)
  console.log('[e2e] done' + (process.exitCode ? ' — FAILED' : ' — PASS'));
}
