// ============================================================
//  🗂 Static cache policy — stale deploy ကာကွယ်ရန် guard
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် အမျိုးအစား — fix (timeAgo "undefined နှစ် ခန့်က") က server source ထဲ
//  ရောက်ပြီး ဖြစ်သော်လည်း user browser က **အဟောင်း bundle** ကို ဆက်သုံးနေခဲ့သည် —
//  cache policy မှားလျှင် (hashed asset ကို immutable မလုပ် · HTML ကို cache လုပ်မိ)
//  deploy ပြီးလျှင်လည်း ဖောက်သည် စာမျက်နှာက ရက်ပေါင်းများစွာ အဟောင်းပါနေမည်။
//
//  မူဝါဒ (server/src/index.js + brotli-static.js) —
//   · /assets/index-<hash>.js (content-addressed) → **immutable** (brotli static + express.static)
//   · index.html / sw.js → **no-cache** (deploy ချက်ချင်း သက်ရောက်ရန်)
//   · sw.js ထဲ navigation → network-only (SW က HTML cache လုံးဝ မလုပ်ရ)
//
//  ဤ test များသည် source ဖိုင်များကို ဖတ်၍ policy ကို တိုက်စစ်သည် (server boot မလို)။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.join(here, '..');
const read = (rel) => fs.readFileSync(path.join(SERVER_ROOT, rel), 'utf8');

describe('brotli-static.js — /assets/ immutable cache', () => {
  const src = read('src/brotli-static.js');

  it('precompressed brotli response သည် immutable ရမည် (hashed filename = content-addressed)', () => {
    // ၁ နှစ် တန်ဖိုးကို lib/cachePolicy.js မှ ယူသည် (nginx config နှင့် တူညီစေရန်)
    assert.match(src, /Cache-Control',\s*ASSET_CACHE_CONTROL\)/);
  });

  it('HTML (sendHtmlBrotli) သည် no-cache ရမည် — brand/Deploy အသစ် ချက်ချင်း ရောက်ရန်', () => {
    // sendHtmlBrotli က res.set('Cache-Control', 'no-cache') ခေါ်ရမည် (HTML branch တွင်)
    const htmlFn = src.slice(src.indexOf('export function sendHtmlBrotli'));
    assert.match(htmlFn, /Cache-Control',\s*'no-cache'/);
  });

  it('Vary: Accept-Encoding — proxy/CDN က HTML vs JS cache ရှားပါး မဖျက်ရန်', () => {
    assert.match(src, /Vary',\s*'Accept-Encoding'/);
  });
});

describe('index.js — missing asset 404 (SPA fallback က HTML မ ပြန်ရ)', () => {
    const src = read('src/middleware/staticServing.js');

  it('/assets · /plots အောက် ဖိုင်မရှိလျှင် 404 — index.html (text/html) မ ပြန်ရ', () => {
    // 200 text/html ပြန်လျှင် browser က “Expected a JavaScript module script … MIME type of
    // text/html” error ပေးပြီး ErrorBoundary က “ဆာဗာ ပျက်/ပြန်စရန်” screen ကို ခဏ ပေါ်စေသည်
    assert.match(src, /app\.use\(\['\/assets',\s*'\/plots'\],\s*\(req,\s*res\)\s*=>\s*res\.status\(404\)/);
  });

  it('404 guard သည် SPA fallback မတိုင်မီ တည်ရှိရမည် (မဟုတ်လျှင် အလုပ်မ လုပ်ပါ)', () => {
    const guardAt = src.indexOf("app.use(['/assets', '/plots']");
    const fallbackAt = src.indexOf('app.get(/^'); // SPA fallback route declaration
    assert.ok(guardAt > -1 && fallbackAt > -1);
    assert.ok(guardAt < fallbackAt, 'guard သည် fallback အပေါ်တွင် ရှိရမည်');
  });
});

describe('index.js — express.static cache policy', () => {
    const src = read('src/middleware/staticServing.js');

  it('index.html + sw.js → no-cache (deploy အသစ် ချက်ချင်း သက်ရောက်)', () => {
    assert.match(src, /filePath\.endsWith\('index\.html'\)\s*\|\|\s*filePath\.endsWith\('sw\.js'\)\)\s*res\.setHeader\('Cache-Control',\s*'no-cache'\)/);
  });

  it('uploads သည် ၇ ရက် cache (immutable မဟုတ် — in-place watermark rewrite ရှိသဖြင့်)', () => {
    const uploadSrc = read('src/middleware/uploadServing.js');
    assert.match(uploadSrc, /express\.static\(UPLOAD_DIR,\s*\{\s*maxAge:\s*'7d'/);
  });

  // 🔐 F-07 — protected document downloads (property/client/transaction) သည် shared cache/proxy တွင်
  // မသိမ်းစေရန် — guard သည် Cache-Control: private, no-store ထည့်ရမည်
  it('uploads/document guard → protected downloads carry Cache-Control private no-store (F-07)', () => {
    const uploadSrc = read('src/middleware/uploadServing.js');
    const guard = uploadSrc.match(/app\.use\('\/uploads\/document'[\s\S]*?\n\}\);/);
    assert.ok(guard, 'uploads/document guard must exist');
    assert.match(guard[0], /Cache-Control',\s*'private, no-store'/);
    // guard သည် knowledge files ကိုသာ anonymous ကျွေးရမည် — property_media public pass-through မကျန်ရ
    assert.ok(!/SELECT 1 FROM property_media WHERE filename = \$1 AND kind = \$2 LIMIT 1'\]\);\s*return next\(\)/.test(guard[0]), 'property docs must not be public pass-through');
  });

  // QGIS အကွက် data (client/public/plots/) ကို `npm run plots:import` ဖြင့် ပြန်သွင်းတိုင်း
  // static server ၏ ၇ ရက် cache ကြောင့် ဖောက်သည် browser က အဟောင်း အကွက်များ ဆက်ပြနေခဲ့သည်
  // (ဖြစ်ခဲ့သည်) — ထို့ကြောင့် `/plots/` ဖိုင်များသည် no-cache ဖြစ်ရမည်
  it('/plots/ data ဖိုင်များ → no-cache (QGIS ပြန်သွင်းတိုင်း ချက်ချင်း သက်ရောက်ရန်)', () => {
    assert.match(src, /p\.includes\('\/plots\/'\)\)\s*res\.setHeader\('Cache-Control',\s*'no-cache'\)/);
  });
});

// ============================================================
//  🚫 API cache policy — "Star နှိပ်လိုက်တာ Refresh နှိပ်မှ ပြတယ်" အမျိုးအစား bug ကာကွယ်ရန်
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် (2026-10-03) — Portal "ကျွန်ုပ်၏ စာရင်းများ" တွင် ⭐ ထိပ်တန်း ခလုတ်ကို နှိပ်လိုက်သော်
//  server က အောင်မြင်စွာ သတ်မှတ်ပြီး refetch လုပ်သော်လည်း **browser cache** က
//  အဟောင်း /api/agent/properties ကို ပြန်ကျွေးသဖြင့် UI မပြောင်း — စာမျက်နှာ Refresh မှသာ ပြ။
//  အကြောင်းရင်း: API response တွင် Cache-Control လုံးဝ မပါ (ETag သာ) → Chrome က
//  ကိုယ်တိုင် cache လုပ်မိသည်။
//  မူဝါဒ: /api/* အားလုံး → **no-store** (server) + client fetch များတွင် cache: 'no-store'
// ============================================================
describe('API cache policy — no-store (mutation အပြီး refetch stale မဖြစ်ရ)', () => {
  it('index.js — /api middleware သည် Cache-Control: no-store ထည့်ရမည်', () => {
    const src = read('src/index.js');
    const m = src.match(/app\.use\('\/api',\s*\(req,\s*res,\s*next\)\s*=>\s*\{[\s\S]*?\n\}\);/);
    assert.ok(m, '/api no-store middleware ရှိရမည်');
    assert.match(m[0], /Cache-Control',\s*'no-store/);
    assert.match(m[0], /Pragma',\s*'no-cache'/);
  });

  it('client api.js — fetch တိုင်းတွင် cache: \'no-store\' (browser cache မှ ပြန်မကောက်ရ)', () => {
    const js = fs.readFileSync(path.join(SERVER_ROOT, '..', 'client', 'src', 'api.js'), 'utf8');
    const windows = [...js.matchAll(/fetch\(/g)].map((m) => js.slice(m.index, m.index + 400));
    assert.ok(windows.length >= 2, 'api.js fetch များ ရှိရမည်');
    for (const w of windows) assert.match(w, /cache:\s*'no-store'/, `fetch တွင် no-store မပါ: ${w.split('\n')[0].slice(0, 90)}`);
  });

  it('PortalListings — ⭐ နှိပ်ချင်း row ကို နေရာတွင်တင် ပြင်သည် (refetch စောင့်စရာ မလို)', () => {
    const js = fs.readFileSync(path.join(SERVER_ROOT, '..', 'client', 'src', 'pages', 'portal', 'PortalListings.jsx'), 'utf8');
    assert.match(js, /applyFeature\(p\.id,\s*r\?\.featured_until/);
    // Free (featured_limit = 0) တွင် ⭐ ခလုတ်ကို ပိတ်ထားရမည် — 403 error မမြင်ရ
    assert.match(js, /canFeature/);
    assert.match(js, /featured_limit/);
  });
});

describe('sw.js — service worker policy (stale shell မဖြစ်ရ)', () => {
  const sw = read('../client/public/sw.js');

  it('navigation request → network-only (HTML ကို cache လုံးဝ မလုပ်ရ)', () => {
    assert.match(sw, /request\.mode === 'navigate'/);
  });

  it('API/uploads/dev paths — SW cache မလုပ်ရ', () => {
    assert.match(sw, /p\.startsWith\('\/api'\)/);
    assert.match(sw, /p\.startsWith\('\/uploads'\)/);
  });

  // ဖြစ်ခဲ့သည် (2026-09-24) — Admin က QGIS layer ၏ အရောင်/နံပါတ်/zoom ချိန်လိုက်သော်လည်း
  // SW ၏ stale-while-revalidate က `/plots/index.json` ကို ကြားဖြတ်၍ အဟောင်း ကျွေးသဖြင့်
  // စာမျက်နှာ ပထမဆုံး ဖွင့်ချက်တွင် အဟောင်း အရောင် ပြခဲ့သည် (server ၏ `no-cache` လည်း
  // မသက်ရောက် — SW cache က HTTP cache directive ကို မလိုက်နာ)။
  it('/plots (QGIS layer index/data) — SW cache မလုပ်ရ (Admin ချိန်ညှိချက် ချက်ချင်း ရောက်ရန်)', () => {
    assert.match(sw, /p\.startsWith\('\/plots'\)/);
  });

  it('offline fallback HTML ပါရမည် (network မအောင်လျှင် ဗလာ မဖြစ်ရ)', () => {
    assert.match(sw, /OFFLINE_HTML/);
  });
});

// ============================================================
//  🗂 /assets/ cache policy — Node ↔ nginx တူညီမှု guard (2026-11-18)
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — Node (brotli-static.js) က 604800 (၇ ရက်) ပေးနေပြီး
//  nginx config က 31536000 (၁ နှစ်) ဖြစ်နေသည်။ hashed asset တစ်ခုတည်းကို
//  လမ်းကြောင်း နှစ်ခုမှ ကျွေးသဖြင့် proxy ပြောင်းတိုင်း cache life မတူ —
//  ဆိုက်ဝင်သူ တစ်ဦးက ၇ ရက်၊ နောက်တစ်ဦးက ၁ နှစ် ဖြစ်ပြီး CDN/proxy cache နှင့်
//  ညှိရ ခက်သည်။ တန်ဖိုးကို src/lib/cachePolicy.js တစ်နေရာတည်းတွင် ထား၍
//  nginx config (နှင့် setup.sh က ရေးထုတ်သော config) နှင့် တိုက်စစ်သည်။
// ============================================================
describe('/assets/ cache policy — Node နှင့် nginx တူညီရမည်', () => {
  const policy = read('src/lib/cachePolicy.js');
  const nginx = fs.readFileSync(path.join(SERVER_ROOT, '..', 'deploy', 'nginx-realestate.conf'), 'utf8');
  const setup = fs.readFileSync(path.join(SERVER_ROOT, '..', 'deploy', 'setup.sh'), 'utf8');
  const seconds = (src) => { const m = /ASSET_MAX_AGE_SECONDS = (\d+)/.exec(src); return m ? Number(m[1]) : NaN; };

  it('၁ နှစ် (31536000) · immutable — တစ်နေရာတည်းမှ သတ်မှတ်သည်', () => {
    assert.equal(seconds(policy), 31536000, 'cachePolicy.js တွင် ၁ နှစ် ဖြစ်ရမည်');
    assert.match(policy, /immutable/);
  });

  it('brotli-static.js သည် ၇ ရက် (604800) ကို မ သုံးတော့ပါ — cachePolicy ကို သုံးသည်', () => {
    const src = read('src/brotli-static.js');
    assert.ok(!src.includes('max-age=604800'), 'brotli-static.js တွင် 604800 ကျန်');
    assert.match(src, /ASSET_CACHE_CONTROL/);
  });

  it('index.js — express.static သည် /assets/ တွင် တူညီသော Cache-Control ပေးရမည်', () => {
    const src = read('src/middleware/staticServing.js');
    const ok = /p\.includes\('\/assets\/'\)\)\s*res\.setHeader\('Cache-Control',\s*ASSET_CACHE_CONTROL\)/.test(src);
    assert.ok(ok, 'index.js ၏ setHeaders တွင် /assets/ branch မရှိ');
  });

  it('nginx-realestate.conf — အတူတူ တန်ဖိုး', () => {
    const m = /location \^~ \/assets\/ \{[\s\S]*?\n  \}/.exec(nginx);
    assert.ok(m, '/assets/ location မရှိ');
    assert.ok(m[0].includes(`max-age=${seconds(policy)}`), 'nginx max-age က cachePolicy.js နှင့် မကိုက်');
    assert.match(m[0], /immutable/);
  });

  it('setup.sh က ရေးထုတ်သော nginx config — အတူတူ တန်ဖိုး', () => {
    assert.ok(setup.includes(`max-age=${seconds(policy)}`), 'setup.sh heredoc က cachePolicy.js နှင့် မကိုက်');
    assert.ok(!setup.includes('max-age=604800'), 'setup.sh တွင် ၇ ရက် ကျန်');
  });
});
