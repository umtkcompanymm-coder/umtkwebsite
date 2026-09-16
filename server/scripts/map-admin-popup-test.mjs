// Admin MapPage popup-stability regression E2E — real CDP mouse input.
// Regression target: map drag/zoom synced the view to the URL → re-render →
// fresh `colors` object → marker effect re-ran → clearLayers() destroyed the
// open popup. `colors` is now memoized so markers survive every map move.
//
// Technique notes (headless gotchas):
//  - a plain fast mouse drag does NOT engage Leaflet — needs a small nudge
//    then slow ~30ms steps while the button is held;
//  - the open popup covers the map center — the drag must START from a corner
//    clear of the popup, or the mousedown lands on the popup and nothing moves.
import puppeteer from 'puppeteer';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3100';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 850 });

const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
};

const popupCount = () => page.evaluate(() => document.querySelectorAll('.leaflet-popup-content').length);
const markerAdds = () => page.evaluate(() => window.__adds || 0);

// Slow, real drag that actually moves a Leaflet map.
async function dragMap(sx, sy, dx, dy) {
  await page.mouse.move(sx, sy); await sleep(200);
  await page.mouse.down(); await sleep(150);
  await page.mouse.move(sx + Math.sign(dx) * 12, sy + Math.sign(dy) * 6, { steps: 2 }); await sleep(120); // nudge — engage drag
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(sx + Math.sign(dx) * 12 + i * (dx / 20), sy + Math.sign(dy) * 6 + i * (dy / 20), { steps: 1 });
    await sleep(30);
  }
  await sleep(150); await page.mouse.up();
}

try {
  await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await page.type('input[autocomplete="username"]', 'admin');
  await page.type('input[autocomplete="current-password"]', 'Admin@123');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.keyboard.press('Enter')]);
  await sleep(2500);

  await page.goto(BASE + '/app/map', { waitUntil: 'networkidle2', timeout: 40000 });
  await sleep(5000);

  const markerCount = await page.evaluate(() => document.querySelectorAll('.leaflet-marker-icon').length);
  check('Map has markers', markerCount > 0, markerCount + ' markers');

  await page.evaluate(() => {
    window.__adds = 0;
    const p = document.querySelector('.leaflet-marker-pane');
    new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.classList && n.classList.contains('leaflet-marker-icon')) window.__adds++;
    }))).observe(p, { childList: true });
  });

  const mapBox = await page.evaluate(() => {
    const r = document.querySelector('.leaflet-container').getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });

  // 1) click first marker → popup opens
  const m = await page.$('.leaflet-marker-icon');
  const b = await m.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await sleep(150);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await sleep(1000);
  const opened = await popupCount();
  check('Click marker → popup opens', opened > 0);

  if (opened > 0) {
    // 2) drag from a corner clear of the popup
    await dragMap(mapBox.x + mapBox.w - 70, mapBox.y + mapBox.h - 70, -190, -110);
    await sleep(1800);
    const afterDrag = await popupCount();
    const addsAfterDrag = await markerAdds();
    check('Drag map → popup STAYS', afterDrag > 0, `marker rebuilds=${addsAfterDrag}`);
    check('Drag map → markers NOT rebuilt', addsAfterDrag === 0, `adds=${addsAfterDrag}`);

    // 3) wheel-zoom over a corner (clear of the popup)
    const wx = mapBox.x + mapBox.w - 90;
    const wy = mapBox.y + 60;
    await page.mouse.move(wx, wy); await sleep(150);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel({ deltaY: -240 }); await sleep(180); }
    await sleep(1600);
    const afterWheel = await popupCount();
    check('Wheel-zoom over map → popup STAYS', afterWheel > 0, `marker rebuilds=${await markerAdds()}`);
  }

  console.log('\n=== Admin Map popup E2E:', results.every((r) => r.ok) ? 'ALL PASS' : results.filter((r) => !r.ok).map((r) => r.name).join('; '), '===');
  await page.screenshot({ path: '../../.freebuff/admin-map-popup.png' });
} finally {
  await browser.close();
}
