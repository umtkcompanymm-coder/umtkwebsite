// One-shot E2E walk of the merged site (fresh incognito browser, no admin session).
// Covers: new Login look, Agent Portal register → auto-login → dashboard,
// portal listing create, AgentsDirectory, AgentProfile, LoanCalculator.
// Cleanup (test user + listing) and otp_enabled restore happen in finally.
import puppeteer from 'puppeteer';
import { mkdirSync } from 'node:fs';
import { query } from '../src/db.js';

const BASE = 'http://localhost:5173';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = 'C:/Users/HzK/Desktop/merge-main/.freebuff/e2e-merged';
mkdirSync(SHOTS, { recursive: true });
const EMAIL = `e2e.agent.${Date.now()}@example.com`;
const NAME = `E2E အေဂျင်စီ ${String(Date.now()).slice(-5)}`;
const LISTING = `E2E စမ်းစာရင်း ${String(Date.now()).slice(-6)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const consoleErrors = [];
const httpErrors = [];

function record(name, ok, extra = '') {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900 });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('console: ' + m.text().slice(0, 300)); });
page.on('response', (r) => {
  if (r.status() >= 400 && !/\/uploads\//.test(r.url())) httpErrors.push(`${r.status()} ${r.url()}`);
});

let agentId = null;
try {
  // ---- OTP off for this window (restored in finally) ----
  await query("UPDATE settings SET value='0' WHERE key='otp_enabled'");

  // 1) NEW LOGIN PAGE LOOK
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 45000 });
  await page.waitForSelector('#login-username', { timeout: 20000 });
  const loginState = await page.evaluate(() => ({
    path: location.pathname,
    hasBrand: !!document.querySelector('.pl-brand'),
    h1: document.querySelector('.pl-brand-h')?.textContent.trim() || '',
    hasUser: !!document.querySelector('#login-username'),
    hasPw: !!document.querySelector('#login-password'),
    hasEye: !!document.querySelector('.pl-eye'),
    agentLink: !!document.querySelector('a[href="/portal/login"]'),
    featCount: document.querySelectorAll('.pl-feat').length,
  }));
  record('1 Login split-panel renders (staff)', loginState.hasBrand && loginState.hasUser && loginState.hasPw && loginState.path === '/login', JSON.stringify(loginState).slice(0, 220));
  await page.screenshot({ path: SHOTS + '/01-login.png' });

  // 2) AGENT LOGIN / REGISTER PAGE
  await page.goto(BASE + '/portal/login', { waitUntil: 'networkidle2', timeout: 45000 });
  await page.waitForSelector('.pl-tabs', { timeout: 20000 });
  const agentState = await page.evaluate(() => ({
    path: location.pathname,
    h1: document.querySelector('.pl-brand-h')?.textContent.trim() || '',
    hasLoginTab: [...document.querySelectorAll('.pl-tab')].some((b) => b.textContent.includes('ဝင်မည်')),
    hasRegTab: [...document.querySelectorAll('.pl-tab')].some((b) => b.textContent.includes('အကောင့်အသစ်')),
    staffLink: !!document.querySelector('a[href="/login"]'),
  }));
  record('2 Agent login page renders (register tab present)', agentState.hasLoginTab && agentState.hasRegTab && agentState.path === '/portal/login', JSON.stringify(agentState).slice(0, 180));

  // 3) REGISTER AGENT VIA UI
  await page.evaluate(() => { const t = [...document.querySelectorAll('.pl-tab')].find((b) => b.textContent.includes('အကောင့်အသစ်')); if (t) t.click(); });
  await page.waitForSelector('#pl-r-name', { timeout: 10000 });
  await page.type('#pl-r-name', NAME);
  await page.type('#pl-r-agency', NAME);
  await page.type('#pl-r-email', EMAIL);
  await page.type('#pl-r-phone', '09999999998');
  await page.type('#pl-r-password', 'E2Epass123!');
  await page.screenshot({ path: SHOTS + '/02-portal-register.png' });
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 40000 }).catch(() => {}),
    page.click('.pl-btn[type="submit"]'),
  ]);
  await sleep(2500);
  const afterReg = await page.evaluate(() => ({ path: location.pathname, body: document.body.innerText.slice(0, 250).replace(/\s+/g, ' ') }));
  const me = await query("SELECT id FROM users WHERE email = $1", [EMAIL]).catch(() => null);
  agentId = me?.rows?.[0]?.id || null;
  record('3 Agent registered via UI', !!agentId && afterReg.path.startsWith('/portal'), `path=${afterReg.path} id=${agentId}`);
  await page.screenshot({ path: SHOTS + '/03-after-register.png' });

  // 4) PORTAL DASHBOARD
  await page.waitForSelector('body', { timeout: 10000 });
  await sleep(2500);
  const dash = await page.evaluate(() => ({
    path: location.pathname,
    txt: document.body.innerText.slice(0, 300).replace(/\s+/g, ' '),
    nav: [...document.querySelectorAll('a')].map((a) => a.textContent.trim()).filter((t) => t && /စာရင်း|Dashboard|မေးမြန်း|ဆက်တင်/.test(t)).slice(0, 6),
  }));
  record('4 Portal dashboard loads', dash.path === '/portal' && /dashboard|ပင်မ|စာရင်း/i.test(dash.txt), dash.txt.slice(0, 200));
  await page.screenshot({ path: SHOTS + '/04-portal-dashboard.png' });

  // 5) CREATE A LISTING VIA PORTAL API (agent session) — title required only
  const created = await page.evaluate(async (title) => {
    const csrf = (document.cookie.match(/(?:^|; )re_csrf=([^;]+)/) || [])[1] || '';
    const r = await fetch('/api/agent/properties', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      credentials: 'same-origin',
      body: JSON.stringify({ title, purpose: 'sale', status: 'available', type: 'မြေကွက်', region: 'ရန်ကုန်', township: 'ဒဂုံမြို့နယ်', price: 5000, currency: 'MMK' }),
    });
    const body = await r.text();
    let code = ''; try { code = JSON.parse(body).property?.code || ''; } catch {}
    return { status: r.status, code, body: body.slice(0, 160) };
  }, LISTING);
  record('5 Portal listing created (is_active, code)', created.status === 201 && !!created.code, `http=${created.status} code=${created.code}`);
  await page.screenshot({ path: SHOTS + '/05-after-create.png' });

  // 5b) PORTAL LISTINGS PAGE SHOWS IT
  await page.goto(BASE + '/portal/properties', { waitUntil: 'networkidle2', timeout: 45000 });
  await sleep(2000);
  const listShows = await page.evaluate((t) => document.body.innerText.includes(t), LISTING);
  record('5b Portal listings list shows new row', listShows);
  await page.screenshot({ path: SHOTS + '/05b-portal-listings.png' });

  // 6) AGENTS DIRECTORY (public) — agent now has an active listing
  await page.goto(BASE + '/agents', { waitUntil: 'networkidle2', timeout: 45000 });
  await sleep(2500);
  const dirState = await page.evaluate((n) => ({
    path: location.pathname,
    found: document.body.innerText.includes(n),
    link: !!document.querySelector(`a[href^="/agent/"]`),
  }), NAME);
  record('6 AgentsDirectory lists the new agent', dirState.found && dirState.link, JSON.stringify(dirState).slice(0, 160));
  await page.screenshot({ path: SHOTS + '/06-agents-directory.png' });

  // 7) AGENT PROFILE PAGE
  if (agentId) {
    await page.goto(BASE + '/agent/' + agentId, { waitUntil: 'networkidle2', timeout: 45000 });
    await sleep(2500);
    const prof = await page.evaluate((n) => ({
      path: location.pathname,
      name: document.body.innerText.includes(n),
      body: document.body.innerText.slice(0, 220).replace(/\s+/g, ' '),
    }), NAME);
    record('7 AgentProfile page renders', prof.name, prof.body.slice(0, 180));
    await page.screenshot({ path: SHOTS + '/07-agent-profile.png' });
  }

  // 8) LOAN CALCULATOR
  await page.goto(BASE + '/loan-calculator', { waitUntil: 'networkidle2', timeout: 45000 });
  await sleep(2000);
  const loan = await page.evaluate(() => ({
    path: location.pathname,
    txt: document.body.innerText.slice(0, 200).replace(/\s+/g, ' '),
    inputs: document.querySelectorAll('input').length,
  }));
  record('8 LoanCalculator renders', loan.path === '/loan-calculator' && loan.inputs > 0, loan.txt.slice(0, 160));
  await page.screenshot({ path: SHOTS + '/08-loan-calculator.png' });
} catch (e) {
  record('E2E run completed without crash', false, String(e).slice(0, 300));
} finally {
  // ---- cleanup + restore ----
  try { await query("UPDATE settings SET value='1' WHERE key='otp_enabled'"); } catch {}
  try {
    if (agentId) {
      const props = await query('SELECT id FROM properties WHERE owner_user_id = $1', [agentId]);
      for (const p of props.rows) {
        try { await query('DELETE FROM property_reports WHERE property_id = $1', [p.id]); } catch {}
        try { await query('DELETE FROM ads WHERE property_id = $1', [p.id]); } catch {}
        try { await query('DELETE FROM property_media WHERE property_id = $1', [p.id]); } catch {}
        await query('DELETE FROM properties WHERE id = $1', [p.id]);
      }
    }
    await query('DELETE FROM users WHERE email = $1', [EMAIL]);
    console.log('cleanup: removed agent + its listings');
  } catch (e) { console.log('cleanup partial:', e.message); }
  await browser.close();
}

const filteredErrors = consoleErrors.filter((e) => !/favicon|download the React DevTools|ResizeObserver/.test(e));
console.log('\n==== SUMMARY ====');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
console.log('console errors:', filteredErrors.length ? JSON.stringify(filteredErrors.slice(0, 8)) : 'none');
console.log('http >=400 (non-upload):', httpErrors.length ? JSON.stringify(httpErrors.slice(0, 8)) : 'none');
process.exit(results.some((r) => !r.ok) ? 1 : 0);
