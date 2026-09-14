// Dark-mode audit for Preview/Details routes (uses the main audit's robust walk).
import puppeteer from 'puppeteer';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROUTES = [
  { path: '/', name: 'Home (website)' },
  { path: '/properties', name: 'Listing (website)' },
  { path: '/properties/29', name: 'Property Detail (website)' },
  { path: '/app/properties', name: 'Properties list (admin)' },
  { path: '/app/properties/29', name: 'Property Detail (admin)' },
];

const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, args: ['--no-sandbox'] });
let page;
try {
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await page.type('input[autocomplete="username"]', 'admin');
  await page.type('input[autocomplete="current-password"]', 'Admin@123');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.keyboard.press('Enter')]);
  await sleep(2500);

  const WALK = `() => {
    const SKIP_TAGS = new Set(['SCRIPT','STYLE','NOSCRIPT','TEMPLATE','SVG','TEXTAREA','INPUT','SELECT','OPTION','IFRAME','PATH','LINE','CIRCLE','RECT','POLYGON','POLYLINE','ELLIPSE','MASK','DEFS','LINEARGRADIENT','STOP','TITLE']);
    const SKIP_CLASSES = ['leaflet-container','leaflet-control-zoom','leaflet-control-attribution','leaflet-control-zoom-in','leaflet-control-container','leaflet-top','leaflet-bottom'];
    const skip = (el) => { if (SKIP_TAGS.has(el.tagName)) return true; const cls = el.getAttribute('class') || ''; return SKIP_CLASSES.some((c) => cls.includes(c)); };
    const parse = (c) => { const m = /rgba?\\(\\s*(\\d+),\\s*(\\d+),\\s*(\\d+)/.exec(c || ''); return m ? [+m[1], +m[2], +m[3]] : null; };
    const lum = ([r,g,b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b); };
    const contrast = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05); };
    const alphaOf = (c) => { const m = /rgba?\\(([^)]*)\\)/.exec(c || ''); if (!m) return 1; const p = m[1].split(','); return p.length === 4 ? parseFloat(p[3]) : 1; };
    const resolveBg = (el) => {
      let n = el;
      while (n && n !== document.body) {
        const cs = getComputedStyle(n);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
        if (alphaOf(cs.backgroundColor) >= 0.5) { const c = parse(cs.backgroundColor); if (c) return c; }
        n = n.parentElement;
      }
      const b = parse(getComputedStyle(document.body).backgroundColor);
      return b && alphaOf(getComputedStyle(document.body).backgroundColor) >= 0.5 ? b : null;
    };
    const out = []; const seen = new Set();
    const walk = (el) => {
      if (!(el instanceof Element)) return;
      if (skip(el)) { for (const c of el.children) if (c instanceof Element && c.tagName !== 'g') walk(c); return; }
      const tx = (el.textContent || '').trim();
      if (tx.length > 0 && /[\\u1000-\\u109F\\u0020-\\u007E]/u.test(tx)) {
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return;
        const color = parse(cs.color);
        const bg = resolveBg(el);
        if (color && bg) {
          const ratio = contrast(color, bg);
          if (ratio < 4.5) {
            const kw = tx.replace(/\\s+/g, ' ').slice(0, 30);
            const key = cs.color + '|' + kw + '|' + cs.fontSize + '|' + cs.fontWeight;
            if (!seen.has(key)) { seen.add(key); out.push({ cls: (el.getAttribute('class') || '').slice(0, 40), kw, color: cs.color, ratio: +ratio.toFixed(2) }); }
          }
        }
      }
      for (const c of el.children) walk(c);
    };
    walk(document.body);
    return out;
  }`;

  for (const route of ROUTES) {
    try {
      await page.goto(BASE + route.path, { waitUntil: 'networkidle2', timeout: 40000 });
      await page.evaluate(() => document.documentElement.classList.add('dark-mode'));
      await sleep(3000);
      const found = await page.evaluate((src) => new Function('return (' + src + ')')()(), WALK);
      const byColor = {};
      found.forEach((f) => { const k = f.color + '|' + (f.ratio < 3 ? 'LOW' : 'mid') + '|' + f.cls; if (!byColor[k]) byColor[k] = { ...f, count: 1 }; else byColor[k].count++; });
      const list = Object.values(byColor).sort((a, b) => a.ratio - b.ratio);
      console.log(`\n=== ${route.name} (${route.path}) — ${list.length} offenders ===`);
      for (const o of list.slice(0, 10)) console.log(`  ${o.ratio}  [${o.cls || '?'}] "${o.kw}" (${o.count}x)`);
    } catch (e) {
      console.log(`\n=== ${route.name} — ERROR: ${String(e).slice(0, 80)}`);
    }
  }
} finally {
  await browser.close();
}
