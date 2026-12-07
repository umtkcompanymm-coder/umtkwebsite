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
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';
import { isMainThread } from 'node:worker_threads';
import { logoForPdf } from './pdf-logo.js';
import { runTask, cpuPoolEnabled, shutdownCpuPool, closeWorkerBrowsers } from './cpuPool.js';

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

// ============================================================
//  🕰️ Chrome idle timeout (`PDF_IDLE_MS`) — 2026-11-20
// ------------------------------------------------------------
//  Photo/PDF တစ်ခါ ခေါ်ပြီးနောက် Puppeteer Chrome သည် ~200–300 MB ကိုင်ထားသည်။
//  အလုပ် မ ရှိတော့ဘဲ `PDF_IDLE_MS` က္ကာလျှင် browser ကို ပိတ်သည်; နောက် export တွင်
//  `getBrowser()` က **lazy ပြန်ဖွင့်** သည် (ပထမ export ပြန် နှေးမည် — warm-up ပြန်လုပ်နိုင်)။
//    · default 300000 ms (၅ မိနစ်) · `PDF_IDLE_MS=0` ⇒ မပိတ်တော့ (disable)
//    · ၁ စက္ကန့်အောက် သတ်မှတ်လျှင် ၁ စက္ကန့်သို့ ချိန် (test အတွက် တိုတိုထားနိုင်ရန်;
//      production တွင် မိနစ်အနည်းငယ် ထားသင့် — အလွန်တိုလျှင် export တိုင်း browser အသစ် ဖွင့်ရသည်)
//    · CPU pool ON တွင် Chrome က worker thread ထဲ ရှိသည် ⇒ `closeWorkerBrowsers()`
//      (worker များ ကိုယ်တိုင် ပိတ်ပြီး ack ပြန် · pool ကို မ ရပ်စေ)
//    · worker thread ထဲတွင် timer မ ဖွင့် (main thread ကသာ စီမံ)
// ============================================================
const PDF_IDLE_MS = (() => {
  const raw = process.env.PDF_IDLE_MS;
  if (raw === undefined || raw === '') return 5 * 60_000;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 5 * 60_000;
  if (n === 0) return 0;                      // 0 = ပိတ် (browser ကို မ ပိတ်)
  return Math.max(1_000, Math.round(n));
})();

let activeRenders = 0;
let idleTimer = null;
const idleStats = { closed: 0, last_close_at: null, last_close_via: null };

/** idle ဖြစ်လျှင် Chrome ကို ပိတ် — pool ရှိ/မရှိ အလိုက် လမ်းကြောင်း ကွဲသည် */
async function closeIdleBrowserNow(via) {
  if (activeRenders > 0) return false;
  let closed = false;
  try {
    // ① worker thread များ၏ Chrome (pool ရှိလျှင်) — pool ကို မ ရပ်
    if (cpuPoolEnabled()) {
      const r = await closeWorkerBrowsers({ waitMs: 4000 });
      closed = r.workers > 0;
    }
    // ② main thread ကိုယ်တိုင် ဖွင့်ထားသည့် browser (htmlToPdfDirect ကဲ့သို့) — pool ကို မ ထိ
    if (browserPromise) {
      const r2 = await closeLocalBrowser();
      closed = closed || r2;
    }
  } catch (e) {
    console.error('[pdf-html] idle close failed:', e.message);
    return false;
  }
  if (closed) {
    idleStats.closed += 1;
    idleStats.last_close_at = new Date().toISOString();
    idleStats.last_close_via = via;
    console.log(`[pdf-html] Chrome ကို ${Math.round(PDF_IDLE_MS / 1000)}s idle ပြီး ပိတ်လိုက်သည် (${via}) — နောက် export တွင် lazy ပြန်ဖွင့်မည်`);
  }
  return closed;
}

function armIdleTimer() {
  if (!isMainThread || PDF_IDLE_MS === 0) return;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    void closeIdleBrowserNow('idle');
  }, PDF_IDLE_MS);
  idleTimer.unref?.();     // timer က process ကို ချုပ်မ ထားရ
}

/** render တစ်ခု စ/ပြီး — idle clock ကို လှုပ်ရှားသည် (worker thread တွင် ဘာမ မ လုပ်) */
async function withRenderTracking(fn) {
  const track = isMainThread && PDF_IDLE_MS > 0;
  if (track) {
    activeRenders += 1;
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  try {
    return await fn();
  } finally {
    if (track) {
      activeRenders = Math.max(0, activeRenders - 1);
      if (activeRenders === 0) armIdleTimer();
    }
  }
}

/** စမ်းသပ်ရန် / ops အတွက် idle အခြေအနေ */
export function _pdfIdleStats() {
  return { idle_ms: PDF_IDLE_MS, active: activeRenders, timer_armed: !!idleTimer, ...idleStats };
}

// 🔐 H-7 — Chrome sandbox ကို **မပိတ်တော့ပါ** (`--no-sandbox`/`--disable-setuid-sandbox` ဖယ်ထားသည်)။
// ပိတ်ထားလျှင် export လုပ်သော HTML (property data, admin input) သည် OS-level isolation မပါဘဲ
// render ဖြစ်သည် — sandbox ပြန်ဖွင့်ရန် server ဘက်က လိုအပ်ချက် ၂ ခု:
//   ① Chrome ကို **root မဟုတ်သော** user (ဥပမာ `re-app`) ဖြင့် run ရမည်
//   ② Ubuntu 23.10+ တွင် `kernel.apparmor_restrict_unprivileged_userns=1` ဖြစ်နေသဖြင့်
//      Puppeteer Chrome အတွက် AppArmor `userns` profile ရှိရမည် — `/etc/apparmor.d/chrome-puppeteer`
//      (deploy/install-chrome-deps.sh က အလိုအလျောက် ဖန်တီးပေးသည်)။
//      မရှိလျှင် export က `No usable sandbox!` error ဖြင့် ရှင်းရှင်းလင်းလင်း ကျဆင်းမည် (fail-closed)။
const LAUNCH_ARGS = [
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
    // 🔐 H-7 — sandbox မ ရခြင်းကို Chrome ထပ် install လုပ်ခြင်းဖြင့် မ ဖြေရှင်းနိုင်ပါ (၅ မိနစ်ခန့်
    // အလကား ကုန်ဆုံးမည် · CI job timeout ဖြစ်စေသည်)။ ချက်ချင်း ရှင်းသော error ဖြင့် ရပ်သည် —
    // ဖြေရှင်းချက်မှာ root ဖြင့် `deploy/install-chrome-deps.sh` (AppArmor userns profile) run ခြင်းဖြစ်သည်။
    if (/no usable sandbox|suid sandbox|namespace sandbox/i.test(err.message || '')) {
      throw new Error(
        'PDF export အတွက် Chrome sandbox မ ရပါ — root (sudo) ဖြင့် `bash deploy/install-chrome-deps.sh` ကို run ပါ ' +
        '(Ubuntu 23.10+ တွင် AppArmor userns profile ကို ဖန်တီးပေးသည်)။\n' +
        `(detail: ${err.message})`
      );
    }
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
      // 🔐 H-7 — sandbox မရနိုင်လျှင် အကြောင်းရင်းကို တိုက်ရိုက် ညွှန်ပြသည်
      // (server တွင် Chrome ကို root ဖြင့် run နေလျှင် / AppArmor userns profile မရှိလျှင် ဖြစ်တတ်သည်)
      if (/no usable sandbox|suid sandbox|namespace sandbox/i.test(e2.message || '')) {
        throw new Error(
          'PDF ထုတ်ရန် Chrome ၏ sandbox မရနိုင်ပါ — Chrome ကို root မဟုတ်သော user ဖြင့် run ပါ၊ ' +
          'ပြီးလျှင် root ဖြင့် `bash deploy/install-chrome-deps.sh` ကို run (Ubuntu 23.10+ အတွက် ' +
          'AppArmor userns profile ကို ဖန်တီးပေးသည်)။\n' +
          `(detail: ${e2.message})`
        );
      }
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
/** worker ထဲတွင် တိုက်ရိုက် warm-up (main thread သည် ဤဟာကို မ ခေါ်ရ) */
export function warmUpPdfDirect() {
  return getBrowser().then((b) => b);
}
/**
 * boot ချိန် warm-up — pool ရှိလျှင် PDF worker ကို ကြိုဖွင့်သည်
 * (Chrome က ထို thread ထဲတွင် ရှိမည် — main loop ကို လုံးဝ မ ထိ)။
 */
export function warmUpPdf() {
  if (warmPromise) return warmPromise;
  const viaWorker = cpuPoolEnabled();
  warmPromise = (viaWorker ? runTask('pdf.warm', {}) : getBrowser())
    .then(() => {
      console.log(viaWorker
        ? '[pdf-html] PDF browser warmed (worker thread) — first export will be fast'
        : '[pdf-html] PDF browser warmed — first export will be fast');
      return true;
    })
    .catch((e) => {
      warmPromise = null; // နောက်လိုအပ်ချက်တွင် ထပ်ကြိုးစားနိုင်ရန် (export က ကိုယ်တိုင် launch ပြန်လုပ်မည်)
      console.error('[pdf-html] warm-up failed (first export may be slow):', e.message);
    })
    // boot warm-up ပြီးလျှင် idle clock စ — သုံးသူ မ ရှိဘဲ ၅ မိနစ်ကြာလျှင် Chrome ပိတ်မည်
    .finally(() => { if (activeRenders === 0) armIdleTimer(); });
  return warmPromise;
}

/**
 * shared browser ကို ပိတ်သည် (graceful shutdown / test teardown)။
 *
 * ဘာကြောင့် လိုအလဲ — `browserPromise` သည် module-level ဖြစ်၍ Chromium child process ကို
 * ကိုင်ထားသည်။ ၎င်းကို မပိတ်လျှင် ① `pm2 restart` တိုင်း Chrome တစ်ခုစီ ကျန်နေပြီး
 * memory စုပုံလာသည် ② test/script က process မှ မထွက်နိုင် (event loop အလွတ် မဖြစ်)။
 * နောက်တစ်ကြိမ် PDF လိုအပ်လျှင် `getBrowser()` က အသစ် ပြန်ဖွင့်သည်။
 * @returns {Promise<boolean>} browser တစ်ခု တကယ် ပိတ်ခဲ့သည်/မခဲ့
 */
export async function closeSharedBrowser() {
  // pool ရှိလျှင် Chrome က worker thread ထဲတွင် ရှိသည် — worker တိုင်းကို
  // "browser ပိတ်ပြီး ရပ်" မှာသည် (terminate() သာ လုပ်လျှင် Chrome orphan ဖြစ်ကျန်သည်)
  if (cpuPoolEnabled()) await shutdownCpuPool({ waitMs: 2500 }).catch(() => {});
  return closeLocalBrowser();
}

/**
 * **main thread** ကိုယ်တိုင် ဖွင့်ထားသည့် browser ကိုသာ ပိတ်သည် (pool ကို မ ထိ)။
 * `PDF_IDLE_MS` idle timeout အတွက် — pool ရှိသော်လည်း `htmlToPdfDirect()` ကဲ့သို့
 * main ကို သုံးသည့် လမ်းကြောင်း ရှိနိုင်သဖြင့် pool ကို မ ရပ်ဘဲ browser သာ ပိတ်ရသည်။
 * @returns {Promise<boolean>} browser တစ်ခု တကယ် ပိတ်ခဲ့သည်/မခဲ့
 */
async function closeLocalBrowser() {
  const pending = browserPromise;
  browserPromise = null;
  warmPromise = null;
  if (!pending) return false;
  let b = null;
  try {
    b = await pending;
  } catch {
    return false; // launch ပျက်သွားပြီးသား — နောက်တစ်ခါ အသစ် ဖွင့်မည်
  }
  const proc = b?.process?.();
  try {
    await Promise.race([b.close(), new Promise((r) => setTimeout(r, 2500))]);
  } catch { /* ပျက်သွားပြီး — အောက်တွင် kill စစ်မည် */ }
  // မ သေသေးလျှင် အတင်းသတ် — restart တိုင်း orphan Chrome ~200MB မ ကျန်စေရ
  try {
    if (proc && proc.exitCode === null && !proc.killed) proc.kill('SIGKILL');
  } catch { /* ignore */ }
  return true;
}

/**
 * pdf() နှင့် createPDFStream() နှစ်မျိုးလုံး သုံးမည့် option — **တူညီရမည်**
 * (buffer path နှင့် disk path က ရလဒ် တစ်ထပ်တည်း ဖြစ်စေရန်)
 */
function pdfOptions(footer, opts = {}) {
  const {
    format = 'A4',
    landscape = false,
    width,
    height,
    margin = { top: '0.5in', bottom: '0.64in', left: '0.56in', right: '0.56in' },
    printBackground = true,
    outline = true,
    displayHeaderFooter = true,
    headerTemplate = '<span></span>',
  } = opts || {};

  const base = {
    printBackground,
    // <h1>–<h6> ခေါင်းစဉ်များမှ PDF bookmarks (outline) အလိုအလျောက် ထုတ်ပေးသည်
    outline,
    displayHeaderFooter,
    headerTemplate,
    footerTemplate: footer && displayHeaderFooter
      ? `<div style="width:100%;font-family:'Pyidaungsu',sans-serif;font-size:8pt;color:#94a3b8;text-align:center;padding:4pt 40pt;">${FOOTER_FONT_STYLE}${footer}</div>`
      : '<span></span>',
    margin,
    landscape: !!landscape,
  };

  if (width && height) {
    base.width = width;
    base.height = height;
  } else {
    base.format = format;
  }

  return base;
}

/** page တစ်ခု ဖွင့် → HTML ထည့် → ဖောင့် load ပြီးမှ fn(page) ကို ခေါ် → page ကို အမြဲ ပိတ် */
async function withPdfPage(html, fn) {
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

    return await fn(page);
  } finally {
    await page.close().catch(() => {});
  }
}

/** Chromium သည် runtime တွင် ပျက်သွားနိုင်သည် (memory pressure) — error ဖြစ်လျှင် browser အသစ်ဖွင့်ပြီး တစ်ကြိမ် ပြန်ကြိုးစားသည် */
async function withPdfRetry(render) {
  try {
    return await render();
  } catch (err) {
    browserPromise = null; // stale browser ကို စွန့်ပြီး နောက်တစ်ကြိမ် အသစ်ဖွင့်ရန်
    console.error('[pdf-html] retry after error:', err.message);
    return await render();
  }
}

async function renderOnce(html, footer, pdfOpts = {}) {
  return withPdfPage(html, async (page) => Buffer.from(await page.pdf(pdfOptions(footer, pdfOpts))));
}

/**
 * PDF ကို **disk သို့ တိုက်ရိုက် stream ရေးသည်** — PDF တစ်ခုလုံးကို RAM ထဲ Buffer အဖြစ် မစုပါ။
 * Puppeteer ၏ `createPDFStream()` သည် CDP `Page.printToPDF` ကို `transferMode: 'ReturnAsStream'`
 * ဖြင့် ခေါ်၍ Chromium မှ chunk အလိုက် ရောက်လာသဖြင့် archive ကြီးလည်း progress RAM သည်
 * ကိန်းသေနီးပါး ဖြစ်သည် (buffer path သည် PDF အရွယ်အစားနှင့် အချိုးကျ တိုးသည်)။
 */
async function renderOnceToFile(html, footer, outPath, pdfOpts = {}) {
  return withPdfPage(html, async (page) => {
    const rs = await page.createPDFStream(pdfOptions(footer, pdfOpts));
    // mode 0600 — company/client အချက်အလက် ပါနိုင်သဖြင့် အခြားသူ မဖတ်နိုင်ရ
    await pipeline(rs, fs.createWriteStream(outPath, { mode: 0o600 }));
    return outPath;
  });
}

/**
 * PDF buffer ပြန်သည် — offline build script များအတွက်သာ။
 * ⚠️ **in-app (route) generation သည် `htmlToPdfFile()` ကို သုံးရမည်** —
 * ဤ function သည် PDF တစ်ခုလုံးကို RAM ထဲ ထားသဖြင့် ဖိုင်ကြီးလျှင် memory တိုးသည်။
 * @param {string} html — <body> အတွင်း ထည့်မည့် အကြောင်းအရာ
 * @param {object} opts
 * @param {string} [opts.footer] — footer စာသား (စာမျက်နှာ နံပါတ် နေရာတွင် <span class="pageNumber"> / <span class="totalPages"> သုံးနိုင်)
 * @returns {Promise<Buffer>} PDF buffer
 */
export async function htmlToPdfDirect(html, { footer = '', pdf: pdfOpts = {} } = {}) {
  return withRenderTracking(() => withPdfRetry(() => renderOnce(html, footer, pdfOpts)));
}

/**
 * PDF render ကို **worker thread** သို့ ပို့သည် — Chrome ၏ CPU အလုပ် (layout/paint/
 * PDF serialize) က main event loop ကို မ ရပ်စေရ။ worker မ ရနိုင်လျှင် inline (နောက်ကွယ်
 * အပြုအမူ အတူတူ)။
 * @see htmlToPdfDirect
 */
export async function htmlToPdf(html, opts = {}) {
  if (!cpuPoolEnabled()) return htmlToPdfDirect(html, opts);
  const { footer = '', pdf: pdfOpts = {} } = opts;
  return runTask('pdf.buffer', { html, footer, pdf: pdfOpts });
}

/**
 * PDF ကို `outPath` သို့ stream ရေးပြီး လမ်းကြောင်း ပြန်သည် (RAM ထဲ PDF တစ်ခုလုံး မစု)။
 * ဖိုင်ကို ဖျက်ခြင်းသည် caller ၏ တာဝန် (`streamFileAndDelete()` / `safeUnlink()` သုံးပါ)။
 * @returns {Promise<string>} outPath
 */
export async function htmlToPdfFileDirect(html, { footer = '', outPath, pdf: pdfOpts = {} } = {}) {
  if (!outPath) throw new Error('htmlToPdfFile: outPath လိုအပ်သည်');
  return withPdfRetry(() => renderOnceToFile(html, footer, outPath, pdfOpts));
}

/**
 * PDF ကို disk သို့ ရေးသည် — worker thread မှတဆင့် (main loop မ ရပ်)။
 * outPath ကို main က ကြိုတင် ဆောက်ပေးသဖြင့် caller ၏ ဖိုင်လမ်းကြောင်း အတိုင်း ရေးသည်။
 * @see htmlToPdfFileDirect
 */
export async function htmlToPdfFile(html, opts = {}) {
  const { footer = '', outPath, pdf: pdfOpts = {} } = opts;
  if (!outPath) throw new Error('htmlToPdfFile: outPath လိုအပ်သည်');
  return withRenderTracking(async () => {
    if (!cpuPoolEnabled()) return htmlToPdfFileDirect(html, opts);
    return runTask('pdf.file', { html, footer, outPath, pdf: pdfOpts });
  });
}

/**
 * HTML → PNG (element တစ်ခုကို screenshot) — မြန်မာစာ watermark strip အတွက်
 * (sharp/librsvg က @font-face မ support)။ worker thread ထဲက Chrome ကို သုံးသည်။
 * @param {string} html — <body> အတွင်း အကြောင်းအရာ
 * @param {string} [selector] — screenshot ယူမည့် element (default: svg)
 * @returns {Promise<Buffer|null>}
 */
export async function renderHtmlPngDirect(html, selector = 'svg') {
  const browser = await getBrowser();
  if (!browser) return null;
  const page = await browser.newPage();
  try {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0}</style></head><body>${html}</body></html>`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await new Promise((r) => setTimeout(r, 60));
    const el = await page.$(selector);
    if (!el) return null;
    const box = await el.boundingBox();
    if (!box || !box.width || !box.height) return null;
    await page.setViewport({ width: Math.ceil(box.width), height: Math.ceil(box.height) });
    await new Promise((r) => setTimeout(r, 40));
    // ⚠️ await မလုပ်ဘဲ return လုပ်လျှင် finally က page ကို ချက်ချင်း ပိတ်သဖြင့် "Target closed" ဖြစ်သည်
    return await page.screenshot({ clip: { x: 0, y: 0, width: Math.ceil(box.width), height: Math.ceil(box.height) } });
  } finally {
    await page.close().catch(() => {});
  }
}

/** HTML → PNG — worker pool မှတဆင့် (sharp fallback အတွက် null ပြန်နိုင်) */
export async function renderHtmlPng(html, selector = 'svg') {
  return withRenderTracking(async () => {
    if (!cpuPoolEnabled()) return renderHtmlPngDirect(html, selector);
    return runTask('render.png', { html, selector });
  });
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
