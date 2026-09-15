// ============================================================
// HTML → PDF engine — headless Chromium (Puppeteer)
// ------------------------------------------------------------
// PDFKit သည် Myanmar (Burmese) complex-script shaping (HarfBuzz)
// မလုပ်နိုင်ပါ — သရ/ဗျည်း အစီအစဉ် မှားယွင်းပြီး စာမမှန်ထွက်သည်။
// Chromium သည် HarfBuzz ဖြင့် မြန်မာစာကို မှန်ကန်စွာ ပုံဖော်နိုင်သောကြောင့်
// HTML → print-to-PDF နည်းလမ်းဖြင့် အားလုံးကို ပြောင်းလဲထားသည်။
// Pyidaungsu ဖောင့်ကို base64 data-URI ဖြင့် ထည့်သွင်းထားသည် —
// ephemeral filesystem တွင်ပင် ဖောင့်အမြဲ ရနိုင်သည်။
// ============================================================
import puppeteer from 'puppeteer';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { logoForPdf } from './images.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONT_PATH = path.join(__dirname, '../../assets/fonts/Pyidaungsu-2.5.3_Regular.ttf');
const FONT_B64 = fs.readFileSync(FONT_PATH).toString('base64');

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function logoBoxHtml(logo, logoBg, logoShape, logoSize, logoPadding) {
  if (!logo) return '';
  const box = Math.max(20, parseFloat(logoSize) || 40);
  const pad = Math.max(0, parseFloat(logoPadding) || 0);
  let radius = '8px';
  if (logoShape === 'circle') radius = '50%';
  else if (logoShape === 'square') radius = '0';
  const bg = logoBg && /^#[0-9a-fA-F]{3,8}$/.test(logoBg) ? logoBg : 'transparent';
  const inner = Math.max(4, box - pad * 2);
  return `<div style="width:${box}pt;height:${box}pt;border-radius:${radius};overflow:hidden;flex:none;
    background:${bg};border:1px solid #cbd5e1;box-shadow:inset 0 0 0 1px rgba(148,163,184,.25);
    display:flex;align-items:center;justify-content:center;">
    <img src="${logo}" alt="" style="width:${inner}pt;height:${inner}pt;object-fit:cover;display:block;"/>
  </div>`;
}

export const FONT_CSS = `
@font-face {
  font-family: 'Pyidaungsu';
  src: url(data:font/truetype;base64,${FONT_B64}) format('truetype');
  font-weight: normal;
  font-style: normal;
}`;

// footer template တွင် မြန်မာစာ မှန်ရန် ဖောင့်ကို inline <style> ဖြင့် ထည့်ပေးရသည်
const FOOTER_FONT_STYLE = `<style>${FONT_CSS}*{margin:0;padding:0;box-sizing:border-box;}</style>`;

let browserPromise = null;
// images.js (photo watermark strip) မှ — မြန်မာ @font-face render အတွက် shared browser ပြန်သုံးရန်
export function __getSharedBrowser() {
  return getBrowser();
}

const LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--font-render-hinting=none',
];

// cloud host များတွင် build-time Chrome download ပျက်သွားနိုင်သည် —
// runtime တွင် system Chrome များနှင့် နောက်ဆုံးတွင် on-demand install ကို ပြန်စမ်းသည်။
function chromeCandidates() {
  return [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/opt/google/chrome/chrome',
    '/snap/bin/chromium',
    // Windows — local dev နှင့် Windows server များတွင် system Chrome ကို သုံးနိုင်ရန်
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || '', 'Google/Chrome/Application/chrome.exe'),
  ].filter(Boolean);
}

// Chrome ၏ system dependencies (Ubuntu/Debian) — deploy/install-chrome-deps.sh ၏ စာရင်းနှင့် တူညီ
// ("Failed to launch the browser process: Code: 127 … libavahi-common.so.3 …" ကို ဖြေရှင်းရန်)
const CHROME_DEPS = [
  'libnss3', 'libnspr4', 'libatk1.0-0', 'libatk-bridge2.0-0', 'libcups2', 'libdrm2',
  'libxkbcommon0', 'libxcomposite1', 'libxdamage1', 'libxfixes3', 'libxrandr2',
  'libgbm1', 'libasound2', 'libpango-1.0-0', 'libcairo2', 'libx11-xcb1', 'libxcb1',
  'libxcursor1', 'libxi6', 'libxrender1', 'libavahi-common3', 'libavahi-client3',
];
// Ubuntu 24.04 (noble) — t64 variant အမည်များ
const CHROME_DEPS_T64 = CHROME_DEPS.map((p) => p
  .replace(/^libasound2$/, 'libasound2t64')
  .replace(/^libcups2$/, 'libcups2t64')
  .replace(/^libatk-bridge2\.0-0$/, 'libatk-bridge2.0-0t64'));

function isMissingLibError(msg) {
  return /cannot open shared object file|shared librar|libavahi|libnss3|libgbm|libasound|libxkbcommon/i.test(msg || '');
}

// မရှိသော Chrome system deps များကို runtime တွင် apt-get ဖြင့် ထည့်သည် (self-heal) —
// Linux + root ဖြင့် run နေမှသာ (ဥပမာ deploy/install-chrome-deps.sh မပြေးရသေးသော server)
let depsInstallPromise = null;
function installChromeDepsNow() {
  if (depsInstallPromise) return depsInstallPromise;
  if (process.platform !== 'linux') return Promise.resolve(false);
  if (typeof process.getuid === 'function' && process.getuid() !== 0) {
    console.error('[pdf-html] self-heal skipped — not running as root (uid=' + process.getuid() + ')');
    return Promise.resolve(false);
  }
  depsInstallPromise = (async () => {
    const runApt = (args, timeoutMs) => new Promise((resolve) => {
      const child = spawn('apt-get', args, {
        env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let err = '';
      child.stderr.on('data', (d) => { err += d; });
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(false); }, timeoutMs);
      child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? true : err); });
      child.on('error', (e) => { clearTimeout(timer); resolve('spawn error: ' + e.message); });
    });
    try {
      // package lists ဟောင်းနေလျှင် "Unable to locate package" ဖြစ်တတ်သည် — အရင်ဆုံး update
      const upd = await runApt(['update'], 180000);
      console.error('[pdf-html] apt-get update:', upd === true ? 'ok' : String(upd).slice(0, 200));
      for (const pkgs of [CHROME_DEPS, CHROME_DEPS_T64]) {
        const res = await runApt(['install', '-y', '--no-install-recommends', ...pkgs], 300000);
        if (res === true) {
          console.error('[pdf-html] apt-get install ok (' + pkgs.length + ' pkgs)');
          return true;
        }
        console.error('[pdf-html] apt-get install failed:', String(res).slice(0, 300));
      }
      return false;
    } finally {
      depsInstallPromise = null; // နောက်လိုအပ်ချက်တွင် ထပ်ကြိုးစားနိုင်ရန်
    }
  })();
  return depsInstallPromise;
}

async function launchOnce() {
  try {
    return await puppeteer.launch({ headless: true, args: LAUNCH_ARGS });
  } catch (err) {
    // ① default cache မှ မတွေ့ပါက system Chrome များကို စမ်းသည်
    console.error('[pdf-html] puppeteer launch failed:', err.message);
    for (const exe of chromeCandidates()) {
      if (fs.existsSync(exe)) {
        try {
          console.error('[pdf-html] trying system chrome:', exe);
          return await puppeteer.launch({ headless: true, executablePath: exe, args: LAUNCH_ARGS });
        } catch (e) {
          console.error('[pdf-html] system chrome failed:', exe, e.message);
        }
      }
    }
    // ② "Failed to launch the browser process: … libavahi-common.so.3 …" ကဲ့သို့ — Chrome ၏
    //    system shared library မပြည့်စုံသော server များတွင် apt-get ဖြင့် ကိုယ်တိုင် ထည့်ပြီး
    //    ပြန်စမ်းသည် (root ဖြင့် run နေမှသာ — deploy/install-chrome-deps.sh ၏ စာရင်းအတိုင်း)
    if (isMissingLibError(err.message)) {
      console.error('[pdf-html] missing Chrome system libs — installing deps at runtime...');
      const installed = await installChromeDepsNow().catch(() => false);
      if (installed) {
        try {
          return await puppeteer.launch({ headless: true, args: LAUNCH_ARGS });
        } catch (e) {
          console.error('[pdf-html] launch still failed after deps install:', e.message);
        }
      }
    }
    // ③ နောက်ဆုံး — runtime တွင် Chrome ကို install လုပ်ပြီး ပြန်စမ်းသည်
    console.error('[pdf-html] installing Chrome at runtime...');
    await installChromeNow();
    try {
      return await puppeteer.launch({ headless: true, args: LAUNCH_ARGS });
    } catch (e2) {
      // ရှင်းလင်းသော မြန်မာ error — server admin က လိုအပ်သော command ကို ချက်ချင်း သိစေရန်
      // (မူလ error ၏ အသေးစိတ်ကို အောက်တွင် ပါဝင်သည်)
      throw new Error(
        'PDF ထုတ်ရန် browser ဖွင့်၍မရပါ — server ပေါ်တွင် root ဖြင့် အောက်ပါ command ကို run ပြီး pm2 restart re-app လုပ်ပါ:\n' +
        'apt-get install -y libavahi-common3 libavahi-client3 libnss3 libnspr4 libatk1.0-0 libdrm2 libxkbcommon0 libgbm1 libasound2 libpango-1.0-0 libcairo2 libx11-xcb1\n' +
        `(detail: ${e2.message})`
      );
    }
  }
}

// node node_modules/puppeteer/install.mjs — render.yaml buildCommand နှင့် တူညီသော နည်းလမ်း
let installPromise = null;
function installChromeNow() {
  if (installPromise) return installPromise; // concurrent request များ ထပ်မဒေါင်းရန်
  const serverDir = path.join(__dirname, '..', '..'); // .../server/src/lib → .../server
  const installScript = path.join(serverDir, 'node_modules', 'puppeteer', 'install.mjs');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [installScript], {
      cwd: serverDir,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: process.env,
    });
    let errOut = '';
    child.stderr.on('data', (d) => { errOut += d; });
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error('Chrome install failed (' + code + '): ' + errOut.slice(0, 300)));
    });
    child.on('error', reject);
  }).finally(() => {
    installPromise = null; // နောက်လိုအပ်ချက်တွင် ထပ်ကြိုးစားနိုင်ရန်
  });
}

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = launchOnce().catch((err) => {
      browserPromise = null; // နောက်တစ်ကြိမ် ပြန်ကြိုးစားနိုင်ရန်
      throw err;
    });
  }
  return browserPromise;
}

// PDF browser ကို server boot ချိန်တွင် ကြိုဖွင့်ထားရန် (warm-up)
// — ပထမဆုံး export မှာ Chrome launch/download (၁ မိနစ်ခန့်) ကြာတတ်၍
//   boot မှာပင် background မှ ဖွင့်ထားပါက ပထမဆုံး export လည်း မြန်သည်။
//   (browserPromise က module-level — ကျန်သော export များအတွက် ပြန်သုံးသည်)
let warmPromise = null;
export function warmUpPdf() {
  if (warmPromise) return warmPromise;
  warmPromise = getBrowser()
    .then((b) => {
      console.log('[pdf-html] PDF browser warmed — first export will be fast');
      return b;
    })
    .catch((e) => {
      warmPromise = null; // နောက်လိုအပ်ချက်တွင် ထပ်ကြိုးစားနိုင်ရန် (export က ကိုယ်တိုင် launch ပြန်လုပ်မည်)
      console.error('[pdf-html] warm-up failed (first export may be slow):', e.message);
    });
  return warmPromise;
}

/**
 * @param {string} html — <body> အတွင်း ထည့်မည့် အကြောင်းအရာ
 * @param {object} opts
 * @param {string} [opts.footer] — footer စာသား (စာမျက်နှာ နံပါတ် နေရာတွင် <span class="pageNumber"> / <span class="totalPages"> သုံးနိုင်)
 * @returns {Promise<Buffer>} PDF buffer
 */
export async function htmlToPdf(html, { footer = '' } = {}) {
  // Chromium သည် runtime တွင် ပျက်သွားနိုင်သည် (memory pressure)
  // — error ဖြစ်လျှင် browser ကို ပြန်ဖွင့်ပြီး တစ်ကြိမ် ပြန်ကြိုးစားသည်
  try {
    return await renderOnce(html, footer);
  } catch (err) {
    browserPromise = null; // stale browser ကို စွန့်ပြီး နောက်တစ်ကြိမ် အသစ်ဖွင့်ရန်
    console.error('[pdf-html] retry after error:', err.message);
    return await renderOnce(html, footer);
  }
}

async function renderOnce(html, footer) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(90000);
    await page.setContent(`<!doctype html>
<html lang="my"><head><meta charset="utf-8">
<style>
${FONT_CSS}
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
html, body { margin: 0; padding: 0; font-family: 'Pyidaungsu', 'Segoe UI', sans-serif; }
table { border-collapse: collapse; width: 100%; }
</style>
</head><body>${html}</body></html>`, { waitUntil: 'load' });

    // ဖောင့် အပြည့်အဝ load ဖြစ်ပြီး layout ပြီးမှ print လုပ်ရန်
    await page.evaluate(() => document.fonts.ready);
    await new Promise((r) => setTimeout(r, 80));

    const buf = await page.pdf({
      format: 'A4',
      printBackground: true,
      // <h1>–<h6> ခေါင်းစဉ်များမှ PDF bookmarks (outline) အလိုအလျောက် ထုတ်ပေးသည်
      outline: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: footer
        ? `<div style="width:100%;font-family:'Pyidaungsu',sans-serif;font-size:8pt;color:#94a3b8;text-align:center;padding:4pt 40pt;">${FOOTER_FONT_STYLE}${footer}</div>`
        : '<span></span>',
      margin: { top: '0.5in', bottom: '0.64in', left: '0.56in', right: '0.56in' },
    });
    return Buffer.from(buf);
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Logo (settings 'logo') ကို HTML <img> အတွက် data URI အဖြစ် ပြောင်းသည်။
 * WebP ကို logoForPdf က PNG buffer သို့ ကြိုပြောင်းပေးပြီးဖြစ်သည်။
 * @returns {Promise<string|null>}
 */
export async function logoDataUri(logoUrl) {
  try {
    const p = await logoForPdf(logoUrl);
    if (!p) return null;
    if (Buffer.isBuffer(p)) return `data:image/png;base64,${p.toString('base64')}`;
    const b = fs.readFileSync(p);
    const ext = path.extname(p).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
    return `data:${mime};base64,${b.toString('base64')}`;
  } catch {
    return null;
  }
}
