// Dark-mode full contrast audit (admin + website).
// Visits every route, forces dark mode, measures WCAG contrast of every
// visible text node against its resolved background, and reports offenders.
import puppeteer from 'puppeteer';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3100';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROUTES = [
  // public
  { path: '/', name: 'Home', public: true },
  { path: '/properties', name: 'Listing', public: true },
  { path: '/contact', name: 'Contact', public: true },
  // admin
  { path: '/app', name: 'Admin Dashboard' },
  { path: '/app/properties', name: 'Properties' },
  { path: '/app/properties/new', name: 'PropertyForm' },
  { path: '/app/map', name: 'Map' },
  { path: '/app/transactions', name: 'Transactions' },
  { path: '/app/agents', name: 'Agents' },
  { path: '/app/clients', name: 'Clients' },
  { path: '/app/reports', name: 'Reports' },
  { path: '/app/ads', name: 'MarketWatch' },
  { path: '/app/settings', name: 'Settings' },
  { path: '/app/admin', name: 'AdminPanel' },
  { path: '/app/inquiries', name: 'Inquiries' },
  { path: '/app/backup', name: 'Backup' },
  { path: '/app/history', name: 'History' },
  { path: '/app/help', name: 'Help' },
];

// Hover/open-only overlays (tooltips, popups) — the DOM walk below never sees them
// because they only render on hover/open. Each probe injects the overlay's real markup
// (including any hardcoded inline colors, e.g. Recharts' inline #000) and measures the
// resolved text contrast in dark mode, so regressions like black-on-dark are caught.
const OVERLAY_PROBES = [
  {
    name: 'Recharts default tooltip',
    html: '<div class="recharts-default-tooltip" style="padding:10px;white-space:nowrap">' +
      '<p class="recharts-tooltip-label" style="margin:0">Label</p>' +
      '<span class="recharts-tooltip-item-name" style="color:#000">name</span>' +
      '<span class="recharts-tooltip-item-value" style="color:#000">0</span></div>',
    measures: [
      { sel: '.recharts-tooltip-item-value', kw: 'item text' },
      { sel: '.recharts-tooltip-label', kw: 'label' },
    ],
  },
  {
    name: 'Heatmap hover tooltip',
    html: '<div class="hm-tooltip">' +
      '<div class="hm-tip-title">မြို့နယ် အသေးစိတ်</div>' +
      '<div class="hm-tip-sum"><b>5 ကြိမ်</b> · ရောင်း 3 · ငှား 2<div class="hm-tip-amt">100 သိန်း</div></div>' +
      '<div class="hm-tip-months"><div class="hm-tip-month"><span class="hm-tip-m">ဇန်နဝါရီ</span>' +
      '<span class="hm-tip-mv">2 ကြိမ်</span><span class="hm-tip-mk">(1 ရောင်း · 1 ငှား)</span></div></div></div>',
    measures: [
      { sel: '.hm-tip-title', kw: 'title' },
      { sel: '.hm-tip-mv', kw: 'month value' },
      { sel: '.hm-tip-mk', kw: 'month note' },
    ],
  },
  {
    name: 'Map marker popup',
    html: '<div class="leaflet-popup"><div class="leaflet-popup-content-wrapper"><div class="leaflet-popup-content" style="margin:12px 16px">' +
      '<div class="map-marker-popup">' +
      '<div class="mm-photo"><div class="mm-ph-ph">🏠</div><span class="mm-badge" style="background:#166534">ရောင်းရန်</span></div>' +
      '<div class="mm-body"><div class="mm-title">အောင်မြေသာဇံ</div><div class="mm-sub">မန္တလေး</div><div class="mm-price">2,500 သိန်း</div></div>' +
      '<a href="#" class="mm-link">အသေးစိတ်ကြည့်ရန် →</a></div></div></div></div>',
    measures: [
      { sel: '.mm-title', kw: 'title' },
      { sel: '.mm-price', kw: 'price' },
      { sel: '.mm-link', kw: 'link' },
    ],
  },
  {
    name: 'Rank chart tooltip (custom)',
    html: '<div class="rank-tip-probe" style="background:var(--surface);border:1px solid var(--border);padding:10px 12px;min-width:170px">' +
      '<div class="rt-title" style="font-size:11.5px;color:var(--text-2);margin-bottom:6px;font-weight:600">2026-04</div>' +
      '<div class="rt-row" style="display:flex;gap:7px;padding:3px 6px;font-weight:800">' +
      '<span style="width:9px;height:9px;border-radius:50%;background:var(--brand-readable);flex-shrink:0"></span>' +
      '<span class="rt-name">ရန်ကုန်</span></div></div>',
    measures: [
      { sel: '.rt-title', kw: 'period' },
      { sel: '.rt-name', kw: 'row' },
    ],
  },
];

const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, args: ['--no-sandbox'] });

function parse(c) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || '');
  return m ? [+m[1], +m[2], +m[3]] : null;
}
function lum([r, g, b]) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a, b) { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); }

const results = {};
let page;
try {
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  // login
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await page.type('input[autocomplete="username"]', 'admin');
  await page.type('input[autocomplete="current-password"]', 'Admin@123');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.keyboard.press('Enter')]);
  await sleep(2500);

  for (const route of ROUTES) {
    try {
      await page.goto(BASE + route.path, { waitUntil: 'networkidle2', timeout: 40000 });
      await page.evaluate(() => document.documentElement.classList.add('dark-mode'));
      await sleep(3500);
      const found = await page.evaluate(() => {

        const SKIP_TAGS = new Set([
          'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'IFRAME', 'PATH',
          'LINE', 'CIRCLE', 'RECT', 'POLYGON', 'POLYLINE', 'ELLIPSE', 'MASK', 'DEFS', 'LINEARGRADIENT', 'STOP', 'TITLE',
        ]);
        // Leaflet map tiles are light — map controls/text on tiles look wrong in dark mode
        // but that's by design (tiles are always light). Skip leaflet-pane and attribution.
        const SKIP_CLASSES = ['leaflet-container', 'leaflet-control-zoom', 'leaflet-control-attribution', 'leaflet-control-zoom-in', 'leaflet-control-container', 'leaflet-top', 'leaflet-bottom'];
        function skip(el) {
          if (SKIP_TAGS.has(el.tagName)) return true;
          const cls = el.getAttribute('class') || '';
          return SKIP_CLASSES.some((c) => cls.includes(c));
        }
        const parse = (c) => { const m = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? [+m[1], +m[2], +m[3]] : null; };
        const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
        const contrast = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

        function alphaOf(c) {
          const m = /rgba?\(([^)]*)\)/.exec(c || '');
          if (!m) return 1;
          const parts = m[1].split(',');
          return parts.length === 4 ? parseFloat(parts[3]) : 1;
        }
        function resolveBg(el) {
          let n = el;
          while (n && n !== document.body) {
            const cs = getComputedStyle(n);
            if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; // gradient/image — can't compute
            const a = alphaOf(cs.backgroundColor);
            if (a >= 0.5) {
              const c = parse(cs.backgroundColor);
              if (c) return c;
            }
            n = n.parentElement;
          }
          const b = parse(getComputedStyle(document.body).backgroundColor);
          return b && alphaOf(getComputedStyle(document.body).backgroundColor) >= 0.5 ? b : null;
        }

        const out = [];
        const seen = new Set();
        const walk = (el) => {
          if (!(el instanceof Element)) return;
          if (skip(el)) {
            for (const c of el.children) if (c instanceof Element && c.tagName !== 'g') walk(c);
            return;
          }
          const tx = (el.textContent || '').trim();
          const hasText = tx.length > 0 && /[\u1000-\u109F\u0020-\u007E]/u.test(tx);
          if (hasText) {
            const cs = getComputedStyle(el);
            if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return;
            const color = parse(cs.color);
            const bg = resolveBg(el);
            if (color && bg) {
              const ratio = contrast(color, bg);
              if (ratio < 4.5) {
                const kw = tx.replace(/\s+/g, ' ').slice(0, 26);
                const key = `${cs.color}|${kw}|${cs.fontSize}|${cs.fontWeight}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  out.push({ tag: el.tagName, cls: (el.getAttribute('class') || '').slice(0, 34), kw, color: cs.color, bg: `rgb(${bg[0]},${bg[1]},${bg[2]})`, ratio: +ratio.toFixed(2), fs: cs.fontSize, fw: cs.fontWeight });
                }
              }
            }
          }
          for (const c of el.children) walk(c);
        };
        walk(document.body);
        return out;
      });
      // Hover/open-only overlays — the DOM walk can't see them; inject each probe and measure.
      for (const probe of OVERLAY_PROBES) {
        const probeRes = await page.evaluate(({ html, measures }) => {
          const parse = (c) => { const m = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? [+m[1], +m[2], +m[3]] : null; };
          const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
          const contrast = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
          const alphaOf = (c) => { const m = /rgba?\(([^)]*)\)/.exec(c || ''); if (!m) return 1; const p = m[1].split(','); return p.length === 4 ? parseFloat(p[3]) : 1; };
          const resolveBg = (el) => {
            let n = el, stack = [];
            while (n && n !== document.documentElement) {
              const cs = getComputedStyle(n);
              const p = parse(cs.backgroundColor);
              if (p) stack.push({ p, a: alphaOf(cs.backgroundColor) });
              n = n.parentElement;
            }
            let bg = [15, 23, 42];
            for (let i = stack.length - 1; i >= 0; i--) bg = [stack[i].p[0] * stack[i].a + bg[0] * (1 - stack[i].a), stack[i].p[1] * stack[i].a + bg[1] * (1 - stack[i].a), stack[i].p[2] * stack[i].a + bg[2] * (1 - stack[i].a)];
            return bg;
          };
          const wrap = document.createElement('div');
          wrap.id = 'audit-overlay-probe';
          wrap.style.cssText = 'position:absolute;left:-9000px;top:0;';
          wrap.innerHTML = html;
          document.body.appendChild(wrap);
          const out = [];
          for (const m of measures) {
            const el = wrap.querySelector(m.sel);
            if (!el) { out.push({ sel: m.sel, missing: true }); continue; }
            const cs = getComputedStyle(el);
            const fg = parse(cs.color);
            const bg = resolveBg(el);
            const a = alphaOf(cs.color);
            const eff = a < 1 && fg ? [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)] : fg;
            out.push({ sel: m.sel, kw: m.kw, ratio: fg && bg ? +contrast(eff, bg).toFixed(2) : null, fg: fg ? fg.join(',') : null, bg: bg ? bg.map(Math.round).join(',') : null });
          }
          wrap.remove();
          return out;
        }, probe);
        for (const r of probeRes || []) {
          if (r.ratio != null && r.ratio < 4.5) {
            if (!results[route.name]) results[route.name] = [];
            results[route.name].push({ ratio: r.ratio, color: r.fg, bg: r.bg, kw: `${probe.name} — ${r.kw}`, cls: probe.name });
          }
        }
      }
      // dedupe across the page by color so we don't drown in repeats
      const byColor = {};
      found.forEach((f) => {
        const k = `${f.color}|${f.ratio < 3 ? 'LOW' : 'mid'}|${f.cls}`;
        if (!byColor[k]) byColor[k] = { ...f, count: 1 }; else byColor[k].count++;
      });
      results[route.name] = (results[route.name] || []).concat(Object.values(byColor).sort((a, b) => a.ratio - b.ratio));
    } catch (e) {
      results[route.name] = [{ ratio: 0, kw: 'ERROR: ' + String(e).slice(0, 60) }];
    }
  }
} finally {
  if (browser) await browser.close();
}

// Print summary
console.log('\n========== DARK MODE CONTRAST AUDIT (< 4.5) ==========\n');
for (const [name, list] of Object.entries(results)) {
  const low = list.filter((x) => x.ratio > 0 && x.ratio < 3);
  const mid = list.filter((x) => x.ratio >= 3 && x.ratio < 4.5);
  console.log(`\n### ${name}  (${list.length} offenders, ${low.length} LOW<3)`);
  [...low, ...mid].slice(0, 12).forEach((f) => {
    console.log(`  [${f.ratio}] ${f.color} on ${f.bg} · ${f.cls} · "${f.kw}"${f.count > 1 ? ` ×${f.count}` : ''}`);
  });
  if (!list.length) console.log('  (clean)');
}