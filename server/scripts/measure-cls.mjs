// ============================================================
//  📐 CLS တိုင်းတာစမ်းသပ် — element source ပါ (CI artifact နှင့် နှိုင်းယှဉ်ရန်)
//
//  ဘာကြောင့် — Lighthouse သည် ဤ dev စက်တွင် `NO_NAVSTART` ဖြင့် ကျသဖြင့် (Chrome 156 + Lighthouse 13)
//  CI ၏ `layout-shift-elements` audit ကို local တွင် မထုတ်နိုင်ပါ။ ဤ script သည် Chrome ၏
//  PerformanceObserver('layout-shift') ကို တိုက်ရိုက် သုံး၍ CI mobile preset နှင့် တူညီသော
//  ခြေရာခံ (1.6Mbps · 150ms RTT · CPU 4x) အောက်တွင် CLS + ရွေ့သွားသည့် element များကို ပြသည်။
//
//  အသုံးပြု —
//    npm run cls:measure                       # /contact ကို desktop + mobile
//    CLS_PAGES=/contact,/listings npm run cls:measure
//    CLS_URL=http://localhost:3010 …           # server အသစ် (port အခြား) ကို စမ်းရန်
//
//  ⚠️ server ကို `npm start` (production build) ဖြင့် run ထားရမည် — vite dev မဟုတ်။
//  ရလဒ် — server/cls-report.json (+ console)
// ============================================================
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL_BASE = process.env.CLS_URL || 'http://localhost:3001';
const PAGES = (process.env.CLS_PAGES || '/contact').split(',');

const init = () => {
  window.__shifts = [];
  const t0 = performance.now();
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (e.hadRecentInput) continue;
      const src = (e.sources || []).map((s) => ({
        el: s.node
          ? `${s.node.nodeName.toLowerCase()}${s.node.className ? '.' + String(s.node.className).trim().split(/\s+/).join('.') : ''}`
          : '(removed)',
        // + = အောက်သို့ တွန်းချခံရ (px)
        dy: s.previousRect && s.currentRect ? Math.round(s.currentRect.y - s.previousRect.y) : null,
      }));
      window.__shifts.push({ v: +e.value.toFixed(4), t: Math.round(e.startTime - t0), src });
    }
  }).observe({ type: 'layout-shift', buffered: true });
};

const run = async (browser, path, preset) => {
  const mobile = preset === 'mobile';
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 412, height: 823 } : { width: 1350, height: 940 },
    deviceScaleFactor: mobile ? 1.75 : 1,
  });
  const page = await ctx.newPage();
  await page.addInitScript(init);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: mobile ? 150 : 40,
    downloadThroughput: (mobile ? 1.6 : 10) * 1024 * 1024 / 8,
    uploadThroughput: (mobile ? 750 : 2560) * 1024 / 8,
  });
  if (mobile) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.goto(URL_BASE + path, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(8000);
  const data = await page.evaluate(() => ({
    finalUrl: location.pathname + location.hash,
    shifts: window.__shifts,
    cls: window.__shifts.reduce((a, b) => a + b.v, 0),
    docHeight: document.documentElement.scrollHeight,
  }));
  await ctx.close();
  return { path, preset, ...data };
};

const browser = await chromium.launch({ channel: process.env.CLS_CHANNEL || 'chrome', headless: true });
const results = [];
for (const p of PAGES) for (const preset of ['desktop', 'mobile']) results.push(await run(browser, p, preset));
await browser.close();
fs.writeFileSync('cls-report.json', JSON.stringify(results, null, 2));
for (const r of results) {
  console.log(`\n=== ${r.preset} ${r.path} → ${r.finalUrl} — CLS ${r.cls.toFixed(4)} · docH ${r.docHeight}`);
  for (const s of r.shifts) {
    console.log(`  ${s.v.toFixed(4)} @${s.t}ms`);
    for (const x of s.src) console.log(`      ${x.el}  dy=${x.dy}`);
  }
}
