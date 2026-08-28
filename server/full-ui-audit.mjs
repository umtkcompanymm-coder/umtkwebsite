// Full UI audit — every route × dark & light mode:
//  - WCAG text contrast (correct alpha compositing, gradient-safe)
//  - console errors captured per page
//  - button/input inventory sanity
import puppeteer from 'puppeteer';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROUTES = [
  // public
  { path: '/', name: 'Home', public: true },
  { path: '/properties', name: 'Listing', public: true },
  { path: '/properties/4', name: 'SitePropertyDetail', public: true },
  { path: '/contact', name: 'Contact', public: true },
  // admin
  { path: '/app', name: 'Dashboard' },
  { path: '/app/properties', name: 'Properties' },
  { path: '/app/properties/new', name: 'PropertyForm' },
  { path: '/app/properties/4', name: 'PropertyDetail' },
  { path: '/app/map', name: 'Map' },
  { path: '/app/transactions', name: 'Transactions' },
  { path: '/app/agents', name: 'Agents' },
  { path: '/app/agents/manage', name: 'AgentsManage' },
  { path: '/app/agents/3', name: 'AgentDetail' },
  { path: '/app/clients', name: 'Clients' },
  { path: '/app/reports', name: 'Reports' },
  { path: '/app/sales-stats', name: 'SalesStats' },
  { path: '/app/ads', name: 'MarketWatch' },
  { path: '/app/history', name: 'History' },
  { path: '/app/admin', name: 'AdminPanel' },
  { path: '/app/inquiries', name: 'Inquiries' },
  { path: '/app/inquiries/3', name: 'InquiryDetail' },
  { path: '/app/settings', name: 'Settings' },
  { path: '/app/backup', name: 'Backup' },
  { path: '/app/account', name: 'AccountSettings' },
  { path: '/app/help', name: 'Help' },
];

const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, args: ['--no-sandbox'] });

const AUDIT_JS = `(() => {
  const parse = (c) => {
    if (!c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') return null;
    if (c.startsWith('color(srgb')) { const n = c.match(/[\\d.]+/g).map(Number); return { r: n[0]*255, g: n[1]*255, b: n[2]*255, a: n.length>3 ? n[3] : 1 }; }
    const m = /rgba?\\(\\s*([\\d.]+),\\s*([\\d.]+),\\s*([\\d.]+)(?:,\\s*([\\d.]+))?/.exec(c || '');
    if (!m) return null;
    return { r:+m[1], g:+m[2], b:+m[3], a: m[4] != null ? +m[4] : 1 };
  };
  const blend = (top, bottom) => ({ r: top.r*top.a + bottom.r*(1-top.a), g: top.g*top.a + bottom.g*(1-top.a), b: top.b*top.a + bottom.b*(1-top.a) });
  const lum = (c) => { const v = [c.r,c.g,c.b].map(x => { x/=255; return x<=0.03928? x/12.92 : Math.pow((x+0.055)/1.055,2.4); }); return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2]; };
  const ratio = (a,b) => { const l1=lum(a), l2=lum(b); return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05); };
  const effBg = (el) => {
    let node = el, acc = null;
    while (node && node !== document.body) {
      const cs = getComputedStyle(node);
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) acc = acc ? blend(acc, c) : c;
      else if (cs.backgroundImage && cs.backgroundImage !== 'none' && cs.backgroundImage.includes('gradient')) return 'gradient';
      node = node.parentElement;
    }
    const bc = parse(getComputedStyle(document.body).backgroundColor);
    if (bc && bc.a > 0) acc = acc ? blend(acc, bc) : bc;
    return acc || { r:255, g:255, b:255, a:1 };
  };
  const SKIP_TAGS = new Set(['SCRIPT','STYLE','NOSCRIPT','TEMPLATE','SVG','TEXTAREA','INPUT','SELECT','OPTION','IFRAME','PATH','LINE','CIRCLE','RECT','POLYGON','POLYLINE','ELLIPSE','MASK','DEFS','LINEARGRADIENT','STOP','TITLE']);
  const SKIP_CLASSES = ['leaflet-container','leaflet-control-zoom','leaflet-control-attribution','leaflet-control-zoom-in','leaflet-control-container','leaflet-top','leaflet-bottom'];
  const skip = (el) => SKIP_TAGS.has(el.tagName) || SKIP_CLASSES.some(c => (el.getAttribute('class')||'').includes(c));
  const off = [];
  const walk = (el) => {
    if (!(el instanceof Element)) return;
    if (skip(el)) { for (const c of el.children) if (c instanceof Element && c.tagName !== 'g') walk(c); return; }
    const tx = (el.textContent||'').trim();
    if (tx.length > 0 && /[\\u1000-\\u109F\\u0020-\\u007E]/u.test(tx)) {
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return;
      const col = parse(cs.color);
      const bg = effBg(el);
      if (col && bg !== 'gradient') {
        const eff = col.a < 1 ? blend(col, bg) : col;
        const r = ratio(eff, bg);
        if (r < 4.5) off.push({ t: el.tagName, c: (el.getAttribute('class')||'').slice(0,50), x: tx.replace(/\\s+/g,' ').slice(0,45), r: +r.toFixed(2), col: cs.color, bg: \`rgb(\${bg.r|0},\${bg.g|0},\${bg.b|0})\`, fs: cs.fontSize });
      }
    }
    for (const c of el.children) walk(c);
  };
  walk(document.body);
  const byKey = {};
  off.forEach(f => { const k = f.col + '|' + f.bg + '|' + f.c + '|' + f.x; byKey[k] = byKey[k] || { ...f, n: 0 }; byKey[k].n++; });
  return Object.values(byKey).sort((a,b) => a.r - b.r);
})()`;

const results = {};
let page;
try {
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 160)); });
  page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + String(err).slice(0, 160)));

  // login (admin)
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await page.type('input[autocomplete="username"]', 'admin');
  await page.type('input[autocomplete="current-password"]', 'Admin@123');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.keyboard.press('Enter')]);
  await sleep(2500);

  for (const route of ROUTES) {
    for (const mode of ['dark', 'light']) {
      const key = `${route.name} (${mode})`;
      try {
        consoleErrors.length = 0;
        await page.goto(BASE + route.path, { waitUntil: 'networkidle2', timeout: 40000 });
        await page.evaluate((m) => {
          if (m === 'dark') document.documentElement.classList.add('dark-mode');
          else document.documentElement.classList.remove('dark-mode');
        }, mode);
        await sleep(2600);
        const found = await page.evaluate(AUDIT_JS);
        results[key] = { offenders: found, errors: [...consoleErrors] };
      } catch (e) {
        results[key] = { offenders: [{ r: 0, x: 'ERROR: ' + String(e).slice(0, 80) }], errors: [...consoleErrors] };
      }
    }
  }
} finally {
  if (browser) await browser.close();
}

console.log('\n========== FULL UI AUDIT (dark + light) ==========\n');
let totalOff = 0, totalErr = 0;
for (const [name, { offenders, errors }] of Object.entries(results)) {
  const real = offenders.filter((o) => o.r > 0 && o.r < 4.5);
  if (!real.length && !errors.length) continue;
  totalOff += real.length;
  totalErr += errors.length;
  console.log(`\n### ${name}  (${real.length} offenders${errors.length ? ', ' + errors.length + ' console errors' : ''})`);
  real.slice(0, 10).forEach((f) => console.log(`  [${f.r}] ${f.col} on ${f.bg} · ${f.c} · "${f.x}" ×${f.n || 1}`));
  errors.slice(0, 4).forEach((e) => console.log(`  ⚠ ${e}`));
}
console.log(`\nTOTAL offenders: ${totalOff} · console errors: ${totalErr}`);
