// Dark-mode chart text contrast regression test.
// Visits every page that renders charts, forces dark mode, and asserts no
// chart-text element (axis ticks, legend, heatmap cells, tooltips, chart
// notes, card titles) has WCAG contrast < 4.5.
// Fails on invisible-text regressions like the heatmap #334155 or brand-800 text.
import puppeteer from 'puppeteer';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3100';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = [
  { path: '/app', name: 'Dashboard' },
  { path: '/app/reports', name: 'Reports overview' },
  { path: '/app/reports?tab=ads', name: 'Reports ads tab' },
  // public site
  { path: '/', name: 'Home (public)' },
];

async function getContrastInfo(page) {
  return page.evaluate(() => {
    const parse = (c) => {
      const m = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(c || '');
      return m ? [+m[1], +m[2], +m[3]] : null;
    };
    const alphaOf = (c) => {
      const m = /rgba?\\(([^)]*)\\)/.exec(c || '');
      if (!m) return 1;
      const parts = m[1].split(',');
      return parts.length === 4 ? parseFloat(parts[3]) : 1;
    };
    const lum = ([r, g, b]) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const contrast = (a, b) => {
      const la = lum(a), lb = lum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const resolveBg = (el) => {
      let n = el;
      while (n && n !== document.body) {
        const cs = getComputedStyle(n);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') break;
        const a = alphaOf(cs.backgroundColor);
        if (a >= 0.5) {
          const c = parse(cs.backgroundColor);
          if (c) return c;
        }
        n = n.parentElement;
      }
      const b = parse(getComputedStyle(document.body).backgroundColor);
      return b && alphaOf(getComputedStyle(document.body).backgroundColor) >= 0.5 ? b : null;
    };
    // Collect chart-related text elements
    const selectors = [
      '.recharts-cartesian-axis-tick text',
      '.recharts-legend-item-text',
      '.recharts-text',
      '.recharts-default-tooltip',
      '.recharts-tooltip-label',
      '.heatmap .hm-cell',
      '.heatmap .hm-head',
      '.heatmap .hm-label',
      '.heatmap .hm-total',
      '.heatmap .hm-avg',
      '.chart-card .card-title',
      '.chart-note',
      '.stat-card .value',
      '.stat-card .label',
      '.stat-card .sub',
    ];
    const out = [];
    const seen = new Set();
    selectors.forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => {
        // skip elements with no visible text
        const txt = (el.textContent || '').trim();
        if (!txt) return;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return;
        const color = parse(cs.color);
        if (!color) return;
        // skip SVG text with fill=none (decorative only)
        if (el.tagName === 'text' && cs.fill === 'none') return;
        const bg = resolveBg(el);
        if (!bg) return;
        const ratio = contrast(color, bg);
        const key = `${sel}|${cs.color}|${txt.slice(0, 20)}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({
            selector: sel, tag: el.tagName, cls: (el.getAttribute('class') || '').slice(0, 30),
            txt: txt.slice(0, 24), color: cs.color, bg: `rgb(${bg[0]},${bg[1]},${bg[2]})`,
            ratio: +ratio.toFixed(2), fontSize: cs.fontSize, fontWeight: cs.fontWeight,
          });
        }
      });
    });
    return out;
  });
}

const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });

let allFailed = false;

try {
  // login
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await page.type('input[autocomplete="username"]', 'admin');
  await page.type('input[autocomplete="current-password"]', 'Admin@123');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {}),
    page.keyboard.press('Enter'),
  ]);
  await sleep(2500);

  for (const p of PAGES) {
    try {
      await page.goto(BASE + p.path, { waitUntil: 'networkidle2', timeout: 40000 });
    } catch { /* navigation timeout is ok — page may already be in SPA */ }
    // ensure dark mode
    await page.evaluate(() => document.documentElement.classList.add('dark-mode'));
    await sleep(4000);
    const items = await getContrastInfo(page);

    let pagePass = true;
    // Check WCAG AA (4.5:1 for normal text, 3:1 for large/bold 18px+)
    for (const item of items) {
      const isLarge = parseFloat(item.fontSize) >= 18 || parseInt(item.fontWeight) >= 700;
      const threshold = isLarge ? 3.0 : 4.5;
      if (item.ratio < threshold) {
        pagePass = false;
        console.log(`FAIL [${p.name}] ratio=${item.ratio} ${item.color} on ${item.bg} · ${item.selector} · "${item.txt}" (fs=${item.fontSize} fw=${item.fontWeight})`);
      }
    }
    if (pagePass) {
      console.log(`PASS  ${p.name} — ${items.length} chart-text nodes, all ≥ threshold`);
    } else {
      allFailed = true;
    }
  }
} finally {
  await browser.close();
}

console.log(`\n${allFailed ? '❌ SOME PAGES FAILED' : '✅ ALL PAGES PASS'}`);
process.exit(allFailed ? 1 : 0);