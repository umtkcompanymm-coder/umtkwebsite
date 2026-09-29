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
    assert.match(src, /Cache-Control',\s*'public, max-age=\d+, immutable'/);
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

describe('index.js — express.static cache policy', () => {
  const src = read('src/index.js');

  it('index.html + sw.js → no-cache (deploy အသစ် ချက်ချင်း သက်ရောက်)', () => {
    assert.match(src, /filePath\.endsWith\('index\.html'\)\s*\|\|\s*filePath\.endsWith\('sw\.js'\)\)\s*res\.setHeader\('Cache-Control',\s*'no-cache'\)/);
  });

  it('uploads သည် ၇ ရက် cache (immutable မဟုတ် — in-place watermark rewrite ရှိသဖြင့်)', () => {
    assert.match(src, /express\.static\(UPLOAD_DIR,\s*\{\s*maxAge:\s*'7d'/);
  });

  // 🔐 F-07 — protected document downloads (property/client/transaction) သည် shared cache/proxy တွင်
  // မသိမ်းစေရန် — guard သည် Cache-Control: private, no-store ထည့်ရမည်
  it('uploads/document guard → protected downloads carry Cache-Control private no-store (F-07)', () => {
    const guard = src.match(/app\.use\('\/uploads\/document'[\s\S]*?\n\}\);/);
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
